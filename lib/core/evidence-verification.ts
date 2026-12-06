/**
 * Fencia — Evidence verification.
 *
 * WHY THIS EXISTS
 * ---------------
 * The analyzer asks the model to return `evidence`: a literal quote from the user's
 * document backing each finding. The prompt forbids inventing quotes, but a
 * prompt is a request, not a guarantee. Until now nothing checked whether the
 * quote actually appeared in the document, so a fabricated quote reached the
 * user — and their client — looking exactly like a real one.
 *
 * This module closes that gap with a local, deterministic check: take the text
 * we extracted from the document and ask whether the quote is really in there.
 * No model call, no network, no database.
 *
 * It answers "is this quote traceable to the source?" — not "is this finding
 * legally correct?". A verified quote can still support a wrong conclusion.
 * That judgement stays with the human reviewer.
 *
 * DESIGN NOTES
 * - Matching is done on a *normalized* projection of both strings (case, accents
 *   kept, whitespace collapsed, typographic punctuation folded) because PDF and
 *   DOCX extraction routinely mangles spacing and quote characters. An offset map
 *   translates a normalized hit back to the original text so page numbers and
 *   highlighting still line up with what the user sees.
 * - Spanish matters here: `ñ`, accented vowels and `§`/`º` must survive
 *   normalization, so we deliberately do NOT strip diacritics.
 * - When no source text exists (image-only scan, multimodal PDF), the honest
 *   answer is "unverifiable", never "verified".
 */

/** Outcome of checking one evidence quote against its source document. */
export type EvidenceStatus =
    /** The quote is present in the source text (exact, or exact after normalization). */
    | "verified"
    /** A very close variant is present — extraction noise, not fabrication. */
    | "partial"
    /** The model reported an absence ("ausencia detectada"), so there is no quote to find. */
    | "absence_claim"
    /** The model said it could not find a usable quote. Honest non-answer. */
    | "insufficient_text"
    /** No source text available to check against (image/multimodal scan). */
    | "unverifiable"
    /** A quote was asserted but is NOT in the source. Treat as untrustworthy. */
    | "not_found";

export interface EvidenceVerification {
    status: EvidenceStatus;
    /** Similarity of the best candidate window, 0..1. 1 = exact match. */
    similarity: number;
    /** Character offset of the match in the ORIGINAL source text, or null. */
    offset: number | null;
    /** 1-based page number, when a page map was supplied and the match was located. */
    page: number | null;
    /** Short human-readable rationale, in Spanish (product language). */
    note: string;
}

/** Character span covered by one page of the extracted text. */
export interface PageSpan {
    /** 1-based page number as shown in the document. */
    page: number;
    /** Inclusive start offset in the extracted text. */
    start: number;
    /** Exclusive end offset in the extracted text. */
    end: number;
}

/**
 * Sentinel values the prompts instruct the model to emit when it has no quote.
 * Matched case-insensitively as a prefix so "insufficient_text — ..." counts.
 */
const NO_QUOTE_SENTINELS = ["insufficient_text", "texto insuficiente"];
const ABSENCE_SENTINELS = ["ausencia detectada", "absence detected", "no existe secci"];

/** Below this similarity we refuse to call a quote traceable. */
const PARTIAL_THRESHOLD = 0.82;

/** Quotes shorter than this carry no evidential weight and match by accident. */
const MIN_MEANINGFUL_LENGTH = 12;

/**
 * Normalize text for comparison while keeping a map back to original offsets.
 *
 * `map[i]` is the index in the ORIGINAL string that produced `normalized[i]`.
 * That is what lets us report a real offset (and therefore a real page) after
 * matching against a collapsed, punctuation-folded projection.
 */
export function normalizeForMatch(input: string): { normalized: string; map: number[] } {
    const out: string[] = [];
    const map: number[] = [];
    let lastWasSpace = true; // leading whitespace is dropped

    for (let i = 0; i < input.length; i++) {
        const ch = input[i];
        const folded = foldChar(ch);

        if (folded === null) continue; // dropped (zero-width, soft hyphen…)

        if (folded === " ") {
            if (lastWasSpace) continue; // collapse runs of whitespace
            out.push(" ");
            map.push(i);
            lastWasSpace = true;
            continue;
        }

        out.push(folded);
        map.push(i);
        lastWasSpace = false;
    }

    // Drop a single trailing space so "abc " and "abc" compare equal.
    if (out.length > 0 && out[out.length - 1] === " ") {
        out.pop();
        map.pop();
    }

    return { normalized: out.join(""), map };
}

