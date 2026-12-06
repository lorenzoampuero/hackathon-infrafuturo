/**
 * The one-step, per-person installer for Claude Code and OpenAI Codex
 * monitoring on ANY plan (served by app/api/agent-runtime/install/[os]).
 *
 * Static scripts: only the Fencia origin and the hook definitions are filled
 * in on the server; there is no secret in them. The person DOWNLOADS the
 * script, its SHA-256 is checked against the value shown on their page, and
 * only then is it run with a one-time code (never `curl … | sh` — Fencia's own
 * detections flag that pattern). The script:
 *   1. trades the code for a per-person token (POST …/enroll/exchange);
 *   2. backs up, then MERGES (never overwrites) ~/.claude/settings.json — the
 *      Fencia hooks plus the OpenTelemetry `env` block (the user-scope file is
 *      the one Claude Code reads OTel variables from; a repository's
 *      .claude/settings.json is ignored for them) — with python3, else jq, else
 *      it writes a separate file and says how to merge it;
 *   3. appends a marked block to ~/.codex/config.toml ([otel] log exporter +
 *      [[hooks.*]]), skipping [otel] when the person already exports elsewhere;
 *   4. "verificar": sends one test record through the real OTLP endpoint;
 *   5. --uninstall revokes the token and removes exactly what it added.
 * Idempotent: a re-run removes the previous Fencia entries before adding.
 *
 * Telemetry is observation. Blocking needs the hooks AND enforce mode in the
 * workspace policy; the installer does not change the policy.
 *
 * Claude Code settings verified against code.claude.com/docs/en/monitoring-usage,
 * /settings and /hooks (2026-10-20); Codex against openai/codex codex-rs/config
 * (OtelConfigToml: exporter = { otlp-http = { endpoint, protocol, headers } },
 * log_user_prompt default false) and codex-rs/hooks.
 */
import { createHash } from "node:crypto";
import { hooksConfig, ingestUrl, INGEST_PATH, TOKEN_ENV_VAR } from "./setup";

export type InstallerOs = "posix" | "windows";
export const INSTALLER_OS: readonly InstallerOs[] = ["posix", "windows"];
export const isInstallerOs = (v: unknown): v is InstallerOs => v === "posix" || v === "windows";

export const OTLP_BASE_PATH = "/api/agent-runtime/otlp";
export const EXCHANGE_PATH = "/api/agent-runtime/enroll/exchange";
export const INSTALL_PATH = "/api/agent-runtime/install";
export const FILE_NAME: Record<InstallerOs, string> = { posix: "fencia-install.sh", windows: "fencia-install.ps1" };
const MARK_BEGIN = "# >>> fencia >>>";
const MARK_END = "# <<< fencia <<<";
/** Where the installer writes the per-person token, readable by the person only. */
export const TOKEN_PLACEHOLDER_LOCAL = "@@FENCIA_TOKEN@@";

const ORIGIN = /^https?:\/\/[A-Za-z0-9.-]+(:\d{1,5})?$/;
function checkOrigin(origin: string): string {
    if (!ORIGIN.test(origin)) throw new Error("invalid origin");
    return origin;
}

export const otlpLogsUrl = (origin: string) => `${checkOrigin(origin)}${OTLP_BASE_PATH}/v1/logs`;
export const otlpMetricsUrl = (origin: string) => `${checkOrigin(origin)}${OTLP_BASE_PATH}/v1/metrics`;

/**
 * Claude Code OpenTelemetry variables (settings `env`). Per-signal endpoints are
 * full URLs (no path guessing); prompts stay redacted (OTEL_LOG_USER_PROMPTS and
 * OTEL_LOG_TOOL_DETAILS are deliberately absent); delta temporality.
 */
export function claudeTelemetryEnv(origin: string, token: string): Record<string, string> {
    return {
        CLAUDE_CODE_ENABLE_TELEMETRY: "1",
        OTEL_METRICS_EXPORTER: "otlp",
        OTEL_LOGS_EXPORTER: "otlp",
        OTEL_EXPORTER_OTLP_PROTOCOL: "http/json",
        OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: otlpLogsUrl(origin),
        OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: otlpMetricsUrl(origin),
        OTEL_EXPORTER_OTLP_HEADERS: `Authorization=Bearer ${token}`,
        OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE: "delta",
    };
}

/** Options (b)/(c): the managed-settings file with hooks AND telemetry, one shared workspace token. */
export function claudeManagedSettingsWithTelemetry(origin: string, token: string) {
    return { env: { [TOKEN_ENV_VAR]: token, ...claudeTelemetryEnv(origin, token) }, ...hooksConfig(ingestUrl(origin)) };
}

