/**
 * Fencia V3 Agent posture — facts from coding-agent configuration files.
 *
 * Repository content is untrusted input: a configuration file is parsed as
 * data, never executed, never followed, never sent to a model. What is kept
 * is the SHAPE of the agent's power, redacted:
 *   - permission mode and allow/deny/ask patterns (secret-looking parts cut);
 *   - MCP servers: name, transport, launcher, package, remote host — never
 *     arguments, URLs with paths/queries, or environment VALUES;
 *   - hooks: event and type (+ host for HTTP hooks) — never the command;
 *   - environment variable NAMES; a COUNT of literal secrets found;
 *   - instruction files (CLAUDE.md, AGENTS.md…): presence and size only.
 *
 * Pure and deterministic.
 */

import { stripHashComment, stripLineComments } from "@/lib/sources/safe-text";

export type AgentFileKind =
    | "claude_settings"
    | "mcp"
    | "codex_config"
    | "codex_hooks"
    | "cursor_hooks"
    | "cursor_environment"
    | "cursor_cli"
    | "aider"
    | "instructions";

export interface McpServerFact {
    name: string;
    transport: "stdio" | "http" | "sse" | "unknown";
    /** Launcher basename: npx, uvx, docker, node, python… */
    launcher?: string;
    /** Package launched (npm/PyPI/image name), version pin kept if present. */
    package?: string;
    pinned?: boolean;
    /** Remote server host only (no path, no query). */
    host?: string;
    envNames: string[];
}

export interface HookFact {
    event: string;
    type: "command" | "http" | "prompt" | "unknown";
    host?: string;
}

export interface AgentConfigFacts {
    kind: AgentFileKind;
    permissionMode?: string;
    allow?: string[];
    deny?: string[];
    ask?: string[];
    hooks?: HookFact[];
    envNames?: string[];
    model?: string;
    mcpServers?: McpServerFact[];
    enableAllProjectMcpServers?: boolean;
    approvalPolicy?: string;
    sandboxMode?: string;
    autoApprove?: boolean;
    /** Codex: [sandbox_workspace_write] network_access = true. */
    networkAccess?: boolean;
    /** Codex: [tools] web_search = true. */
    webSearch?: boolean;
    /** Codex: named profiles ([profiles.<name>]) and the permissions each sets. */
    profiles?: Array<{ name: string; approvalPolicy?: string; sandboxMode?: string }>;
    /** Cursor rule files (.cursor/rules/*.mdc): frontmatter shape only, never the rule text. */
    rule?: { alwaysApply: boolean; globs: number; hasDescription: boolean };
    /** How many values looked like a literal credential (the values are never kept). */
    literalSecrets?: number;
    sizeBucket?: "small" | "medium" | "large";
    parseError?: boolean;
}

export interface WorkflowAgentFacts {
    triggers: string[];
    /** Scopes granted write ("contents", "pull-requests", … or "write-all"). */
    writePermissions: string[];
}

const MAX_LIST = 50;
const MAX_PATTERN = 120;

const SECRET_PATTERNS: RegExp[] = [
    /sk-(?:ant-|proj-)?[A-Za-z0-9_-]{16,}/,
    /gh[pousr]_[A-Za-z0-9]{20,}/,
    /github_pat_[A-Za-z0-9_]{20,}/,
    /xox[abprs]-[A-Za-z0-9-]{10,}/,
    /AKIA[0-9A-Z]{16}/,
    /AIza[0-9A-Za-z_-]{30,}/,
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
    /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./,
];

/** Does a literal value look like a credential? (Entropy-ish heuristic + known formats.) */
export function looksLikeSecret(value: string): boolean {
    const v = value.trim();
    if (!v || /^\$\{?[A-Za-z_][A-Za-z0-9_]*\}?$/.test(v) || /^\$\{\{.*\}\}$/.test(v)) return false;
    if (SECRET_PATTERNS.some((re) => re.test(v))) return true;
    // Long random-looking token: letters and digits mixed, no spaces.
    return v.length >= 32 && /^[A-Za-z0-9+/=_-]+$/.test(v) && /[A-Za-z]/.test(v) && /\d/.test(v) && !/^[a-z-]+$/.test(v);
}

