/**
 * Path canonicalisation for the runtime policy. A tool call names a path the way
 * the agent wrote it (`../x`, `C:\proj\..\other`, `/project/./a/../../b`); the
 * policy must decide on where that path really points, not on its spelling.
 *
 * Pure string work, no filesystem access and no `node:path` (which follows the
 * platform the SERVER runs on, not the one the agent runs on). Symlinks cannot
 * be resolved here: a link inside the project that points outside it is read as
 * inside. That limit belongs to the local permission rules / the sandbox.
 */

export type PathRoot =
    | { kind: "posix" }
    | { kind: "drive"; drive: string }
    | { kind: "unc"; host: string; share: string }
    | { kind: "home" };

export interface ResolvedPath {
    root: PathRoot;
    /** Segments after the root, `.` and `..` already applied. Case is preserved. */
    segments: string[];
}

export type Located =
    /** Inside the project; `rel` is the canonical path below the project root (empty = the root itself). */
    | { where: "inside"; rel: string[] }
    /** Somewhere else, or not decidable (drive-relative, home, other drive): always treated as outside. */
    | { where: "outside"; resolved: ResolvedPath | null };

/** Windows file names compare without case; POSIX ones are kept exact (the safe side for "is it inside?"). */
const fold = (root: PathRoot, s: string) => (root.kind === "drive" || root.kind === "unc" ? s.toLowerCase() : s);

/** Applies `.` and `..`; `..` at an absolute root stays at the root, like the OS does. For relative input, counts the `..` that climb out. */
function applyDots(parts: string[], absolute: boolean): { segments: string[]; escapes: number } {
    const out: string[] = [];
    let escapes = 0;
    for (const part of parts) {
        if (part === "" || part === ".") continue;
        if (part === "..") {
            if (out.length) out.pop();
            else if (!absolute) escapes++;
            continue;
        }
        out.push(part);
    }
    return { segments: out, escapes };
}

/**
 * `\` → `/`, quotes off, and the Win32 `\\?\` / `\\.\` prefixes reduced to the plain path they wrap. Only when a drive or
 * `UNC\` follows: `//./x` on POSIX is just `/x`, so it must not be rewritten into a path relative to the project.
 */
