/**
 * Suggested owner from a repository's CODEOWNERS file.
 *
 * A hint for the person deciding about a candidate — never an assignment and
 * never personal data: only GitHub @handles and @org/team names are kept
 * (an e-mail address on a rule is dropped), at most 200 rules of 20 owners.
 * Matching follows GitHub's documented behaviour: the LAST matching rule
 * wins; a pattern with a leading slash is anchored to the root; a trailing
 * slash means a directory; "*" does not cross "/", "**" does. Pure.
 */

export interface OwnerRule { pattern: string; owners: string[] }

const MAX_RULES = 200;
const MAX_OWNERS = 20;
const OWNER_RE = /^@[A-Za-z0-9][A-Za-z0-9-]{0,38}(\/[A-Za-z0-9._-]{1,100})?$/;

export function parseCodeowners(text: string): OwnerRule[] {
    const rules: OwnerRule[] = [];
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.replace(/(^|\s)#.*$/, "").trim();
        if (!line) continue;
        const parts = line.split(/\s+/);
        const pattern = parts[0];
        if (!pattern || pattern.startsWith("!") || pattern.startsWith("[") || pattern.length > 300) continue;
        const owners = parts.slice(1).filter((o) => OWNER_RE.test(o)).slice(0, MAX_OWNERS);
        rules.push({ pattern, owners });
        if (rules.length >= MAX_RULES) break;
    }
    return rules;
}

/** `*` and `?` inside ONE path segment. Iterative two-pointer: no backtracking explosion. */
function segmentMatches(pattern: string, text: string): boolean {
    let p = 0, t = 0, star = -1, mark = 0;
    while (t < text.length) {
        if (p < pattern.length && (pattern[p] === "?" || pattern[p] === text[t])) { p++; t++; }
        else if (p < pattern.length && pattern[p] === "*") { star = p++; mark = t; }
        else if (star >= 0) { p = star + 1; t = ++mark; }
        else return false;
    }
    while (p < pattern.length && pattern[p] === "*") p++;
    return p === pattern.length;
}

const MAX_PATH = 1000;

/**
 * GitHub CODEOWNERS pattern semantics on path SEGMENTS, with memoisation:
 * O(pattern segments × path segments), whatever the pattern. (A regex built
 * from `**` once took 37 s on a hostile pattern; this cannot.)
 */
function patternMatches(pattern: string, rawPath: string): boolean {
    if (rawPath.length > MAX_PATH) return false;
    const anchored = pattern.startsWith("/");
    const dir = pattern.endsWith("/");
    const body = pattern.slice(anchored ? 1 : 0, dir ? -1 : undefined);
    const pSegs = body.split("/").filter((x) => x !== "");
    if (pSegs.length === 0) return false;
    const segs = rawPath.split("/").filter((x) => x !== "");
    const rooted = anchored || body.includes("/");
    // "docs/internal" owns what is under it; "*.md" names a file.
    const subtree = dir || !/\.[A-Za-z0-9]{1,20}$/.test(pSegs[pSegs.length - 1]);
    const memo = new Map<number, boolean>();
    const width = segs.length + 1;
    const walk = (pi: number, si: number): boolean => {
        const key = pi * width + si;
        const hit = memo.get(key);
        if (hit !== undefined) return hit;
        let result: boolean;
        if (pi === pSegs.length) result = si === segs.length || (subtree && si < segs.length);
        else if (pSegs[pi] === "**") result = walk(pi + 1, si) || (si < segs.length && walk(pi, si + 1));
        else result = si < segs.length && segmentMatches(pSegs[pi], segs[si]) && walk(pi + 1, si + 1);
        memo.set(key, result);
        return result;
    };
    if (rooted) return walk(0, 0);
    for (let start = 0; start < segs.length; start++) if (walk(0, start)) return true;
    return false;
}

/** The owners of `path` per the rules, or null when no rule with owners matches. */
export function ownersForPath(rules: OwnerRule[] | null | undefined, path: string): string[] | null {
    if (!rules?.length) return null;
    const clean = path.replace(/^\/+/, "");
    let hit: OwnerRule | null = null;
    for (const r of rules) {
        if (patternMatches(r.pattern, clean)) hit = r;
    }
    return hit && hit.owners.length ? hit.owners : null;
}

/**
 * Owner labels that come from cloud tags (security review L5).
 *
 * DECISION. A cloud "owner"/"team" tag is free text and is often an e-mail
 * address, which is personal data. The "possible owner" hint is shown to every
 * workspace member and the tag is kept in the (server-only) object facts, so:
 *  - an e-mail-shaped value is NEVER stored as the suggested owner label and is
 *    never shown; the hint is dropped (same rule as CODEOWNERS e-mails, which
 *    `parseCodeowners` already drops);
 *  - in the stored object facts it is replaced by the fixed marker
 *    `EMAIL_OWNER_MARKER`, which is enough for the posture rule "has an owner
 *    tag" without keeping the address;
 *  - handles, @org/team names and plain team names (e.g. "platform-ml") are
 *    kept as before.
 * Nothing here logs: callers must not put the raw tag in logs, audit or the
 * timeline. Existing rows written before this change are not rewritten.
 */
export type OwnerLabelKind = "handle" | "team" | "label" | "email";

export const EMAIL_OWNER_MARKER = "(e-mail owner)";
const EMAIL_RE = /[^\s@<>()[\],;:"']+@[^\s@<>()[\],;:"']+\.[A-Za-z]{2,}/;

export function classifyOwnerLabel(raw: string | null | undefined): { value: string; kind: OwnerLabelKind } | null {
    const v = (raw ?? "").trim().slice(0, 256);
    if (!v) return null;
    if (EMAIL_RE.test(v)) return { value: EMAIL_OWNER_MARKER, kind: "email" };
    if (OWNER_RE.test(v)) return { value: v, kind: v.includes("/") ? "team" : "handle" };
    return { value: v, kind: "label" };
}

/** What may be stored in connector facts: the value, or the marker for e-mails. */
export const storableOwnerTag = (raw: string | null | undefined): string | null => classifyOwnerLabel(raw)?.value ?? null;

/** What may be shown as a suggested owner: null for e-mails. */
export function displayableOwnerLabel(raw: string | null | undefined): string | null {
    const c = classifyOwnerLabel(raw);
    return c && c.kind !== "email" ? c.value : null;
}