const codexHookCommand = (origin: string, os: InstallerOs, timeout: number) => {
    const url = `${checkOrigin(origin)}${INGEST_PATH}?harness=codex`;
    return os === "posix"
        ? `curl -sf --max-time ${timeout} -X POST -H "Content-Type: application/json" -H @"$HOME/.fencia/auth-header" --data-binary @- "${url}" 2>/dev/null || true`
        : `curl -sf --max-time ${timeout} -X POST -H "Content-Type: application/json" -H @"%USERPROFILE%\\.fencia\\auth-header" --data-binary @- "${url}" 2>NUL || exit /b 0`;
};

/** The [otel] part of the Codex block: logs only (Codex's own metrics exporter is left alone). */
export function codexOtelBlock(origin: string): string {
    return [
        "[otel]",
        "log_user_prompt = false",
        `exporter = { otlp-http = { endpoint = "${otlpLogsUrl(origin)}", protocol = "json", headers = { "Authorization" = "Bearer ${TOKEN_PLACEHOLDER_LOCAL}" } } }`,
        "",
    ].join("\n");
}

/** The [[hooks.*]] part. No bare [hooks] header, so an existing [hooks] table in the file stays valid. */
export function codexHooksBlock(origin: string): string {
    const out: string[] = [];
    const events: Array<[string, number, boolean, boolean]> = [["PreToolUse", 5, false, true], ["PostToolUse", 3, true, true], ["SessionStart", 3, true, false], ["Stop", 3, true, false]];
    for (const [event, timeout, isAsync, matcher] of events) {
        out.push(`[[hooks.${event}]]`);
        if (matcher) out.push("matcher = '*'");
        out.push("", `[[hooks.${event}.hooks]]`, 'type = "command"', `command = '${codexHookCommand(origin, "posix", timeout)}'`, `commandWindows = '${codexHookCommand(origin, "windows", timeout)}'`, `timeout = ${timeout + 1}`);
        if (isAsync) out.push("async = true");
        out.push("");
    }
    return out.join("\n");
}

const fill = (template: string, values: Record<string, string>) =>
    Object.entries(values).reduce((s, [k, v]) => s.split(k).join(v), template);