/** Cut secret-looking parts out of a pattern and bound its length. */
export function redactPattern(raw: string): string {
    // Bound the work first: the patterns below are linear, but input is untrusted.
    let out = raw.slice(0, 2000);
    for (const re of SECRET_PATTERNS) out = out.replace(new RegExp(re.source, "g"), "[redacted]");
    out = out.replace(/([?&](?:token|key|secret|password|sig|signature)=)[^&\s)]+/gi, "$1[redacted]");
    // URL userinfo: scheme://user:pw@host -> scheme://[redacted]@host (also user-only tokens).
    out = out.replace(/\b([a-z][a-z0-9+.-]{1,20}:\/\/)[^\s/@:]{1,200}(?::[^\s/@]{0,200})?@/gi, "$1[redacted]@");
    // "Authorization: Basic x", "Authorization: Bearer x", or a bare "Bearer x".
    out = out.replace(/\b(authorization\s*[:=]\s*)(?:(?:bearer|basic|token)\s+)?[^\s'")]+/gi, "$1[redacted]");
    out = out.replace(/\b(bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, "$1[redacted]");
    // pass / password / secret / token / key assigned a value (NAME=value, name: value is NOT touched).
    out = out.replace(/\b((?:[A-Za-z0-9_-]*(?:pass(?:word|wd)?|secret|token|key))\s*=\s*)(?!\[redacted\])(?:"[^"]*"|'[^']*'|[^\s&'")]+)/gi, "$1[redacted]");
    return out.length > MAX_PATTERN ? `${out.slice(0, MAX_PATTERN - 1)}…` : out;
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const capList = (list: string[]) => [...new Set(list.map(redactPattern))].slice(0, MAX_LIST);
const isEnvName = (k: string) => /^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(k);

function hostOf(url: unknown): string | undefined {
    if (typeof url !== "string") return undefined;
    try {
        const u = new URL(url);
        return /^https?:$/.test(u.protocol) ? u.hostname.slice(0, 200) : undefined;
    } catch {
        return undefined;
    }
}

function parseJson(text: string): Record<string, unknown> | null {
    try {
        // JSONC files (VS Code) may carry comments.
        return obj(JSON.parse(stripLineComments(text)));
    } catch {
        return null;
    }
}

/** Count literal secrets in an env map and keep only the names. */
function envNamesAndSecrets(env: unknown): { names: string[]; secrets: number } {
    const e = obj(env);
    if (!e) return { names: [], secrets: 0 };
    let secrets = 0;
    const names: string[] = [];
    for (const [k, v] of Object.entries(e)) {
        if (isEnvName(k)) names.push(k);
        if (typeof v === "string" && looksLikeSecret(v)) secrets++;
    }
    return { names: names.slice(0, MAX_LIST), secrets };
}

const LAUNCHERS = new Set(["npx", "uvx", "uv", "pipx", "docker", "node", "python", "python3", "bunx", "deno", "pnpm", "yarn"]);

function mcpServer(name: string, raw: Record<string, unknown>): { fact: McpServerFact; secrets: number } {
    const env = envNamesAndSecrets(raw.env);
    const headers = envNamesAndSecrets(raw.headers);
    const url = raw.url ?? raw.serverUrl;
    const typeRaw = typeof raw.type === "string" ? raw.type.toLowerCase() : typeof raw.transport === "string" ? raw.transport.toLowerCase() : "";
    const transport: McpServerFact["transport"] = typeRaw === "sse" ? "sse" : typeRaw === "http" || typeRaw === "streamable-http" || (url && typeRaw !== "stdio") ? "http" : raw.command ? "stdio" : "unknown";
    const fact: McpServerFact = { name: name.slice(0, 100), transport, envNames: [...env.names, ...headers.names].slice(0, MAX_LIST) };
    if (transport === "stdio" && typeof raw.command === "string") {
        const launcher = raw.command.split(/[\\/]/).pop()!.replace(/\.(exe|cmd)$/i, "").slice(0, 40);
        fact.launcher = launcher;
        if (LAUNCHERS.has(launcher)) {
            // The first non-flag argument is the package/image; anything else is not kept.
            const args = strings(raw.args);
            const pkg = args.find((a, i) => !a.startsWith("-") && !(launcher === "docker" && (a === "run" || args[i - 1] === "-e" || args[i - 1] === "--env")));
            if (pkg && /^[@\w./:-]{1,200}$/.test(pkg) && !looksLikeSecret(pkg)) {
                fact.package = pkg;
                fact.pinned = /@\d|==\d|:\d|@sha256:/.test(pkg.replace(/^@/, ""));
            }
        }
    }
    const host = hostOf(url);
    if (host) fact.host = host;
    let secrets = env.secrets + headers.secrets;
    if (typeof url === "string" && /[?&](token|key|secret|api_key)=/i.test(url)) secrets++;
    return { fact, secrets };
}

