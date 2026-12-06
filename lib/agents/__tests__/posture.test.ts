import { describe, expect, it } from "vitest";
import { looksLikeSecret, parseAgentFile, redactPattern, workflowAgentFacts } from "../configs";
import { diffPosture, evaluatePosture, mergePosture, postureFingerprint } from "../posture";
import { extractFacts } from "@/lib/discovery/extract";

const SECRET = "sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789";

describe("agent configuration facts are redacted shapes, never values", () => {
    it("Claude Code settings: mode, patterns, hooks, env NAMES; secrets counted not kept", () => {
        const text = JSON.stringify({
            permissions: { defaultMode: "bypassPermissions", allow: ["Bash(npm run test:*)", "Bash", `WebFetch(domain:x.com?token=${SECRET})`], deny: ["Read(./.env)"] },
            env: { ANTHROPIC_API_KEY: SECRET, NODE_ENV: "test" },
            hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "/usr/local/bin/guard --token abc" }, { type: "http", url: "https://hooks.example.com/x?k=1" }] }] },
            model: "claude-sonnet",
        });
        const f = parseAgentFile(".claude/settings.json", text);
        expect(f).toMatchObject({ kind: "claude_settings", permissionMode: "bypassPermissions", envNames: ["ANTHROPIC_API_KEY", "NODE_ENV"], literalSecrets: 1, model: "claude-sonnet" });
        expect(f.hooks).toEqual([{ event: "PreToolUse", type: "command" }, { event: "PreToolUse", type: "http", host: "hooks.example.com" }]);
        const json = JSON.stringify(f);
        expect(json).not.toContain(SECRET);
        expect(json).not.toContain("guard --token");
        expect(json).not.toContain("NODE_ENV\":\"test");
    });

    it("MCP servers: launcher, package, host; never arguments, paths or env values", () => {
        const text = JSON.stringify({ mcpServers: {
            github: { command: "npx", args: ["-y", "@modelcontextprotocol/server-github"], env: { GITHUB_PERSONAL_ACCESS_TOKEN: "ghp_abcdefghijklmnopqrstuvwxyz0123456789" } },
            db: { command: "uvx", args: ["mcp-server-postgres@1.2.0", "postgresql://user:pass@host/db"] },
            remote: { type: "http", url: "https://mcp.vendor.example/sse?api_key=zzz" },
        } });
        const f = parseAgentFile(".mcp.json", text);
        expect(f.mcpServers).toEqual([
            { name: "github", transport: "stdio", launcher: "npx", package: "@modelcontextprotocol/server-github", pinned: false, envNames: ["GITHUB_PERSONAL_ACCESS_TOKEN"] },
            { name: "db", transport: "stdio", launcher: "uvx", package: "mcp-server-postgres@1.2.0", pinned: true, envNames: [] },
            { name: "remote", transport: "http", host: "mcp.vendor.example", envNames: [] },
        ]);
        expect(f.literalSecrets).toBe(2);
        expect(JSON.stringify(f)).not.toMatch(/ghp_|pass@host|api_key=zzz/);
    });

    it("Codex config.toml, Aider and instruction files", () => {
        const codex = parseAgentFile(".codex/config.toml", 'model = "gpt-5"\napproval_policy = "never"\nsandbox_mode = "danger-full-access"\n\n[mcp_servers.docs]\ncommand = "npx"\nargs = ["docs-mcp"]\n');
        expect(codex).toMatchObject({ kind: "codex_config", model: "gpt-5", approvalPolicy: "never", sandboxMode: "danger-full-access" });
        expect(codex.mcpServers?.[0]).toMatchObject({ name: "docs", launcher: "npx", package: "docs-mcp" });
        expect(parseAgentFile(".aider.conf.yml", "model: gpt-4o\nyes-always: true\n")).toMatchObject({ model: "gpt-4o", autoApprove: true });
        expect(parseAgentFile("CLAUDE.md", "Use pnpm.")).toEqual({ kind: "instructions", sizeBucket: "small" });
    });

    it("workflow triggers and write permissions", () => {
        const w = workflowAgentFacts("on:\n  pull_request_target:\n  issue_comment:\n    types: [created]\npermissions:\n  contents: write\n  pull-requests: write\n  issues: read\njobs: {}\n");
        expect(w).toEqual({ triggers: ["pull_request_target", "issue_comment"], writePermissions: ["contents", "pull-requests"] });
        expect(workflowAgentFacts("on: [push, pull_request]\npermissions: write-all\n")).toEqual({ triggers: ["push", "pull_request"], writePermissions: ["write-all"] });
    });

    it("secret heuristics and pattern redaction", () => {
        expect(looksLikeSecret(SECRET)).toBe(true);
        expect(looksLikeSecret("${GITHUB_TOKEN}")).toBe(false);
        expect(looksLikeSecret("production")).toBe(false);
        expect(redactPattern(`Bash(curl -H x ${SECRET})`)).toBe("Bash(curl -H x [redacted])");
        expect(redactPattern("x".repeat(500)).length).toBeLessThanOrEqual(120);
    });
});

