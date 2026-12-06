/** Pantalla de la patrulla: HTML autocontenido generado desde el informe real. */
import { formatMoney, type Exposure } from "./fines";
import { liveLabel } from "./expediente";
import type { PatrolReport, ReportItem } from "./run";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

const TIER_LABEL: Record<string, [string, string]> = {
  gravisima: ["Gravísima", "#B91C1C"], grave: ["Grave", "#C2410C"], leve: ["Leve", "#A16207"],
  "83.5": ["Art. 83.5", "#B91C1C"], "83.4": ["Art. 83.4", "#C2410C"], "52.II": ["Art. 52 II", "#C2410C"],
};

function exposureCell(e: Exposure) {
  const [label, color] = TIER_LABEL[e.tier];
  return `<div class="exp"><span class="pill" style="background:${color}">${esc(label)}</span>
    <strong>${esc(formatMoney(e))}</strong> <span class="muted">${esc(e.lawName)}${e.status === "exposicion_futura" ? ` · exigible desde ${esc(e.enforceableFrom)}` : " · vigente"}</span></div>`;
}

function itemCard(r: PatrolReport, it: ReportItem) {
  const f = it.finding;
  const isNew = r.diff.added.includes(f.id);
  return `<article class="card">
  <header><h3>${esc(f.title)}</h3>${isNew ? '<span class="tag new">Nuevo</span>' : '<span class="tag">Sigue abierto</span>'}${f.sensitive ? '<span class="tag sens">Datos de salud</span>' : ""}</header>
  <code class="loc">${esc(f.location)}</code>
  <pre>${esc(f.evidence)}</pre>
  ${it.exposures.map(exposureCell).join("")}
  <details><summary>Por qué: ${it.legal.citations.length} cita(s) verificada(s) contra el texto oficial</summary>
    ${it.legal.citations.map((c) => `<blockquote><strong>${esc(c.label)}</strong> — «${esc(c.quote.slice(0, 380))}» <a href="${esc(c.source)}">fuente</a>${liveLabel(r, c) ? `<br><span class="live ${esc(c.live)}">${esc(liveLabel(r, c))}</span>` : ""}</blockquote>`).join("")}
    <p class="muted">Motor: ${esc(it.legal.provider)} · búsqueda: ${esc(it.legal.store)} · citas descartadas: ${it.legal.rejected}</p>
    <p><strong>Para el abogado:</strong> ${esc(it.exposures[0]?.lawyerQuestion ?? "")}</p>
  </details>
</article>`;
}

