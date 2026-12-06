/**
 * Fencia V3 Agent posture — one agent in one repository, as a whole.
 *
 * mergePosture() combines the facts of every configuration file that belongs
 * to the agent (settings, MCP, hooks, instructions, workflows that run it).
 * evaluatePosture() applies deterministic rules — the same posture always
 * gives the same issues, each with a stable code the UI words. The
 * fingerprint is a hash of the canonical posture: a person approves one, and
 * any later difference is drift (diffPosture says what changed).
 *
 * What Fencia does NOT claim from this: that the agent ran, what it did, or
 * that a developer's local machine follows the repository's settings
 * (configuration ≠ execution). Pure; node:crypto only for the hash.
 */
import { createHash } from "node:crypto";
import type { RepoFileFacts } from "@/lib/discovery/extract";
import { isUntrustedTrigger, type HookFact, type McpServerFact } from "./configs";

export interface AgentPosture {
    product: string;
    files: Array<{ path: string; kind: string }>;
    permissionMode: string | null;
    allow: string[];
    deny: string[];
    ask: string[];
    hooks: HookFact[];
    mcpServers: McpServerFact[];
    enableAllProjectMcpServers: boolean;
    model: string | null;
    approvalPolicy: string | null;
    sandboxMode: string | null;
    autoApprove: boolean;
    envNames: string[];
    literalSecrets: number;
    workflows: Array<{ path: string; triggers: string[]; writePermissions: string[] }>;
    instructions: string[];
    /** Codex: [sandbox_workspace_write] network_access = true. Set only when true, so earlier fingerprints stay valid. */
    networkAccess?: true;
}

export type IssueSeverity = "low" | "medium" | "high";

export type PostureRule =
    | "permissions_bypassed"
    | "unattended_approval"
    | "unrestricted_shell"
    | "secret_in_config"
    | "remote_mcp_server"
    | "unpinned_mcp_package"
    | "all_project_mcp_enabled"
    | "untrusted_trigger_with_write"
    | "remote_hook"
    | "sandbox_network_enabled";

export interface PostureIssue {
    rule: PostureRule;
    severity: IssueSeverity;
    /** A name or pattern that explains it (never a value). */
    detail: string;
}

const uniq = <T>(list: T[]) => [...new Set(list)];
const sorted = (list: string[]) => uniq(list).sort();

export function mergePosture(product: string, files: Array<{ path: string; facts: RepoFileFacts }>): AgentPosture {
    const p: AgentPosture = {
        product, files: [], permissionMode: null, allow: [], deny: [], ask: [], hooks: [], mcpServers: [],
        enableAllProjectMcpServers: false, model: null, approvalPolicy: null, sandboxMode: null, autoApprove: false,
        envNames: [], literalSecrets: 0, workflows: [], instructions: [],
    };
    // Settings precedence inside a repository: shared settings first, local overrides last.
    const ordered = [...files].sort((a, b) => Number(a.path.endsWith("settings.local.json")) - Number(b.path.endsWith("settings.local.json")) || a.path.localeCompare(b.path));
    for (const { path, facts } of ordered) {
        const c = facts.agentConfig;
        if (facts.relevance === "workflow" && facts.agentWorkflow) {
            p.files.push({ path, kind: "workflow" });
            p.workflows.push({ path, triggers: sorted(facts.agentWorkflow.triggers), writePermissions: sorted(facts.agentWorkflow.writePermissions) });
            continue;
        }
        if (!c) continue;
        p.files.push({ path, kind: c.kind });
        if (c.kind === "instructions") { p.instructions.push(path); continue; }
        if (c.permissionMode) p.permissionMode = c.permissionMode;
        p.allow.push(...(c.allow ?? []));
        p.deny.push(...(c.deny ?? []));
        p.ask.push(...(c.ask ?? []));
        for (const h of c.hooks ?? []) if (!p.hooks.some((x) => x.event === h.event && x.type === h.type && x.host === h.host)) p.hooks.push(h);
        for (const s of c.mcpServers ?? []) {
            const i = p.mcpServers.findIndex((x) => x.name === s.name);
            if (i >= 0) p.mcpServers[i] = s;
            else p.mcpServers.push(s);
        }
        if (c.enableAllProjectMcpServers) p.enableAllProjectMcpServers = true;
        if (c.model) p.model = c.model;
        if (c.approvalPolicy) p.approvalPolicy = c.approvalPolicy;
        if (c.sandboxMode) p.sandboxMode = c.sandboxMode;
        if (c.autoApprove) p.autoApprove = true;
        if (c.networkAccess) p.networkAccess = true;
        p.envNames.push(...(c.envNames ?? []));
        p.literalSecrets += c.literalSecrets ?? 0;
    }
    p.allow = sorted(p.allow);
    p.deny = sorted(p.deny);
    p.ask = sorted(p.ask);
    p.envNames = sorted(p.envNames);
    p.instructions = sorted(p.instructions);
    p.hooks.sort((a, b) => `${a.event}|${a.type}|${a.host ?? ""}`.localeCompare(`${b.event}|${b.type}|${b.host ?? ""}`));
    p.mcpServers.sort((a, b) => a.name.localeCompare(b.name));
    p.files.sort((a, b) => a.path.localeCompare(b.path));
    p.workflows.sort((a, b) => a.path.localeCompare(b.path));
    return p;
}

