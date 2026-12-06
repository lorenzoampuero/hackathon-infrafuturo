/**
 * What changed in a document between two patrol runs.
 *
 * The patrol analyses a file again when it changes. Without this, every run
 * inserted all findings again — duplicates piled up and the owner and due date
 * set on the first copy were lost — and a problem fixed in the document stayed
 * open forever. Here each new finding is matched against the open findings of
 * the file's previous analysis:
 *   - still there  → the existing finding is kept (with its owner, date, status);
 *   - new          → inserted;
 *   - gone         → resolved, but only when the new analysis read the whole
 *                    document (a partial read cannot prove a problem is gone)
 *                    AND the passage the finding quoted is no longer in it.
 *
 * Why the passage: the model does not repeat itself. Validated on 2026-09-29
 * (docs/validation/FENCIA_V3_SCENARIOS.md, S2): a policy's second version
 * "resolved" a missing DPIA and a missing ePrivacy notice it never addressed,
 * only because the model phrased that analysis differently. A finding now
 * closes on its own only when the text it pointed at changed; one with no
 * quote (a reported absence) waits for a person.
 *
 * Matching tolerates the model rewording a title: same article and similar
 * words, or very similar words when there is no article.
 */

import { verifyEvidence } from "@/lib/core/evidence-verification";

export interface PreviousFinding {
    id: string;
    title: string | null;
    article: string | null;
    /** The passage the finding quoted, if any. */
    evidence?: string | null;
}

export interface NewFinding {
    title: string;
    article: string;
}

const STOP = new Set(["de", "la", "el", "los", "las", "del", "en", "y", "a", "que", "por", "para", "con", "no", "se", "un", "una", "al", "o", "sin", "sobre", "the", "of", "and", "to", "in", "for"]);

function words(s: string | null | undefined): Set<string> {
    return new Set(
        (s ?? "")
            .normalize("NFD").replace(/[̀-ͯ]/g, "")
            .toLowerCase()
            .replace(/[^a-z0-9 ]+/g, " ")
            .split(/\s+/)
            .filter((w) => w.length > 2 && !STOP.has(w)),
    );
}

/** "Art. 13 RGPD", "art 13 (RGPD)" and "Artículo 13 del RGPD" are the same citation. */
export function normalizeArticle(article: string | null | undefined): string {
    const a = (article ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    if (!a.trim() || /^(n\/?a|—|-)$/.test(a.trim())) return "";
    const nums = a.match(/\d+(\(\d+\))?/g) ?? [];
    const law = /rgpd|gdpr/.test(a) ? "gdpr" : /\bai act\b|reglamento \(ue\) 2024|\bia\b/.test(a) ? "aiact" : /42001/.test(a) ? "iso42001" : /nis2/.test(a) ? "nis2" : "";
    return `${law}:${nums.join(",")}`;
}

function jaccard(a: Set<string>, b: Set<string>): number {
    if (a.size === 0 || b.size === 0) return 0;
    let inter = 0;
    for (const w of a) if (b.has(w)) inter += 1;
    return inter / (a.size + b.size - inter);
}

export function sameFinding(prev: PreviousFinding, next: NewFinding): boolean {
    const pa = normalizeArticle(prev.article);
    const na = normalizeArticle(next.article);
    const sim = jaccard(words(prev.title), words(next.title));
    if (pa && na) return pa === na && sim >= 0.34;
    return sim >= 0.6;
}

/**
 * Can a finding the new analysis no longer raises be closed without a person?
 * Only when the passage it quoted cannot be found in the new text.
 */
export function passageGone(previous: PreviousFinding, newText: string | null | undefined): boolean {
    if (!newText?.trim() || !previous.evidence?.trim()) return false;
    return verifyEvidence(previous.evidence, newText).status === "not_found";
}

export interface FindingDiff<N extends NewFinding> {
    /** New findings to insert. */
    added: N[];
    /** Previous findings still present: kept as they are. */
    kept: PreviousFinding[];
    /** Previous findings no longer raised whose quoted passage is gone: to resolve (empty after a partial read). */
    resolved: PreviousFinding[];
    /** Previous findings no longer raised but still standing on their passage (or with none): left open for a person. */
    unconfirmed: PreviousFinding[];
}

export function diffFindings<N extends NewFinding>(previousOpen: PreviousFinding[], next: N[], opts: { completeRead: boolean; newText?: string | null }): FindingDiff<N> {
    const unmatched = new Set(previousOpen.map((p) => p.id));
    const kept: PreviousFinding[] = [];
    const added: N[] = [];
    for (const n of next) {
        const match = previousOpen.find((p) => unmatched.has(p.id) && sameFinding(p, n));
        if (match) {
            unmatched.delete(match.id);
            kept.push(match);
        } else {
            added.push(n);
        }
    }
    const gone = previousOpen.filter((p) => unmatched.has(p.id));
    const resolved = opts.completeRead ? gone.filter((p) => passageGone(p, opts.newText)) : [];
    const unconfirmed = gone.filter((p) => !resolved.includes(p));
    return { added, kept, resolved, unconfirmed };
}
