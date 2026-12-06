/**
 * Fencia V3 — agent runtime governance (stage 12).
 *
 * Passive posture (stage 5) reads configuration. Runtime governance would
 * receive events from a coding agent's harness while it works. First target:
 * Claude Code (hooks + managed settings, audit §16). The ingestion endpoint
 * (app/api/agent-runtime/events) is ON unless FENCIA_AGENT_RUNTIME=0, the kill
 * switch. Enforcement is still not claimed as proven end to end until a design
 * partner pilot confirms it; "observe" mode (the default) never blocks.
 *
 * Data minimisation is the contract: the event Fencia would store keeps the
 * tool CATEGORY, a generalised path PATTERN, the decision and the policy
 * version — never prompts, file contents, full command lines, tool outputs,
 * secrets or environment values. minimizeEvent() is the only way in.
 *
 * Decisions are ALLOW / ADVISE / ASK / BLOCK, and a harness adapter maps them
 * only to what that harness really supports (supportsDecision). Codex and
 * Cursor are not claimed: passive configuration detection is not runtime
 * control.
 */

export const AGENT_RUNTIME_FLAG = "FENCIA_AGENT_RUNTIME";
/** On by default; only the literal "0" switches it off (kill switch). */
export const agentRuntimeEnabled = (env: Record<string, string | undefined> = process.env) => env[AGENT_RUNTIME_FLAG] !== "0";

export type Decision = "allow" | "advise" | "ask" | "block";
export type ToolCategory = "shell" | "file_read" | "file_write" | "web" | "mcp" | "agent" | "other";
/** Coding agents with a verified hook contract (see setup.ts for the sources). */
export type Harness = "claude_code" | "codex";
export const HARNESSES: readonly Harness[] = ["claude_code", "codex"];
export const isHarness = (v: unknown): v is Harness => typeof v === "string" && (HARNESSES as readonly string[]).includes(v);

/**
 * Coarse risk tags computed at ingest from the tool input (classify.ts) and
 * stored INSTEAD of the input. A closed vocabulary: the database CHECK (v72)
 * accepts only these values, so no free text can travel in a tag.
 */
export const RISK_TAGS = [
    "secret_path_read", "secret_path_write", "credential_file", "env_dump",
    "network_egress", "network_egress_unknown", "web_fetch_external", "pipe_to_shell",
    "destructive_fs", "destructive_fs_broad", "force_push", "history_rewrite", "db_destructive",
    "privilege_escalation", "package_install", "package_install_new",
    "ci_config_write", "agent_config_write", "infra_write", "infra_apply",
    "mcp_unapproved_server", "permission_mode_bypass", "permission_mode_unattended", "outside_project_path",
] as const;
export type RiskTag = (typeof RISK_TAGS)[number];
export const isRiskTag = (v: unknown): v is RiskTag => typeof v === "string" && (RISK_TAGS as readonly string[]).includes(v);

/** permission_mode values the two harnesses send (Claude Code adds "auto"). Anything else is dropped. */
export const PERMISSION_MODES = ["default", "plan", "acceptEdits", "auto", "dontAsk", "bypassPermissions"] as const;
export type PermissionMode = (typeof PERMISSION_MODES)[number];

/** What Fencia would keep per event. Nothing else crosses the boundary. */
export interface MinimizedEvent {
    harness: Harness;
    eventName: string;
    sessionHash: string;
    repoHash: string | null;
    toolCategory: ToolCategory;
    /** e.g. "Bash", "Edit", "mcp__github__create_issue" → name only, no arguments. */
    toolName: string | null;
    /** Generalised: "src/**", ".env*", "/etc/**" — never a full path. */
    pathPattern: string | null;
    /** For shell: the program only ("npm", "curl"), never arguments. */
    program: string | null;
    /** Every program the command line would start (decision input only; never stored). */
    programs?: string[];
    decision: Decision | null;
    reasonCode: string | null;
    policyVersion: string | null;
    occurredAt: string;
    /** Coarse tags from classify.ts (closed vocabulary); never the input they came from. */
    riskTags: RiskTag[];
    /** The harness's permission mode for the session, when it sent a known value. */
    permissionMode: PermissionMode | null;
    /** The project folder name, ONLY when the workspace enabled repository labels; otherwise null (the hash is kept). */
    repoLabel: string | null;
}

/** What each harness can actually do with a decision (verified per harness before enabling). */
export const HARNESS_DECISIONS: Record<Harness, readonly Decision[]> = {
    // Claude Code hooks can allow, deny (block), ask, or add context (advise) on PreToolUse.
    claude_code: ["allow", "advise", "ask", "block"],
    // Codex PreToolUse hooks (openai/codex codex-rs/hooks, output_parser.rs): deny and additionalContext
    // are honoured; permissionDecision "ask" is rejected as unsupported, so Fencia never sends it.
    codex: ["allow", "advise", "block"],
};

export const supportsDecision = (h: Harness, d: Decision) => HARNESS_DECISIONS[h].includes(d);
