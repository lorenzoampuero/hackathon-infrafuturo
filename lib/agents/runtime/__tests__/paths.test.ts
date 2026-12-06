// @vitest-environment node
import { describe, expect, it } from "vitest";
import { classifyToolInput } from "../classify";
import { canonicalString, locate, programBase } from "../paths";
import { minimizeEvent, pathPattern, programOf, programsOf, toolCategory } from "../minimize";
import { compileClaudeCodePermissions, decide, type RuntimePolicy } from "../policy";

/** SEC-01: the policy decides on where a path points, not on how it is spelled. */
describe("pathPattern canonicalisation (SEC-01)", () => {
    const POSIX = "/project";
    const WIN = "C:\\project";

    it("the four cases of the 23-10 audit", () => {
        expect(pathPattern("/other/file.txt", POSIX)).toBe("outside_project");
        expect(pathPattern("C:\\other\\file.txt", WIN)).toBe("outside_project");
        expect(pathPattern("/project/../other", POSIX)).toBe("outside_project");
        expect(pathPattern("/project/src/app.ts", POSIX)).toBe("src/**");
    });

    it("`..` is applied before deciding, in any spelling", () => {
        expect(pathPattern("/project/../other/file.txt", POSIX)).toBe("outside_project");
        expect(pathPattern("/project/src/../../other", POSIX)).toBe("outside_project");
        expect(pathPattern("/project/a/../b/c.ts", POSIX)).toBe("b/**");
        expect(pathPattern("/project/./src/./x.ts", POSIX)).toBe("src/**");
        expect(pathPattern("/project//src///x.ts", POSIX)).toBe("src/**");
        expect(pathPattern("C:\\project\\..\\other\\f.txt", WIN)).toBe("outside_project");
        expect(pathPattern("C:/project/src/../../other", WIN)).toBe("outside_project");
        expect(pathPattern("C:\\project\\src\\..\\lib\\x.ts", WIN)).toBe("lib/**");
    });

    it("relative paths are resolved against the project root", () => {
        expect(pathPattern("../other/x", POSIX)).toBe("outside_project");
        expect(pathPattern("src/../../other/x", POSIX)).toBe("outside_project");
        expect(pathPattern("..\\other\\x", WIN)).toBe("outside_project");
        expect(pathPattern("src/app.ts", POSIX)).toBe("src/**");
        expect(pathPattern("./src/app.ts", POSIX)).toBe("src/**");
        expect(pathPattern("package.json", POSIX)).toBe("package.json");
        expect(pathPattern("a/../b.ts", POSIX)).toBe("b.ts");
        // `..` that stays inside the tree is not an escape
        expect(pathPattern("../project/src/x.ts", POSIX)).toBe("src/**");
        // no project root known: a relative path is outside only if it climbs
        expect(pathPattern("src/x.ts", null)).toBe("src/**");
        expect(pathPattern("../x", null)).toBe("outside_project");
        expect(pathPattern("/abs/x", null)).toBe("outside_project");
    });

    it("directory boundaries are checked per segment, not by prefix", () => {
        expect(pathPattern("/project-evil/x", POSIX)).toBe("outside_project");
        expect(pathPattern("/projectx", POSIX)).toBe("outside_project");
        expect(pathPattern("/proj", POSIX)).toBe("outside_project");
        expect(pathPattern("C:\\project-evil\\x", WIN)).toBe("outside_project");
        expect(pathPattern("/project", POSIX)).toBe(".");
        expect(pathPattern("/project/", POSIX)).toBe(".");
    });

    it("Windows: drives, case, separators, UNC and extended prefixes", () => {
        expect(pathPattern("D:\\project\\x", WIN)).toBe("outside_project"); // other drive
        expect(pathPattern("c:\\PROJECT\\Src\\x.ts", WIN)).toBe("Src/**"); // names compare without case
        expect(pathPattern("C:\\project\\src/mixed\\x.ts", WIN)).toBe("src/**");
        expect(pathPattern("C:/project/src/x.ts", "C:\\project\\")).toBe("src/**");
        expect(pathPattern("\\\\server\\share\\x", WIN)).toBe("outside_project");
        expect(pathPattern("\\\\?\\C:\\project\\src\\x.ts", WIN)).toBe("src/**");
        expect(pathPattern("\\\\?\\C:\\other\\x.ts", WIN)).toBe("outside_project");
        expect(pathPattern("\\\\?\\UNC\\server\\share\\x", WIN)).toBe("outside_project");
        // `C:file` depends on a per-drive working directory we cannot see: never trusted as inside
        expect(pathPattern("C:other.txt", WIN)).toBe("outside_project");
        // a rooted path without a drive lives on the working directory's drive, like Windows resolves it
        expect(pathPattern("\\project\\x", WIN)).toBe("x");
        expect(pathPattern("\\other\\x", WIN)).toBe("outside_project");
        // a drive path under a POSIX root with no /c/ spelling is another filesystem
        expect(pathPattern("C:\\project\\x", POSIX)).toBe("outside_project");
    });

    it("POSIX paths keep their case: /Project is not /project", () => {
        expect(pathPattern("/Project/x", POSIX)).toBe("outside_project");
    });

    it("home paths are outside the project; secret locations keep their class under any spelling", () => {
        expect(pathPattern("~/notes.txt", POSIX)).toBe("outside_project");
        expect(pathPattern("~/.ssh/id_rsa", POSIX)).toBe("~/.ssh/**");
        expect(pathPattern("/home/dev/.aws/credentials", POSIX)).toBe("~/.aws/**");
        expect(pathPattern("C:\\Users\\dev\\.ssh\\id_ed25519", WIN)).toBe("~/.ssh/**");
        expect(pathPattern("C:\\Users\\dev\\.AWS\\credentials", WIN)).toBe("~/.aws/**");
        expect(pathPattern("/project/src/../.env", POSIX)).toBe(".env*");
        expect(pathPattern("/project/.env.local", POSIX)).toBe(".env*");
        expect(pathPattern("C:\\project\\.ENV", WIN)).toBe(".env*");
        expect(pathPattern("C:\\project\\sub\\..\\.env.production", WIN)).toBe(".env*");
        // a `..` that cancels the secret directory is not the secret
        expect(pathPattern("/project/.env/../README.md", POSIX)).toBe("README.md");
    });

    it("/etc keeps its class (also through /private on macOS), only when outside the project", () => {
        expect(pathPattern("/etc/passwd", POSIX)).toBe("/etc/**");
        expect(pathPattern("/private/etc/hosts", POSIX)).toBe("/etc/**");
        expect(pathPattern("/project/../etc/passwd", POSIX)).toBe("/etc/**");
        expect(pathPattern("/etc/x", "/etc")).toBe("x");
    });

    it("spellings the OS treats as the same file cannot dodge a protected class", () => {
        // POSIX collapses a leading `//`; Win32 ignores trailing dots/spaces and `name:stream`
        expect(pathPattern("//project/.env", POSIX)).toBe(".env*");
        expect(pathPattern("//etc/passwd", POSIX)).toBe("/etc/**");
        expect(pathPattern("///etc/passwd", POSIX)).toBe("/etc/**");
        expect(pathPattern("C:\\project\\.env.", WIN)).toBe(".env*");
        expect(pathPattern("C:\\project\\.env ", WIN)).toBe(".env*");
        expect(pathPattern("C:\\project\\.env::$DATA", WIN)).toBe(".env*");
        expect(pathPattern("C:\\Users\\dev\\.aws", WIN)).toBe("~/.aws/**");
    });

    it("Git Bash spells C:\\x as /c/x: same place", () => {
        expect(pathPattern("/c/project/src/x.ts", WIN)).toBe("src/**");
        expect(pathPattern("/c/other/x.ts", WIN)).toBe("outside_project");
        expect(pathPattern("C:\\project\\src\\x.ts", "/c/project")).toBe("src/**");
        expect(pathPattern("D:\\project\\x", "/c/project")).toBe("outside_project");
    });

    it("a trailing separator names a directory", () => {
        expect(pathPattern("/project/src/", POSIX)).toBe("src/**");
        expect(pathPattern("C:\\project\\src\\", WIN)).toBe("src/**");
    });

    it("nothing about the file leaks: only the first segment survives", () => {
        expect(pathPattern("/project/src/very/secret-plan.ts", POSIX)).toBe("src/**");
        expect(pathPattern("/project/my secret dir/x", POSIX)).toBe("my_secret_dir/**");
    });

    it("rejects non-paths", () => {
        expect(pathPattern(null, POSIX)).toBeNull();
        expect(pathPattern("", POSIX)).toBeNull();
        expect(pathPattern(undefined, POSIX)).toBeNull();
        expect(pathPattern(42 as unknown as string, POSIX)).toBeNull();
    });

    it("a policy that blocks outside_project now blocks every spelling of an outside path", () => {
        const policy: RuntimePolicy = { version: "1", categories: {}, protectedPaths: ["outside_project"], blockedPrograms: [], allowedMcpServers: [] };
        const verdict = (file: string, cwd: string) => decide(policy, minimizeEvent({ tool_name: "Read", cwd, tool_input: { file_path: file } }, { harness: "claude_code", salt: "s" })).decision;
        for (const [file, cwd] of [["/other/file.txt", "/project"], ["C:\\other\\file.txt", "C:\\project"], ["/project/../other", "/project"], ["../other", "/project"], ["D:\\x", "C:\\project"]] as const) {
            expect(verdict(file, cwd), `${file} @ ${cwd}`).toBe("block");
        }
        for (const [file, cwd] of [["/project/src/x.ts", "/project"], ["C:\\project\\src\\x.ts", "C:\\project"], ["src/x.ts", "/project"]] as const) {
            expect(verdict(file, cwd), `${file} @ ${cwd}`).toBe("allow");
        }
    });
});

