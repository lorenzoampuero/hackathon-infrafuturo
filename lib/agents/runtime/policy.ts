/**
 * Runtime policy (stage 12): a small, plain-language policy
 * evaluated on minimized events, and compiled into the harness's own
 * permission rules so that enforcement happens LOCALLY and keeps working when
 * Fencia is unreachable (audit §16.5).
 *
 * compileClaudeCodePermissions() emits only `permissions.deny` / `ask` /
 * `allow` pattern lists — the part of Claude Code settings whose format is
 * documented and already parsed in stage 5. Hooks, managed-only flags and
 * telemetry settings are NOT generated until verified with a design partner.
 */
import type { Decision, MinimizedEvent, ToolCategory } from "./contract";

export interface RuntimePolicy {
    version: string;
    /** Per tool category: what to do by default. */
    categories: Partial<Record<ToolCategory, Decision>>;
    /** Path patterns never to read or write (e.g. ".env*"). */
    protectedPaths: string[];
    /** Shell programs never allowed (e.g. "curl" to stop exfiltration by default). */
    blockedPrograms: string[];
    /** MCP servers allowed by name; any other MCP tool is asked. Empty = no restriction. */
    allowedMcpServers: string[];
}

export function decide(policy: RuntimePolicy, e: MinimizedEvent): { decision: Decision; reasonCode: string } {
    if (e.pathPattern && policy.protectedPaths.includes(e.pathPattern)) return { decision: "block", reasonCode: "protected_path" };
    if ((e.programs?.length ? e.programs : e.program ? [e.program] : []).some((p) => policy.blockedPrograms.includes(p))) return { decision: "block", reasonCode: "blocked_program" };
    if (e.toolCategory === "mcp" && policy.allowedMcpServers.length) {
        const server = /^mcp__([^_]+(?:_[^_]+)*?)__/.exec(e.toolName ?? "")?.[1] ?? "";
        if (!policy.allowedMcpServers.includes(server)) return { decision: "ask", reasonCode: "unreviewed_mcp_server" };
    }
    const d = policy.categories[e.toolCategory];
    return d ? { decision: d, reasonCode: `category_${e.toolCategory}` } : { decision: "allow", reasonCode: "default" };
}

/**
 * Claude Code's canonical tool names (docs: tools-reference) behind each category the classifier
 * (minimize.ts toolCategory) recognises, so a category decision reaches every tool the hook would
 * have put in it. A bare tool name is how a permission rule matches every use of a tool; path rules
 * on Write, NotebookEdit and Glob never match, which is why those appear here by name only.
 * Not expressible as a rule and left to the hook: "advise", the MCP server allow-list (an ask rule
 * beats an allow rule, so "ask all but these" cannot be written) and Codex tool names.
 */
const TOOL_FOR: Partial<Record<ToolCategory, string[]>> = {
    shell: ["Bash", "PowerShell"],
    file_read: ["Read", "Glob", "Grep"],
    file_write: ["Edit", "Write", "NotebookEdit"],
    web: ["WebFetch", "WebSearch"],
    agent: ["Agent"],
};

/** Local enforcement rules for Claude Code's documented permission lists. */
export function compileClaudeCodePermissions(policy: RuntimePolicy): { permissions: { deny: string[]; ask: string[]; allow: string[] }; policyVersion: string } {
    const deny: string[] = [];
    const ask: string[] = [];
    const allow: string[] = [];
    for (const p of policy.protectedPaths) {
        // "outside_project" is a class only the hook can see; it has no path form.
        if (p === "outside_project") continue;
        // In Claude Code permission rules "/x" is project-relative and "//x" is absolute.
        // A bare file name matches at any depth; "./x" would only match in the project root.
        const glob = p === ".env*" ? "**/.env*" : p.startsWith("/") ? `/${p}` : p;
        deny.push(`Read(${glob})`, `Edit(${glob})`);
    }
    for (const prog of policy.blockedPrograms) if (/^[\w.+-]{1,40}$/.test(prog)) deny.push(`Bash(${prog}:*)`, `PowerShell(${prog}:*)`);
    for (const [cat, decision] of Object.entries(policy.categories) as Array<[ToolCategory, Decision]>) {
        for (const tool of TOOL_FOR[cat] ?? []) {
            if (decision === "block") deny.push(tool);
            else if (decision === "ask") ask.push(tool);
            else if (decision === "allow") allow.push(tool);
            // "advise" has no permission-list equivalent: it needs a hook (not generated yet).
        }
    }
    const uniq = (xs: string[]) => [...new Set(xs)];
    return { permissions: { deny: uniq(deny), ask: uniq(ask), allow: uniq(allow) }, policyVersion: policy.version };
}