/**
 * Fold one character to its comparison form.
 * Returns " " for any whitespace, null for characters to drop entirely.
 *
 * Accents and `ñ` are intentionally preserved — Spanish legal text depends on
 * them and folding them would let "año" match "ano".
 */
function foldChar(ch: string): string | null {
    const code = ch.charCodeAt(0);

    // Zero-width and formatting characters PDF extraction likes to inject.
    if (code === 0x200b || code === 0x200c || code === 0x200d || code === 0xfeff) return null;
    // Soft hyphen — a line-break artifact, never meaningful.
    if (code === 0x00ad) return null;

    if (/\s/.test(ch)) return " ";

    // Typographic punctuation → ASCII equivalents. PDF/DOCX extractors are
    // inconsistent about these, and the model often re-types them.
    switch (ch) {
        case "‘": // ' left single quote
        case "’": // ' right single quote / apostrophe
        case "‛":
        case "´": // ´ acute accent used as apostrophe
        case "`":
            return "'";
        case "“": // " left double quote
        case "”": // " right double quote
        case "„":
        case "«": // «
        case "»": // »
            return '"';
        case "‐": // hyphen
        case "‑":
        case "‒":
        case "–": // – en dash
        case "—": // — em dash
        case "−": // − minus
            return "-";
        case "…": // … ellipsis
            return "...";
        default:
            return ch.toLowerCase();
    }
}

/** Split normalized text into word tokens with their offsets. */
function tokenize(normalized: string): Array<{ word: string; start: number }> {
    const tokens: Array<{ word: string; start: number }> = [];
    const re = /[^\s]+/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(normalized)) !== null) {
        tokens.push({ word: m[0], start: m.index });
    }
    return tokens;
}

/** Dice coefficient over two multisets of tokens. Cheap and robust to reordering noise. */
function diceSimilarity(a: string[], b: string[]): number {
    if (a.length === 0 && b.length === 0) return 1;
    if (a.length === 0 || b.length === 0) return 0;

    const counts = new Map<string, number>();
    for (const t of a) counts.set(t, (counts.get(t) ?? 0) + 1);

    let overlap = 0;
    for (const t of b) {
        const n = counts.get(t) ?? 0;
        if (n > 0) {
            overlap++;
            counts.set(t, n - 1);
        }
    }
    return (2 * overlap) / (a.length + b.length);
}

/**
 * Find the best-matching window of `sourceTokens` for `quoteTokens`.
 * Slides a window of the quote's length and scores each position.
 */
function bestWindow(
    sourceTokens: Array<{ word: string; start: number }>,
    quoteWords: string[],
): { score: number; start: number } | null {
    const n = quoteWords.length;
    if (n === 0 || sourceTokens.length === 0) return null;

    // A window slightly larger than the quote absorbs extraction artifacts
    // (a stray token split by a line break, a page number spliced in).
    const windowSize = Math.min(sourceTokens.length, n + Math.ceil(n * 0.2) + 1);

    let best = { score: 0, start: -1 };
    for (let i = 0; i + 1 <= sourceTokens.length; i++) {
        const slice = sourceTokens.slice(i, Math.min(i + windowSize, sourceTokens.length));
        if (slice.length < Math.ceil(n * 0.6)) break; // remaining text too short to ever match
        const score = diceSimilarity(
            quoteWords,
            slice.map((t) => t.word),
        );
        if (score > best.score) best = { score, start: sourceTokens[i].start };
        if (score === 1) break;
    }

    return best.start === -1 ? null : best;
}

/** Resolve a character offset in the extracted text to a 1-based page number. */
export function pageForOffset(offset: number, pages?: PageSpan[]): number | null {
    if (!pages || pages.length === 0 || offset < 0) return null;
    for (const span of pages) {
        if (offset >= span.start && offset < span.end) return span.page;
    }
    // Offset past the last recorded span — attribute to the final page rather
    // than claiming no page at all.
    const last = pages[pages.length - 1];
    return offset >= last.end ? last.page : null;
}

