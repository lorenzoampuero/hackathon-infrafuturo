/**
 * Expediente de un hallazgo, en dos formatos:
 *  - JSON de evidencia de control para Skyward. Skyward no tiene API pública, así que
 *    es una propuesta de formato que se adapta cuando el sponsor entregue la suya.
 *  - Markdown para el abogado: qué pasó, qué ley, cuánto arriesga y qué solo él decide.
 * Ninguno contiene el dato personal: solo evidencia enmascarada, conteos y huellas.
 */
import { formatMoney } from "./fines";
import type { Citation } from "./legal/cite";
import type { PatrolReport, ReportItem } from "./run";

const FIX: Record<ReportItem["finding"]["kind"], string[]> = {
  pii_in_code_or_logs: [
    "Reemplazar el dato por un identificador interno o una huella con sal en el log o el archivo.",
    "Borrar el dato del historial de git (git filter-repo) y de los sistemas que ya recibieron los logs.",
    "Activar Guardia en los agentes del equipo para que no se repita.",
  ],
  pii_sent_external: [
    "Cortar el envío y revisar qué recibió el tercero.",
    "Verificar contrato de encargo y base legal con el proveedor.",
  ],
  agent_excessive_access: [
    "Quitar el modo que salta permisos y limitar los comandos permitidos.",
    "Conectar el agente a una réplica de solo lectura, no a producción.",
    "Fijar la versión de los servidores MCP.",
  ],
  secret_in_repo: [
    "Rotar la credencial de inmediato: ya quedó en el historial.",
    "Moverla a un gestor de secretos o variable de entorno.",
  ],
};

export function skywardEvidence(r: PatrolReport, item: ReportItem) {
  const f = item.finding;
  return {
    format: "vigia.skyward-evidence/v0 (propuesta)",
    control: {
      id: `VIGIA-${f.kind.toUpperCase()}`,
      title: f.title,
      frameworks: item.exposures.map((e) => `${e.lawName} · art. ${e.infringed.split(":")[1].replace(/-/g, " ")}`),
    },
    status: "abierto",
    severity: item.exposures.some((e) => e.tier === "gravisima" || e.tier === "83.5") ? "critica" : "alta",
    detectedAt: f.detectedAt,
    asset: { repo: r.repo, commit: r.commit, location: f.location },
    evidence: {
      masked: f.evidence,
      identifierCounts: f.identifiers,
      jurisdictions: f.jurisdictions,
      sensitiveData: f.sensitive,
    },
    legal: {
      exposures: item.exposures.map((e) => ({
        law: e.lawName, qualification: e.qualification, maxFine: formatMoney(e), basis: e.basis,
        status: e.status, enforceableFrom: e.enforceableFrom,
      })),
      citations: item.legal.citations.map((c) => ({
        article: c.label, quote: c.quote, verified: c.status, source: c.source,
        currentText: c.live ? { provider: "croma", status: c.live, asOf: lawCheck(r, c)?.asOf ?? null, url: lawCheck(r, c)?.url ?? null } : null,
      })),
      engine: { provider: item.legal.provider, store: item.legal.store, rejectedCitations: item.legal.rejected },
    },
    remediation: FIX[f.kind],
    owner: null,
  };
}

const lawCheck = (r: PatrolReport, c: Citation) => r.official?.laws.find((l) => l.law === c.law);

/** Qué dijo Croma sobre esta cita, en palabras para el abogado. */
export function liveLabel(r: PatrolReport, c: Citation): string {
  const day = lawCheck(r, c)?.asOf?.slice(0, 10);
  if (c.live === "confirmada") return `confirmada en el texto vigente vía Croma${day ? ` (datos al ${day})` : ""}`;
  if (c.live === "distinta") return "ATENCIÓN: no aparece en el texto vigente que entrega Croma; revisar si la ley cambió";
  if (c.live === "no_disponible") return "Croma no trae este artículo completo; se cita la copia oficial descargada de la fuente";
  return "";
}

export function lawyerMemo(r: PatrolReport, item: ReportItem): string {
  const f = item.finding;
  const lines = [
    `# Expediente ${f.id} · ${r.company.name}`,
    "",
    `**Hallazgo:** ${f.title}`,
    `**Dónde:** \`${f.location}\` (commit ${r.commit?.slice(0, 7) ?? "local"})`,
    `**Detectado:** ${f.detectedAt.slice(0, 10)} por la patrulla de Vigía`,
    `**Evidencia (enmascarada):** \`${f.evidence}\``,
    "",
    "## Exposición máxima por ley",
    "",
    "| Ley | Calificación | Multa máxima | Cálculo | Estado |",
    "|---|---|---|---|---|",
    ...item.exposures.map((e) => `| ${e.lawName} | ${e.qualification} | ${formatMoney(e)} | ${e.basis} | ${e.status === "vigente" ? "vigente" : `exigible desde ${e.enforceableFrom}`} |`),
    "",
    "## Artículos citados (texto oficial, cita verificada)",
    "",
    ...item.legal.citations.map((c) => `- **${c.label}** (${c.status === "verified" ? "cita verificada" : "cita parcial"}${liveLabel(r, c) ? `; ${liveLabel(r, c)}` : ""}): «${c.quote.slice(0, 400)}» [fuente](${c.source})`),
    "",
    `_Motor: ${item.legal.provider} sobre ${item.legal.store}. Citas descartadas por no estar en el texto oficial: ${item.legal.rejected}._`,
    "",
    "## Preguntas que solo el abogado puede responder",
    "",
    ...item.exposures.map((e) => `- ${e.lawyerQuestion}`),
    "",
    "## Corrección propuesta",
    "",
    ...FIX[f.kind].map((s) => `1. ${s}`),
    "",
    "> Vigía calcula la exposición máxima que permite la ley. La calificación final la hace la autoridad y la revisa el abogado.",
  ];
  return lines.join("\n") + "\n";
}