const POSIX = `#!/bin/sh
# Fencia - monitoring for Claude Code and OpenAI Codex (macOS / Linux).
# Read this script before running it. It only touches:
#   ~/.claude/settings.json   (backup first; adds Fencia hooks + OpenTelemetry env)
#   ~/.codex/config.toml      (backup first; adds a block between "${MARK_BEGIN}" and "${MARK_END}")
#   ~/.fencia/                (your personal token, readable only by you)
# Usage:  sh fencia-install.sh --code XXXX-XXXX-XXXX   |   --verify   |   --uninstall
# Prompts are never sent: OTEL_LOG_USER_PROMPTS / OTEL_LOG_TOOL_DETAILS are not set.
# This observes; it does not block anything by itself.
set -eu
ORIGIN='__ORIGIN__'
FDIR="$HOME/.fencia"
CLAUDE="$HOME/.claude/settings.json"
CODEX="$HOME/.codex/config.toml"
STAMP=$(date +%Y%m%d%H%M%S)
MODE=install; CODE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --code) CODE="\${2:-}"; shift 2 ;;
    --verify) MODE=verify; shift ;;
    --uninstall) MODE=uninstall; shift ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done
say() { printf '%s\\n' "$*"; }
command -v curl >/dev/null 2>&1 || { say "curl is required."; exit 1; }
umask 077

HOOKS_JSON=$(cat <<'FENCIA_EOF'
__HOOKS_JSON__
FENCIA_EOF
)
CODEX_OTEL=$(cat <<'FENCIA_EOF'
__CODEX_OTEL__
FENCIA_EOF
)
CODEX_HOOKS=$(cat <<'FENCIA_EOF'
__CODEX_HOOKS__
FENCIA_EOF
)

PY=""
if command -v python3 >/dev/null 2>&1; then
  if [ "$(uname -s)" = Darwin ] && [ "$(command -v python3)" = /usr/bin/python3 ] && ! xcode-select -p >/dev/null 2>&1; then PY=""; else PY=python3; fi
fi
JQ=""; command -v jq >/dev/null 2>&1 && JQ=jq

# Merge (install) or clean (uninstall) ~/.claude/settings.json. Removes earlier Fencia hooks and the env keys Fencia
# added (listed in FENCIA_MANAGED_ENV), then adds. Never sets OTel variables if you already export somewhere else.
merge_claude() {
  F_MODE="$1"; F_PATH="$CLAUDE"; F_ENV="$2"; export F_MODE F_PATH F_ENV HOOKS_JSON
  if [ -n "$PY" ]; then
    "$PY" - <<'FENCIA_PY'
import json, os, sys
path, mode = os.environ["F_PATH"], os.environ["F_MODE"]
add, env_add = json.loads(os.environ["HOOKS_JSON"])["hooks"], json.loads(os.environ["F_ENV"])
try:
    with open(path) as f:
        text = f.read()
    data = json.loads(text) if text.strip() else {}
except FileNotFoundError:
    data = {}
except ValueError:
    sys.exit(3)
if not isinstance(data, dict):
    sys.exit(3)
ours = lambda h: "/api/agent-runtime/" in json.dumps(h)
hooks = data.get("hooks") if isinstance(data.get("hooks"), dict) else {}
for ev in list(hooks):
    kept = []
    for g in hooks[ev] if isinstance(hooks[ev], list) else []:
        if isinstance(g, dict) and isinstance(g.get("hooks"), list):
            g = dict(g, hooks=[h for h in g["hooks"] if not ours(h)])
            if not g["hooks"]:
                continue
        kept.append(g)
    if kept:
        hooks[ev] = kept
    else:
        del hooks[ev]
env = data.get("env") if isinstance(data.get("env"), dict) else {}
for k in [k for k in str(env.pop("FENCIA_MANAGED_ENV", "")).split(",") if k]:
    env.pop(k, None)
if mode == "install":
    foreign = any(k in env for k in ("OTEL_EXPORTER_OTLP_ENDPOINT", "OTEL_EXPORTER_OTLP_LOGS_ENDPOINT", "OTEL_EXPORTER_OTLP_METRICS_ENDPOINT", "OTEL_EXPORTER_OTLP_HEADERS"))
    new = {k: v for k, v in env_add.items() if k == "FENCIA_RUNTIME_TOKEN" or (not foreign and k not in env)}
    env.update(new)
    env["FENCIA_MANAGED_ENV"] = ",".join(sorted(new))
    for ev, groups in add.items():
        hooks.setdefault(ev, []).extend(groups)
    if foreign:
        print("FOREIGN_OTEL")
data["hooks"], data["env"] = hooks, env
for k in ("hooks", "env"):
    if not data[k]:
        del data[k]
tmp = path + ".fencia-tmp"
with open(tmp, "w") as f:
    json.dump(data, f, indent=2)
    f.write("\\n")
os.chmod(tmp, 0o600)
os.replace(tmp, path)
FENCIA_PY
    return $?
  fi
  if [ -n "$JQ" ]; then
    [ -s "$CLAUDE" ] || printf '{}' > "$CLAUDE"
    "$JQ" --argjson add "$HOOKS_JSON" --argjson envadd "$F_ENV" --arg mode "$F_MODE" '
      def ours: tostring | contains("/api/agent-runtime/");
      if type != "object" then error("not an object") else . end
      | .hooks = ((.hooks // {}) | with_entries(.value = [ .value[]? | if (type == "object" and (.hooks | type) == "array") then (.hooks |= map(select(ours | not))) | select((.hooks | length) > 0) else . end ]) | with_entries(select((.value | length) > 0)))
      | (.env // {}) as $prev
      | (($prev.FENCIA_MANAGED_ENV // "") | split(",") | map(select(length > 0))) as $managed
      | .env = ($prev | del(.FENCIA_MANAGED_ENV) | with_entries(select(.key as $k | ($managed | index($k)) == null)))
      | if $mode == "install" then
          .env as $cur
          | ([ "OTEL_EXPORTER_OTLP_ENDPOINT", "OTEL_EXPORTER_OTLP_LOGS_ENDPOINT", "OTEL_EXPORTER_OTLP_METRICS_ENDPOINT", "OTEL_EXPORTER_OTLP_HEADERS" ] | any(. as $k | $cur | has($k))) as $foreign
          | ($envadd | to_entries | map(select(.key == "FENCIA_RUNTIME_TOKEN" or (($foreign | not) and ($cur[.key] == null))))) as $new
          | .env += ($new | from_entries) | .env.FENCIA_MANAGED_ENV = ($new | map(.key) | sort | join(","))
          | .hooks = (reduce ($add.hooks | to_entries[]) as $e (.hooks; .[$e.key] = ((.[$e.key] // []) + $e.value)))
        else . end
      | if (.env | length) == 0 then del(.env) else . end
      | if (.hooks | length) == 0 then del(.hooks) else . end' "$CLAUDE" > "$CLAUDE.fencia-tmp" || return 3
    chmod 600 "$CLAUDE.fencia-tmp" && mv "$CLAUDE.fencia-tmp" "$CLAUDE"
    return 0
  fi
  return 4
}

remove_codex_block() {
  [ -f "$CODEX" ] || return 0
  awk -v b="${MARK_BEGIN}" -v e="${MARK_END}" 'index($0, b) == 1 { s = 1; next } index($0, e) == 1 { s = 0; next } s == 0 { print }' "$CODEX" > "$CODEX.fencia-tmp"
  chmod 600 "$CODEX.fencia-tmp" && mv "$CODEX.fencia-tmp" "$CODEX"
}

backup() { [ -f "$1" ] && cp -p "$1" "$1.fencia-backup-$STAMP" && say "  backup: $1.fencia-backup-$STAMP"; return 0; }

verify() {
  [ -f "$FDIR/auth-header" ] || { say "Not installed (no $FDIR/auth-header)."; return 1; }
  H=$(cat "$FDIR/harnesses" 2>/dev/null || true)
  BODY='{"resourceLogs":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"fencia-installer"}}]},"scopeLogs":[{"logRecords":[{"body":{"stringValue":"fencia.install_check"},"attributes":[{"key":"event.name","value":{"stringValue":"fencia.install_check"}},{"key":"fencia.harnesses","value":{"stringValue":"'"$H"'"}}]}]}]}]}'
  if curl -sf --max-time 15 -o /dev/null -X POST -H "Content-Type: application/json" -H @"$FDIR/auth-header" --data "$BODY" "$ORIGIN${OTLP_BASE_PATH}/v1/logs"; then
    say "Verified: Fencia received the test event. Your page now shows 'installed'."
  else
    say "Could not reach Fencia with your token. Check your connection and run: sh fencia-install.sh --verify"; return 1
  fi
}

if [ "$MODE" = verify ]; then verify; exit $?; fi

if [ "$MODE" = uninstall ]; then
  say "Removing Fencia monitoring..."
  [ -f "$FDIR/auth-header" ] && curl -sf --max-time 10 -o /dev/null -X DELETE -H @"$FDIR/auth-header" "$ORIGIN${EXCHANGE_PATH}" && say "  token revoked"
  if [ -f "$CLAUDE" ]; then backup "$CLAUDE"; merge_claude uninstall '{}' || say "  Could not edit $CLAUDE automatically: remove the hooks that call $ORIGIN and the FENCIA_/OTEL_ keys listed in FENCIA_MANAGED_ENV."; fi
  if [ -f "$CODEX" ]; then backup "$CODEX"; remove_codex_block; fi
  rm -rf "$FDIR"
  say "Done. Restart Claude Code / Codex."
  exit 0
fi

case "$CODE" in [0-9A-Za-z][0-9A-Za-z][0-9A-Za-z][0-9A-Za-z]-[0-9A-Za-z][0-9A-Za-z][0-9A-Za-z][0-9A-Za-z]-[0-9A-Za-z][0-9A-Za-z][0-9A-Za-z][0-9A-Za-z]) ;; *) say "Run it with the code from your Fencia page: sh fencia-install.sh --code XXXX-XXXX-XXXX"; exit 2 ;; esac
case "$(uname -s)" in Darwin) OS=macos ;; Linux) OS=linux ;; *) OS=linux ;; esac
clean_version() { printf '%s' "$1" | awk '{print $1}' | grep -E '^[A-Za-z0-9_.+-]{1,40}$' || true; }
HC=0; HX=0; CV=""; XV=""
if command -v claude >/dev/null 2>&1 || [ -d "$HOME/.claude" ]; then HC=1; CV=$(clean_version "$(claude --version 2>/dev/null | head -n 1 || true)"); fi
if command -v codex >/dev/null 2>&1 || [ -d "$HOME/.codex" ]; then HX=1; XV=$(clean_version "$(codex --version 2>/dev/null | head -n 1 | sed 's/^codex-cli //' || true)"); fi
[ "$HC$HX" = "00" ] && { say "Neither Claude Code nor Codex was found for this user. Install one, then run this again."; exit 1; }
HL=""; [ "$HC" = 1 ] && HL="claude_code"; [ "$HX" = 1 ] && HL="\${HL:+$HL,}codex"
HJ=$(printf '%s' "$HL" | sed 's/[a-z_][a-z_]*/"&"/g')

say "1/4 Getting your personal token (one-time code)..."
RESP=$(curl -sf --max-time 20 -X POST -H "Content-Type: application/json" --data "{\\"code\\":\\"$CODE\\",\\"os\\":\\"$OS\\",\\"harnesses\\":[$HJ],\\"claudeVersion\\":\\"$CV\\",\\"codexVersion\\":\\"$XV\\"}" "$ORIGIN${EXCHANGE_PATH}") || { say "The code is not valid any more (it lasts 15 minutes and works once). Get a new one on your Fencia page."; exit 1; }
TOKEN=$(printf '%s' "$RESP" | sed -n 's/.*"token":"\\(fcr_[A-Za-z0-9_-]\\{43\\}\\)".*/\\1/p')
[ -n "$TOKEN" ] || { say "Unexpected answer from Fencia."; exit 1; }
mkdir -p "$FDIR" && chmod 700 "$FDIR"
printf 'Authorization: Bearer %s\\n' "$TOKEN" > "$FDIR/auth-header" && chmod 600 "$FDIR/auth-header"
printf '%s' "$HL" > "$FDIR/harnesses"

if [ "$HC" = 1 ]; then
  say "2/4 Claude Code: ~/.claude/settings.json"
  mkdir -p "$HOME/.claude"; backup "$CLAUDE"
  ENV_JSON=$(cat <<'FENCIA_EOF'
__CLAUDE_ENV__
FENCIA_EOF
)
  ENV_JSON=$(printf '%s' "$ENV_JSON" | sed "s|${TOKEN_PLACEHOLDER_LOCAL}|$TOKEN|g")
  set +e; OUT=$(merge_claude install "$ENV_JSON"); RC=$?; set -e
  case "$RC" in
    0) say "  hooks + telemetry added"; [ "$OUT" = FOREIGN_OTEL ] && say "  Note: you already export OpenTelemetry elsewhere; Fencia added only its hooks." ;;
    3) say "  $CLAUDE is not valid JSON: left untouched." ;;
    *) printf '{"env":%s,%s\\n' "$ENV_JSON" "$(printf '%s' "$HOOKS_JSON" | sed '1s/^{//')" > "$FDIR/claude-settings.fencia.json"; chmod 600 "$FDIR/claude-settings.fencia.json"
       say "  python3 / jq not found: merge $FDIR/claude-settings.fencia.json into $CLAUDE by hand (env and hooks keys)." ;;
  esac
else say "2/4 Claude Code not found: skipped"; fi

if [ "$HX" = 1 ]; then
  say "3/4 Codex: ~/.codex/config.toml"
  mkdir -p "$HOME/.codex"; [ -f "$CODEX" ] || : > "$CODEX"; backup "$CODEX"; remove_codex_block
  { printf '\\n%s (added by fencia-install.sh; remove with --uninstall)\\n' "${MARK_BEGIN}"
    if grep -Eq '^[[:space:]]*(\\[otel[].]|otel[[:space:]]*[.=])' "$CODEX"; then say "  you already have an [otel] section: Fencia added only its hooks." >&2
    else printf '%s\\n' "$CODEX_OTEL" | sed "s|${TOKEN_PLACEHOLDER_LOCAL}|$TOKEN|g"; fi
    printf '%s\\n%s\\n' "$CODEX_HOOKS" "${MARK_END}"; } > "$CODEX.fencia-add"
  cat "$CODEX.fencia-add" >> "$CODEX" && rm -f "$CODEX.fencia-add" && chmod 600 "$CODEX"
  if [ -n "$PY" ] && ! "$PY" -c 'import sys, tomllib; tomllib.load(open(sys.argv[1], "rb"))' "$CODEX" 2>/dev/null; then
    if "$PY" -c 'import tomllib' 2>/dev/null; then cp -p "$CODEX.fencia-backup-$STAMP" "$CODEX"; say "  config.toml would not be valid TOML: restored the backup, Codex left unchanged."; fi
  fi
  say "  Open Codex and approve (trust) the Fencia hooks when asked."
else say "3/4 Codex not found: skipped"; fi

say "4/4 Verifying..."
verify || true
say "Restart Claude Code / Codex. In Claude Code, /hooks lists the Fencia hooks."
say "Uninstall any time: sh fencia-install.sh --uninstall"
`;

