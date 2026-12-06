/**
 * Compliance Mapping — Bridges findings ↔ compliance hub.
 *
 * Maps analyzer findings (with article refs & categories) to:
 *   • Checklist article keys (art9–art15)
 *
 * Readiness is not computed here: the governance engine (lib/governance) is
 * the only source of readiness figures.
 *
 * Used by:
 *   1. POST /api/eye/run  → auto-upsert checklist items after scan
 *   2. GET /api/checklist  → enrich with findings counts
 */

/* ── Finding → Checklist Article Mapping ────────────────── */

/**
 * Extract EU AI Act article key from a finding's `article` field.
 * e.g. "Art. 14 EU AI Act" → "art14",  "Art. 9 EU AI Act" → "art9"
 * Returns null if it's not an EU AI Act reference.
 */
export function findingArticleToChecklistKey(article: string): string | null {
    const match = article.match(/Art\.?\s*(\d+)\s+(EU\s+AI\s+Act|IA\s+de\s+la\s+UE)/i);
    if (!match) return null;
    const num = parseInt(match[1], 10);
    if (num >= 9 && num <= 15) return `art${num}`;
    return null;
}

/** Valid checklist article keys */
export const CHECKLIST_ARTICLES = ["art9", "art10", "art11", "art12", "art13", "art14", "art15"] as const;

/* ── Checklist item key → AI Act article mapping ────────── */

/** Maps checklist item_key prefixes to articles they belong to */
export const ITEM_KEY_TO_ARTICLE: Record<string, string> = {
    art9_risk_mgmt_system: "art9",
    art9_risk_identification: "art9",
    art9_risk_mitigation: "art9",
    art9_testing_procedures: "art9",
    art10_data_governance: "art10",
    art10_training_data_quality: "art10",
    art10_bias_detection: "art10",
    art10_data_documentation: "art10",
    art11_technical_documentation: "art11",
    art11_system_description: "art11",
    art11_performance_metrics: "art11",
    art12_automatic_logging: "art12",
    art12_traceability: "art12",
    art12_event_recording: "art12",
    art13_transparency_info: "art13",
    art13_user_instructions: "art13",
    art13_limitations_disclosure: "art13",
    art14_human_oversight_design: "art14",
    art14_intervention_capability: "art14",
    art14_oversight_training: "art14",
    art15_accuracy_levels: "art15",
    art15_robustness_testing: "art15",
    art15_cybersecurity_measures: "art15",
};

/* ── Aggregate findings into compliance insights ────────── */

export interface FindingSummary {
    article: string;
    category?: string | null;
    risk_level?: string | null;
    resolved: boolean;
}

export interface ArticleInsight {
    articleKey: string;
    totalFindings: number;
    resolvedFindings: number;
    unresolvedFindings: number;
    highestSeverity: string | null;
    /** Derived status: done (all resolved), in_progress (some), pending (none resolved) */
    derivedStatus: "done" | "in_progress" | "pending";
}

/**
 * Aggregate findings into per-article insights for the checklist.
 */
export function buildArticleInsights(findings: FindingSummary[]): Map<string, ArticleInsight> {
    const map = new Map<string, ArticleInsight>();

    for (const f of findings) {
        const artKey = findingArticleToChecklistKey(f.article);
        if (!artKey) continue;

        let insight = map.get(artKey);
        if (!insight) {
            insight = {
                articleKey: artKey,
                totalFindings: 0,
                resolvedFindings: 0,
                unresolvedFindings: 0,
                highestSeverity: null,
                derivedStatus: "pending",
            };
            map.set(artKey, insight);
        }

        insight.totalFindings++;
        if (f.resolved) insight.resolvedFindings++;
        else insight.unresolvedFindings++;

        // Track highest severity
        const severityRank: Record<string, number> = { critical: 4, high: 3, medium: 2, low: 1 };
        const fRank = severityRank[(f.risk_level || "low").toLowerCase()] || 0;
        const currentRank = severityRank[(insight.highestSeverity || "low").toLowerCase()] || 0;
        if (fRank > currentRank) insight.highestSeverity = f.risk_level || "low";
    }

    // Derive status for each article
    for (const insight of map.values()) {
        if (insight.totalFindings === 0) {
            insight.derivedStatus = "pending";
        } else if (insight.resolvedFindings === insight.totalFindings) {
            insight.derivedStatus = "done";
        } else {
            insight.derivedStatus = "in_progress";
        }
    }

    return map;
}