describe("redactPattern: credential shapes beyond token formats (L4)", () => {
    it("redacts URL userinfo", () => {
        const out = redactPattern("Bash(psql postgres://admin:hunter2pw@db.internal:5432/app)");
        expect(out).not.toContain("hunter2pw");
        expect(out).not.toContain("admin:");
        expect(out).toContain("postgres://[redacted]@db.internal");
        expect(redactPattern("WebFetch(https://tok123abc@example.com/x)")).toBe("WebFetch(https://[redacted]@example.com/x)");
    });

    it("redacts Authorization headers and Bearer values", () => {
        expect(redactPattern("Bash(curl -H 'Authorization: Bearer abc123def456ghi')")).not.toMatch(/abc123def456ghi/);
        expect(redactPattern("Authorization: Basic dXNlcjpwdw==")).toBe("Authorization: [redacted]");
        expect(redactPattern("curl -H Bearer abcdefgh12345678")).toBe("curl -H Bearer [redacted]");
    });

    it("redacts name=value forms for pass/password/secret/token/key", () => {
        for (const raw of ["Bash(PASSWORD=s3cretvalue run.sh)", "Bash(DB_PASS=abc123 run)", "Bash(API_KEY=zzz999 npm start)", "Bash(my_secret='two words' x)", "x token=abcdef"]) {
            const out = redactPattern(raw);
            expect(out).toContain("[redacted]");
            expect(out).not.toMatch(/s3cretvalue|abc123|zzz999|two words|abcdef/);
        }
    });

    it("leaves normal patterns untouched", () => {
        for (const ok of ["Bash(npm run test:*)", "Read(./src/**)", "Bash(git status)", "WebFetch(domain:docs.github.com)", "Bash(npm run lint -- --fix)", "mcp__github__get_file_contents", "Bash(keyctl list)", "Edit(./passport/*)"]) {
            expect(redactPattern(ok)).toBe(ok);
        }
    });

    it("stays fast on hostile input", () => {
        const t = Date.now();
        redactPattern("a".repeat(100_000) + "@" + "k".repeat(100_000));
        expect(Date.now() - t).toBeLessThan(500);
    });
});

describe("posture rules, fingerprint and drift", () => {
    const file = (path: string, relevance: "agent_config" | "mcp_config" | "workflow" | "agent_instructions", text: string) => ({ path, facts: extractFacts(path, relevance, text) });
    const risky = [
        file(".claude/settings.json", "agent_config", JSON.stringify({ permissions: { defaultMode: "bypassPermissions", allow: ["Bash"] }, enableAllProjectMcpServers: true })),
        file(".mcp.json", "mcp_config", JSON.stringify({ mcpServers: { gh: { command: "npx", args: ["@modelcontextprotocol/server-github"] }, remote: { type: "http", url: "https://mcp.example.com/mcp" } } })),
        file(".github/workflows/claude.yml", "workflow", "on:\n  issue_comment:\npermissions:\n  contents: write\njobs:\n  c:\n    steps:\n      - uses: anthropics/claude-code-action@v1\n"),
        file("CLAUDE.md", "agent_instructions", "rules"),
    ];

    it("flags what an agent may do, deterministically", () => {
        const p = mergePosture("anthropic.claude_code", risky);
        const rules = evaluatePosture(p).map((i) => `${i.severity}:${i.rule}`);
        expect(rules).toEqual([
            "high:permissions_bypassed", "high:unrestricted_shell", "high:untrusted_trigger_with_write",
            "medium:all_project_mcp_enabled", "medium:remote_mcp_server", "low:unpinned_mcp_package",
        ]);
        expect(p.instructions).toEqual(["CLAUDE.md"]);
        expect(evaluatePosture(mergePosture("anthropic.claude_code", [risky[3]]))).toEqual([]);
    });

    it("the same configuration always has the same fingerprint, in any file order", () => {
        const a = postureFingerprint(mergePosture("anthropic.claude_code", risky));
        const b = postureFingerprint(mergePosture("anthropic.claude_code", [...risky].reverse()));
        expect(a).toBe(b);
        const changed = postureFingerprint(mergePosture("anthropic.claude_code", [risky[0]]));
        expect(changed).not.toBe(a);
    });

    it("drift says what changed since the approval", () => {
        const approved = mergePosture("anthropic.claude_code", [risky[3]]);
        const now = mergePosture("anthropic.claude_code", [risky[3], risky[1]]);
        expect(diffPosture(approved, now)).toEqual({ added: ["mcp:gh=@modelcontextprotocol/server-github", "mcp:remote@mcp.example.com"], removed: [] });
    });
});