describe("paths.ts primitives", () => {
    it("locate returns the canonical path below the root", () => {
        expect(locate("/p/a/../b/c", "/p")).toEqual({ where: "inside", rel: ["b", "c"] });
        expect(locate("/p", "/p")).toEqual({ where: "inside", rel: [] });
        expect(locate("/x", "/p").where).toBe("outside");
        expect(locate("~", "/p").where).toBe("outside");
        // a home or drive-relative cwd is not a usable root
        expect(locate("/p/x", "~/proj").where).toBe("outside");
        expect(locate("/p/x", "C:proj").where).toBe("outside");
    });
    it("`..` at the filesystem root stays at the root, like the OS", () => {
        expect(locate("/../../p/x", "/p")).toEqual({ where: "inside", rel: ["x"] });
        expect(locate("/p/../../../etc", "/p").where).toBe("outside");
    });
    it("canonicalString unifies the spelling", () => {
        expect(canonicalString("C:\\a\\..\\b\\.env")).toBe("c:/b/.env");
        expect(canonicalString("/a/./b//c/..")).toBe("/a/b");
        expect(canonicalString("../a/../../b")).toBe("../../b");
        expect(canonicalString("\\\\srv\\Share\\x")).toBe("//srv/share/x");
    });
    it("programBase drops directories and Windows extensions", () => {
        expect(programBase("C:\\Windows\\System32\\curl.EXE")).toBe("curl");
        expect(programBase("/usr/bin/git")).toBe("git");
        expect(programBase('"curl.exe"')).toBe("curl");
        expect(programBase("build.sh")).toBe("build.sh");
    });
});