function mcpServersFrom(map: unknown): { servers: McpServerFact[]; secrets: number } {
    const m = obj(map);
    if (!m) return { servers: [], secrets: 0 };
    let secrets = 0;
    const servers: McpServerFact[] = [];
    for (const [name, raw] of Object.entries(m).slice(0, MAX_LIST)) {
        const r = obj(raw);
        if (!r) continue;
        const s = mcpServer(name, r);
        servers.push(s.fact);
        secrets += s.secrets;
    }
    return { servers, secrets };
}

function hooksFrom(hooks: unknown): HookFact[] {
    const h = obj(hooks);
    if (!h) return [];
    const out: HookFact[] = [];
    for (const [event, entries] of Object.entries(h)) {
        if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(event)) continue;
        const list = Array.isArray(entries) ? entries : [entries];
        for (const entry of list) {
            // Claude Code: [{ matcher, hooks: [{ type, command|url }] }]; Cursor/Codex: [{ command }] or { command }.
            const inner = Array.isArray(obj(entry)?.hooks) ? (obj(entry)!.hooks as unknown[]) : [entry];
            for (const hook of inner) {
                const o = obj(hook);
                if (!o) continue;
                const type: HookFact["type"] = o.type === "http" || typeof o.url === "string" ? "http" : o.type === "prompt" ? "prompt" : o.command || o.type === "command" ? "command" : "unknown";
                const fact: HookFact = { event, type };
                const host = type === "http" ? hostOf(o.url) : undefined;
                if (host) fact.host = host;
                if (!out.some((x) => x.event === fact.event && x.type === fact.type && x.host === fact.host)) out.push(fact);
            }
        }
    }
    return out.slice(0, MAX_LIST);
}

function claudeSettings(text: string): AgentConfigFacts {
    const json = parseJson(text);
    if (!json) return { kind: "claude_settings", parseError: true };
    const perms = obj(json.permissions) ?? {};
    const env = envNamesAndSecrets(json.env);
    const facts: AgentConfigFacts = { kind: "claude_settings" };
    const mode = perms.defaultMode ?? json.defaultMode;
    if (typeof mode === "string") facts.permissionMode = mode.slice(0, 40);
    if (strings(perms.allow).length) facts.allow = capList(strings(perms.allow));
    if (strings(perms.deny).length) facts.deny = capList(strings(perms.deny));
    if (strings(perms.ask).length) facts.ask = capList(strings(perms.ask));
    const hooks = hooksFrom(json.hooks);
    if (hooks.length) facts.hooks = hooks;
    if (env.names.length) facts.envNames = env.names;
    if (typeof json.model === "string") facts.model = json.model.slice(0, 80);
    if (json.enableAllProjectMcpServers === true) facts.enableAllProjectMcpServers = true;
    const mcp = mcpServersFrom(json.mcpServers);
    if (mcp.servers.length) facts.mcpServers = mcp.servers;
    const secrets = env.secrets + mcp.secrets + (typeof json.apiKeyHelper === "string" && looksLikeSecret(json.apiKeyHelper) ? 1 : 0);
    if (secrets) facts.literalSecrets = secrets;
    return facts;
}

function mcpFile(text: string): AgentConfigFacts {
    const json = parseJson(text);
    if (!json) return { kind: "mcp", parseError: true };
    // .mcp.json / .cursor/mcp.json: { mcpServers: {} }; .vscode/mcp.json: { servers: {} }.
    const mcp = mcpServersFrom(json.mcpServers ?? json.servers);
    const facts: AgentConfigFacts = { kind: "mcp", mcpServers: mcp.servers };
    // VS Code "inputs" are prompts for values at run time: names only, no secret.
    if (mcp.secrets) facts.literalSecrets = mcp.secrets;
    return facts;
}

