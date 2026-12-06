/**
 * Cloud AI posture — deterministic rules over CloudConfigFacts (stage 11).
 *
 * Same principles as agent posture: each rule has a stable code and severity,
 * and a fact the provider did not report yields an "unknown" note, never a
 * pass. Also maps a snapshot into Source Monitor terms (object, fingerprint,
 * facts) so a future adapter plugs into the existing loop unchanged. Pure.
 */
import { createHash } from "node:crypto";
import type { CloudConfigFacts, CloudSnapshot } from "./contract";

export type CloudRule =
    | "public_network_access"
    | "key_auth_enabled"
    | "no_diagnostic_logging"
    | "content_filter_disabled"
    | "no_owner"
    | "region_outside_eu";

export interface CloudIssue {
    rule: CloudRule;
    severity: "low" | "medium" | "high";
}

export interface CloudPosture {
    issues: CloudIssue[];
    /** Facts the provider did not report: shown as unknown. */
    unknown: Array<keyof CloudConfigFacts>;
}

const EU_REGION = /^(westeurope|northeurope|francecentral|francesouth|germanywestcentral|germanynorth|swedencentral|swedensouth|italynorth|polandcentral|spaincentral|norwayeast|switzerlandnorth|eu-[a-z]+-\d|europe-[a-z0-9]+)$/i;

export function evaluateCloudPosture(s: CloudSnapshot, opts: { euDataResidency?: boolean } = {}): CloudPosture {
    const c = s.config;
    const issues: CloudIssue[] = [];
    const unknown: Array<keyof CloudConfigFacts> = [];
    const check = <K extends keyof CloudConfigFacts>(key: K, bad: (v: NonNullable<CloudConfigFacts[K]>) => boolean, rule: CloudRule, severity: CloudIssue["severity"]) => {
        const v = c[key];
        if (v === null || v === undefined) unknown.push(key);
        else if (bad(v as NonNullable<CloudConfigFacts[K]>)) issues.push({ rule, severity });
    };
    check("publicNetworkAccess", (v) => v === true, "public_network_access", "medium");
    check("keyAuthEnabled", (v) => v === true, "key_auth_enabled", "medium");
    check("diagnosticLogging", (v) => v === false, "no_diagnostic_logging", "medium");
    if (s.resource.kind === "model_deployment") check("contentFilter", (v) => v === "disabled", "content_filter_disabled", "high");
    if (!c.ownerTag) issues.push({ rule: "no_owner", severity: "low" });
    // Every fact the provider left unreported is listed, checked by a rule or not.
    for (const key of Object.keys(c) as Array<keyof CloudConfigFacts>) {
        if (key !== "ownerTag" && (c[key] === null || c[key] === undefined) && !unknown.includes(key)) unknown.push(key);
    }
    if (opts.euDataResidency && s.resource.region && !EU_REGION.test(s.resource.region)) issues.push({ rule: "region_outside_eu", severity: "medium" });
    return { issues, unknown };
}

/** The Source Monitor shape of a cloud resource (object + version facts). */
export function toMonitoredObject(s: CloudSnapshot) {
    const facts = {
        v: 1,
        relevance: "cloud_ai",
        kind: s.resource.kind,
        productKey: s.resource.productKey,
        region: s.resource.region,
        model: s.resource.model ?? null,
        config: s.config,
    };
    const fingerprint = createHash("sha256").update(JSON.stringify([s.version, facts])).digest("hex").slice(0, 40);
    return {
        objectType: "cloud_resource",
        containerRef: `${s.resource.provider}:${s.resource.accountId}`,
        objectRef: s.resource.id.slice(0, 1000),
        displayName: s.resource.name,
        relevance: "cloud_ai" as const,
        fingerprint,
        facts,
    };
}