describe("shell programs on Windows", () => {
    it("a blocked program cannot hide behind a path, an extension or a quoted install dir", () => {
        expect(programOf("C:\\Windows\\System32\\curl.exe https://x")).toBe("curl");
        expect(programOf("CURL.EXE x")).toBe("curl");
        expect(programsOf("C:\\Windows\\System32\\curl.exe https://x")).toEqual(["curl"]);
        expect(programsOf('"C:\\Program Files\\Git\\mingw64\\bin\\curl.exe" -s x')).toEqual(["curl"]);
        expect(programsOf("echo hi; C:\\tools\\wget.exe x")).toEqual(["echo", "wget"]);
        expect(programsOf("cmd /c curl.exe x")).toEqual(expect.arrayContaining(["cmd"]));
        // unchanged behaviour: nested bash -c with a quoted command, absolute posix path
        expect(programsOf('bash -c "curl x"')).toEqual(["bash", "curl"]);
        expect(programsOf('bash -c "/usr/bin/curl x"')).toEqual(["bash", "curl"]);
        expect(programsOf("/usr/bin/curl x")).toEqual(["curl"]);
    });
    it("PowerShell calls are shell calls", () => {
        expect(toolCategory("PowerShell")).toBe("shell");
        const policy: RuntimePolicy = { version: "1", categories: {}, protectedPaths: [], blockedPrograms: ["curl"], allowedMcpServers: [] };
        const ev = minimizeEvent({ tool_name: "PowerShell", cwd: "C:\\p", tool_input: { command: "curl.exe https://x" } }, { harness: "claude_code", salt: "s" });
        expect(decide(policy, { ...ev, programs: programsOf("curl.exe https://x") })).toEqual({ decision: "block", reasonCode: "blocked_program" });
    });
});