const POWERSHELL = `# Fencia - monitoring for Claude Code and OpenAI Codex (Windows PowerShell 5.1+).
# Read this script before running it. It only touches:
#   %USERPROFILE%\\.claude\\settings.json  (backup first; adds Fencia hooks + OpenTelemetry env)
#   %USERPROFILE%\\.codex\\config.toml     (backup first; adds a block between "${MARK_BEGIN}" and "${MARK_END}")
#   %USERPROFILE%\\.fencia\\               (your personal token)
# Usage:  .\\fencia-install.ps1 -Code XXXX-XXXX-XXXX   |   -Verify   |   -Uninstall
# Prompts are never sent: OTEL_LOG_USER_PROMPTS / OTEL_LOG_TOOL_DETAILS are not set. This observes; it does not block.
param([string]$Code = "", [switch]$Verify, [switch]$Uninstall)
$ErrorActionPreference = "Stop"
# Windows PowerShell 5.1 on older .NET may not offer TLS 1.2 by default.
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch { }
$Origin = '__ORIGIN__'
$FDir = Join-Path $env:USERPROFILE ".fencia"
$Claude = Join-Path $env:USERPROFILE ".claude\\settings.json"
$Codex = Join-Path $env:USERPROFILE ".codex\\config.toml"
$Stamp = Get-Date -Format "yyyyMMddHHmmss"
$Utf8 = New-Object System.Text.UTF8Encoding($false)
$HooksJson = @'
__HOOKS_JSON__
'@
$CodexOtel = @'
__CODEX_OTEL__
'@
$CodexHooks = @'
__CODEX_HOOKS__
'@
$ClaudeEnv = @'
__CLAUDE_ENV__
'@
function Save-Text($Path, $Text) { [System.IO.File]::WriteAllText($Path, $Text, $Utf8) }
function Backup($Path) { if (Test-Path $Path) { Copy-Item $Path "$Path.fencia-backup-$Stamp"; Write-Host "  backup: $Path.fencia-backup-$Stamp" } }
function Is-Ours($Hook) { ($Hook | ConvertTo-Json -Depth 20 -Compress) -like "*/api/agent-runtime/*" }

function Merge-Claude([string]$Mode, $EnvAdd) {
  $data = [ordered]@{}
  if (Test-Path $Claude) {
    $raw = [System.IO.File]::ReadAllText($Claude)
    if ($raw.Trim()) { try { $data = $raw | ConvertFrom-Json } catch { return 3 } }
  }
  if ($data -isnot [System.Management.Automation.PSCustomObject] -and $data -isnot [System.Collections.IDictionary]) { return 3 }
  $obj = [ordered]@{}; foreach ($p in @($data.PSObject.Properties)) { if ($p.MemberType -eq "NoteProperty") { $obj[$p.Name] = $p.Value } }
  $hooks = [ordered]@{}
  if ($obj.Contains("hooks") -and $obj["hooks"]) { foreach ($p in $obj["hooks"].PSObject.Properties) {
    $kept = @(); foreach ($g in @($p.Value)) {
      if ($g.PSObject.Properties.Name -contains "hooks") { $inner = @(@($g.hooks) | Where-Object { -not (Is-Ours $_) }); if ($inner.Count -eq 0) { continue }; $g.hooks = $inner }
      $kept += $g }
    if ($kept.Count -gt 0) { $hooks[$p.Name] = $kept } } }
  $envMap = [ordered]@{}
  if ($obj.Contains("env") -and $obj["env"]) { foreach ($p in $obj["env"].PSObject.Properties) { $envMap[$p.Name] = $p.Value } }
  $managed = @(); if ($envMap.Contains("FENCIA_MANAGED_ENV")) { $managed = "$($envMap["FENCIA_MANAGED_ENV"])".Split(",") | Where-Object { $_ }; $envMap.Remove("FENCIA_MANAGED_ENV") }
  foreach ($k in $managed) { if ($envMap.Contains($k)) { $envMap.Remove($k) } }
  $foreign = $false
  if ($Mode -eq "install") {
    foreach ($k in "OTEL_EXPORTER_OTLP_ENDPOINT","OTEL_EXPORTER_OTLP_LOGS_ENDPOINT","OTEL_EXPORTER_OTLP_METRICS_ENDPOINT","OTEL_EXPORTER_OTLP_HEADERS") { if ($envMap.Contains($k)) { $foreign = $true } }
    $new = @(); foreach ($p in $EnvAdd.PSObject.Properties) { if ($p.Name -eq "FENCIA_RUNTIME_TOKEN" -or (-not $foreign -and -not $envMap.Contains($p.Name))) { $envMap[$p.Name] = $p.Value; $new += $p.Name } }
    $envMap["FENCIA_MANAGED_ENV"] = (($new | Sort-Object) -join ",")
    $add = ($HooksJson | ConvertFrom-Json).hooks
    foreach ($p in $add.PSObject.Properties) { $hooks[$p.Name] = @(@($hooks[$p.Name]) | Where-Object { $_ }) + @($p.Value) }
  }
  if ($hooks.Count -gt 0) { $obj["hooks"] = $hooks } elseif ($obj.Contains("hooks")) { $obj.Remove("hooks") }
  if ($envMap.Count -gt 0) { $obj["env"] = $envMap } elseif ($obj.Contains("env")) { $obj.Remove("env") }
  Save-Text "$Claude.fencia-tmp" ($obj | ConvertTo-Json -Depth 20)
  Move-Item -Force "$Claude.fencia-tmp" $Claude
  if ($foreign) { return 5 } else { return 0 }
}

function Remove-CodexBlock {
  if (-not (Test-Path $Codex)) { return }
  $out = @(); $skip = $false
  foreach ($line in [System.IO.File]::ReadAllLines($Codex)) {
    if ($line.StartsWith("${MARK_BEGIN}")) { $skip = $true; continue }
    if ($line.StartsWith("${MARK_END}")) { $skip = $false; continue }
    if (-not $skip) { $out += $line } }
  Save-Text $Codex (($out -join [Environment]::NewLine) + [Environment]::NewLine)
}

function Invoke-Verify {
  $hdr = Join-Path $FDir "auth-header"
  if (-not (Test-Path $hdr)) { Write-Host "Not installed."; return $false }
  $token = ([System.IO.File]::ReadAllText($hdr)).Trim() -replace "^Authorization: Bearer ", ""
  $h = ""; if (Test-Path (Join-Path $FDir "harnesses")) { $h = ([System.IO.File]::ReadAllText((Join-Path $FDir "harnesses"))).Trim() }
  $body = '{"resourceLogs":[{"resource":{"attributes":[{"key":"service.name","value":{"stringValue":"fencia-installer"}}]},"scopeLogs":[{"logRecords":[{"body":{"stringValue":"fencia.install_check"},"attributes":[{"key":"event.name","value":{"stringValue":"fencia.install_check"}},{"key":"fencia.harnesses","value":{"stringValue":"' + $h + '"}}]}]}]}]}'
  try { Invoke-RestMethod -Method Post -Uri "$Origin${OTLP_BASE_PATH}/v1/logs" -ContentType "application/json" -Headers @{ Authorization = "Bearer $token" } -Body $body -TimeoutSec 15 | Out-Null
        Write-Host "Verified: Fencia received the test event."; return $true }
  catch { Write-Host "Could not reach Fencia with your token. Run: .\\fencia-install.ps1 -Verify"; return $false }
}

if ($Verify) { if (Invoke-Verify) { exit 0 } else { exit 1 } }

if ($Uninstall) {
  Write-Host "Removing Fencia monitoring..."
  $hdr = Join-Path $FDir "auth-header"
  if (Test-Path $hdr) { $token = ([System.IO.File]::ReadAllText($hdr)).Trim() -replace "^Authorization: Bearer ", ""
    try { Invoke-RestMethod -Method Delete -Uri "$Origin${EXCHANGE_PATH}" -Headers @{ Authorization = "Bearer $token" } -TimeoutSec 10 | Out-Null; Write-Host "  token revoked" } catch { } }
  if (Test-Path $Claude) { Backup $Claude; $rc = Merge-Claude "uninstall" $null; if ($rc -eq 3) { Write-Host "  $Claude is not valid JSON: left untouched." } }
  if (Test-Path $Codex) { Backup $Codex; Remove-CodexBlock }
  if (Test-Path $FDir) { Remove-Item -Recurse -Force $FDir }
  Write-Host "Done. Restart Claude Code / Codex."; exit 0
}

if ($Code -notmatch '^[0-9A-Za-z]{4}-[0-9A-Za-z]{4}-[0-9A-Za-z]{4}$') { Write-Host "Run it with the code from your Fencia page: .\\fencia-install.ps1 -Code XXXX-XXXX-XXXX"; exit 2 }
function Clean-Version($v) { $first = "$v".Trim().Split(" ")[0]; if ($first -match '^[A-Za-z0-9_.+-]{1,40}$') { $first } else { "" } }
$hasClaude = [bool](Get-Command claude -ErrorAction SilentlyContinue) -or (Test-Path (Join-Path $env:USERPROFILE ".claude"))
$hasCodex = [bool](Get-Command codex -ErrorAction SilentlyContinue) -or (Test-Path (Join-Path $env:USERPROFILE ".codex"))
if (-not $hasClaude -and -not $hasCodex) { Write-Host "Neither Claude Code nor Codex was found for this user. Install one, then run this again."; exit 1 }
$cv = ""; $xv = ""; $list = @()
if ($hasClaude) { $list += "claude_code"; try { $cv = Clean-Version (& claude --version 2>$null | Select-Object -First 1) } catch { } }
if ($hasCodex) { $list += "codex"; try { $xv = Clean-Version ((& codex --version 2>$null | Select-Object -First 1) -replace "^codex-cli ", "") } catch { } }

Write-Host "1/4 Getting your personal token (one-time code)..."
$req = @{ code = $Code; os = "windows"; harnesses = $list; claudeVersion = $cv; codexVersion = $xv } | ConvertTo-Json -Compress
try { $resp = Invoke-RestMethod -Method Post -Uri "$Origin${EXCHANGE_PATH}" -ContentType "application/json" -Body $req -TimeoutSec 20 }
catch { Write-Host "The code is not valid any more (it lasts 15 minutes and works once). Get a new one on your Fencia page."; exit 1 }
$token = "$($resp.token)"
if ($token -notmatch '^fcr_[A-Za-z0-9_-]{43}$') { Write-Host "Unexpected answer from Fencia."; exit 1 }
New-Item -ItemType Directory -Force -Path $FDir | Out-Null
Save-Text (Join-Path $FDir "auth-header") "Authorization: Bearer $token"
Save-Text (Join-Path $FDir "harnesses") ($list -join ",")
# Only you (and SYSTEM / Administrators) can read the folder.
try { & icacls $FDir /inheritance:r /grant:r "$($env:USERNAME):(OI)(CI)F" | Out-Null } catch { }

if ($hasClaude) {
  Write-Host "2/4 Claude Code: .claude\\settings.json"
  New-Item -ItemType Directory -Force -Path (Split-Path $Claude) | Out-Null; Backup $Claude
  $rc = Merge-Claude "install" (($ClaudeEnv.Replace("${TOKEN_PLACEHOLDER_LOCAL}", $token)) | ConvertFrom-Json)
  if ($rc -eq 3) { Write-Host "  settings.json is not valid JSON: left untouched." }
  elseif ($rc -eq 5) { Write-Host "  You already export OpenTelemetry elsewhere: Fencia added only its hooks." }
  else { Write-Host "  hooks + telemetry added" }
} else { Write-Host "2/4 Claude Code not found: skipped" }

if ($hasCodex) {
  Write-Host "3/4 Codex: .codex\\config.toml"
  New-Item -ItemType Directory -Force -Path (Split-Path $Codex) | Out-Null
  if (-not (Test-Path $Codex)) { Save-Text $Codex "" }
  Backup $Codex; Remove-CodexBlock
  $text = [System.IO.File]::ReadAllText($Codex)
  $block = [Environment]::NewLine + "${MARK_BEGIN} (added by fencia-install.ps1; remove with -Uninstall)" + [Environment]::NewLine
  if ($text -match '(?m)^\\s*(\\[otel[\\].]|otel\\s*[.=])') { Write-Host "  You already have an [otel] section: Fencia added only its hooks." }
  else { $block += $CodexOtel.Replace("${TOKEN_PLACEHOLDER_LOCAL}", $token) + [Environment]::NewLine }
  $block += $CodexHooks + [Environment]::NewLine + "${MARK_END}" + [Environment]::NewLine
  Save-Text $Codex ($text + $block)
  Write-Host "  Open Codex and approve (trust) the Fencia hooks when asked."
} else { Write-Host "3/4 Codex not found: skipped" }

Write-Host "4/4 Verifying..."
Invoke-Verify | Out-Null
Write-Host "Restart Claude Code / Codex. In Claude Code, /hooks lists the Fencia hooks."
Write-Host "Uninstall any time: .\\fencia-install.ps1 -Uninstall"
`;

