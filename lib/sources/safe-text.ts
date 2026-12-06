/**
 * Linear-time text helpers for UNTRUSTED repository content.
 *
 * A comment-stripping regex such as /\s+#.*$/ backtracks quadratically on a
 * line made of many whitespace runs: one crafted 512 KB file could hold the
 * shared worker for minutes. These helpers scan once, and cap how much of a
 * line is ever looked at.
 */

/** Longest line any parser looks at. Real configuration lines are far shorter. */
export const MAX_LINE = 2000;

/** Cut a trailing `# comment` (a "#" that follows whitespace). Linear. */
export function stripHashComment(raw: string): string {
    const line = raw.length > MAX_LINE ? raw.slice(0, MAX_LINE) : raw;
    for (let i = 1; i < line.length; i++) {
        if (line.charCodeAt(i) === 35 /* # */) {
            const prev = line.charCodeAt(i - 1);
            if (prev === 32 || prev === 9 || prev === 11 || prev === 12 || prev === 13 || prev === 160) return line.slice(0, i).trimEnd();
        }
    }
    return line;
}

/** Remove whole-line `// comments` (JSONC) without touching anything else. Linear. */
export function stripLineComments(text: string): string {
    if (!text.includes("//")) return text;
    return text.split("\n").map((l) => (l.trimStart().startsWith("//") ? "" : l)).join("\n");
}