/** A minimal TOML reader for Codex's config: top-level keys and [mcp_servers.<name>] tables. */
function codexConfig(text: string): AgentConfigFacts {
    const facts: AgentConfigFacts = { kind: "codex_config" };
    const servers = new Map<string, Record<string, unknown>>();
    const profiles = new Map<string, { name: string; approvalPolicy?: string; sandboxMode?: string }>();
    let selectedProfile: string | null = null;
    let table = "";
    let secrets = 0;
    for (const raw of text.split(/\r?\n/).slice(0, 5000)) {
        const line = stripHashComment(raw).trim();
        if (!line || line.startsWith("#")) continue;
        const header = /^\[\s*([^\]]+?)\s*\]$/.exec(line);
        if (header) { table = header[1].replace(/"/g, ""); continue; }
        const kv = /^([A-Za-z0-9_.-]+)\s*=\s*(.+)$/.exec(line);
        if (!kv) continue;
        const [, key, valueRaw] = kv;
        const str = /^"(.*)"$/.exec(valueRaw)?.[1] ?? /^'(.*)'$/.exec(valueRaw)?.[1];
        if (!table) {
            if (key === "model" && str) facts.model = str.slice(0, 80);
            if (key === "approval_policy" && str) facts.approvalPolicy = str.slice(0, 40);
            if (key === "sandbox_mode" && str) facts.sandboxMode = str.slice(0, 40);
            if (key === "profile" && str) selectedProfile = str.slice(0, 60);
            continue;
        }
        if (table === "sandbox_workspace_write" && key === "network_access" && /^true$/i.test(valueRaw.trim())) { facts.networkAccess = true; continue; }
        if (table === "tools" && key === "web_search" && /^true$/i.test(valueRaw.trim())) { facts.webSearch = true; continue; }
        const prof = /^profiles\.([A-Za-z0-9_-]{1,60})$/.exec(table);
        if (prof) {
            const p = profiles.get(prof[1]) ?? { name: prof[1] };
            if (key === "approval_policy" && str) p.approvalPolicy = str.slice(0, 40);
            if (key === "sandbox_mode" && str) p.sandboxMode = str.slice(0, 40);
            if (profiles.size < MAX_LIST || profiles.has(prof[1])) profiles.set(prof[1], p);
            continue;
        }
        const m = /^mcp_servers\.([^.]+)(?:\.(env))?$/.exec(table);
        if (!m) continue;
        const s = servers.get(m[1]) ?? {};
        if (m[2] === "env") {
            const env = (s.env as Record<string, unknown>) ?? {};
            env[key] = str ?? "";
            s.env = env;
        } else if (key === "command" && str) s.command = str;
        else if (key === "args") s.args = [...valueRaw.matchAll(/"([^"]*)"/g)].map((x) => x[1]);
        else if (key === "url" && str) s.url = str;
        else if (key === "env") {
            const env: Record<string, string> = {};
            for (const pair of valueRaw.matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*=\s*"([^"]*)"/g)) env[pair[1]] = pair[2];
            s.env = env;
        }
        servers.set(m[1], s);
    }
    const mcp = mcpServersFrom(Object.fromEntries(servers));
    if (mcp.servers.length) facts.mcpServers = mcp.servers;
    if (profiles.size) facts.profiles = [...profiles.values()].sort((a, b) => a.name.localeCompare(b.name));
    // Codex applies the selected profile's settings where the top level does not set them.
    const chosen = selectedProfile ? profiles.get(selectedProfile) : undefined;
    if (chosen?.approvalPolicy && !facts.approvalPolicy) facts.approvalPolicy = chosen.approvalPolicy;
    if (chosen?.sandboxMode && !facts.sandboxMode) facts.sandboxMode = chosen.sandboxMode;
    secrets += mcp.secrets;
    if (secrets) facts.literalSecrets = secrets;
    return facts;
}

