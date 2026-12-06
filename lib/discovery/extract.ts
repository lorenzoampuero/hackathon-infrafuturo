/**
 * Fencia V3 Discovery — FACTS from a repository file.
 *
 * The Source Monitor downloads a file only when its path is relevant
 * (lib/sources/relevance.ts), hands the text here, stores what this returns
 * and forgets the text. What is kept is deliberately small:
 *   - packages: only the ones the product catalogue recognises (never the
 *     customer's full dependency list), plus a count;
 *   - env templates: variable NAMES that point to an AI provider — values are
 *     never parsed (the line is cut at "=");
 *   - workflows: recognised actions, secret NAMES, recognised installs;
 *   - agent files: which coding agent the file belongs to.
 * The content is untrusted: nothing here executes, evaluates or follows it.
 *
 * Pure and deterministic. Facts carry a version (`v`) so a stored version can
 * be re-read correctly after the parsers evolve.
 */
import { stripHashComment, stripLineComments } from "@/lib/sources/safe-text";
import type { Relevance } from "@/lib/sources/types";
import { productByKey, productForAction, productForEnvVar, productForPackage, type Ecosystem } from "./catalog";
import { parseCodeowners, type OwnerRule } from "./owners";
import { parseAgentFile, workflowAgentFacts, type AgentConfigFacts, type WorkflowAgentFacts } from "@/lib/agents/configs";

export const FACTS_VERSION = 1;

/** Facts lists are capped: a crafted file cannot grow a row without bound. */
const MAX_ITEMS = 100;
const MAX_LINES = 400_000;

export type DependencyScope = "runtime" | "dev" | "optional" | "indirect";

export interface PackageFact {
    ecosystem: Ecosystem;
    name: string;
    product: string;
    scope: DependencyScope;
}

export interface NameFact {
    name: string;
    /** null: AI-shaped name the catalogue does not identify. */
    product: string | null;
}

export interface ActionFact {
    uses: string;
    product: string;
}

export interface RepoFileFacts {
    v: number;
    relevance: Relevance;
    ecosystem?: Ecosystem;
    /** How many dependencies the file declares in total (a number, never the list). */
    dependencyCount?: number;
    packages?: PackageFact[];
    envNames?: NameFact[];
    secretNames?: NameFact[];
    actions?: ActionFact[];
    /** Recognised AI tools installed or run by a workflow step. */
    installs?: PackageFact[];
    /** The coding agent a configuration or instruction file belongs to. */
    agentProduct?: string;
    /** Redacted configuration of that agent (lib/agents/configs.ts). */
    agentConfig?: AgentConfigFacts;
    /** For a workflow that runs a coding agent: its triggers and write permissions. */
    agentWorkflow?: WorkflowAgentFacts;
    /** CODEOWNERS rules: patterns and @handles / @org/teams only (emails are dropped). */
    ownerRules?: OwnerRule[];
    parseError?: boolean;
    truncated?: boolean;
}

// ── helpers ─────────────────────────────────────────────────────────────────

function fileOf(path: string): { file: string; lower: string; dir: string } {
    const parts = path.replace(/\\/g, "/").split("/");
    const file = parts[parts.length - 1] ?? "";
    return { file, lower: file.toLowerCase(), dir: parts.slice(0, -1).join("/").toLowerCase() };
}

function lines(text: string): string[] {
    const all = text.split(/\r?\n/);
    return all.length > MAX_LINES ? all.slice(0, MAX_LINES) : all;
}

function tryJson(text: string): unknown {
    try {
        return JSON.parse(text) as unknown;
    } catch {
        return undefined;
    }
}

