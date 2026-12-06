/**
 * The minimisation boundary for runtime agent events (stage 12, off by default).
 *
 * Input: what a harness hook receives (untrusted; for Claude Code, a JSON with
 * session id, event name, tool name and tool input). Output: MinimizedEvent.
 * Everything not needed for governance is dropped HERE, before anything could
 * be sent or stored. Pure; node:crypto for one-way hashes.
 */
import { createHash } from "node:crypto";
import type { Decision, Harness, MinimizedEvent, PermissionMode, RiskTag, ToolCategory } from "./contract";
import { PERMISSION_MODES } from "./contract";
import { toolPaths } from "./classify";
import { canonicalString, locate, programBase } from "./paths";

const hash = (v: string, salt: string) => createHash("sha256").update(`${salt}:${v}`).digest("hex").slice(0, 24);
/** The same salted one-way hash, for other inputs (OpenTelemetry session ids) so they correlate with hook events. */
export const oneWayHash = hash;

export function toolCategory(toolName: string | null | undefined): ToolCategory {
    const t = (toolName ?? "").trim();
    if (!t) return "other";
    if (/^mcp__/.test(t)) return "mcp";
    // Claude Code tool names, then the Codex ones (its hooks report the shell as "Bash" and patches as "apply_patch").
    if (/^(Bash|PowerShell|Shell|BashOutput|KillShell|exec_command|local_shell|unified_exec|write_stdin)$/i.test(t)) return "shell";
    if (/^(Read|Glob|Grep|LS|NotebookRead|view_image)$/i.test(t)) return "file_read";
    if (/^(Write|Edit|MultiEdit|NotebookEdit|apply_patch)$/i.test(t)) return "file_write";
    if (/^(WebFetch|WebSearch|web_search|web_fetch)$/i.test(t)) return "web";
    if (/^(Task|Agent|spawn_agent)$/i.test(t)) return "agent";
    return "other";
}

/**
 * "/home/a/proj/src/app/x.ts" (cwd "/home/a/proj") → "src/**"; secrets and system paths keep their class only.
 *
 * The decision is taken on the canonical path (`.`/`..` applied, `\` and `/` unified, drive letters and UNC
 * shares understood, Windows names compared without case), never on the spelling the agent used:
 * `/project/../other` and `C:\other\f.txt` (cwd `C:\project`) are "outside_project", and
 * `/project/src/../.env` is ".env*". Symlinks are not resolved (see paths.ts).
 */
export function pathPattern(path: string | null | undefined, cwd: string | null | undefined): string | null {
    if (!path || typeof path !== "string") return null;
    const canon = canonicalString(path);
    if (/(^|\/)\.env(\.|$)/i.test(canon)) return ".env*";
    if (/(^|\/)(id_rsa|id_ed25519|\.ssh)(\/|$)/i.test(canon)) return "~/.ssh/**";
    if (/(^|\/)\.aws(\/|$)/i.test(canon)) return "~/.aws/**";
    const where = locate(path, cwd);
    if (where.where === "outside") return /^\/(private\/)?etc(\/|$)/i.test(canon.replace(/^\/{2,}/, "/")) ? "/etc/**" : "outside_project";
    const [first, ...rest] = where.rel;
    if (first === undefined) return ".";
    // A trailing separator names a directory (Glob, LS): keep "dir/**" rather than "dir".
    return rest.length || /[\\/]\s*$/.test(path) ? `${first.replace(/[^\w.-]/g, "_").slice(0, 60)}/**` : first.replace(/[^\w.*-]/g, "_").slice(0, 60);
}

/** The program of a shell command, never its arguments. */
export function programOf(command: unknown): string | null {
    if (typeof command !== "string") return null;
    const first = command.trim().split(/\s+/)[0] ?? "";
    const base = programBase(first);
    return /^[\w.+-]{1,40}$/.test(base) ? base : null;
}

const WRAPPERS = new Set(["sudo", "doas", "env", "nohup", "time", "command", "exec", "xargs", "nice", "timeout", "stdbuf", "setsid"]);
const baseOf = programBase;