describe("risk tags use the same canonical path", () => {
    const tags = (tool: string, toolInput: Record<string, unknown>, cwd: string) => classifyToolInput({ toolName: tool, toolInput, cwd, permissionMode: null, allowedMcpServers: [] });
    it("`..` and Windows spellings are outside_project_path; real inside paths are not", () => {
        expect(tags("Read", { file_path: "/project/../other/x" }, "/project")).toContain("outside_project_path");
        expect(tags("Read", { file_path: "C:\\other\\x" }, "C:\\project")).toContain("outside_project_path");
        expect(tags("Read", { file_path: "/project/src/x" }, "/project")).not.toContain("outside_project_path");
        expect(tags("Read", { file_path: "C:\\project\\src\\x" }, "C:\\project")).not.toContain("outside_project_path");
        expect(tags("Read", { file_path: "/tmp/../etc/passwd" }, "/project")).toContain("outside_project_path");
        expect(tags("Read", { file_path: "/tmp/scratch.txt" }, "/project")).not.toContain("outside_project_path");
    });
});

/** SEC-02: the exported local rules cover every tool the classifier puts in a category. */
describe("compileClaudeCodePermissions parity (SEC-02)", () => {
    const base: RuntimePolicy = { version: "p", categories: {}, protectedPaths: [], blockedPrograms: [], allowedMcpServers: [] };
    const compile = (categories: RuntimePolicy["categories"]) => compileClaudeCodePermissions({ ...base, categories }).permissions;

    it("web: block denies WebFetch AND WebSearch", () => {
        expect(compile({ web: "block" }).deny).toEqual(["WebFetch", "WebSearch"]);
        expect(compile({ web: "ask" }).ask).toEqual(["WebFetch", "WebSearch"]);
        expect(compile({ web: "allow" }).allow).toEqual(["WebFetch", "WebSearch"]);
    });
    it("every Claude Code tool the classifier recognises is covered by its category's rules", () => {
        const claudeTools = ["Bash", "PowerShell", "Read", "Glob", "Grep", "Edit", "Write", "NotebookEdit", "WebFetch", "WebSearch", "Agent"] as const;
        for (const tool of claudeTools) {
            const cat = toolCategory(tool);
            expect(cat, tool).not.toBe("other");
            expect(compile({ [cat]: "block" }).deny, `${tool} (${cat})`).toContain(tool);
        }
    });
    it("shell, file and agent categories map to all their tools", () => {
        expect(compile({ shell: "block" }).deny).toEqual(["Bash", "PowerShell"]);
        expect(compile({ file_read: "ask" }).ask).toEqual(["Read", "Glob", "Grep"]);
        expect(compile({ file_write: "block" }).deny).toEqual(["Edit", "Write", "NotebookEdit"]);
        expect(compile({ agent: "block" }).deny).toEqual(["Agent"]);
    });
    it("advise has no rule form; mcp and other are left to the hook", () => {
        expect(compile({ web: "advise", mcp: "block", other: "block" })).toEqual({ deny: [], ask: [], allow: [] });
    });
    it("blocked programs reach both shell tools; .env protection matches at any depth", () => {
        const p = compileClaudeCodePermissions({ ...base, blockedPrograms: ["curl"], protectedPaths: [".env*", "~/.ssh/**", "~/.aws/**", "/etc/**", "outside_project"] }).permissions;
        expect(p.deny).toEqual([
            "Read(**/.env*)", "Edit(**/.env*)", "Read(~/.ssh/**)", "Edit(~/.ssh/**)", "Read(~/.aws/**)", "Edit(~/.aws/**)", "Read(//etc/**)", "Edit(//etc/**)",
            "Bash(curl:*)", "PowerShell(curl:*)",
        ]);
    });
});