function obj(v: unknown): Record<string, unknown> | null {
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

class PackageCollector {
    private readonly seen = new Map<string, PackageFact>();
    private total = 0;
    truncated = false;
    constructor(private readonly ecosystem: Ecosystem) {}

    add(rawName: string, scope: DependencyScope = "runtime"): void {
        const name = rawName.trim();
        if (!name || name.length > 214) return;
        this.total++;
        const product = productForPackage(this.ecosystem, name);
        if (!product) return;
        const key = name.toLowerCase();
        const prior = this.seen.get(key);
        // runtime beats dev/optional beats indirect: the strongest declaration wins.
        const rank: Record<DependencyScope, number> = { runtime: 3, optional: 2, dev: 2, indirect: 1 };
        if (prior && rank[prior.scope] >= rank[scope]) return;
        if (!prior && this.seen.size >= MAX_ITEMS) {
            this.truncated = true;
            return;
        }
        this.seen.set(key, { ecosystem: this.ecosystem, name: name.slice(0, 200), product, scope });
    }

    facts(relevance: Relevance): RepoFileFacts {
        const packages = [...this.seen.values()].sort((a, b) => a.name.localeCompare(b.name));
        return {
            v: FACTS_VERSION, relevance, ecosystem: this.ecosystem, dependencyCount: this.total,
            ...(packages.length ? { packages } : {}),
            ...(this.truncated ? { truncated: true } : {}),
        };
    }
}

/** "openai>=1.0; python_version>'3.8'" / "openai[extra]==1" → "openai". */
function pythonRequirementName(spec: string): string | null {
    const m = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(spec);
    return m ? m[1] : null;
}

/** Every "quoted" string on a line. */
function quoted(line: string): string[] {
    const out: string[] = [];
    const re = /"([^"\\]{1,300})"|'([^'\\]{1,300})'/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(line))) out.push(m[1] ?? m[2]);
    return out;
}