function toSlashes(raw: string): string {
    let p = raw.trim().replace(/^["']|["']$/g, "").replace(/\\/g, "/");
    p = p.replace(/^\/\/[?.]\/UNC\//i, "//").replace(/^\/\/[?.]\/(?=[A-Za-z]:(\/|$))/, "");
    return p;
}

/** Win32 ignores trailing dots and spaces in a name and `name:stream` is the same file: `.env.`, `.env ` and `.env::$DATA` are `.env`. */
const winName = (s: string) => (s === "." || s === ".." ? s : s.replace(/:.*$/, "").replace(/[. ]+$/, ""));

/**
 * Parses an ABSOLUTE path. Returns null for what is not absolute (relative paths)
 * and for `C:file` (drive-relative: depends on a per-drive working directory we cannot see).
 */
export function parseAbsolute(raw: string): ResolvedPath | null | "drive-relative" {
    const p = toSlashes(raw);
    let m = /^([A-Za-z]):(\/|$)/.exec(p);
    if (m) return { root: { kind: "drive", drive: m[1].toLowerCase() }, segments: applyDots(p.slice(m[0].length).split("/").map(winName), true).segments };
    if (/^[A-Za-z]:/.test(p)) return "drive-relative";
    if (p.startsWith("//") && !p.startsWith("///")) {
        const [host = "", share = "", ...rest] = p.slice(2).split("/");
        if (host) return { root: { kind: "unc", host: host.toLowerCase(), share: share.toLowerCase() }, segments: applyDots(rest.map(winName), true).segments };
    }
    m = /^~(\/|$)/.exec(p);
    if (m) return { root: { kind: "home" }, segments: applyDots(p.slice(m[0].length).split("/"), true).segments };
    if (p.startsWith("/")) return { root: { kind: "posix" }, segments: applyDots(p.split("/"), true).segments };
    return null;
}

const sameRoot = (a: PathRoot, b: PathRoot) =>
    a.kind === b.kind &&
    (a.kind !== "drive" || a.drive === (b as typeof a).drive) &&
    (a.kind !== "unc" || (a.host === (b as typeof a).host && a.share === (b as typeof a).share));

/**
 * Where `path` points relative to the project root `cwd`.
 * - Relative paths are resolved against `cwd`; a relative path that climbs above it is outside.
 * - Absolute paths are inside only when they share the root's volume and have its segments as a prefix
 *   (compared segment by segment, so `/project-evil` is not inside `/project`).
 * - Without a usable `cwd`, absolute paths are outside and relative ones are judged by whether they climb.
 */
export function locate(path: string, cwd: string | null | undefined): Located {
    const abs = parseAbsolute(path);
    if (abs === "drive-relative") return { where: "outside", resolved: null };
    const rootAbs = typeof cwd === "string" && cwd ? parseAbsolute(cwd) : null;
    const root = rootAbs && rootAbs !== "drive-relative" && rootAbs.root.kind !== "home" ? rootAbs : null;

    if (abs === null) {
        const parts = toSlashes(path).split("/");
        if (root) return underRoot({ root: root.root, segments: applyDots([...root.segments, ...parts], true).segments }, root);
        // No project root to resolve against: inside unless it climbs out.
        const { segments, escapes } = applyDots(parts, false);
        return escapes ? { where: "outside", resolved: null } : { where: "inside", rel: segments };
    }
    if (!root) return { where: "outside", resolved: abs };
    return underRoot(abs, root);
}

/** Git Bash / MSYS spell `C:\\x` as `/c/x`. */
function msysToDrive(p: ResolvedPath): ResolvedPath | null {
    const [first, ...rest] = p.segments;
    return p.root.kind === "posix" && first && /^[A-Za-z]$/.test(first) ? { root: { kind: "drive", drive: first.toLowerCase() }, segments: rest } : null;
}

/**
 * The (path, root) pairs the two could plausibly mean when they are spelled for different platforms:
 * `/c/x` is `C:\x` under Git Bash, and a drive-less `\x` is on the working directory's drive. A path counts as
 * inside only when EVERY plausible reading is inside; no reading at all means another volume, hence outside.
 */
function readings(abs: ResolvedPath, root: ResolvedPath): Array<[ResolvedPath, ResolvedPath]> {
    if (sameRoot(abs.root, root.root)) return [[abs, root]];
    const out: Array<[ResolvedPath, ResolvedPath]> = [];
    if (abs.root.kind === "posix" && root.root.kind === "drive") {
        const m = msysToDrive(abs);
        // `/c/...` under a `C:` working directory is Git Bash's spelling; a real `C:\c\...` folder is far less likely.
        if (m && sameRoot(m.root, root.root)) out.push([m, root]);
        else {
            if (m) out.push([m, root]);
            out.push([{ root: root.root, segments: abs.segments }, root]);
        }
    } else if (abs.root.kind === "drive" && root.root.kind === "posix") {
        const m = msysToDrive(root);
        if (m) out.push([abs, m]);
    }
    return out.filter(([a, r]) => sameRoot(a.root, r.root));
}

function underRoot(abs: ResolvedPath, root: ResolvedPath): Located {
    const pairs = readings(abs, root);
    if (!pairs.length) return { where: "outside", resolved: abs };
    const results = pairs.map(([a, r]) => {
        const k = r.segments.length;
        const same = a.segments.length >= k && r.segments.every((seg, i) => fold(r.root, a.segments[i]) === fold(r.root, seg));
        return same ? a.segments.slice(k) : null;
    });
    return results.every((r) => r !== null) ? { where: "inside", rel: results[0] as string[] } : { where: "outside", resolved: abs };
}

/** The canonical, slash-separated spelling of a path, for matching secret and system locations. Relative paths keep their shape. */
export function canonicalString(path: string): string {
    const abs = parseAbsolute(path);
    if (abs === "drive-relative") return toSlashes(path);
    if (abs === null) {
        const { segments, escapes } = applyDots(toSlashes(path).split("/"), false);
        return [...Array(escapes).fill(".."), ...segments].join("/");
    }
    const head = abs.root.kind === "home" ? "~" : abs.root.kind === "drive" ? `${abs.root.drive}:` : abs.root.kind === "unc" ? `//${abs.root.host}/${abs.root.share}` : "";
    const out = `${head}/${abs.segments.join("/")}`;
    return out.length > 1 ? out.replace(/\/+$/, "") : out;
}

/** The program a command word names: directory and Windows extension dropped (`C:\x\curl.EXE` → `curl`). */
export function programBase(token: string): string {
    const last = token.replace(/^["']|["']$/g, "").split(/[\\/]/).pop() ?? "";
    return /\.(exe|cmd|bat|com)$/i.test(last) ? last.replace(/\.(exe|cmd|bat|com)$/i, "").toLowerCase() : last;
}
