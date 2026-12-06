/**
 * Fencia V3 — cloud sources, provider-neutral (stage 11: ARCHITECTURE).
 *
 * A cloud provider is a SOURCE like GitHub: it feeds the same loop
 * (Source Monitor → Registry → Discovery → Evidence → Cases → Governance),
 * never a separate dashboard. This module defines what any provider adapter
 * must produce; it implements NO provider. Azure is the first candidate
 * (audit §19) and is built only once its external contract is specified and
 * verified (docs/FENCIA_V3_EXTERNAL_SETUP.md §5) — Fencia does not guess a
 * cloud API's behaviour.
 *
 * Read-only by design: an adapter lists and reads configuration metadata with
 * a reader role. It never changes a resource and never reads model inputs,
 * outputs, prompts or training data.
 */

export type CloudProvider = "azure" | "aws" | "gcp";

/** Subscription / account / project. */
export interface CloudAccount {
    provider: CloudProvider;
    id: string;
    name: string;
}

/** What kind of AI resource it is, independent of the provider's naming. */
export type CloudAiKind =
    | "model_service"       // e.g. an Azure OpenAI account, a Bedrock region enablement
    | "model_deployment"    // a deployed model / endpoint
    | "ai_project"          // e.g. an AI Foundry project
    | "agent"               // a managed agent definition
    | "search_index"        // retrieval store used by AI
    | "ml_workspace";

export interface CloudResource {
    provider: CloudProvider;
    accountId: string;
    /** Provider resource id (stable). */
    id: string;
    name: string;
    kind: CloudAiKind;
    /** Catalogue product key (lib/discovery/catalog.ts), when known: azure.openai, aws.bedrock… */
    productKey: string | null;
    region: string | null;
    /** For deployments: the model family and version as the provider names it. */
    model?: { name: string; version?: string | null } | null;
    tags: Record<string, string>;
    /** Parent resource id (deployment → service). */
    parentId?: string | null;
}

/** Configuration facts an adapter extracts (null = the provider did not say; never guessed). */
export interface CloudConfigFacts {
    publicNetworkAccess: boolean | null;
    /** Keys/shared secrets allowed (vs identity-only authentication). */
    keyAuthEnabled: boolean | null;
    diagnosticLogging: boolean | null;
    /** Provider content/safety filtering configured on a deployment. */
    contentFilter: "default" | "custom" | "disabled" | null;
    /** Customer-managed encryption keys. */
    customerManagedKeys: boolean | null;
    /** Owner/team tag found on the resource (tag NAME looked up by the workspace's convention). */
    ownerTag: string | null;
}

export interface CloudSnapshot {
    resource: CloudResource;
    config: CloudConfigFacts;
    /** Provider's own change marker (etag / last modified), for fingerprints. */
    version: string;
}

/**
 * What a cloud connector implements. Every method is read-only. A connector
 * that cannot report something returns null for it — the posture rules then
 * say "unknown", never "fine".
 *
 * `config` is the monitored source's NON-SECRET configuration (AWS: account id,
 * role ARN, ExternalId, regions; Azure: tenant id, subscription ids). Fencia's
 * own credentials come from the deployment's environment, never from a
 * customer row, and are never logged or stored.
 *
 * Errors: SourceAuthError when the customer's grant is missing or was revoked
 * (the source then needs a person); RetryableError for throttling and 5xx;
 * PermanentError for a configuration retrying cannot fix.
 */
export interface CloudConnector {
    provider: CloudProvider;
    /** Fencia-side credentials present in this deployment? */
    configured(env?: Record<string, string | undefined>): boolean;
    /** Check the customer's grant and return the accounts (subscriptions) it reaches. */
    verify(config: Record<string, unknown>): Promise<CloudAccount[]>;
    /** AI resources of one account. `partial` = a region/subscription could not be read (never reported as "none"). */
    listAiResources(config: Record<string, unknown>, account: CloudAccount): Promise<{ snapshots: CloudSnapshot[]; partial: boolean; notes: string[] }>;
    /**
     * Does the customer control this account? Only connectors whose grant carries no
     * workspace-specific secret need it (Azure: a tag only the tenant's owner can set).
     */
    proveControl?(config: Record<string, unknown>, account: CloudAccount, expected: string): Promise<boolean>;
}

/** Registered connectors (lib/sources/cloud/registry.ts adds them; this file stays dependency-free). */
export type CloudConnectorFactory = () => CloudConnector;