/** The script for one OS, origin filled in. Deterministic: the same origin always gives the same bytes (and checksum). */
export function installerScript(os: InstallerOs, origin: string): string {
    const o = checkOrigin(origin);
    const values = {
        __ORIGIN__: o,
        __HOOKS_JSON__: JSON.stringify(hooksConfig(ingestUrl(o)), null, 2),
        __CODEX_OTEL__: codexOtelBlock(o).trimEnd(),
        __CODEX_HOOKS__: codexHooksBlock(o).trimEnd(),
        __CLAUDE_ENV__: JSON.stringify({ [TOKEN_ENV_VAR]: TOKEN_PLACEHOLDER_LOCAL, ...claudeTelemetryEnv(o, TOKEN_PLACEHOLDER_LOCAL) }, null, 2),
    };
    const text = fill(os === "posix" ? POSIX : POWERSHELL, values);
    // Windows PowerShell 5.1 reads a BOM-less script as the ANSI code page: keep it ASCII and CRLF.
    return os === "windows" ? text.replace(/\r?\n/g, "\r\n") : text;
}

export const sha256Hex = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

export interface InstallCommands {
    posix: string;
    windows: string;
    sha256: Record<InstallerOs, string>;
    scriptUrl: Record<InstallerOs, string>;
}

/**
 * ONE line per OS: download → check the SHA-256 against the value Fencia
 * shows → run with the one-time code. The downloaded file stays on disk so
 * the person (or their IT) can read it first.
 */
export function installCommands(origin: string, code: string): InstallCommands {
    if (!/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(code)) throw new Error("invalid code");
    const o = checkOrigin(origin);
    const sum = { posix: sha256Hex(installerScript("posix", o)), windows: sha256Hex(installerScript("windows", o)) };
    const url = { posix: `${o}${INSTALL_PATH}/posix`, windows: `${o}${INSTALL_PATH}/windows` };
    return {
        sha256: sum,
        scriptUrl: url,
        posix: `curl -fsSLo ${FILE_NAME.posix} ${url.posix} && echo "${sum.posix}  ${FILE_NAME.posix}" | (sha256sum -c - 2>/dev/null || shasum -a 256 -c -) && sh ${FILE_NAME.posix} --code ${code}`,
        windows: `iwr ${url.windows} -OutFile ${FILE_NAME.windows}; if ((Get-FileHash ${FILE_NAME.windows} -Algorithm SHA256).Hash -ne '${sum.windows.toUpperCase()}') { throw 'checksum mismatch' }; powershell -ExecutionPolicy Bypass -File .\\${FILE_NAME.windows} -Code ${code}`,
    };
}