export function renderReport(r: PatrolReport): string {
  const futura = r.items.flatMap((i) => i.exposures).filter((e) => e.currency === "CLP");
  const maxCl = futura.reduce((m, e) => Math.max(m, e.maxAmount), 0);
  const vigentes = r.items.flatMap((i) => i.exposures).filter((e) => e.status === "vigente");
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Vigía · Patrulla ${esc(r.repo)}</title>
<style>
body{margin:0;font-family:Inter,system-ui,sans-serif;background:#F6F7F9;color:#0F172A}
nav{background:#0F172A;color:#fff;padding:16px 40px;display:flex;justify-content:space-between;align-items:center}
nav b{font-size:20px} nav span{color:#CBD5E1;font-size:14px}
main{max-width:1100px;margin:0 auto;padding:32px 24px 64px;display:flex;flex-direction:column;gap:20px}
h1{margin:0;font-size:30px} h3{margin:0;font-size:17px}
.stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}
.stat{background:#fff;border:1px solid #E2E8F0;border-radius:12px;padding:16px}
.stat b{display:block;font-size:24px;margin-top:4px}
.card{background:#fff;border:1px solid #E2E8F0;border-radius:12px;padding:18px;display:flex;flex-direction:column;gap:10px}
.card header{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.tag{font-size:12px;font-weight:600;padding:3px 9px;border-radius:999px;background:#E2E8F0}
.tag.new{background:#DBEAFE;color:#1E3A8A}.tag.sens{background:#FEE2E2;color:#7F1D1D}
.loc{font-size:13px;color:#475569}
pre{margin:0;background:#F1F5F9;border-radius:8px;padding:10px;font-size:13px;white-space:pre-wrap}
.exp{display:flex;gap:10px;align-items:center;flex-wrap:wrap;font-size:14px}
.pill{color:#fff;font-size:12px;font-weight:700;padding:3px 9px;border-radius:999px}
.muted{color:#475569;font-size:13px}
blockquote{margin:8px 0;padding:8px 12px;border-left:3px solid #1D4ED8;background:#EFF6FF;font-size:13px}
a{color:#1D4ED8}
.resolved{background:#F0FDF4;border:1px solid #BBF7D0;border-radius:12px;padding:14px;font-size:14px}
.official{background:#fff;border:1px solid #E2E8F0;border-radius:12px;padding:14px;font-size:14px}
.live{font-size:12px;font-weight:600}.live.confirmada{color:#15803D}.live.distinta{color:#B91C1C}.live.no_disponible{color:#475569}
</style></head><body>
<nav><b>Vigía</b><span>Patrulla en solo lectura · ${esc(r.ranAt.slice(0, 16).replace("T", " "))} UTC</span></nav>
<main>
<div><span class="muted">${esc(r.company.name)} · ${esc(r.repo)}${r.commit ? ` @ ${esc(r.commit.slice(0, 7))}` : ""}</span>
<h1>${r.diff.added.length} hallazgo(s) nuevo(s), ${r.diff.kept.length} siguen abiertos, ${r.diff.resolved.length} resueltos</h1></div>
<section class="stats">
  <div class="stat"><span class="muted">Mayor exposición en Chile (Ley 21.719)</span><b>${maxCl ? esc(formatMoney({ currency: "CLP", maxAmount: maxCl })) : "—"}</b><span class="muted">exigible desde 2027-10-15</span></div>
  <div class="stat"><span class="muted">Exposiciones con multa ya vigente</span><b>${vigentes.length}</b><span class="muted">${esc([...new Set(vigentes.map((e) => e.lawName))].join(", ") || "ninguna en este repo")}</span></div>
  <div class="stat"><span class="muted">Citas verificadas contra el texto oficial</span><b>${r.items.reduce((s, i) => s + i.legal.citations.length, 0)}</b><span class="muted">descartadas: ${r.items.reduce((s, i) => s + i.legal.rejected, 0)}</span></div>
  ${r.official ? `<div class="stat"><span class="muted">Citas confirmadas hoy en el texto vigente (Croma)</span><b>${r.items.flatMap((i) => i.legal.citations).filter((c) => c.live === "confirmada").length}</b><span class="muted">${esc(r.official.laws.map((l) => `${l.name}${l.versionDate ? ` (versión ${l.versionDate})` : ""}`).join(" · "))}</span></div>` : ""}
</section>
${r.official ? `<div class="official"><strong>Fuente oficial al día, vía Croma.</strong> ${r.official.laws.map((l) => {
    const ok = l.articles.filter((a) => a.status === "confirmada").length;
    const miss = l.articles.filter((a) => a.status === "no_disponible").map((a) => a.article);
    const chg = l.articles.filter((a) => a.status === "distinta").map((a) => a.article);
    return `${esc(l.name)}: ${ok} de ${l.articles.length} artículos iguales al texto vigente${chg.length ? `; <b>cambiaron ${esc(chg.join(", "))}</b>` : ""}${miss.length ? `; Croma no trae ${esc(miss.join(", "))}` : ""}.`;
  }).join(" ")}</div>` : ""}
${r.diff.resolved.length ? `<div class="resolved">Resuelto desde la patrulla anterior: ${r.diff.resolved.map((x) => esc(x.title)).join("; ")}</div>` : ""}
${r.items.map((i) => itemCard(r, i)).join("\n")}
<p class="muted">Vigía calcula la exposición máxima que permite la ley con el texto oficial (EUR-Lex, LeyChile, Planalto). La calificación final la hace la autoridad y la revisa el abogado.</p>
</main></body></html>`;
}
