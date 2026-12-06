/**
 * Arreglos que el agente propone como PR. El cambio lo hace una regla, no el modelo:
 * así es predecible y se puede verificar. Puro: no hace red.
 *
 *  - Log que imprime datos personales → esas interpolaciones pasan a "[rut omitido]".
 *  - Identificadores reales en un archivo de datos → cada uno pasa a su etiqueta "[RUT·CL]".
 *  - Contraseña en una URL de conexión → "${DB_PASSWORD}", leída del entorno.
 *  - Agente con permisos de más → sin arreglo automático: eso lo decide una persona.
 *
 * Antes de proponer nada se vuelve a patrullar el repo con el cambio: el hallazgo tiene que
 * desaparecer y no puede aparecer ninguno nuevo.
 */
import { maskIdentifiers } from "./detect/identifiers";
import type { Finding } from "./findings";
import { PERSONAL_FIELD, scanRepo, type RepoFile } from "./patrol/scan";

export interface Arreglo {
  findingId: string;
  path: string;
  antes: string;
  despues: string;
  /** Qué cambia, en una frase para el PR. */
  que: string;
  /** Lo que tiene que hacer una persona después de mergear, si algo. */
  despuesDeMergear?: string;
}

/** "owner/repo:src/agenda.ts:12" → { path: "src/agenda.ts", line: 12 }. */
export function parseLocation(repo: string, location: string): { path: string; line: number } | null {
  if (!location.startsWith(`${repo}:`)) return null;
  const rest = location.slice(repo.length + 1);
  const m = /^(.*?)(?::(\d+))?$/.exec(rest);
  return m && m[1] ? { path: m[1], line: Number(m[2] ?? 0) } : null;
}

const INTERP = /\$\{([^}]*)\}/g;
const PY_INTERP = /(?<![$\w])\{([^{}]*)\}/g;

/** En la línea del log, cada interpolación que lleva un campo personal pasa a "[campo omitido]". */
function arreglarLog(line: string): string | null {
  let changed = false;
  const label = (expr: string) => {
    const field = PERSONAL_FIELD.exec(expr)?.[0];
    if (!field) return null;
    changed = true;
    return `[${field.toLowerCase()} omitido]`;
  };
  let out = line.replace(INTERP, (whole, expr: string) => label(expr) ?? whole);
  // f-strings de Python: f"... {paciente.rut} ..."
  if (/\bf["']/.test(out)) out = out.replace(PY_INTERP, (whole, expr: string) => label(expr) ?? whole);
  return changed ? out : null;
}

const URL_CRED = /(\b[a-z][a-z0-9+.-]*:\/\/[^:\s/'"@]+:)(?!\$\{?[A-Za-z_]\w*\}?@)[^@\s/'"]{4,}@/gi;

function candidato(finding: Finding, file: RepoFile, line: number): Omit<Arreglo, "findingId" | "path" | "antes"> | null {
  const lines = file.text.split(/(?<=\n)/);
  const at = (n: number) => lines[n - 1] ?? "";
  const swap = (n: number, nueva: string) => lines.map((l, i) => (i === n - 1 ? nueva : l)).join("");

  if (finding.kind === "pii_in_code_or_logs" && /^Log que imprime/.test(finding.title) && line) {
    const fixed = arreglarLog(at(line));
    if (!fixed) return null;
    return { despues: swap(line, fixed), que: `El log de \`${file.path}:${line}\` deja de imprimir datos personales: esos campos salen como "[… omitido]" y el resto del mensaje queda igual.` };
  }
  if (finding.kind === "pii_in_code_or_logs" && /identificador/.test(finding.title)) {
    const masked = maskIdentifiers(file.text).text;
    if (masked === file.text) return null;
    return {
      despues: masked,
      que: `Los identificadores reales de \`${file.path}\` se reemplazan por su etiqueta ([RUT·CL], [CPF·BR]…). Si un test necesita un RUT con dígito verificador válido, que lo genere el test en vez de guardarlo en el repo.`,
    };
  }
  if (finding.kind === "secret_in_repo" && /^Credencial escrita/.test(finding.title) && line && new RegExp(URL_CRED.source, "i").test(at(line))) {
    return {
      despues: swap(line, at(line).replace(URL_CRED, "$1${DB_PASSWORD}@")),
      que: `La contraseña escrita en la URL de conexión de \`${file.path}:${line}\` pasa a \`\${DB_PASSWORD}\`, que se lee del entorno.`,
      despuesDeMergear: "Define `DB_PASSWORD` en el entorno de cada persona (o en el gestor de secretos) y **rota la contraseña**: la anterior quedó en el historial de git.",
    };
  }
  return null;
}

/** Propone un arreglo para el hallazgo, solo si el re-escaneo confirma que lo resuelve sin crear otro. */
export function proponerArreglo(repo: string, finding: Finding, files: RepoFile[]): Arreglo | null {
  const loc = parseLocation(repo, finding.location);
  if (!loc) return null;
  const file = files.find((f) => f.path === loc.path);
  if (!file) return null;
  const c = candidato(finding, file, loc.line);
  if (!c || c.despues === file.text) return null;

  const before = new Set(scanRepo(files, { repo }).map((f) => f.id));
  const after = scanRepo(files.map((f) => (f.path === file.path ? { ...f, text: c.despues } : f)), { repo });
  if (after.some((f) => f.id === finding.id)) return null;
  if (after.some((f) => !before.has(f.id))) return null;
  return { findingId: finding.id, path: file.path, antes: file.text, ...c };
}