/** Stable JSON: keys sorted, so the same posture always hashes the same. */
function canonical(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
    if (value && typeof value === "object") {
        return `{${Object.keys(value as Record<string, unknown>).sort().filter((k) => (value as Record<string, unknown>)[k] !== undefined)
            .map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(",")}}`;
    }
    return JSON.stringify(value);
}

export function postureFingerprint(p: AgentPosture): string {
    return createHash("sha256").update(canonical(p)).digest("hex").slice(0, 32);
}

const LOCAL_HOSTS = /^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?)$/;
const UNRESTRICTED_SHELL = /^(Bash|Bash\(\s*\*?\s*\)|Bash\(\s*:\*\s*\)|Shell|Shell\(\*\))$/i;

export function evaluatePosture(p: AgentPosture): PostureIssue[] {
    const issues: PostureIssue[] = [];
    const add = (rule: PostureRule, severity: IssueSeverity, detail: string) => {
        if (!issues.some((i) => i.rule === rule && i.detail === detail)) issues.push({ rule, severity, detail: detail.slice(0, 160) });
    };
    if (p.permissionMode && /^bypass/i.test(p.permissionMode)) add("permissions_bypassed", "high", p.permissionMode);
    if (p.sandboxMode === "danger-full-access") add("permissions_bypassed", "high", `sandbox_mode=${p.sandboxMode}`);
    if (p.approvalPolicy === "never") add("unattended_approval", "medium", "approval_policy=never");
    if (p.autoApprove) add("unattended_approval", "medium", "yes-always");
    for (const a of p.allow) if (UNRESTRICTED_SHELL.test(a.trim())) add("unrestricted_shell", "high", a);
    if (p.literalSecrets > 0) add("secret_in_config", "high", `${p.literalSecrets}`);
    for (const s of p.mcpServers) {
        if ((s.transport === "http" || s.transport === "sse") && s.host && !LOCAL_HOSTS.test(s.host)) add("remote_mcp_server", "medium", `${s.name} → ${s.host}`);
        if (s.transport === "stdio" && s.package && s.launcher && ["npx", "uvx", "bunx", "pipx", "docker"].includes(s.launcher) && !s.pinned) add("unpinned_mcp_package", "low", `${s.name}: ${s.package}`);
    }
    if (p.enableAllProjectMcpServers) add("all_project_mcp_enabled", "medium", "enableAllProjectMcpServers");
    for (const w of p.workflows) {
        const untrusted = w.triggers.filter(isUntrustedTrigger);
        if (untrusted.length && w.writePermissions.length) add("untrusted_trigger_with_write", "high", `${w.path}: ${untrusted.join(", ")} + ${w.writePermissions.join(", ")}`);
    }
    for (const h of p.hooks) if (h.type === "http" && h.host && !LOCAL_HOSTS.test(h.host)) add("remote_hook", "medium", `${h.event} → ${h.host}`);
    // Codex: the workspace-write sandbox lets commands reach the network (default off). With full access the sandbox is gone anyway (permissions_bypassed).
    if (p.networkAccess && p.sandboxMode !== "danger-full-access") add("sandbox_network_enabled", "medium", "sandbox_workspace_write.network_access=true");
    const rank: Record<IssueSeverity, number> = { high: 0, medium: 1, low: 2 };
    return issues.sort((a, b) => rank[a.severity] - rank[b.severity] || a.rule.localeCompare(b.rule));
}

export function highestSeverity(issues: PostureIssue[]): IssueSeverity | null {
    if (issues.some((i) => i.severity === "high")) return "high";
    if (issues.some((i) => i.severity === "medium")) return "medium";
    return issues.length ? "low" : null;
}

/** Human-readable differences between an approved posture and the current one. */
export function diffPosture(approved: AgentPosture | null, current: AgentPosture): { added: string[]; removed: string[] } {
    const items = (p: AgentPosture | null): Set<string> => {
        if (!p) return new Set();
        return new Set([
            ...(p.permissionMode ? [`mode:${p.permissionMode}`] : []),
            ...(p.sandboxMode ? [`sandbox:${p.sandboxMode}`] : []),
            ...(p.approvalPolicy ? [`approval:${p.approvalPolicy}`] : []),
            ...(p.autoApprove ? ["auto_approve"] : []),
            ...(p.networkAccess ? ["sandbox:network_access"] : []),
            ...(p.model ? [`model:${p.model}`] : []),
            ...p.allow.map((a) => `allow:${a}`),
            ...p.deny.map((a) => `deny:${a}`),
            ...p.ask.map((a) => `ask:${a}`),
            ...p.mcpServers.map((s) => `mcp:${s.name}${s.host ? `@${s.host}` : s.package ? `=${s.package}` : ""}`),
            ...p.hooks.map((h) => `hook:${h.event}:${h.type}${h.host ? `@${h.host}` : ""}`),
            ...p.workflows.map((w) => `workflow:${w.path}[${w.triggers.join(",")}|${w.writePermissions.join(",")}]`),
            ...(p.literalSecrets ? [`secrets:${p.literalSecrets}`] : []),
            ...(p.enableAllProjectMcpServers ? ["mcp:all_project_servers"] : []),
        ]);
    };
    const before = items(approved);
    const after = items(current);
    return {
        added: [...after].filter((x) => !before.has(x)).sort().slice(0, 50),
        removed: [...before].filter((x) => !after.has(x)).sort().slice(0, 50),
    };
}
