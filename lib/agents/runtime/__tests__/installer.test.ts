import { describe, expect, it } from "vitest";
import { claudeManagedSettingsWithTelemetry, claudeTelemetryEnv, codexHooksBlock, codexOtelBlock, installCommands, installerScript, sha256Hex } from "../installer";

const ORIGIN = "https://app.fencia.test";
const TOKEN_LITERAL = /fcr_[A-Za-z0-9_-]{20,}/;

describe("installer scripts (content)", () => {
    for (const os of ["posix", "windows"] as const) {
        it(`${os}: backup, merge, uninstall, verify; no token, no pipe-to-shell, no prompt logging`, () => {
            const s = installerScript(os, ORIGIN);
            expect(s).toMatch(/fencia-backup-/);
            expect(s).toMatch(os === "posix" ? /merge_claude/ : /Merge-Claude/);
            expect(s).toMatch(os === "posix" ? /--uninstall/ : /-Uninstall/);
            expect(s).toMatch(os === "posix" ? /--verify/ : /-Verify/);
            expect(s).toContain("FENCIA_MANAGED_ENV");
            expect(s).toContain("# >>> fencia >>>");
            expect(s).toContain(os === "posix" ? `ORIGIN='${ORIGIN}'` : `$Origin = '${ORIGIN}'`);
            expect(s).toContain("/api/agent-runtime/enroll/exchange");
            expect(s).toContain("/api/agent-runtime/otlp/v1/logs");
            expect(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(s)).toBe(true);
            expect(s).not.toMatch(TOKEN_LITERAL);
            expect(s).not.toMatch(/\|\s*(ba)?sh\b/);
            expect(s).not.toMatch(/OTEL_LOG_USER_PROMPTS\s*[=:]\s*["']?1/);
            expect(s).not.toMatch(/"OTEL_LOG_TOOL_DETAILS"/);
            expect(s).toContain("log_user_prompt = false");
            // Deterministic: same origin → same bytes → same checksum.
            expect(sha256Hex(installerScript(os, ORIGIN))).toBe(sha256Hex(s));
        });
    }
    it("posix keeps the person's own settings (merge, never a blind overwrite) and checks TOML before keeping it", () => {
        const s = installerScript("posix", ORIGIN);
        expect(s).toContain("python3");
        expect(s).toContain("jq");
        expect(s).toContain("claude-settings.fencia.json"); // the no-merger fallback: a separate file + instructions
        expect(s).toContain("tomllib");
        expect(s).toContain("umask 077");
    });
    it("windows script is ASCII with CRLF (PowerShell 5.1 reads BOM-less files as ANSI)", () => {
        const s = installerScript("windows", ORIGIN);
        expect(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(s)).toBe(true);
        expect(s.includes("\r\n")).toBe(true);
        expect(/[^\r]\n/.test(s)).toBe(false);
    });
    it("rejects an origin that could inject into the script", () => {
        expect(() => installerScript("posix", "https://x.test'; rm -rf ~; '")).toThrow();
        expect(() => installerScript("posix", "javascript:alert(1)")).toThrow();
    });
});

describe("one-line commands", () => {
    it("download, check the SHA-256, then run with the one-time code", () => {
        const c = installCommands(ORIGIN, "ABCD-EFGH-JKMN");
        expect(c.posix).toMatch(/^curl -fsSLo fencia-install\.sh .+ && echo "[0-9a-f]{64}  fencia-install\.sh" \| \(sha256sum -c - 2>\/dev\/null \|\| shasum -a 256 -c -\) && sh fencia-install\.sh --code ABCD-EFGH-JKMN$/);
        expect(c.posix).toContain(c.sha256.posix);
        expect(c.sha256.posix).toBe(sha256Hex(installerScript("posix", ORIGIN)));
        expect(c.windows).toContain(c.sha256.windows.toUpperCase());
        expect(c.windows).toContain("Get-FileHash");
        expect(c.windows).toContain("-Code ABCD-EFGH-JKMN");
        expect(c.posix).not.toMatch(/\| *sh\b/);
        expect(() => installCommands(ORIGIN, "abcd; rm")).toThrow();
    });
});

describe("telemetry settings", () => {
    it("Claude env uses OTLP/HTTP JSON, full per-signal URLs, delta, and the bearer header", () => {
        const env = claudeTelemetryEnv(ORIGIN, "TOKEN");
        expect(env).toMatchObject({
            CLAUDE_CODE_ENABLE_TELEMETRY: "1", OTEL_METRICS_EXPORTER: "otlp", OTEL_LOGS_EXPORTER: "otlp", OTEL_EXPORTER_OTLP_PROTOCOL: "http/json",
            OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: `${ORIGIN}/api/agent-runtime/otlp/v1/logs`, OTEL_EXPORTER_OTLP_METRICS_ENDPOINT: `${ORIGIN}/api/agent-runtime/otlp/v1/metrics`,
            OTEL_EXPORTER_OTLP_HEADERS: "Authorization=Bearer TOKEN", OTEL_EXPORTER_OTLP_METRICS_TEMPORALITY_PREFERENCE: "delta",
        });
        expect(Object.keys(env).some((k) => /LOG_USER_PROMPTS|LOG_TOOL_DETAILS|RAW_API/.test(k))).toBe(false);
        const managed = claudeManagedSettingsWithTelemetry(ORIGIN, "TOKEN");
        expect(managed.env.FENCIA_RUNTIME_TOKEN).toBe("TOKEN");
        expect(Object.keys(managed.hooks)).toContain("PreToolUse");
    });
    it("Codex block: logs exporter only (Codex's own metrics untouched), hooks without a bare [hooks] header", () => {
        expect(codexOtelBlock(ORIGIN)).toContain('exporter = { otlp-http = { endpoint = "https://app.fencia.test/api/agent-runtime/otlp/v1/logs", protocol = "json"');
        expect(codexOtelBlock(ORIGIN)).not.toContain("metrics_exporter");
        const hooks = codexHooksBlock(ORIGIN);
        expect(hooks).not.toMatch(/^\[hooks\]$/m);
        expect(hooks).toContain("[[hooks.PreToolUse.hooks]]");
        expect(hooks).toContain('-H @"$HOME/.fencia/auth-header"');
        expect(hooks).not.toContain("'*'\n'"); // single-quoted TOML literals stay balanced
        for (const line of hooks.split("\n").filter((l) => l.startsWith("command"))) expect(line.split("'").length).toBe(3);
    });
});
