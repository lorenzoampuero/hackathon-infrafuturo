/**
 * Fencia V3 Source Monitor — shared types. No server-only imports: the
 * dashboard reads these shapes too.
 *
 * Design: docs/research/2026-10-11-credo-fencia-v3-audit.md §17 and
 * docs/FENCIA_V3_IMPLEMENTATION_PLAN.md. Schema: supabase/migration_v56_source_monitor.sql.
 */

/** A provider family adapter registered in the Source Monitor. */
export type SourceProviderId = "github_app";

export type SourceStatus = "active" | "paused" | "needs_reconnect" | "revoked" | "error";
export type SourceMode = "organization" | "scoped" | "objects";

export interface MonitoredSourceRow {
    id: string;
    workspace_id: string;
    user_id: string;
    provider: string;
    external_account_id: string;
    external_account_name: string | null;
    status: SourceStatus;
    mode: SourceMode;
    config: Record<string, unknown>;
    last_event_at: string | null;
    last_sync_at: string | null;
    last_reconcile_at: string | null;
    last_error: string | null;
    last_error_at: string | null;
    consecutive_failures: number;
    created_at: string;
    revoked_at: string | null;
}

/**
 * Why an object matters to governance. Decided from its path or kind before
 * anything is downloaded; "none" means Fencia records nothing and runs nothing.
 */
export type Relevance =
    | "manifest"
    | "lockfile"
    | "agent_config"
    | "agent_instructions"
    | "mcp_config"
    | "workflow"
    | "env_example"
    | "governance_doc"
    | "cloud_ai"
    | "oauth_app"
    | "codeowners"
    | "none";

export type ChangeType = "baseline" | "created" | "modified" | "deleted" | "restored";

export type MonitoringSeverity = "info" | "notice" | "warning" | "critical";

/** Timeline vocabulary. The UI renders each kind from its params, in the reader's language. */
export const MONITORING_KINDS = [
    "source.connected",
    "source.revoked",
    "source.paused",
    "source.resumed",
    "source.needs_reconnect",
    "source.error",
    "source.permissions_excess",
    "baseline.started",
    "baseline.completed",
    "sync.completed",
    "reconcile.completed",
    "change.relevant",
    "discovery.new_candidate",
    "discovery.signal_added",
    "posture.detected",
    "posture.changed",
    "posture.approved",
    "evidence.refreshed",
    "finding.opened",
    "finding.verified",
] as const;
export type MonitoringKind = (typeof MONITORING_KINDS)[number];

export interface MonitoringEventRow {
    id: string;
    workspace_id: string;
    source_id: string | null;
    kind: MonitoringKind | string;
    severity: MonitoringSeverity;
    params: Record<string, string | number | boolean | null>;
    subject_type: string | null;
    subject_id: string | null;
    occurred_at: string;
}