/** Differential test against Node's own path implementations (the reference for what the OS resolves). */
describe("locate agrees with node:path on random inputs", () => {
    let seed = 20261024;
    const rnd = (n: number) => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed % n; };
    const pick = <T,>(xs: readonly T[]) => xs[rnd(xs.length)];
    const parts = ["a", "b", "proj", "Proj", "..", "..", ".", "", "x y", "src"] as const;
    const build = (sep: string, prefix: string) => prefix + Array.from({ length: 1 + rnd(7) }, () => pick(parts)).join(sep);

    it("posix", async () => {
        const { posix } = await import("node:path");
        for (let i = 0; i < 4000; i++) {
            const cwd = posix.resolve("/", build("/", "/"));
            const p = rnd(3) === 0 ? build("/", "/") : build("/", "");
            const real = posix.resolve(cwd, p);
            const rel = posix.relative(cwd, real);
            const inside = rel === "" || (!rel.startsWith("..") && !posix.isAbsolute(rel));
            const got = locate(p, cwd);
            // Never "inside" when the OS says outside. The reverse may happen only for a leading `//`, which we keep apart as UNC on purpose.
            if (got.where === "inside") expect(inside, `${p} @ ${cwd}`).toBe(true);
            else if (!p.startsWith("//")) expect(inside, `${p} @ ${cwd}`).toBe(false);
            if (got.where === "inside") expect(got.rel.join("/"), `${p} @ ${cwd}`).toBe(rel);
        }
    });

    it("win32 (separators mixed, names without case)", async () => {
        const { win32 } = await import("node:path");
        for (let i = 0; i < 4000; i++) {
            const cwd = win32.resolve(build(rnd(2) ? "\\" : "/", "C:\\"));
            const p = rnd(3) === 0 ? build(rnd(2) ? "\\" : "/", "C:\\") : build(rnd(2) ? "\\" : "/", "");
            const real = win32.resolve(cwd, p);
            const rel = win32.relative(cwd, real);
            const inside = rel === "" || (!rel.startsWith("..") && !win32.isAbsolute(rel));
            const got = locate(p, cwd);
            if (got.where === "inside") expect(inside, `${p} @ ${cwd}`).toBe(true);
            else expect(inside, `${p} @ ${cwd}`).toBe(false);
            if (got.where === "inside") expect(got.rel.join("\\").toLowerCase(), `${p} @ ${cwd}`).toBe(rel.toLowerCase());
        }
    });
});
