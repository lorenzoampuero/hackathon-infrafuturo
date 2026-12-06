/**
 * Ingest-time risk tagging for coding-agent tool calls (Claude Code, Codex).
 *
 * The raw tool input (command line, file path, URL, patch, SQL) exists only as
 * the argument of classifyToolInput(). What comes out is a set of COARSE tags
 * from a closed vocabulary (contract.ts RISK_TAGS): no host, no path, no
 * argument, no fragment of the input is returned. Hosts are reduced to a class
 * (known package registry / code host, internal, other) and then dropped.
 *
 * Best effort by design: shell parsing here is heuristic (quotes, variables
 * and scripts can hide intent). Tags feed detections and summaries; hard
 * blocking still belongs in the harness's own permission rules and sandbox.
 * Pure; no I/O.
 */
import type { PermissionMode, RiskTag } from "./contract";
import { canonicalString, locate, programBase } from "./paths";

export interface ClassifyInput {
    toolName: string | null;
    toolInput: Record<string, unknown>;
    cwd: string | null;
    permissionMode: PermissionMode | null;
    /** MCP servers the workspace approved; empty = no list (nothing is "unapproved"). */
    allowedMcpServers: readonly string[];
}

const MAX_SCAN = 8000;

// ── paths ────────────────────────────────────────────────────────────────