function aiderConfig(text: string): AgentConfigFacts {
    const facts: AgentConfigFacts = { kind: "aider" };
    let secrets = 0;
    for (const raw of text.split(/\r?\n/).slice(0, 2000)) {
        const m = /^\s*([a-z0-9-]+)\s*:\s*(.*?)\s*$/.exec(stripHashComment(raw));
        if (!m) continue;
        const [, key, value] = m;
        if (key === "model") facts.model = value.replace(/^["']|["']$/g, "").slice(0, 80);
        if ((key === "yes-always" || key === "yes") && /^(true|yes)$/i.test(value)) facts.autoApprove = true;
        if (/(api-key|openai-api-key|anthropic-api-key)$/.test(key) && looksLikeSecret(value.replace(/^["']|["']$/g, ""))) secrets++;
    }
    if (secrets) facts.literalSecrets = secrets;
    return facts;
}

function hooksFile(kind: "codex_hooks" | "cursor_hooks", text: string): AgentConfigFacts {
    const json = parseJson(text);
    if (!json) return { kind, parseError: true };
    const hooks = hooksFrom(obj(json.hooks) ?? json);
    return { kind, ...(hooks.length ? { hooks } : {}) };
}

function cursorEnvironment(text: string): AgentConfigFacts {
    const json = parseJson(text);
    if (!json) return { kind: "cursor_environment", parseError: true };
    const env = envNamesAndSecrets(json.env);
    return { kind: "cursor_environment", ...(env.names.length ? { envNames: env.names } : {}), ...(env.secrets ? { literalSecrets: env.secrets } : {}) };
}

/** Cursor CLI permissions (.cursor/cli.json): { permissions: { allow: ["Shell(ls)", "Read(src/**)"], deny: [...] } }. */
function cursorCli(text: string): AgentConfigFacts {
    const json = parseJson(text);
    if (!json) return { kind: "cursor_cli", parseError: true };
    const perms = obj(json.permissions) ?? {};
    const facts: AgentConfigFacts = { kind: "cursor_cli" };
    if (strings(perms.allow).length) facts.allow = capList(strings(perms.allow));
    if (strings(perms.deny).length) facts.deny = capList(strings(perms.deny));
    return facts;
}

/** Frontmatter of a Cursor rule (.mdc): only whether it always applies, how many globs, and whether it has a description. */
export function cursorRuleMeta(text: string): AgentConfigFacts["rule"] | undefined {
    const m = /^---\r?\n([\s\S]{0,4000}?)\r?\n---/.exec(text.slice(0, 4100));
    if (!m) return undefined;
    let alwaysApply = false;
    let globs = 0;
    let hasDescription = false;
    for (const line of m[1].split(/\r?\n/).slice(0, 50)) {
        const kv = /^\s*([A-Za-z]+)\s*:\s*(.*?)\s*$/.exec(line);
        if (!kv) continue;
        const [, key, value] = kv;
        if (key === "alwaysApply") alwaysApply = /^true$/i.test(value);
        if (key === "description") hasDescription = value.replace(/^["']|["']$/g, "").length > 0;
        if (key === "globs") globs = value ? value.replace(/^\[|\]$/g, "").split(",").map((g) => g.trim()).filter(Boolean).length : 0;
    }
    return { alwaysApply, globs: Math.min(globs, 100), hasDescription };
}

function sizeBucket(text: string): AgentConfigFacts["sizeBucket"] {
    return text.length < 2_000 ? "small" : text.length < 20_000 ? "medium" : "large";
}

/** Facts for one agent file, by its location (lib/sources/relevance.ts decided it is one). */
export function parseAgentFile(path: string, text: string): AgentConfigFacts {
    const parts = path.replace(/\\/g, "/").split("/");
    const lower = (parts[parts.length - 1] ?? "").toLowerCase();
    const dir = parts.slice(0, -1).join("/").toLowerCase();
    if (lower === ".mcp.json" || lower === "mcp.json") return mcpFile(text);
    if (dir.endsWith(".claude") && lower.startsWith("settings")) return claudeSettings(text);
    if (dir.endsWith(".codex") && lower === "config.toml") return codexConfig(text);
    if (dir.endsWith(".codex") && lower === "hooks.json") return hooksFile("codex_hooks", text);
    if (dir.endsWith(".cursor") && lower === "hooks.json") return hooksFile("cursor_hooks", text);
    if (dir.endsWith(".cursor") && lower === "environment.json") return cursorEnvironment(text);
    if (dir.endsWith(".cursor") && lower === "cli.json") return cursorCli(text);
    if ((dir.endsWith(".cursor/rules") || dir.includes(".cursor/rules/")) && lower.endsWith(".mdc")) {
        const rule = cursorRuleMeta(text);
        return { kind: "instructions", sizeBucket: sizeBucket(text), ...(rule ? { rule } : {}) };
    }
    if (lower.startsWith(".aider.conf.")) return aiderConfig(text);
    return { kind: "instructions", sizeBucket: sizeBucket(text) };
}

const UNTRUSTED_TRIGGERS = new Set(["pull_request_target", "issue_comment", "issues", "pull_request_review_comment", "discussion", "discussion_comment", "workflow_run"]);
export const isUntrustedTrigger = (t: string) => UNTRUSTED_TRIGGERS.has(t);

/** Triggers and write permissions of a workflow (line-based; enough for the posture rule). */
export function workflowAgentFacts(text: string): WorkflowAgentFacts {
    const lines = text.split(/\r?\n/).slice(0, 5000);
    const triggers = new Set<string>();
    const writes = new Set<string>();
    let inOn = false;
    let onIndent = -1;
    let inPerms = false;
    let permsIndent = 0;
    for (const raw of lines) {
        const line = stripHashComment(raw);
        if (!line.trim()) continue;
        const indent = line.length - line.trimStart().length;
        const onInline = /^(?:on|"on"|'on'):\s*(.+)$/.exec(line);
        if (onInline && indent === 0) {
            for (const t of onInline[1].replace(/[[\]]/g, "").split(",")) if (/^[a-z_]+$/.test(t.trim())) triggers.add(t.trim());
            inOn = false;
            continue;
        }
        if (/^(?:on|"on"|'on'):\s*$/.test(line) && indent === 0) { inOn = true; onIndent = -1; continue; }
        if (inOn) {
            if (indent === 0) inOn = false;
            else {
                // Only the first level under "on:" names events (deeper keys are their filters).
                if (onIndent < 0) onIndent = indent;
                const key = /^\s+([a-z_]+):/.exec(line) ?? /^\s+-\s*([a-z_]+)\s*$/.exec(line);
                if (key && indent === onIndent) triggers.add(key[1]);
                continue;
            }
        }
        const permInline = /^\s*permissions:\s*(write-all|read-all|\{.*\})\s*$/.exec(line);
        if (permInline) {
            if (permInline[1] === "write-all") writes.add("write-all");
            for (const m of permInline[1].matchAll(/([a-z-]+)\s*:\s*write/g)) writes.add(m[1]);
            continue;
        }
        if (/^\s*permissions:\s*$/.test(line)) { inPerms = true; permsIndent = indent; continue; }
        if (inPerms) {
            if (indent <= permsIndent) inPerms = false;
            else {
                const p = /^\s*([a-z-]+):\s*write\s*$/.exec(line);
                if (p) writes.add(p[1]);
                continue;
            }
        }
    }
    return { triggers: [...triggers].slice(0, 30), writePermissions: [...writes].slice(0, 30) };
}

/**
 * What Fencia can do with each coding agent while it RUNS (V4 M5). Claude Code
 * and Codex have hooks Fencia ships and documents (lib/agents/runtime; Codex's
 * hook contract verified against openai/codex codex-rs/hooks). For Cursor
 * Fencia reads configuration only: its hook format is not verified, so no
 * runtime control is offered or claimed.
 */
export type RuntimeControl = "hooks" | "configuration_only";
export const AGENT_RUNTIME_CONTROL: Readonly<Record<string, RuntimeControl>> = {
    "anthropic.claude_code": "hooks",
    "openai.codex": "hooks",
    "cursor.agent": "configuration_only",
};
export const runtimeControlFor = (product: string): RuntimeControl => AGENT_RUNTIME_CONTROL[product] ?? "configuration_only";
