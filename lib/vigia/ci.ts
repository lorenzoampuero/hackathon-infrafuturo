/**
 * Vigía en un Pull Request (GitHub Actions). La patrulla corre sobre la rama base y
 * luego sobre el PR con el mismo nombre de repo, así el informe sabe qué es nuevo.
 *  - Solo lo NUEVO del PR con multa asociada pone el check en rojo.
 *  - Lo que ya estaba en la rama base se informa, pero no bloquea este PR.
 *  - Cada hallazgo nuevo sale como anotación en la línea del diff.
 */
import { formatMoney } from "./fines";
import { LAWS } from "./laws";
import type { PatrolReport, ReportItem } from "./run";

export interface CiResult {
  failing: ReportItem[];
  newItems: ReportItem[];
  markdown: string;
  annotations: string[];
}

/** "dueño/repo:ruta/archivo.ts:12" → { file, line } */
export function fileAndLine(r: PatrolReport, location: string): { file: string; line: number | null } {
  const rest = location.startsWith(`${r.repo}:`) ? location.slice(r.repo.length + 1) : location;
  const m = rest.match(/^(.*?):(\d+)$/);
  return m ? { file: m[1], line: Number(m[2]) } : { file: rest, line: null };
}

/** Las anotaciones de GitHub no admiten saltos de línea ni ciertos caracteres sin escapar. */
const escAnn = (s: string) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const escProp = (s: string) => escAnn(s).replace(/:/g, "%3A").replace(/,/g, "%2C");

function worst(it: ReportItem): string {
  const e = it.exposures[0];
  return e ? `${e.lawName} ${e.qualification}: hasta ${formatMoney(e)}${e.status === "vigente" ? " (vigente)" : ` (exigible desde ${e.enforceableFrom})`}` : "sin multa asociada";
}

export function ciResult(r: PatrolReport): CiResult {
  const added = new Set(r.diff.added);
  const newItems = r.items.filter((i) => added.has(i.finding.id));
  const failing = newItems.filter((i) => i.exposures.length > 0);
  const kept = r.items.filter((i) => !added.has(i.finding.id));

  const annotations = newItems.map((it) => {
    const { file, line } = fileAndLine(r, it.finding.location);
    const level = it.exposures.length ? "error" : "warning";
    const props = [`file=${escProp(file)}`, line ? `line=${line}` : null, `title=${escProp(`Vigía: ${it.finding.title}`)}`].filter(Boolean).join(",");
    const cite = it.legal.citations[0];
    const msg = `${worst(it)}${cite ? `\n${cite.label}: «${cite.quote.slice(0, 200)}»` : ""}\nEvidencia (enmascarada): ${it.finding.evidence}`;
    return `::${level} ${props}::${escAnn(msg)}`;
  });

  const row = (it: ReportItem) => {
    const { file, line } = fileAndLine(r, it.finding.location);
    const live = it.legal.citations.filter((c) => c.live === "confirmada").length;
    return `| ${it.finding.title.replace(/\|/g, "/")} | \`${file}${line ? `:${line}` : ""}\` | ${worst(it)} | ${it.legal.citations.length} verificada(s)${r.official ? `, ${live} confirmada(s) en Croma` : ""} |`;
  };
  const vigentes = failing.flatMap((i) => i.exposures).filter((e) => e.status === "vigente");

  const markdown = [
    failing.length
      ? `## Vigía: este PR agrega ${failing.length} problema(s) con multa`
      : "## Vigía: este PR no agrega datos personales ni credenciales con multa",
    "",
    failing.length && vigentes.length
      ? `> Hay multa **vigente hoy**: ${[...new Set(vigentes.map((e) => LAWS[e.law].name))].join(", ")}.\n`
      : "",
    newItems.length ? ["| Hallazgo nuevo | Dónde | Multa máxima | Citas |", "|---|---|---|---|", ...newItems.map(row)].join("\n") : "",
    "",
    kept.length ? `${kept.length} hallazgo(s) ya estaban en la rama base: se informan en el reporte, pero no bloquean este PR.` : "",
    "",
    `_Patrulla en solo lectura. Motor: ${r.engine.providers.join(" → ") || "local"} · ${r.official ? "texto vigente vía Croma" : "corpus oficial descargado"}. La regla fija la multa; el modelo solo cita._`,
  ].filter((l, i, all) => l !== "" || all[i - 1] !== "").join("\n");

  return { failing, newItems, markdown, annotations };
}