/** A tiny TOML walker: yields [table, key, valueText] for `key = value` lines, and array items. */
function* tomlEntries(text: string): Generator<{ table: string; key: string | null; value: string }> {
    let table = "";
    let arrayKey: string | null = null;
    for (const raw of lines(text)) {
        const line = stripHashComment(raw).trim();
        if (!line || line.startsWith("#")) continue;
        if (arrayKey) {
            for (const q of quoted(line)) yield { table, key: arrayKey, value: q };
            if (line.includes("]")) arrayKey = null;
            continue;
        }
        const header = /^\[\[?\s*([^\]]+?)\s*\]\]?$/.exec(line);
        if (header) {
            table = header[1].replace(/["']/g, "").toLowerCase();
            continue;
        }
        const kv = /^("?[^="]+"?)\s*=\s*(.*)$/.exec(line);
        if (!kv) continue;
        const key = kv[1].replace(/"/g, "").trim();
        const value = kv[2];
        if (value.startsWith("[") ) {
            for (const q of quoted(value)) yield { table, key, value: q };
            if (!value.includes("]")) arrayKey = key;
            continue;
        }
        yield { table, key, value };
    }
}

// ── npm ─────────────────────────────────────────────────────────────────────

function npmManifest(text: string, relevance: Relevance, deno = false): RepoFileFacts {
    const json = obj(tryJson(deno ? stripLineComments(text) : text));
    if (!json) return { v: FACTS_VERSION, relevance, ecosystem: "npm", parseError: true };
    const c = new PackageCollector("npm");
    const sections: Array<[string, DependencyScope]> = [["dependencies", "runtime"], ["peerDependencies", "runtime"], ["optionalDependencies", "optional"], ["devDependencies", "dev"]];
    for (const [key, scope] of sections) {
        const deps = obj(json[key]);
        if (deps) for (const name of Object.keys(deps)) c.add(name, scope);
    }
    if (deno) {
        const imports = obj(json.imports);
        for (const spec of Object.values(imports ?? {})) {
            const m = typeof spec === "string" ? /^npm:(@?[^@\s]+)(?:@|$)/.exec(spec) : null;
            if (m) c.add(m[1]);
        }
    }
    return c.facts(relevance);
}

function npmLockfile(text: string, lower: string): RepoFileFacts {
    const c = new PackageCollector("npm");
    if (lower === "package-lock.json" || lower === "npm-shrinkwrap.json") {
        const json = obj(tryJson(text));
        if (!json) return { v: FACTS_VERSION, relevance: "lockfile", ecosystem: "npm", parseError: true };
        const packages = obj(json.packages);
        if (packages) {
            for (const [key, value] of Object.entries(packages)) {
                const idx = key.lastIndexOf("node_modules/");
                if (idx < 0) continue;
                const nested = key.indexOf("node_modules/") !== idx;
                const dev = obj(value)?.dev === true;
                c.add(key.slice(idx + "node_modules/".length), nested ? "indirect" : dev ? "dev" : "runtime");
            }
        } else {
            for (const name of Object.keys(obj(json.dependencies) ?? {})) c.add(name);
        }
        return c.facts("lockfile");
    }
    if (lower === "pnpm-lock.yaml") {
        let inPackages = false;
        for (const line of lines(text)) {
            if (/^(packages|snapshots):\s*$/.test(line)) { inPackages = true; continue; }
            if (/^\S/.test(line)) { inPackages = false; continue; }
            if (!inPackages) continue;
            const m = /^ {2}['"]?\/?(@?[^@\s'"/][^@\s'"]*)@/.exec(line);
            if (m) c.add(m[1], "indirect");
        }
        return c.facts("lockfile");
    }
    if (lower === "yarn.lock") {
        for (const line of lines(text)) {
            if (/^\s|^#|^$/.test(line) || !line.endsWith(":")) continue;
            for (const part of line.slice(0, -1).split(/,\s*/)) {
                const spec = part.replace(/^"|"$/g, "");
                const at = spec.indexOf("@", spec.startsWith("@") ? 1 : 0);
                if (at > 0) c.add(spec.slice(0, at), "indirect");
            }
        }
        return c.facts("lockfile");
    }
    // bun.lock (JSONC): "packages": { "name": ["name@1.2.3", ...] }
    for (const line of lines(text)) {
        const m = /^\s*"(@?[a-z0-9][^"@]*(?:\/[^"@]+)?)":\s*\["/.exec(line);
        if (m) c.add(m[1], "indirect");
    }
    return c.facts("lockfile");
}

// ── Python ──────────────────────────────────────────────────────────────────

function pythonRequirements(text: string): RepoFileFacts {
    const c = new PackageCollector("pypi");
    for (const raw of lines(text)) {
        const line = raw.replace(/(^|\s)#.*$/, "").trim();
        if (!line || line.startsWith("-") || line.includes("://")) continue;
        const name = pythonRequirementName(line);
        if (name) c.add(name);
    }
    return c.facts("manifest");
}

function pyproject(text: string, lower: string): RepoFileFacts {
    const c = new PackageCollector("pypi");
    for (const { table, key, value } of tomlEntries(text)) {
        if (lower === "pipfile") {
            if (table === "packages" && key) c.add(key);
            else if (table === "dev-packages" && key) c.add(key, "dev");
            continue;
        }
        if (table === "project" && key === "dependencies") { const n = pythonRequirementName(value); if (n) c.add(n); continue; }
        if (table === "project.optional-dependencies") { const n = pythonRequirementName(value); if (n) c.add(n, "optional"); continue; }
        if (table === "dependency-groups") { const n = pythonRequirementName(value); if (n) c.add(n, "dev"); continue; }
        if (table === "tool.poetry.dependencies" && key && key !== "python") { c.add(key); continue; }
        if (/^tool\.poetry\.(dev-dependencies|group\.[^.]+\.dependencies)$/.test(table) && key) { c.add(key, "dev"); continue; }
        if (table === "tool.uv" && key === "dev-dependencies") { const n = pythonRequirementName(value); if (n) c.add(n, "dev"); }
    }
    return c.facts("manifest");
}

function pythonLoose(text: string): RepoFileFacts {
    // setup.py / setup.cfg / environment.yml: every requirement-shaped token.
    // Only catalogue matches are kept, so a stray string costs nothing.
    const c = new PackageCollector("pypi");
    for (const raw of lines(text)) {
        const line = raw.replace(/(^|\s)#.*$/, "");
        for (const q of quoted(line)) { const n = pythonRequirementName(q); if (n) c.add(n); }
        const listItem = /^\s*-\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*(?:[=<>!~]|$)/.exec(line);
        if (listItem) c.add(listItem[1]);
        const cfgItem = /^\s{2,}([A-Za-z0-9][A-Za-z0-9._-]*)\s*(?:[=<>!~;[]|$)/.exec(line);
        if (cfgItem) c.add(cfgItem[1]);
    }
    return c.facts("manifest");
}

function pythonLockfile(text: string, lower: string): RepoFileFacts {
    const c = new PackageCollector("pypi");
    if (lower === "pipfile.lock") {
        const json = obj(tryJson(text));
        if (!json) return { v: FACTS_VERSION, relevance: "lockfile", ecosystem: "pypi", parseError: true };
        for (const name of Object.keys(obj(json.default) ?? {})) c.add(name, "indirect");
        for (const name of Object.keys(obj(json.develop) ?? {})) c.add(name, "indirect");
        return c.facts("lockfile");
    }
    for (const line of lines(text)) {
        const m = /^name\s*=\s*"([^"]+)"/.exec(line.trim());
        if (m) c.add(m[1], "indirect");
    }
    return c.facts("lockfile");
}

// ── Go, Rust, Ruby, JVM, .NET, PHP ──────────────────────────────────────────

function goModule(text: string, lower: string): RepoFileFacts {
    const c = new PackageCollector("go");
    if (lower === "go.sum") {
        for (const line of lines(text)) {
            const m = /^(\S+)\s+v\S+\s+h1:/.exec(line);
            if (m) c.add(m[1], "indirect");
        }
        return c.facts("lockfile");
    }
    let inBlock = false;
    for (const raw of lines(text)) {
        const line = raw.trim();
        if (/^require\s*\($/.test(line)) { inBlock = true; continue; }
        if (inBlock && line === ")") { inBlock = false; continue; }
        const m = inBlock ? /^(\S+)\s+v\S+(.*)$/.exec(line) : /^require\s+(\S+)\s+v\S+(.*)$/.exec(line);
        if (m) c.add(m[1], /\/\/\s*indirect/.test(m[2]) ? "indirect" : "runtime");
    }
    return c.facts("manifest");
}

function cargo(text: string, lower: string): RepoFileFacts {
    const c = new PackageCollector("cargo");
    if (lower === "cargo.lock") {
        for (const line of lines(text)) {
            const m = /^name\s*=\s*"([^"]+)"/.exec(line.trim());
            if (m) c.add(m[1], "indirect");
        }
        return c.facts("lockfile");
    }
    for (const { table, key } of tomlEntries(text)) {
        if (!key) continue;
        if (/(^|\.)dependencies$/.test(table) || table === "workspace.dependencies") c.add(key);
        else if (/(^|\.)(dev|build)-dependencies$/.test(table)) c.add(key, "dev");
        else {
            // [dependencies.openai] form: the table name carries the package.
            const m = /(?:^|\.)(?:dev-|build-)?dependencies\.([^.]+)$/.exec(table);
            if (m) c.add(m[1]);
        }
    }
    return c.facts("manifest");
}

function ruby(text: string, lower: string): RepoFileFacts {
    const c = new PackageCollector("gem");
    if (lower === "gemfile.lock") {
        for (const line of lines(text)) {
            const m = /^ {4}([A-Za-z0-9_.-]+) \(/.exec(line);
            if (m) c.add(m[1], "indirect");
        }
        return c.facts("lockfile");
    }
    for (const line of lines(text)) {
        const m = /^\s*gem\s+['"]([A-Za-z0-9_.-]+)['"]/.exec(line);
        if (m) c.add(m[1]);
    }
    return c.facts("manifest");
}

function maven(text: string): RepoFileFacts {
    const c = new PackageCollector("maven");
    const re = /<dependency>([\s\S]{0,2000}?)<\/dependency>/g;
    let m: RegExpExecArray | null;
    let count = 0;
    while ((m = re.exec(text)) && count++ < 5000) {
        const g = /<groupId>\s*([^<\s]+)\s*<\/groupId>/.exec(m[1]);
        const a = /<artifactId>\s*([^<\s]+)\s*<\/artifactId>/.exec(m[1]);
        const scope = /<scope>\s*test\s*<\/scope>/.test(m[1]) ? "dev" : "runtime";
        if (g && a) c.add(`${g[1]}:${a[1]}`, scope);
    }
    return c.facts("manifest");
}

function gradle(text: string): RepoFileFacts {
    const c = new PackageCollector("maven");
    for (const line of lines(text)) {
        const conf = /^\s*(\w+)\s*\(?\s*['"]([\w.-]+):([\w.-]+)(?::[^'"]*)?['"]/.exec(line);
        if (conf) c.add(`${conf[2]}:${conf[3]}`, /^test/i.test(conf[1]) ? "dev" : "runtime");
    }
    return c.facts("manifest");
}

function nuget(text: string, lower: string): RepoFileFacts {
    const c = new PackageCollector("nuget");
    if (lower === "packages.lock.json") {
        const json = obj(tryJson(text));
        if (!json) return { v: FACTS_VERSION, relevance: "lockfile", ecosystem: "nuget", parseError: true };
        for (const framework of Object.values(obj(json.dependencies) ?? {})) {
            for (const name of Object.keys(obj(framework) ?? {})) c.add(name, "indirect");
        }
        return c.facts("lockfile");
    }
    const re = /<(?:PackageReference|PackageVersion)\s+[^>]*?Include\s*=\s*"([^"]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) c.add(m[1]);
    return c.facts("manifest");
}

function composer(text: string, lower: string): RepoFileFacts {
    const c = new PackageCollector("composer");
    const json = obj(tryJson(text));
    if (!json) return { v: FACTS_VERSION, relevance: lower === "composer.lock" ? "lockfile" : "manifest", ecosystem: "composer", parseError: true };
    if (lower === "composer.lock") {
        for (const key of ["packages", "packages-dev"]) {
            const list = Array.isArray(json[key]) ? (json[key] as unknown[]) : [];
            for (const p of list) { const n = obj(p)?.name; if (typeof n === "string") c.add(n, "indirect"); }
        }
        return c.facts("lockfile");
    }
    for (const name of Object.keys(obj(json.require) ?? {})) if (name.includes("/")) c.add(name);
    for (const name of Object.keys(obj(json["require-dev"]) ?? {})) if (name.includes("/")) c.add(name, "dev");
    return c.facts("manifest");
}

// ── env templates, workflows ────────────────────────────────────────────────

/** Names that look like an AI provider credential or endpoint even when the catalogue does not know the provider. */
const AI_SHAPED_NAME = /(^|_)(OPENAI|ANTHROPIC|CLAUDE|GPT|LLM|GEMINI|MISTRAL|COHERE|GROQ|HUGGINGFACE|OLLAMA|BEDROCK|VERTEX|LANGCHAIN|LANGSMITH|PINECONE|AI_API|COPILOT)(_|$)/;

function nameFact(name: string): NameFact | null {
    const product = productForEnvVar(name);
    if (product) return { name, product };
    return AI_SHAPED_NAME.test(name) ? { name, product: null } : null;
}

function pushUnique<T extends { name: string }>(list: T[], item: T | null): boolean {
    if (!item || list.some((x) => x.name === item.name)) return false;
    if (list.length >= MAX_ITEMS) return true;
    list.push(item);
    return false;
}

function envTemplate(text: string): RepoFileFacts {
    const envNames: NameFact[] = [];
    let truncated = false;
    for (const raw of lines(text)) {
        // The NAME only: the match stops before "=", so a value is never read.
        const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]{0,127})\s*=/.exec(raw);
        if (m) truncated = pushUnique(envNames, nameFact(m[1].toUpperCase())) || truncated;
    }
    return { v: FACTS_VERSION, relevance: "env_example", ...(envNames.length ? { envNames } : {}), ...(truncated ? { truncated } : {}) };
}

const INSTALL_RE = /\b(?:npx(?:\s+-y)?|npm\s+(?:i|install)(?:\s+-g|\s+--global)?|pnpm\s+(?:add|dlx)|yarn\s+(?:global\s+)?add|bunx|pip3?\s+install|pipx\s+(?:install|run)|uvx|uv\s+(?:pip\s+install|tool\s+(?:install|run)))((?:\s+(?:-{1,2}[\w-]+|@?[\w./-]+(?:@[\w.^~<>=-]*)?|[\w.-]+(?:[=<>~!]=?[\w.*]+)?))+)/g;

function workflow(text: string): RepoFileFacts {
    const actions: ActionFact[] = [];
    const secretNames: NameFact[] = [];
    const installs: PackageFact[] = [];
    let truncated = false;
    for (const raw of lines(text)) {
        const line = stripHashComment(raw);
        const uses = /^\s*-?\s*uses:\s*['"]?([\w.-]+\/[\w./-]+@[\w.\-/]+)['"]?\s*$/.exec(line);
        if (uses) {
            const product = productForAction(uses[1]);
            const ref = uses[1].slice(0, 200);
            if (product && !actions.some((a) => a.uses === ref)) {
                if (actions.length < MAX_ITEMS) actions.push({ uses: ref, product });
                else truncated = true;
            }
        }
        const secretRe = /\$\{\{\s*(?:secrets|vars)\.([A-Za-z_][A-Za-z0-9_]{0,127})\s*\}\}/g;
        let s: RegExpExecArray | null;
        while ((s = secretRe.exec(line))) truncated = pushUnique(secretNames, nameFact(s[1].toUpperCase())) || truncated;
        INSTALL_RE.lastIndex = 0;
        let inst: RegExpExecArray | null;
        while ((inst = INSTALL_RE.exec(line))) {
            const isPython = /\b(pip3?|pipx|uvx|uv)\b/.test(inst[0].split(/\s/)[0] ?? "");
            for (const token of inst[1].trim().split(/\s+/)) {
                if (token.startsWith("-")) continue;
                const eco: Ecosystem = isPython ? "pypi" : "npm";
                const name = isPython ? pythonRequirementName(token) : /^(@?[^@\s]+)/.exec(token)?.[1] ?? null;
                if (!name) continue;
                const product = productForPackage(eco, name);
                if (product && !installs.some((i) => i.name === name)) {
                    if (installs.length < MAX_ITEMS) installs.push({ ecosystem: eco, name, product, scope: "runtime" });
                    else truncated = true;
                }
            }
        }
    }
    const runsAgent = [...actions, ...installs].some((a) => productByKey(a.product)?.productType === "coding_agent");
    return {
        v: FACTS_VERSION, relevance: "workflow",
        ...(runsAgent ? { agentWorkflow: workflowAgentFacts(text) } : {}),
        ...(actions.length ? { actions } : {}),
        ...(secretNames.length ? { secretNames } : {}),
        ...(installs.length ? { installs } : {}),
        ...(truncated ? { truncated } : {}),
    };
}

// ── agent files ─────────────────────────────────────────────────────────────

/** Which coding agent a configuration or instruction file belongs to (from its location only). */
export function agentProductForPath(path: string): string | null {
    const { lower, dir } = fileOf(path);
    if (dir.endsWith(".claude") || lower === "claude.md") return "anthropic.claude_code";
    if (lower === ".mcp.json") return "anthropic.claude_code";
    if (dir.endsWith(".codex")) return "openai.codex";
    if (dir.endsWith(".cursor") || dir.includes(".cursor/rules") || lower === ".cursorrules") return "cursor.agent";
    if (dir.endsWith(".vscode") && lower === "mcp.json") return "github.copilot";
    if (lower === "copilot-instructions.md" || lower.endsWith(".instructions.md")) return "github.copilot";
    if (lower === "gemini.md") return "google.gemini_cli";
    if (lower === ".windsurfrules") return "windsurf.agent";
    if (lower === ".clinerules") return "cline.agent";
    if (lower.startsWith(".aider.conf.")) return "aider.agent";
    // AGENTS.md and a root mcp.json are read by several agents: not attributed to one.
    return "coding_agent.unidentified";
}

// ── entry point ─────────────────────────────────────────────────────────────

export function extractFacts(path: string, relevance: Relevance, text: string): RepoFileFacts {
    const { lower } = fileOf(path);
    switch (relevance) {
        case "manifest":
            if (lower === "package.json") return npmManifest(text, relevance);
            if (lower === "deno.json" || lower === "deno.jsonc") return npmManifest(text, relevance, true);
            if (lower === "pyproject.toml" || lower === "pipfile") return pyproject(text, lower);
            if (lower === "setup.py" || lower === "setup.cfg" || lower.startsWith("environment.y")) return pythonLoose(text);
            if (/\.(txt|in)$/.test(lower)) return pythonRequirements(text);
            if (lower === "go.mod") return goModule(text, lower);
            if (lower === "cargo.toml") return cargo(text, lower);
            if (lower === "gemfile") return ruby(text, lower);
            if (lower === "pom.xml") return maven(text);
            if (lower.startsWith("build.gradle")) return gradle(text);
            if (lower.endsWith("proj") || lower === "directory.packages.props") return nuget(text, lower);
            if (lower === "composer.json") return composer(text, lower);
            return { v: FACTS_VERSION, relevance };
        case "lockfile":
            if (["package-lock.json", "npm-shrinkwrap.json", "pnpm-lock.yaml", "yarn.lock", "bun.lock"].includes(lower)) return npmLockfile(text, lower);
            if (["poetry.lock", "uv.lock", "pipfile.lock", "pdm.lock"].includes(lower)) return pythonLockfile(text, lower);
            if (lower === "go.sum") return goModule(text, lower);
            if (lower === "cargo.lock") return cargo(text, lower);
            if (lower === "gemfile.lock") return ruby(text, lower);
            if (lower === "composer.lock") return composer(text, lower);
            if (lower === "packages.lock.json") return nuget(text, lower);
            return { v: FACTS_VERSION, relevance };
        case "codeowners":
            return { v: FACTS_VERSION, relevance, ownerRules: parseCodeowners(text) };
        case "env_example":
            return envTemplate(text);
        case "workflow":
            return workflow(text);
        case "agent_config":
        case "agent_instructions":
        case "mcp_config":
            return { v: FACTS_VERSION, relevance, agentProduct: agentProductForPath(path) ?? undefined, agentConfig: parseAgentFile(path, text) };
        default:
            return { v: FACTS_VERSION, relevance };
    }
}