/** `"C:\\Program Files\\Git\\curl.exe" x`: a quoted Windows executable path may hold spaces, so it is one word; anything else is the first whitespace token. */
const leadingWord = (seg: string, first: string) => {
    const q = /^(["'])((?:[A-Za-z]:|\\\\|\/\/)[^"']{1,260}\.(?:exe|cmd|bat|com))\1/i.exec(seg.trim());
    return q ? q[2] : first;
};

/**
 * Every program a shell command line would start: across `;` `&&` `||` `|`
 * `$( )` and backticks, past wrappers (sudo, env, nohup…) and VAR=value
 * prefixes, and into `bash -c "…"`. Names only (arguments are never kept). The
 * policy checks all of them, so `true; curl x` or `sudo curl x` cannot hide a
 * blocked program behind a harmless first word. Best effort: hard rules also
 * belong in Claude Code's own permission lists.
 */
export function programsOf(command: unknown): string[] {
    if (typeof command !== "string") return [];
    const out = new Set<string>();
    const visit = (cmd: string, depth: number) => {
        if (depth > 3) return;
        for (const seg of cmd.slice(0, 4000).split(/&&|\|\||[;&|\n`(){}]/)) {
            const toks = seg.trim().split(/\s+/).filter(Boolean);
            let i = 0;
            while (i < toks.length) {
                if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(toks[i])) { i++; continue; }
                if (WRAPPERS.has(baseOf(toks[i]))) { i++; while (i < toks.length && toks[i].startsWith("-")) i++; continue; }
                break;
            }
            const first = toks[i];
            if (!first) continue;
            const b = baseOf(i === 0 ? leadingWord(seg, first) : first);
            if (/^[\w.+-]{1,40}$/.test(b)) out.add(b);
            if (/^(bash|sh|zsh|dash)$/.test(b)) {
                const ci = toks.indexOf("-c", i);
                if (ci >= 0 && toks[ci + 1]) visit(toks.slice(ci + 1).join(" "), depth + 1);
            }
        }
    };
    visit(command, 0);
    return [...out].slice(0, 12);
}

export interface RawHookInput {
    session_id?: unknown;
    hook_event_name?: unknown;
    tool_name?: unknown;
    tool_input?: unknown;
    cwd?: unknown;
    permission_mode?: unknown;
    [k: string]: unknown;
}

export function minimizeEvent(
    raw: RawHookInput,
    ctx: {
        harness: Harness; salt: string; repo?: string | null; decision?: Decision | null; reasonCode?: string | null; policyVersion?: string | null; now?: Date;
        riskTags?: RiskTag[]; repoLabels?: boolean;
    },
): MinimizedEvent {
    const toolName = typeof raw.tool_name === "string" && /^[\w.-]{1,120}$/.test(raw.tool_name) ? raw.tool_name : null;
    const input = raw.tool_input && typeof raw.tool_input === "object" ? (raw.tool_input as Record<string, unknown>) : {};
    const cwd = typeof raw.cwd === "string" ? raw.cwd : null;
    const category = toolCategory(toolName);
    // Codex apply_patch names its files inside the patch; the first one gives the pattern.
    const filePath = typeof input.file_path === "string" ? input.file_path : typeof input.path === "string" ? input.path : typeof input.notebook_path === "string" ? input.notebook_path : toolPaths(toolName, input).paths[0] ?? null;
    return {
        harness: ctx.harness,
        eventName: typeof raw.hook_event_name === "string" && /^[A-Za-z]{1,40}$/.test(raw.hook_event_name) ? raw.hook_event_name : "unknown",
        sessionHash: hash(typeof raw.session_id === "string" ? raw.session_id : "none", ctx.salt),
        repoHash: ctx.repo ? hash(ctx.repo, ctx.salt) : null,
        toolCategory: category,
        // MCP tool names carry server and tool: keep them, they are configuration names, not data.
        toolName,
        pathPattern: category === "file_read" || category === "file_write" ? pathPattern(filePath, cwd) : null,
        program: category === "shell" ? programOf(input.command) : null,
        programs: category === "shell" ? programsOf(input.command) : undefined,
        decision: ctx.decision ?? null,
        reasonCode: ctx.reasonCode ?? null,
        policyVersion: ctx.policyVersion ?? null,
        occurredAt: (ctx.now ?? new Date()).toISOString(),
        riskTags: ctx.riskTags ?? [],
        permissionMode: permissionModeOf(raw.permission_mode),
        repoLabel: ctx.repoLabels ? repoLabelOf(ctx.repo) : null,
    };
}

export function permissionModeOf(v: unknown): PermissionMode | null {
    return typeof v === "string" && (PERMISSION_MODES as readonly string[]).includes(v) ? (v as PermissionMode) : null;
}

/** A project folder name shown only when the workspace opted in: plain characters, bounded. */
export function repoLabelOf(repo: string | null | undefined): string | null {
    if (!repo) return null;
    const clean = repo.replace(/[^\w.-]/g, "_").slice(0, 80);
    return /^[\w.-]{1,80}$/.test(clean) ? clean : null;
}
