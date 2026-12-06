/**
 * Registro de IA: inventario automático de qué agentes, modelos y servidores MCP usa un repo,
 * con qué permisos y qué datos pueden tocar. Es la base que piden el AI Act (saber qué sistemas
 * de IA se despliegan) y la Ley 21.719 (documentar los tratamientos de datos personales).
 * Se arma solo, en cada patrulla; nunca guarda credenciales (se reemplazan por ****).
 */
import type { RepoFile } from "./patrol/scan";

export type Riesgo = "alto" | "medio" | "bajo";

export interface SistemaIA {
  tipo: "servidor_mcp" | "agente" | "sdk_modelo" | "modelo" | "instrucciones";
  nombre: string;
  donde: string;
  detalle: string;
  riesgo: Riesgo;
  motivo: string;
}

export interface RegistroIA {
  repo: string;
  generadoEl: string;
  sistemas: SistemaIA[];
  /** ¿El repo tiene Guardia instalada en sus hooks de Claude Code? */
  guardia: boolean;
  resumen: { total: number; alto: number; medio: number; bajo: number };
}

const SDKS: Array<[RegExp, string]> = [
  [/^@anthropic-ai\/sdk$|^anthropic$/, "Anthropic (Claude)"],
  [/^openai$/, "OpenAI"],
  [/^@mistralai\/mistralai$|^mistralai$/, "Mistral"],
  [/^@google\/generative-ai$|^@google\/genai$|^google-generativeai$/, "Google Gemini"],
  [/^langchain$|^@langchain\//, "LangChain"],
  [/^ai$|^@ai-sdk\//, "Vercel AI SDK"],
  [/^@modelcontextprotocol\/sdk$|^mcp$/, "SDK de MCP"],
];
const MODEL_ID = /\b(claude-[a-z0-9.-]+|gpt-[0-9a-z.-]+|o[134]-[a-z]+|mistral-[a-z]+-[a-z0-9]+|gemini-[0-9a-z.-]+|deepseek-[a-z]+)\b/gi;
const DB = /postgres|mysql|mongo|redis|sqlite|supabase|snowflake|bigquery/i;
const WRITE = /filesystem|github|slack|gmail|drive|postgres|mysql|shell|exec|browser|puppeteer|playwright/i;

const mask = (s: string) => s
  .replace(/(:\/\/[^:\s\/'"@]+:)[^@\s\/'"]+@/g, "$1****@")
  .replace(/\b(sk-|ghp_|gho_|github_pat_|xox[bp]-)[A-Za-z0-9_-]+/g, "$1****");

function parse(text: string): any {
  try { return JSON.parse(text); } catch { return null; }
}

function mcpServers(f: RepoFile, out: SistemaIA[]) {
  const j = parse(f.text);
  const servers = j?.mcpServers ?? j?.mcp?.servers;
  if (!servers || typeof servers !== "object") return;
  for (const [name, s] of Object.entries<any>(servers)) {
    const cmd = [s?.command, ...(Array.isArray(s?.args) ? s.args : [])].filter(Boolean).join(" ") || String(s?.url ?? "");
    const pkg = cmd.match(/@?[\w.-]+\/[\w.-]+(@[\w.^~-]+)?|server-[\w-]+/)?.[0] ?? "";
    const pinned = /@\d/.test(pkg);
    const db = DB.test(cmd);
    const secret = /:\/\/[^:\s\/]+:[^@\s\/]+@/.test(cmd) || Object.keys(s?.env ?? {}).length > 0;
    const riesgo: Riesgo = db || secret ? "alto" : WRITE.test(cmd) || !pinned ? "medio" : "bajo";
    const motivos = [db && "acceso directo a una base de datos", secret && "credencial en la configuración", !pinned && "versión sin fijar", WRITE.test(cmd) && !db && "puede escribir o mandar datos fuera"].filter(Boolean);
    out.push({ tipo: "servidor_mcp", nombre: name, donde: f.path, detalle: mask(cmd).slice(0, 160), riesgo, motivo: motivos.join("; ") || "solo lectura, versión fija" });
  }
}

function claudeSettings(f: RepoFile, out: SistemaIA[]): boolean {
  const j = parse(f.text);
  if (!j) return false;
  const p = j.permissions ?? {};
  const allow: string[] = Array.isArray(p.allow) ? p.allow : [];
  const bypass = p.defaultMode === "bypassPermissions";
  const wide = allow.some((a) => /^(Bash\(\*\)|Bash|\*)$/.test(a));
  const allMcp = j.enableAllProjectMcpServers === true;
  const riesgo: Riesgo = bypass || wide ? "alto" : allMcp ? "medio" : "bajo";
  const motivos = [bypass && "corre sin pedir permiso (bypassPermissions)", wide && "puede ejecutar cualquier comando", allMcp && "activa todos los MCP del proyecto"].filter(Boolean);
  out.push({ tipo: "agente", nombre: "Claude Code", donde: f.path, detalle: `modo ${p.defaultMode ?? "por defecto"} · permite ${allow.join(", ") || "lo básico"}`, riesgo, motivo: motivos.join("; ") || "permisos acotados" });
  const hooks = JSON.stringify(j.hooks ?? {});
  return /vigia-guardia/.test(hooks);
}

function deps(f: RepoFile, out: SistemaIA[]) {
  let names: string[] = [];
  if (f.path.endsWith("package.json")) {
    const j = parse(f.text);
    names = Object.keys({ ...(j?.dependencies ?? {}), ...(j?.devDependencies ?? {}) });
  } else {
    names = f.text.split(/\r?\n/).map((l) => l.trim().split(/[=<>~\[ ]/)[0]).filter(Boolean);
  }
  for (const n of names) {
    const hit = SDKS.find(([re]) => re.test(n));
    if (hit) out.push({ tipo: "sdk_modelo", nombre: hit[1], donde: f.path, detalle: n, riesgo: "medio", motivo: "el código manda datos a un modelo externo: revisar qué datos salen" });
  }
}

export function buildRegistro(files: RepoFile[], repo: string, now = new Date()): RegistroIA {
  const out: SistemaIA[] = [];
  let guardia = false;
  const models = new Map<string, string>();
  for (const f of files) {
    const base = f.path.split("/").pop() ?? f.path;
    if (/(^|\/)\.mcp\.json$|claude_desktop_config\.json$|(^|\/)\.cursor\/mcp\.json$|(^|\/)\.vscode\/mcp\.json$/.test(f.path)) mcpServers(f, out);
    else if (/(^|\/)\.claude\/settings(\.local)?\.json$/.test(f.path)) { guardia = claudeSettings(f, out) || guardia; mcpServers(f, out); }
    else if (base === "package.json" || base === "requirements.txt") deps(f, out);
    else if (/^(CLAUDE|AGENTS|GEMINI)\.md$|^\.cursorrules$/.test(base)) {
      out.push({ tipo: "instrucciones", nombre: base, donde: f.path, detalle: `${f.text.split(/\r?\n/).length} líneas de instrucciones al agente`, riesgo: "bajo", motivo: "define qué hace el agente: conviene versionarlo y revisarlo" });
    } else if (/\.(ts|tsx|js|mjs|py|go|java|rb)$/.test(f.path)) {
      for (const m of f.text.matchAll(MODEL_ID)) if (!models.has(m[1].toLowerCase())) models.set(m[1].toLowerCase(), f.path);
    }
  }
  for (const [m, where] of models) out.push({ tipo: "modelo", nombre: m, donde: where, detalle: "modelo nombrado en el código", riesgo: "bajo", motivo: "registrar proveedor y qué datos recibe" });
  const order: Record<Riesgo, number> = { alto: 0, medio: 1, bajo: 2 };
  out.sort((a, b) => order[a.riesgo] - order[b.riesgo]);
  const count = (r: Riesgo) => out.filter((s) => s.riesgo === r).length;
  return { repo, generadoEl: now.toISOString(), sistemas: out, guardia, resumen: { total: out.length, alto: count("alto"), medio: count("medio"), bajo: count("bajo") } };
}

const TIPO: Record<SistemaIA["tipo"], string> = { servidor_mcp: "Servidor MCP", agente: "Agente", sdk_modelo: "SDK de modelo", modelo: "Modelo", instrucciones: "Instrucciones" };
export const tipoLabel = (t: SistemaIA["tipo"]) => TIPO[t];

export function registroMarkdown(r: RegistroIA): string {
  return [
    `# Registro de IA · ${r.repo}`,
    "",
    `Generado por Vigía el ${r.generadoEl.slice(0, 16).replace("T", " ")} UTC. ${r.resumen.total} sistema(s): ${r.resumen.alto} de riesgo alto, ${r.resumen.medio} medio, ${r.resumen.bajo} bajo. Guardia ${r.guardia ? "instalada" : "no instalada"} en este repo.`,
    "",
    "| Tipo | Nombre | Dónde | Riesgo | Por qué | Detalle |",
    "|---|---|---|---|---|---|",
    ...r.sistemas.map((s) => `| ${TIPO[s.tipo]} | ${s.nombre} | \`${s.donde}\` | ${s.riesgo} | ${s.motivo} | ${s.detalle.replace(/\|/g, "/")} |`),
    "",
    "_Inventario para el AI Act (qué sistemas de IA se despliegan) y para documentar tratamientos de datos bajo la Ley 21.719. Las credenciales se reemplazan por ****._",
    "",
  ].join("\n");
}