function startsWithAny(haystack: string, needles: string[]): boolean {
    const lower = haystack.trim().toLowerCase();
    return needles.some((n) => lower.startsWith(n) || lower.includes(n));
}

/**
 * Verify one evidence quote against the document text it claims to come from.
 *
 * @param evidence   The quote as returned by the analyzer.
 * @param sourceText The text Fencia extracted from the document. Pass undefined
 *                   for image-only / multimodal scans where no text exists.
 * @param pages      Optional page spans, to report a page number.
 */
export function verifyEvidence(
    evidence: string | null | undefined,
    sourceText: string | null | undefined,
    pages?: PageSpan[],
): EvidenceVerification {
    const quote = (evidence ?? "").trim();

    if (quote.length === 0) {
        return {
            status: "insufficient_text",
            similarity: 0,
            offset: null,
            page: null,
            note: "El análisis no aportó ninguna cita.",
        };
    }

    if (startsWithAny(quote, ABSENCE_SENTINELS)) {
        return {
            status: "absence_claim",
            similarity: 0,
            offset: null,
            page: null,
            note: "El hallazgo señala una ausencia: no hay cita que localizar en el documento.",
        };
    }

    if (startsWithAny(quote, NO_QUOTE_SENTINELS)) {
        return {
            status: "insufficient_text",
            similarity: 0,
            offset: null,
            page: null,
            note: "El análisis declaró no haber encontrado un fragmento citable.",
        };
    }

    if (!sourceText || sourceText.trim().length === 0) {
        return {
            status: "unverifiable",
            similarity: 0,
            offset: null,
            page: null,
            note: "No hay texto extraído del documento contra el que contrastar la cita (análisis por imagen).",
        };
    }

    const src = normalizeForMatch(sourceText);
    const q = normalizeForMatch(quote);

    if (q.normalized.length < MIN_MEANINGFUL_LENGTH) {
        return {
            status: "insufficient_text",
            similarity: 0,
            offset: null,
            page: null,
            note: "La cita es demasiado corta para considerarse evidencia trazable.",
        };
    }

    // 1) Exact hit on the normalized projection — the common, happy case.
    const exactIdx = src.normalized.indexOf(q.normalized);
    if (exactIdx !== -1) {
        const originalOffset = src.map[exactIdx] ?? null;
        return {
            status: "verified",
            similarity: 1,
            offset: originalOffset,
            page: originalOffset === null ? null : pageForOffset(originalOffset, pages),
            note: "Cita localizada literalmente en el documento.",
        };
    }

    // 2) Fuzzy window — tolerates extraction noise without tolerating invention.
    const srcTokens = tokenize(src.normalized);
    const quoteWords = tokenize(q.normalized).map((t) => t.word);
    const best = bestWindow(srcTokens, quoteWords);

    if (best && best.score >= PARTIAL_THRESHOLD) {
        const originalOffset = src.map[best.start] ?? null;
        return {
            status: "partial",
            similarity: Number(best.score.toFixed(3)),
            offset: originalOffset,
            page: originalOffset === null ? null : pageForOffset(originalOffset, pages),
            note: "Cita localizada con diferencias menores de formato respecto al documento.",
        };
    }

    return {
        status: "not_found",
        similarity: best ? Number(best.score.toFixed(3)) : 0,
        offset: null,
        page: null,
        note: "La cita no aparece en el texto extraído del documento. Revísala manualmente antes de usarla como evidencia.",
    };
}

/**
 * Whether a status means "a human can follow this back to the document".
 * Used by the UI and exporters to decide what may be presented as evidence.
 */
export function isTraceable(status: EvidenceStatus): boolean {
    return status === "verified" || status === "partial";
}

/**
 * Whether a status should visibly warn the reader.
 * `not_found` is the only status that indicates a likely fabrication.
 */
export function isUntrustworthy(status: EvidenceStatus): boolean {
    return status === "not_found";
}

/** Stable, translatable label key for a status. */
export const EVIDENCE_STATUS_KEYS: Record<EvidenceStatus, string> = {
    verified: "evidence.verified",
    partial: "evidence.partial",
    absence_claim: "evidence.absenceClaim",
    insufficient_text: "evidence.insufficientText",
    unverifiable: "evidence.unverifiable",
    not_found: "evidence.notFound",
};
