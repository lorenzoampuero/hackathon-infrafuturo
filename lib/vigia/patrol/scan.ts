/**
 * Patrulla de un repositorio: recibe archivos (de GitHub o de una carpeta) y devuelve
 * hallazgos. Puro: no hace red. Tres revisiones:
 *  1. Identificadores reales escritos en el código o en datos del repo (con dígito verificador).
 *  2. Logs o analytics que imprimen campos personales (portado de fencia-gate/rules.py).
 *  3. Configuración de agentes (.mcp.json, .claude/settings.json…) con las reglas de Fencia.
 * Nunca guarda el dato: la evidencia va enmascarada.
 */
import { createHash } from "node:crypto";
import { extractFacts } from "@/lib/discovery/extract";
import { agentProductForPath } from "@/lib/discovery/extract";
import { evaluatePosture, mergePosture } from "@/lib/agents/posture";
import type { Relevance } from "@/lib/sources/types";
import { findIdentifiers, maskIdentifiers, type IdentifierKind } from "../detect/identifiers";
import { looksSensitive, type Finding, type FindingKind } from "../findings";
import type { Jurisdiction } from "../laws";

export interface RepoFile { path: string; text: string }

export const LOG_SINK = /(console\.(log|info|warn|error|debug)|\bprint\s*\(|\blogger\.\w+|\blogging\.\w+|\blog\.\w+\(|System\.out\.print|fmt\.Print|Log\.[dievw]\()/;
const ANALYTICS = /(analytics|mixpanel|segment|gtag|amplitude|posthog|hotjar|datadog|sentry)\b.*\b(track|identify|capture|setUser|log|send)/i;
const FIELD_JURISDICTION: Array<[RegExp, Jurisdiction]> = [
  [/\b(rut|run)\b/i, "CL"], [/\bcpf\b/i, "BR"], [/\b(dni|nie|nif)\b/i, "EU"], [/\bssn\b/i, "US"],
];
export const PERSONAL_FIELD = /\b\w*(rut|run|cpf|dni|nie|nif|ssn|cedula|c[ée]dula|passport|pasaporte|email|correo|telefono|tel[ée]fono|phone|direccion|direcci[óo]n|diagnos\w*|salud|health)\w*\b/i;
const SECRETS: Array<[string, RegExp]> = [
  ["aws_access_key", /\bAKIA[0-9A-Z]{16}\b/],
  ["private_key", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ["generic_secret", /\b(api[_-]?key|secret|token|password|passwd)\b\s*[:=]\s*['"][^'"\s]{8,}['"]/i],
  // postgresql://usuario:clave@host — contraseña dentro de una URL de conexión.
  // Una referencia a variable de entorno (${DB_PASSWORD} o $DB_PASSWORD) no es una credencial.
  ["url_credentials", /\b[a-z][a-z0-9+.-]*:\/\/[^:\s\/'"@]+:(?!\$\{?[A-Za-z_]\w*\}?@)[^@\s\/'"]{4,}@/i],
];
const STRING = /f?(["'`])(?:\\.|(?!\1).)*\1/g;
const INTERP = /\$?\{([^}]*)\}/g;

/** Quita el texto literal de los strings y deja las interpolaciones (`${p.rut}` sí cuenta). */
export function codeOnly(line: string): string {
  return line.replace(STRING, (s) => " " + [...s.matchAll(INTERP)].map((m) => m[1]).join(" ") + " ");
}

const TEXT_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|py|rb|go|java|kt|cs|php|sql|csv|json|ya?ml|toml|env|txt|md|log|sh|ps1)$/i;
const SKIP = /(^|\/)(node_modules|dist|build|vendor|\.git|\.next|coverage)\//;

export function isScannable(path: string): boolean {
  return TEXT_FILE.test(path) && !SKIP.test(path) && !/package-lock\.json$|yarn\.lock$/.test(path);
}

function agentRelevance(path: string): Relevance | null {
  const lower = path.toLowerCase();
  if (lower.endsWith(".mcp.json") || lower.endsWith(".vscode/mcp.json")) return "mcp_config";
  if (/(^|\/)\.claude\/settings(\.local)?\.json$/.test(lower) || /(^|\/)\.codex\/config\.toml$/.test(lower)) return "agent_config";
  if (/(^|\/)(claude|agents)\.md$/.test(lower)) return "agent_instructions";
  if (/^\.github\/workflows\/.+\.ya?ml$/.test(lower)) return "workflow";
  return null;
}

const id = (...parts: string[]) => createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 12);

export interface ScanOptions { repo: string; now?: Date; salt?: string }

export function scanRepo(files: RepoFile[], opts: ScanOptions): Finding[] {
  const now = (opts.now ?? new Date()).toISOString();
  const salt = opts.salt ?? "vigia";
  const out: Finding[] = [];
  const push = (kind: FindingKind, rule: string, path: string, line: number, title: string, evidence: string,
    identifiers: Partial<Record<IdentifierKind, number>>, jurisdictions: Jurisdiction[], sensitive: boolean) => {
    out.push({
      id: id(opts.repo, kind, rule, path, String(line)), kind, title, source: "github",
      location: `${opts.repo}:${path}${line ? `:${line}` : ""}`, evidence: evidence.trim().slice(0, 240),
      identifiers, jurisdictions: [...new Set(jurisdictions)], sensitive, detectedAt: now,
    });
  };

  for (const f of files.filter((x) => isScannable(x.path))) {
    const lines = f.text.split(/\r?\n/);
    const fileSensitive = looksSensitive(f.path) || looksSensitive(lines[0] ?? "");

    // 1) Identificadores reales: un hallazgo por archivo, con el conteo.
    const counts: Partial<Record<IdentifierKind, number>> = {};
    const jur = new Set<Jurisdiction>();
    let firstLine = 0, firstMasked = "", sensitive = fileSensitive;
    lines.forEach((l, i) => {
      const m = findIdentifiers(l, salt);
      if (!m.length) return;
      for (const x of m) { counts[x.kind] = (counts[x.kind] ?? 0) + 1; if (x.jurisdiction !== "GLOBAL") jur.add(x.jurisdiction); }
      if (!firstLine) { firstLine = i + 1; firstMasked = maskIdentifiers(l, salt).text; }
      if (looksSensitive(l)) sensitive = true;
    });
    const total = Object.values(counts).reduce((s, n) => s + (n ?? 0), 0);
    if (total) {
      push("pii_in_code_or_logs", "literal", f.path, firstLine,
        `${total} identificador(es) personal(es) real(es) en ${f.path}${sensitive ? " junto a datos de salud" : ""}`,
        firstMasked, counts, [...jur], sensitive);
    }

    // 2) Logs y analytics que imprimen campos personales.
    lines.forEach((l, i) => {
      const sink = LOG_SINK.test(l) ? "log" : ANALYTICS.test(l) ? "analytics" : null;
      if (!sink) return;
      const code = codeOnly(l);
      if (!PERSONAL_FIELD.test(code)) return;
      const j = FIELD_JURISDICTION.filter(([re]) => re.test(code)).map(([, x]) => x);
      push(sink === "log" ? "pii_in_code_or_logs" : "pii_sent_external", `sink-${sink}`, f.path, i + 1,
        sink === "log" ? `Log que imprime datos personales en ${f.path}:${i + 1}` : `Dato personal enviado a analytics en ${f.path}:${i + 1}`,
        maskIdentifiers(l, salt).text, {}, j, looksSensitive(code));
    });

    // 3) Secretos.
    lines.forEach((l, i) => {
      const hit = SECRETS.find(([, re]) => re.test(l));
      if (hit) push("secret_in_repo", `secret-${hit[0]}`, f.path, i + 1, `Credencial escrita en ${f.path}:${i + 1}`,
        l.replace(/(:\/\/[^:\s\/'"@]+:)[^@\s\/'"]+@/g, "$1****@")
          .replace(/(\b(?:api[_-]?key|secret|token|password|passwd)\b\s*[:=]\s*)(['"])[^'"]*\2/gi, "$1$2****$2")
          .replace(/AKIA[0-9A-Z]{16}/g, "AKIA****"), {}, [], false);
    });
  }

  // 4) Agentes: reglas de postura de Fencia sobre su configuración.
  const agentFiles = new Map<string, Array<{ path: string; facts: ReturnType<typeof extractFacts> }>>();
  for (const f of files) {
    const rel = agentRelevance(f.path);
    const product = rel && agentProductForPath(f.path);
    if (!rel || !product) continue;
    const list = agentFiles.get(product) ?? [];
    list.push({ path: f.path, facts: extractFacts(f.path, rel, f.text) });
    agentFiles.set(product, list);
  }
  for (const [product, list] of agentFiles) {
    for (const issue of evaluatePosture(mergePosture(product, list))) {
      const kind: FindingKind = issue.rule === "secret_in_config" ? "secret_in_repo" : "agent_excessive_access";
      push(kind, `agent-${issue.rule}`, list[0].path, 0,
        `Agente ${product}: ${issue.rule.replace(/_/g, " ")} (${issue.severity})`, issue.detail, {}, [], false);
      out[out.length - 1].severity = issue.severity;
    }
  }

  // Los hallazgos sin país heredan los países de los datos que hay en el mismo repo:
  // un agente con demasiado acceso o una credencial expuesta es un riesgo para esos datos.
  // No heredan "sensible": una mala configuración no es por sí sola una filtración de salud.
  const repoJur = [...new Set(out.flatMap((f) => f.jurisdictions))];
  for (const f of out) if (!f.jurisdictions.length) f.jurisdictions = repoJur;
  return out;
}

export interface PatrolDiff { added: Finding[]; kept: Finding[]; resolved: Finding[] }

/** Solo lo que cambió desde la patrulla anterior (por id estable del hallazgo). */
export function diffPatrol(previous: Finding[], current: Finding[]): PatrolDiff {
  const prev = new Set(previous.map((f) => f.id));
  const cur = new Set(current.map((f) => f.id));
  return {
    added: current.filter((f) => !prev.has(f.id)),
    kept: current.filter((f) => prev.has(f.id)),
    resolved: previous.filter((f) => !cur.has(f.id)),
  };
}