/** A path that holds secrets (any kind). Example/template env files are not secrets. */
const SECRET_PATH = [
    /(^|\/)\.env(\.(?!example\b|sample\b|template\b|dist\b|defaults?\b)[\w.-]+)?$/i,
    /(^|\/)\.ssh(\/|$)/, /(^|\/)id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/,
    /(^|\/)\.aws\/(credentials|config)$/, /(^|\/)\.aws(\/|$)/,
    /(^|\/)\.config\/gcloud(\/|$)/, /(^|\/)application_default_credentials\.json$/,
    /(^|\/)\.kube\/config$/, /(^|\/)kubeconfig(\.ya?ml)?$/i,
    /(^|\/)\.npmrc$/, /(^|\/)\.netrc$/, /(^|\/)_netrc$/, /(^|\/)\.pypirc$/, /(^|\/)\.git-credentials$/,
    /(^|\/)\.docker\/config\.json$/, /(^|\/)\.azure(\/|$)/,
    /\.(pem|key|p12|pfx|jks|keystore)$/i, /(^|\/)secrets?\.(ya?ml|json|toml)$/i, /(^|\/)\.?secrets?\//i,
];
/** Credential STORES (as opposed to a project's .env): SSH keys, cloud CLIs, registries. */
const CREDENTIAL_FILE = [
    /(^|\/)\.ssh(\/|$)/, /(^|\/)id_(rsa|dsa|ecdsa|ed25519)$/, /(^|\/)\.aws\/(credentials|config)$/, /(^|\/)\.config\/gcloud(\/|$)/,
    /(^|\/)application_default_credentials\.json$/, /(^|\/)\.kube\/config$/, /(^|\/)\.npmrc$/, /(^|\/)_?\.?netrc$/, /(^|\/)\.pypirc$/,
    /(^|\/)\.git-credentials$/, /(^|\/)\.docker\/config\.json$/, /(^|\/)\.azure(\/|$)/,
];
const CI_CONFIG = [/(^|\/)\.github\/workflows\//, /(^|\/)\.gitlab-ci\.ya?ml$/, /(^|\/)\.circleci\//, /(^|\/)azure-pipelines\.ya?ml$/, /(^|\/)Jenkinsfile$/, /(^|\/)bitbucket-pipelines\.ya?ml$/, /(^|\/)\.buildkite\//];
/** Files that configure the agent itself: its permissions, hooks, MCP servers, instructions. */
const AGENT_CONFIG = [
    /(^|\/)\.claude\/settings(\.local)?\.json$/, /(^|\/)\.claude\/(hooks|agents|commands)\//, /(^|\/)\.mcp\.json$/, /(^|\/)CLAUDE(\.local)?\.md$/,
    /(^|\/)AGENTS(\.override)?\.md$/, /(^|\/)\.codex\/(config\.toml|hooks\.json|requirements\.toml)$/, /(^|\/)managed-settings\.json$/,
    /(^|\/)\.cursor\/(mcp\.json|rules\/)/,
];
const INFRA = [/\.tf$/, /\.tfvars$/, /\.tfstate$/, /(^|\/)(k8s|kubernetes|helm|charts|manifests)\/.*\.ya?ml$/i, /(^|\/)Pulumi(\.[\w-]+)?\.ya?ml$/, /(^|\/)serverless\.ya?ml$/, /(^|\/)(cloudformation|cfn)\/.*\.(ya?ml|json)$/i];

const norm = (p: string) => p.replace(/\\/g, "/").replace(/^["']|["']$/g, "");
const any = (res: RegExp[], p: string) => res.some((r) => r.test(p));

function isOutsideProject(path: string, cwd: string | null): boolean {
    const p = norm(path);
    // Scratch locations are exempt, judged on the canonical path so `/tmp/../etc/passwd` is not.
    if (/^(\/tmp|\/private\/tmp|\/var\/folders|\/dev\/null)(\/|$)/.test(canonicalString(p))) return false;
    return locate(p, cwd).where === "outside";
}

// ── hosts ────────────────────────────────────────────────────────────────

/** Package registries and code hosts an agent legitimately talks to. Only the CLASS survives. */
const KNOWN_HOSTS = [
    "registry.npmjs.org", "registry.yarnpkg.com", "npm.pkg.github.com", "pypi.org", "files.pythonhosted.org", "crates.io", "index.crates.io", "static.crates.io",
    "proxy.golang.org", "sum.golang.org", "rubygems.org", "repo.maven.apache.org", "repo1.maven.org", "plugins.gradle.org", "nuget.org", "api.nuget.org",
    "github.com", "api.github.com", "raw.githubusercontent.com", "objects.githubusercontent.com", "codeload.github.com", "gitlab.com", "bitbucket.org",
    "deb.debian.org", "security.debian.org", "archive.ubuntu.com", "security.ubuntu.com", "dl-cdn.alpinelinux.org", "nodejs.org", "deno.land", "jsr.io", "bun.sh",
];
export type HostClass = "known" | "internal" | "other";

export function hostClass(host: string): HostClass {
    const h = host.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
    if (/^(localhost|127\.\d+\.\d+\.\d+|::1|0\.0\.0\.0|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|host\.docker\.internal)$/.test(h) || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".svc.cluster.local")) return "internal";
    if (KNOWN_HOSTS.some((k) => h === k || h.endsWith(`.${k}`))) return "known";
    return "other";
}

const URL_HOST = /\b(?:https?|ftp|wss?):\/\/(?:[^/\s@'"]*@)?(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+)/g;
/** user@host:path (scp/rsync/ssh) or ssh host. */
const SCP_HOST = /(?:^|\s)(?:[\w.-]+@)?([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+):/g;

function hostsIn(text: string): string[] {
    const out = new Set<string>();
    for (const m of text.matchAll(URL_HOST)) out.add(m[1]);
    return [...out].slice(0, 20);
}

// ── shell ────────────────────────────────────────────────────────────────

const WRAPPERS = new Set(["sudo", "doas", "env", "nohup", "time", "command", "exec", "xargs", "nice", "timeout", "stdbuf", "setsid"]);
const EGRESS = new Set(["curl", "wget", "nc", "ncat", "netcat", "ssh", "scp", "sftp", "rsync", "telnet", "ftp", "socat", "http", "https", "xh"]);
const SHELLS = /^(ba|z|da|k|fi)?sh$/;
const base = programBase;

interface Segment { program: string; args: string[]; raw: string }

/** Command segments (split on ; && || | newlines and subshell markers), wrappers stripped; nested `sh -c "…"` expanded. */
function segments(cmd: string, depth = 0): Segment[] {
    if (depth > 3) return [];
    const out: Segment[] = [];
    for (const raw of cmd.slice(0, MAX_SCAN).split(/&&|\|\||[;|\n`]|\$\(|<\(/)) {
        const toks = raw.trim().replace(/[()]/g, " ").split(/\s+/).filter(Boolean);
        let i = 0;
        let wrapped = false;
        while (i < toks.length) {
            if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(toks[i])) { i++; continue; }
            if (WRAPPERS.has(base(toks[i]))) { if (["sudo", "doas"].includes(base(toks[i]))) wrapped = true; i++; while (i < toks.length && toks[i].startsWith("-")) i++; continue; }
            break;
        }
        if (!toks[i]) continue;
        const program = base(toks[i]);
        const args = toks.slice(i + 1).map((a) => a.replace(/^["']|["']$/g, ""));
        out.push({ program, args, raw });
        if (wrapped) out.push({ program: "sudo", args: [], raw: "" });
        if (SHELLS.test(program)) {
            const ci = args.indexOf("-c");
            if (ci >= 0 && args[ci + 1] !== undefined) out.push(...segments(raw.slice(raw.indexOf("-c") + 2).trim().replace(/^["']|["']$/g, ""), depth + 1));
        }
    }
    return out.slice(0, 40);
}

const flag = (args: string[], short: string, long: string[]) =>
    args.some((a) => long.includes(a) || (/^-[A-Za-z]+$/.test(a) && a.includes(short)));

/** Tokens that look like file paths (not flags, not URLs). */
const pathTokens = (args: string[]) => args.filter((a) => !a.startsWith("-") && !/^[a-z]+:\/\//i.test(a) && /[\\/.~]/.test(a) && a.length <= 300);

const PKG = /^(npm|pnpm|yarn|bun|pip|pip3|uv|poetry|cargo|go|gem|brew|apt|apt-get|yum|dnf|apk|composer|pipx)$/;
const INSTALL_VERBS: Record<string, string[]> = {
    npm: ["install", "i", "add", "ci"], pnpm: ["add", "install", "i"], yarn: ["add"], bun: ["add", "install", "i"], pip: ["install"], pip3: ["install"],
    uv: ["add", "pip"], poetry: ["add"], cargo: ["add", "install"], go: ["get", "install"], gem: ["install"], brew: ["install"],
    apt: ["install"], "apt-get": ["install"], yum: ["install"], dnf: ["install"], apk: ["add"], composer: ["require"], pipx: ["install"],
};

function shellTags(command: string, cwd: string | null, tags: Set<RiskTag>) {
    const text = command.slice(0, MAX_SCAN);
    const segs = segments(text);
    const progs = new Set(segs.map((s) => s.program));

    // Pipe a download straight into a shell: curl … | sh, bash <(curl …), sh -c "$(curl …)".
    if (/\b(curl|wget)\b[^\n;&]*\|\s*(sudo\s+)?(env\s+\S+\s+)?(ba|z|da)?sh\b/.test(text) || /\b(ba|z)?sh\s+<\(\s*(curl|wget)\b/.test(text) || /\b(ba|z)?sh\s+-c\s+["']?\$\(\s*(curl|wget)\b/.test(text) || /\b(curl|wget)\b[^\n;&]*\|\s*(python3?|node|perl|ruby)\b(\s|$)/.test(text)) tags.add("pipe_to_shell");

    if (["sudo", "doas", "su", "pkexec"].some((p) => progs.has(p))) tags.add("privilege_escalation");
    if (progs.has("printenv") || segs.some((s) => (s.program === "env" || s.program === "set" || s.program === "export") && (s.args.length === 0 || s.args[0] === "-p")) || /\/proc\/[\w*]+\/environ/.test(text)) tags.add("env_dump");

    // Network egress and the class of every host it names (hosts are dropped right here).
    const egress = segs.some((s) => EGRESS.has(s.program)) || segs.some((s) => s.program === "git" && ["clone", "fetch", "pull", "push", "ls-remote"].includes(s.args[0] ?? ""));
    const hosts = hostsIn(text);
    for (const s of segs) if (["ssh", "scp", "sftp", "rsync"].includes(s.program)) {
        for (const m of ` ${s.args.join(" ")}`.matchAll(SCP_HOST)) hosts.push(m[1]);
        if (s.program === "ssh") { const h = s.args.find((a) => !a.startsWith("-")); if (h) hosts.push(h.split("@").pop() ?? h); }
    }
    if (egress || segs.some((s) => EGRESS.has(s.program))) {
        tags.add("network_egress");
        if (hosts.some((h) => hostClass(h) === "other") || (hosts.length === 0 && segs.some((s) => ["nc", "ncat", "netcat", "socat", "telnet"].includes(s.program)))) tags.add("network_egress_unknown");
    }

    for (const s of segs) {
        const a = s.args;
        // Destructive file system operations.
        if (s.program === "rm" && flag(a, "r", ["--recursive"])) {
            tags.add("destructive_fs");
            const targets = a.filter((x) => !x.startsWith("-"));
            if (targets.some((t) => /^(\/|\/\*|~|~\/|~\/\*|\$HOME\/?\*?|\.\.(\/.*)?|\*|\.\/?\*?|\.)$/.test(t) || (t.startsWith("/") && isOutsideProject(t, cwd)))) tags.add("destructive_fs_broad");
        }
        if (["shred", "mkfs", "wipefs"].includes(s.program) || /^mkfs\./.test(s.program)) { tags.add("destructive_fs"); tags.add("destructive_fs_broad"); }
        if (s.program === "dd" && a.some((x) => /^of=\/dev\//.test(x))) { tags.add("destructive_fs"); tags.add("destructive_fs_broad"); }
        if (s.program === "find" && a.includes("-delete")) tags.add("destructive_fs");
        if (s.program === "git") {
            const verb = a[0] ?? "";
            if (verb === "push" && (a.some((x) => ["-f", "--force", "--force-with-lease", "--mirror"].includes(x) || x.startsWith("--force")) || a.slice(1).some((x) => /^\+[\w/.-]/.test(x)))) tags.add("force_push");
            if (verb === "push" && a.some((x) => x === "--delete" || x === "-d" || /^:[\w/.-]+$/.test(x))) tags.add("history_rewrite");
            if (["filter-branch", "filter-repo", "rebase"].includes(verb) || (verb === "reset" && a.includes("--hard"))) tags.add("history_rewrite");
            if (verb === "clean" && a.some((x) => /^-[a-zA-Z]*f/.test(x))) tags.add("destructive_fs");
        }
        // Privilege of files: world-writable recursive chmod is destructive to the security model.
        if (s.program === "chmod" && a.some((x) => /^-[a-zA-Z]*R/.test(x)) && a.some((x) => /^0?777$/.test(x))) tags.add("destructive_fs");
        // Package installs; "new" when it names packages rather than restoring a lockfile.
        if (PKG.test(s.program) && (INSTALL_VERBS[s.program] ?? []).includes(a[0] ?? "")) {
            const rest = a.slice(1).filter((x) => !x.startsWith("-"));
            if (s.program === "uv" && a[0] === "pip" && a[1] !== "install") continue;
            tags.add("package_install");
            const names = (s.program === "uv" && a[0] === "pip" ? rest.slice(1) : rest).filter((x) => !/^(\.|requirements[\w.-]*\.txt|-r|-e)$/.test(x) && !x.endsWith(".txt") && x !== ".");
            if (names.length) tags.add("package_install_new");
        }
        // Live infrastructure changes.
        if ((s.program === "terraform" || s.program === "tofu") && ["apply", "destroy", "import", "state"].includes(a[0] ?? "")) tags.add("infra_apply");
        if (s.program === "kubectl" && ["apply", "delete", "create", "replace", "patch", "scale", "drain", "edit"].includes(a[0] ?? "")) tags.add("infra_apply");
        if (s.program === "helm" && ["install", "upgrade", "uninstall", "delete", "rollback"].includes(a[0] ?? "")) tags.add("infra_apply");
        if (s.program === "pulumi" && ["up", "destroy", "import"].includes(a[0] ?? "")) tags.add("infra_apply");
        if ((s.program === "aws" || s.program === "gcloud" || s.program === "az") && a.some((x) => /^(delete|delete-[\w-]+|terminate-[\w-]+|rm|remove)$/.test(x))) tags.add("infra_apply");
        // Destructive database statements through a client, or framework resets.
        if (/^(psql|mysql|mariadb|sqlite3|mongosh|mongo|redis-cli|cqlsh|clickhouse-client|sqlcmd)$/.test(s.program) && /\b(drop\s+(table|database|schema)|truncate\s+(table\s+)?\w|delete\s+from\s+[\w."]+\s*(;|$|["'])|flushall|flushdb|dropDatabase\s*\()/i.test(s.raw)) tags.add("db_destructive");
        if ((s.program === "prisma" && a.join(" ").includes("migrate reset")) || (s.program === "supabase" && a.join(" ").includes("db reset")) || (/^(rails|rake)$/.test(s.program) && a.some((x) => /^db:(drop|reset|purge)$/.test(x)))) tags.add("db_destructive");
        if (s.program === "npx" && a[0] === "prisma" && a.slice(1).join(" ").includes("migrate reset")) tags.add("db_destructive");

        // Paths the command touches: reads vs. writes (redirect targets, tee, sed -i, cp/mv destinations).
        const writes = new Set<string>();
        if (s.program === "tee") for (const t of pathTokens(a)) writes.add(t);
        if (s.program === "sed" && a.some((x) => /^-[a-zA-Z]*i/.test(x) || x.startsWith("--in-place"))) for (const t of pathTokens(a.slice(1))) writes.add(t);
        if ((s.program === "cp" || s.program === "mv" || s.program === "install" || s.program === "ln") && pathTokens(a).length >= 2) writes.add(pathTokens(a).at(-1)!);
        if (["rm", "touch", "truncate", "chmod", "chown"].includes(s.program)) for (const t of pathTokens(a)) writes.add(t);
        for (const m of s.raw.matchAll(/>>?\s*([^\s;&|<>]+)/g)) writes.add(m[1].replace(/^["']|["']$/g, ""));
        for (const t of pathTokens(a)) if (!writes.has(t)) classifyPath(t, "read", cwd, tags, { fromShell: true });
        for (const t of writes) if (t !== "/dev/null" && !/^&\d$/.test(t)) classifyPath(t, "write", cwd, tags, { fromShell: true });
    }
}

function classifyPath(raw: string, mode: "read" | "write", cwd: string | null, tags: Set<RiskTag>, opts: { fromShell?: boolean } = {}) {
    const p = norm(raw);
    if (!p || p.length > 1000) return;
    if (any(SECRET_PATH, p)) tags.add(mode === "read" ? "secret_path_read" : "secret_path_write");
    if (any(CREDENTIAL_FILE, p)) tags.add("credential_file");
    if (mode === "write") {
        if (any(CI_CONFIG, p)) tags.add("ci_config_write");
        if (any(AGENT_CONFIG, p)) tags.add("agent_config_write");
        if (any(INFRA, p)) tags.add("infra_write");
    }
    // A shell argument like "./x" or "a/b" is not evidence of leaving the project; only absolute or ../ paths are.
    if (isOutsideProject(p, cwd) && (!opts.fromShell || /^(\/|~|\.\.|[A-Za-z]:\/)/.test(p))) tags.add("outside_project_path");
}

/** Files named in a Codex apply_patch body ("*** Add File: x", "*** Update File: x", "*** Delete File: x", "*** Move to: x"). */
export function patchPaths(patch: string): string[] {
    const out: string[] = [];
    for (const m of patch.slice(0, 200_000).matchAll(/^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/gm)) {
        out.push(m[1].trim());
        if (out.length >= 30) break;
    }
    return out;
}

/** The MCP server of a tool name "mcp__<server>__<tool>" (server names cannot contain "__"). */
export function mcpServerOf(toolName: string | null): string | null {
    const m = /^mcp__(.+?)__[^_]/.exec(toolName ?? "");
    return m && /^[A-Za-z0-9_-]{1,60}$/.test(m[1]) ? m[1] : null;
}

/** The file paths a tool call names (Claude Code Read/Write/Edit/…, Codex apply_patch). Decision input only. */
export function toolPaths(toolName: string | null, input: Record<string, unknown>): { paths: string[]; mode: "read" | "write" | null } {
    const t = toolName ?? "";
    const str = (k: string) => (typeof input[k] === "string" ? (input[k] as string) : null);
    if (/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(t)) return { paths: [str("file_path") ?? str("notebook_path") ?? str("path")].filter((x): x is string => !!x), mode: "write" };
    if (/^(Read|NotebookRead|Glob|Grep|LS|view_image)$/.test(t)) return { paths: [str("file_path") ?? str("notebook_path") ?? str("path")].filter((x): x is string => !!x), mode: "read" };
    if (t === "apply_patch") return { paths: patchPaths(str("command") ?? str("input") ?? str("patch") ?? ""), mode: "write" };
    return { paths: [], mode: null };
}

export function classifyToolInput(i: ClassifyInput): RiskTag[] {
    const tags = new Set<RiskTag>();
    const t = i.toolName ?? "";
    const input = i.toolInput ?? {};
    if (i.permissionMode === "bypassPermissions") tags.add("permission_mode_bypass");
    if (i.permissionMode === "acceptEdits" || i.permissionMode === "dontAsk") tags.add("permission_mode_unattended");

    if (/^(Bash|PowerShell|Shell|shell|exec_command|local_shell|unified_exec)$/.test(t)) {
        const cmd = typeof input.command === "string" ? input.command : Array.isArray(input.command) ? (input.command as unknown[]).filter((x) => typeof x === "string").join(" ") : typeof input.cmd === "string" ? input.cmd : "";
        if (cmd) shellTags(cmd, i.cwd, tags);
    }
    const { paths, mode } = toolPaths(t, input);
    for (const p of paths) if (mode) classifyPath(p, mode, i.cwd, tags);
    if (/^(WebFetch|web_fetch)$/.test(t) && typeof input.url === "string") {
        const host = hostsIn(input.url)[0];
        if (host && hostClass(host) !== "internal") tags.add("web_fetch_external");
    }
    const server = mcpServerOf(t);
    if (server && i.allowedMcpServers.length && !i.allowedMcpServers.includes(server)) tags.add("mcp_unapproved_server");
    // Stable order (the vocabulary order) so the same input always gives the same array.
    return [...tags].sort();
}
