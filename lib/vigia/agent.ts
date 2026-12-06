/**
 * Agente de fondo de Vigía. Nadie le escribe "revisa esto": se despierta solo con
 *  - POST /evento   lo que frena Guardia en Claude Code (registro ya enmascarado)
 *  - POST /github   webhooks de GitHub (push / pull_request) → patrulla ese repo
 *  - POST /patrullar {repo}  disparo manual (demo, cron, otro sistema)
 *  - GET  /salud
 * Cada evento pasa por un triage con Mistral (qué hacer, prioridad, resumen para el equipo).
 * Las multas NO las decide el modelo: las calcula Vigía con reglas y el texto oficial
 * (Croma). El modelo solo puede subir la urgencia, nunca bajarla del piso que ponen las reglas.
 * Sin llave de modelo, decide con reglas. Todo lo que sale al modelo va enmascarado.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { join } from "node:path";
import { maskIdentifiers } from "./detect/identifiers";
import { PANEL_HTML, panelEvents } from "./panel";
import { formatMoney, type CompanyProfile } from "./fines";
import type { EvidenceRecord } from "./guardia/evidence";
import { LAWS, type LawId } from "./laws";
import type { ChatProvider } from "./legal/providers";
import { buildRegistro, registroMarkdown, type RegistroIA } from "./registro";
import { buildReport, legalEngineFromEnv, loadPrevious, officialFromEnv, saveReport, type PatrolReport, type ReportItem } from "./run";
import { scanRepo, type RepoFile } from "./patrol/scan";
import { fetchGithubRepoFromEnv } from "./patrol/sources";
import { proponerArreglo, type Arreglo } from "./arreglos";

export type Accion = "ignorar" | "registrar" | "avisar" | "abrir_issue";
export type Prioridad = "alta" | "media" | "baja";
export interface Triage { accion: Accion; prioridad: Prioridad; resumen: string; razon: string; motor: string }
export interface AgentEvent {
  fuente: "guardia" | "anomalia" | "patrulla" | "registro";
  repo?: string;
  resumen: string;
  datos: unknown;
  /** Lo mínimo que exigen las reglas. El modelo puede subirlo, no bajarlo. */
  piso: Accion;
}
export interface AgentCtx {
  work: string;
  providers: ChatProvider[];
  /** Tokens de GitHub en orden de preferencia (p. ej. GITHUB_TOKEN y luego la sesión de gh). */
  tokens: string[];
  /** Repo donde abrir issues de eventos que no vienen de un repo (Guardia, anomalías). */
  issueRepo?: string;
  company: CompanyProfile;
  maxIssues?: number;
  f?: typeof fetch;
  log?: (line: string) => void;
}
export interface Resultado { id: string; accion: Accion; prioridad: Prioridad; motor: string; issue?: string; nuevo?: boolean; pr?: string; archivo?: string; error?: string }

const ORDER: Accion[] = ["ignorar", "registrar", "avisar", "abrir_issue"];
const PRIOS: Prioridad[] = ["alta", "media", "baja"];

/* ---------- anomalías ---------- */

/** Varios datos frenados en poco tiempo en la misma sesión: alguien (o un agente) insiste. */
export class AnomalyWatch {
  private seen = new Map<string, Array<{ t: number; r: EvidenceRecord }>>();
  private fired = new Map<string, number>();
  constructor(readonly limit = 3, private windowMs = 10 * 60_000) {}
  /** Cuántos datos frenados lleva la sesión dentro de la ventana. */
  count(session: string): number { return this.seen.get(session || "sin-sesion")?.length ?? 0; }
  /** Devuelve la ráfaga (sesión, cuántos y los registros) cuando cruza el umbral; una vez por ventana. */
  observe(r: EvidenceRecord): { sesion: string; cuenta: number; registros: EvidenceRecord[] } | null {
    if (r.action !== "block_prompt" && r.action !== "deny_tool") return null;
    const t = Date.parse(r.ts) || Date.now();
    const key = r.session || "sin-sesion";
    const arr = (this.seen.get(key) ?? []).filter((x) => t - x.t < this.windowMs);
    arr.push({ t, r });
    this.seen.set(key, arr);
    const last = this.fired.get(key);
    if (arr.length >= this.limit && (last === undefined || t - last > this.windowMs)) {
      this.fired.set(key, t);
      return { sesion: key, cuenta: arr.length, registros: arr.map((x) => x.r) };
    }
    return null;
  }
}

/* ---------- triage ---------- */

const SYSTEM = `Eres el agente de fondo de Vigía, que vigila privacidad de datos y gobernanza de IA en equipos de software de Chile, Brasil y la UE.
Recibes UN evento ya enmascarado (nunca verás datos personales reales). Decide qué hacer:
- "abrir_issue": hay que corregir algo en el código o la configuración; se abre un issue en GitHub.
- "avisar": el equipo debe saberlo hoy, pero no requiere un cambio concreto.
- "registrar": queda en la bitácora de cumplimiento, sin molestar a nadie.
- "ignorar": ruido.
No inventes multas, montos ni artículos: esos los calcula Vigía con reglas y vienen en el evento.
Responde SOLO un JSON: {"accion":"abrir_issue|avisar|registrar|ignorar","prioridad":"alta|media|baja","resumen":"una frase en español, clara para un desarrollador","razon":"por qué, en una o dos frases"}`;

export function ruleTriage(ev: AgentEvent): Triage {
  const prioridad: Prioridad = ev.fuente === "anomalia" || ev.piso === "abrir_issue" ? "alta" : ev.piso === "avisar" ? "media" : "baja";
  return { accion: ev.piso, prioridad, resumen: ev.resumen, razon: "Decidido con reglas (sin llave de modelo o el modelo no respondió).", motor: "reglas" };
}

export async function triage(ev: AgentEvent, providers: ChatProvider[]): Promise<Triage> {
  const rules = ruleTriage(ev);
  const payload = maskIdentifiers(JSON.stringify({ fuente: ev.fuente, repo: ev.repo, resumen: ev.resumen, datos: ev.datos }, null, 1)).text.slice(0, 6000);
  for (const p of providers) {
    try {
      const j = JSON.parse(await p.json(SYSTEM, payload)) as Partial<Triage>;
      if (!j.accion || !ORDER.includes(j.accion)) throw new Error("acción inválida");
      const accion = ORDER.indexOf(j.accion) < ORDER.indexOf(ev.piso) ? ev.piso : j.accion;
      return {
        accion,
        prioridad: j.prioridad && PRIOS.includes(j.prioridad) ? j.prioridad : rules.prioridad,
        // Lo que escribe el modelo se vuelve a enmascarar antes de publicarlo.
        resumen: maskIdentifiers(String(j.resumen || rules.resumen)).text.slice(0, 300),
        razon: maskIdentifiers(String(j.razon || "")).text.slice(0, 600),
        motor: p.name,
      };
    } catch { /* siguiente proveedor; al final, reglas */ }
  }
  return rules;
}

/* ---------- acciones ---------- */

const marker = (id: string) => `<!-- vigia:${id} -->`;

async function gh(ctx: AgentCtx, method: string, path: string, body?: unknown): Promise<any> {
  const f = ctx.f ?? fetch;
  let last: unknown = new Error("sin token de GitHub");
  for (const token of ctx.tokens) {
    const r = await f(`https://api.github.com${path}`, {
      method,
      headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "User-Agent": "vigia-agent", "X-GitHub-Api-Version": "2022-11-28", ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.ok) return r.json();
    last = Object.assign(new Error(`GitHub ${method} ${path}: HTTP ${r.status}`), { status: r.status });
    if (![401, 403, 404].includes(r.status)) break;
  }
  throw last;
}

/** Abre un issue con la etiqueta "vigia" (y las que se pasen), salvo que ya haya uno abierto para ese mismo hallazgo. */
export async function openIssue(ctx: AgentCtx, repo: string, id: string, title: string, body: string, labels: string[] = ["vigia"]): Promise<{ url: string; nuevo: boolean }> {
  const open = (await gh(ctx, "GET", `/repos/${repo}/issues?state=open&labels=vigia&per_page=100`)) as Array<{ body?: string; html_url: string }>;
  const dup = open.find((i) => (i.body ?? "").includes(marker(id)));
  if (dup) return { url: dup.html_url, nuevo: false };
  const r = await gh(ctx, "POST", `/repos/${repo}/issues`, { title: title.slice(0, 250), body: `${body}\n\n${marker(id)}`, labels: [...new Set(["vigia", ...labels])] });
  return { url: r.html_url, nuevo: true };
}

const issueNumber = (url?: string) => Number(/\/issues\/(\d+)/.exec(url ?? "")?.[1]) || undefined;

/**
 * Las "manos" del agente: abre un PR con el arreglo en una rama propia, sin tocar la rama principal.
 * Una persona lo revisa y lo mergea. Si ya hay un PR abierto para ese hallazgo, lo reutiliza.
 */
export async function openFixPR(ctx: AgentCtx, repo: string, title: string, a: Arreglo, why: string, issue?: number): Promise<{ url: string; nuevo: boolean }> {
  const branch = `vigia/arreglo-${a.findingId}`;
  const owner = repo.split("/")[0];
  const open = (await gh(ctx, "GET", `/repos/${repo}/pulls?state=open&head=${encodeURIComponent(`${owner}:${branch}`)}`)) as Array<{ html_url: string }>;
  if (open[0]) return { url: open[0].html_url, nuevo: false };

  const base = ((await gh(ctx, "GET", `/repos/${repo}`)) as { default_branch: string }).default_branch;
  const head = (await gh(ctx, "GET", `/repos/${repo}/git/ref/heads/${encodeURIComponent(base)}`)) as { object: { sha: string } };
  try {
    await gh(ctx, "POST", `/repos/${repo}/git/refs`, { ref: `refs/heads/${branch}`, sha: head.object.sha });
  } catch (e) {
    if ((e as { status?: number }).status !== 422) throw e; // 422: la rama ya existe (un intento anterior)
  }
  const path = a.path.split("/").map(encodeURIComponent).join("/");
  const current = (await gh(ctx, "GET", `/repos/${repo}/contents/${path}?ref=${encodeURIComponent(branch)}`)) as { sha: string };
  await gh(ctx, "PUT", `/repos/${repo}/contents/${path}`, {
    message: `Vigía: ${title.replace(/^\[Vigía\]\s*/, "")}`,
    content: Buffer.from(a.despues, "utf8").toString("base64"),
    sha: current.sha,
    branch,
  });
  const body = [
    `Vigía propone este arreglo${issue ? ` para #${issue}` : ""}. Lo hizo el agente de fondo, sin que nadie se lo pidiera; una persona decide si se mergea.`,
    "",
    `**Qué cambia:** ${a.que}`,
    "",
    `**Por qué:** ${why}`,
    "",
    "**Verificado:** Vigía volvió a patrullar el repo con este cambio: el hallazgo desaparece y no aparece ninguno nuevo.",
    a.despuesDeMergear ? `\n**Después de mergear:** ${a.despuesDeMergear}` : "",
    issue ? `\nCloses #${issue}` : "",
    `\n<!-- vigia-pr:${a.findingId} -->`,
  ].join("\n");
  const pr = (await gh(ctx, "POST", `/repos/${repo}/pulls`, { title: `[Vigía] Arreglo: ${title.replace(/^\[Vigía\]\s*/, "")}`.slice(0, 250), head: branch, base, body })) as { html_url: string; number: number };
  if (issue) {
    try {
      await gh(ctx, "POST", `/repos/${repo}/issues/${issue}/comments`, { body: `🛠 Propuse el arreglo en #${pr.number}. Revísalo y, si está bien, mergéalo: este issue se cierra solo.` });
    } catch { /* el comentario es opcional */ }
  }
  return { url: pr.html_url, nuevo: true };
}

/** Lo que el panel necesita de un evento de Guardia: tipos de dato y herramienta, nunca el dato. */
function panelDatos(ev: AgentEvent) {
  if (ev.fuente !== "guardia" && ev.fuente !== "anomalia") return undefined;
  const d = (ev.datos ?? {}) as Record<string, unknown>;
  return { accion: d.accion, herramienta: d.herramienta, tiposDeDato: d.tiposDeDato };
}

function logLine(ctx: AgentCtx, entry: unknown) {
  mkdirSync(join(ctx.work, ".vigia"), { recursive: true });
  appendFileSync(join(ctx.work, ".vigia", "agente.jsonl"), JSON.stringify(entry) + "\n", "utf8");
}

export async function act(ctx: AgentCtx, ev: AgentEvent, t: Triage, issue: { id: string; repo?: string; title: string; body: string }): Promise<Resultado> {
  const out: Resultado = { id: issue.id, accion: t.accion, prioridad: t.prioridad, motor: t.motor };
  const repo = issue.repo ?? ctx.issueRepo;
  if (t.accion === "abrir_issue" && repo && ctx.tokens.length) {
    try {
      const tipo = ev.fuente === "patrulla" || ev.fuente === "registro" ? "patrulla" : "guardia";
      const r = await openIssue(ctx, repo, issue.id, issue.title, issue.body, ["vigia", tipo, `prioridad:${t.prioridad}`]);
      out.issue = r.url; out.nuevo = r.nuevo;
    } catch (e) { out.error = String(e instanceof Error ? e.message : e); }
  }
  // Sin GitHub (o si falló), la acción queda escrita para el equipo.
  if ((t.accion === "abrir_issue" && !out.issue) || t.accion === "avisar") {
    const folder = join(ctx.work, ".vigia", "acciones");
    mkdirSync(folder, { recursive: true });
    const file = join(folder, `${issue.id.replace(/[^\w.-]+/g, "_")}.md`);
    writeFileSync(file, `# ${issue.title}\n\n${issue.body}\n`, "utf8");
    out.archivo = file;
  }
  logLine(ctx, { ts: new Date().toISOString(), fuente: ev.fuente, repo: ev.repo ?? null, resumen: maskIdentifiers(ev.resumen).text, datos: panelDatos(ev), triage: t, resultado: out });
  const ACC: Record<Accion, string> = { abrir_issue: "ABRE ISSUE", avisar: "avisa al equipo", registrar: "lo registra", ignorar: "lo ignora" };
  const res = out.issue ? (out.nuevo ? `issue nuevo → ${out.issue}` : `ya había issue → ${out.issue}`) : out.archivo ? "aviso guardado en .vigia/acciones" : "queda en la bitácora";
  ctx.log?.(`[${t.motor}] ${ev.fuente}: ${ACC[t.accion]} (prioridad ${t.prioridad})\n      piensa: ${t.resumen}\n      → ${res}${out.error ? ` · error: ${out.error}` : ""}`);
  return out;
}

const lawName = (l: string) => LAWS[l as LawId]?.name ?? l;

function triageBlock(t: Triage) {
  return `**Lectura del agente** (${t.motor === "reglas" ? "reglas" : `IA: ${t.motor}`}, prioridad ${t.prioridad}): ${t.resumen}${t.razon ? `\n> ${t.razon}` : ""}`;
}

export function findingIssueBody(r: PatrolReport, it: ReportItem, t: Triage): string {
  const f = it.finding;
  return [
    `Vigía encontró esto en una patrulla automática (solo lectura) de \`${r.repo}\`${r.commit ? ` @ \`${r.commit.slice(0, 7)}\`` : ""}.`,
    "",
    triageBlock(t),
    "",
    `**Dónde:** \`${f.location}\``,
    "```",
    f.evidence.slice(0, 800),
    "```",
    "**Exposición** (calculada con reglas sobre el texto oficial, no por la IA):",
    ...it.exposures.map((e) => `- ${e.lawName} ${e.qualification}: hasta **${formatMoney(e)}** ${e.status === "vigente" ? "(vigente)" : `(exigible desde ${e.enforceableFrom})`}`),
    "",
    `**Citas verificadas:** ${it.legal.citations.map((c) => `[${c.label}](${c.source})${c.live === "confirmada" ? " ✓ Croma" : ""}`).join(" · ") || "—"}`,
    it.exposures[0]?.lawyerQuestion ? `\n**Para el abogado:** ${it.exposures[0].lawyerQuestion}` : "",
    "",
    `Expediente para Skyward y el abogado: \`vigia expediente ${f.id}\`. Datos personales enmascarados; nada sale del repo.`,
  ].join("\n");
}

const whyOf = (it: ReportItem) => it.exposures.length
  ? it.exposures.map((e) => `${e.lawName} ${e.qualification}: hasta ${formatMoney(e)} ${e.status === "vigente" ? "(vigente)" : `(exigible desde ${e.enforceableFrom})`}`).join("; ")
  : "es un riesgo de seguridad para los datos personales del repo.";

/** Si el hallazgo tiene un arreglo verificado, abre (o reutiliza) su PR y lo deja en la bitácora. */
async function fixFor(ctx: AgentCtx, repo: string, it: ReportItem, files: RepoFile[], issueUrl?: string): Promise<string | undefined> {
  const a = proponerArreglo(repo, it.finding, files);
  if (!a || !ctx.tokens.length) return undefined;
  try {
    const pr = await openFixPR(ctx, repo, `[Vigía] ${it.finding.title}`, a, whyOf(it), issueNumber(issueUrl));
    logLine(ctx, { ts: new Date().toISOString(), fuente: "arreglo", repo, hallazgo: it.finding.id, pr: pr.url, nuevo: pr.nuevo });
    ctx.log?.(`[arreglo] ${it.finding.title}\n      → ${pr.nuevo ? "PR nuevo con el arreglo" : "ya había PR"} → ${pr.url}`);
    return pr.url;
  } catch (e) {
    ctx.log?.(`[arreglo] ${it.finding.title} · no pude abrir el PR: ${e instanceof Error ? e.message : e}`);
    return undefined;
  }
}

/**
 * Para TODOS los hallazgos actuales con arreglo (no solo los nuevos): abre el PR y lo enlaza
 * al issue abierto de ese hallazgo, si existe. Es lo que corre `vigia arreglar`.
 */
export async function proponerArreglos(ctx: AgentCtx, r: PatrolReport, files: RepoFile[]): Promise<Array<{ id: string; pr?: string }>> {
  let issues: Array<{ body?: string; html_url: string }> = [];
  try { issues = await gh(ctx, "GET", `/repos/${r.repo}/issues?state=open&labels=vigia&per_page=100`); } catch { /* sin issues: el PR va solo */ }
  const out: Array<{ id: string; pr?: string }> = [];
  for (const it of r.items) {
    const issue = issues.find((i) => (i.body ?? "").includes(marker(it.finding.id)))?.html_url;
    const pr = await fixFor(ctx, r.repo, it, files, issue);
    if (pr) out.push({ id: it.finding.id, pr });
  }
  return out;
}

/** Después de una patrulla: un issue por hallazgo NUEVO con multa (y su PR si hay arreglo), y uno de gobernanza si el registro tiene riesgo alto. */
export async function actOnReport(ctx: AgentCtx, r: PatrolReport, registro?: RegistroIA, files?: RepoFile[]): Promise<Resultado[]> {
  const out: Resultado[] = [];
  const nuevos = r.items.filter((i) => r.diff.added.includes(i.finding.id) && i.exposures.length);
  const max = ctx.maxIssues ?? 5;
  for (const [n, it] of nuevos.entries()) {
    const ev: AgentEvent = {
      fuente: "patrulla", repo: r.repo, piso: n < max ? "abrir_issue" : "avisar",
      resumen: `${it.finding.title} (${it.finding.location})`,
      datos: {
        hallazgo: it.finding.title, tipo: it.finding.kind, ubicacion: it.finding.location, evidencia: it.finding.evidence.slice(0, 600),
        datosSensibles: it.finding.sensitive,
        multas: it.exposures.map((e) => `${e.lawName} ${e.qualification}: hasta ${formatMoney(e)} (${e.status === "vigente" ? "vigente" : `desde ${e.enforceableFrom}`})`),
        citas: it.legal.citations.map((c) => c.label),
      },
    };
    const t = await triage(ev, ctx.providers);
    if (n >= max && t.accion === "abrir_issue") t.accion = "avisar"; // tope de issues por patrulla
    const res = await act(ctx, ev, t, { id: it.finding.id, repo: r.repo, title: `[Vigía] ${it.finding.title}`, body: findingIssueBody(r, it, t) });
    if (files && res.issue) res.pr = await fixFor(ctx, r.repo, it, files, res.issue);
    out.push(res);
  }
  if (registro && registro.resumen.alto > 0) {
    const altos = registro.sistemas.filter((s) => s.riesgo === "alto");
    const ev: AgentEvent = {
      fuente: "registro", repo: r.repo, piso: "avisar",
      resumen: `${altos.length} sistema(s) de IA de riesgo alto en el registro${registro.guardia ? "" : "; Guardia no está instalada"}`,
      datos: { sistemas: altos.map((s) => `${s.nombre} (${s.donde}): ${s.motivo}`), guardia: registro.guardia },
    };
    const t = await triage(ev, ctx.providers);
    const ids = altos.map((s) => `${s.tipo}:${s.donde}:${s.nombre}`).sort().join("|");
    const id = `registro-${createHmac("sha256", "vigia").update(ids).digest("hex").slice(0, 12)}`;
    out.push(await act(ctx, ev, t, { id, repo: r.repo, title: `[Vigía] Gobernanza de IA: ${altos.length} sistema(s) de riesgo alto`, body: `${triageBlock(t)}\n\n${registroMarkdown(registro)}` }));
  }
  return out;
}

/** Patrulla completa de un repo de GitHub con los motores reales (Croma + Mistral) y actúa sobre lo nuevo. */
export async function patrolAndAct(ctx: AgentCtx, repo: string): Promise<{ report: PatrolReport; registro: RegistroIA; resultados: Resultado[] }> {
  const src = await fetchGithubRepoFromEnv(repo, ctx.f);
  const registro = buildRegistro(src.files, repo);
  mkdirSync(join(ctx.work, ".vigia"), { recursive: true });
  writeFileSync(join(ctx.work, ".vigia", "registro-ia.json"), JSON.stringify(registro, null, 2) + "\n", "utf8");
  writeFileSync(join(ctx.work, ".vigia", "registro-ia.md"), registroMarkdown(registro), "utf8");
  const findings = scanRepo(src.files, { repo });
  const engine = await legalEngineFromEnv();
  const official = await officialFromEnv(ctx.work, findings, ctx.company);
  const report = await buildReport(repo, src.commit, findings, ctx.company, engine, loadPrevious(ctx.work, repo), new Date(), official);
  saveReport(ctx.work, report);
  ctx.log?.(`patrulla ${repo} @ ${src.commit.slice(0, 7)}: ${report.diff.added.length} nuevos, ${report.diff.kept.length} siguen, ${report.diff.resolved.length} resueltos`);
  return { report, registro, resultados: await actOnReport(ctx, report, registro, src.files) };
}

/**
 * Un evento de Guardia. Abre issue (uno por sesión) si:
 *  - Guardia negó un envío hacia fuera (deny_tool): el agente intentó sacar el dato, eso ya es un incidente; o
 *  - hay ráfaga: 3 bloqueos en 10 minutos en la misma sesión.
 * Un prompt bloqueado suelto solo queda en la bitácora.
 */
export async function handleGuardia(ctx: AgentCtx, watch: AnomalyWatch, rec: EvidenceRecord): Promise<Resultado> {
  const anomalia = watch.observe(rec);
  const kinds = [...new Set(rec.hits.map((h) => h.kind))];
  const fuga = rec.action === "deny_tool";
  ctx.log?.(`Guardia frenó ${kinds.join(", ")} en ${rec.tool ?? rec.event} · ráfaga en esta sesión: ${watch.count(rec.session ?? "")} de ${watch.limit}${anomalia ? " → ACTIVIDAD INUSUAL" : fuga ? " → INTENTO DE ENVÍO" : ""}`);
  const laws = rec.laws.map(lawName);
  const id = `sesion-${rec.session ?? "sin-sesion"}`;
  if (fuga && !anomalia) {
    const destino = rec.tool ?? rec.event;
    const ev: AgentEvent = {
      fuente: "guardia", piso: "abrir_issue",
      resumen: `El agente de IA intentó enviar ${kinds.join(", ")} fuera del equipo con ${destino}; Guardia lo frenó`,
      datos: { accion: rec.action, herramienta: destino, tiposDeDato: kinds, leyes: laws, categoria: rec.category, sesion: rec.session },
    };
    const t = await triage(ev, ctx.providers);
    const body = `${triageBlock(t)}\n\nEn una sesión de Claude Code (\`${rec.session}\`), el agente de IA intentó sacar datos personales (${kinds.join(", ")}) del equipo con **${destino}**. Guardia lo frenó antes de que se ejecutara: no salió nada. Leyes: ${laws.join(", ")}.\n\n| Hora (UTC) | Herramienta | Qué hizo Guardia | Dato |\n|---|---|---|---|\n| ${rec.ts.slice(11, 19)} | ${destino} | ${rec.action} | ${kinds.join(", ")} |\n\n### Qué hacer\n- [ ] Ver de dónde sacó el agente ese dato: el prompt, un archivo del repo o un MCP\n- [ ] Confirmar si \`${destino}\` debía recibir datos de pacientes (y con qué base legal)\n- [ ] Si necesita identificar al paciente, que use un ID interno o la etiqueta enmascarada\n- [ ] Si el dato vino de un archivo del repo, sacarlo (la patrulla de Vigía propone el PR)\n\nLa evidencia (sin el dato, solo huellas) está en \`.vigia/evidence.jsonl\`.`;
    return act(ctx, ev, t, { id, title: `[Vigía] Guardia frenó un envío de datos personales desde ${destino}`, body });
  }
  if (anomalia) {
    const all = anomalia.registros;
    const bKinds = [...new Set(all.flatMap((r) => r.hits.map((h) => h.kind)))];
    const bLaws = [...new Set(all.flatMap((r) => r.laws))].map(lawName);
    const ev: AgentEvent = {
      fuente: "anomalia", piso: "abrir_issue",
      resumen: `${anomalia.cuenta} intentos de sacar datos personales frenados en menos de 10 minutos en la misma sesión de Claude Code`,
      datos: {
        sesion: anomalia.sesion, tiposDeDato: bKinds, leyes: bLaws,
        intentos: all.map((r) => ({ cuando: r.ts, accion: r.action, herramienta: r.tool ?? r.event, tipos: [...new Set(r.hits.map((h) => h.kind))] })),
      },
    };
    const t = await triage(ev, ctx.providers);
    const filas = all.map((r) => `| ${r.ts.slice(11, 19)} | ${r.tool ?? r.event} | ${r.action} | ${[...new Set(r.hits.map((h) => h.kind))].join(", ")} |`).join("\n");
    const body = `${triageBlock(t)}\n\nGuardia frenó ${anomalia.cuenta} intentos de sacar datos personales (${bKinds.join(", ")}) en una sola sesión de Claude Code (\`${anomalia.sesion}\`). Leyes: ${bLaws.join(", ")}.\n\n| Hora (UTC) | Dónde | Qué hizo Guardia | Dato |\n|---|---|---|---|\n${filas}\n\n### Qué hacer\n- [ ] Ver quién le pidió esos datos al agente y para qué\n- [ ] Revisar si hay un archivo con datos reales en el repo (la patrulla de Vigía propone el PR)\n- [ ] Revisar si el agente tiene más acceso del necesario\n\nLa evidencia (sin el dato, solo huellas) está en \`.vigia/evidence.jsonl\`.`;
    return act(ctx, ev, t, { id, title: `[Vigía] Actividad inusual: ${anomalia.cuenta} datos personales frenados en una sesión`, body });
  }
  const ev: AgentEvent = {
    fuente: "guardia", piso: "registrar",
    resumen: `Guardia: ${rec.action} en ${rec.tool ?? rec.event} (${kinds.join(", ")})`,
    datos: { accion: rec.action, herramienta: rec.tool ?? rec.event, tiposDeDato: kinds, leyes: laws, categoria: rec.category },
  };
  const t = await triage(ev, ctx.providers);
  if (t.accion === "abrir_issue") t.accion = "avisar"; // un evento suelto no abre issues; la ráfaga sí
  return act(ctx, ev, t, { id: `guardia-${rec.session}-${rec.ts}`, title: `[Vigía] ${t.resumen}`, body: `${triageBlock(t)}\n\nEvento de Guardia sin datos: ${rec.action}, ${kinds.join(", ")}, ${laws.join(", ")}.` });
}

/* ---------- servidor ---------- */

export function verifySignature(secret: string, body: Buffer, header: string | undefined): boolean {
  if (!header?.startsWith("sha256=")) return false;
  const exp = Buffer.from(`sha256=${createHmac("sha256", secret).update(body).digest("hex")}`);
  const got = Buffer.from(header);
  return exp.length === got.length && timingSafeEqual(exp, got);
}

const isLocal = (req: IncomingMessage) => ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "");

async function readBody(req: IncomingMessage, limit = 2_000_000): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > limit) throw new Error("cuerpo demasiado grande");
    chunks.push(c as Buffer);
  }
  return Buffer.concat(chunks);
}

export function startAgent(ctx: AgentCtx, opts: { port: number; host: string; secret?: string }): Server {
  const watch = new AnomalyWatch();
  let queue: Promise<unknown> = Promise.resolve();
  const pending = new Set<string>();
  /** Encola el trabajo (uno a la vez) y devuelve su resultado, o undefined si falló. */
  const enqueue = <T>(label: string, job: () => Promise<T>): Promise<T | undefined> => {
    const run = queue.then(job).catch((e) => { ctx.log?.(`error en ${label}: ${e instanceof Error ? e.message : e}`); return undefined; });
    queue = run;
    return run;
  };
  const patrol = (repo: string, why: string) => {
    if (pending.has(repo)) return false;
    pending.add(repo);
    ctx.log?.(`${why}: patrulla de ${repo} en cola`);
    enqueue(`patrulla ${repo}`, async () => { try { await patrolAndAct(ctx, repo); } finally { pending.delete(repo); } });
    return true;
  };
  const send = (res: any, code: number, body: unknown) => { res.writeHead(code, { "Content-Type": "application/json; charset=utf-8" }); res.end(JSON.stringify(body)); };

  return createServer(async (req, res) => {
    try {
      const path = new URL(req.url ?? "/", "http://vigia").pathname;
      if (req.method === "GET" && path === "/salud") {
        return send(res, 200, { ok: true, motor: [...ctx.providers.map((p): string => p.name), "reglas"], croma: Boolean(process.env.CROMA_API_KEY), github: ctx.tokens.length > 0, repoIssues: ctx.issueRepo ?? null });
      }
      if (req.method === "GET" && (path === "/" || path === "/panel" || path === "/panel/datos")) {
        if (!isLocal(req)) return send(res, 403, { error: "solo desde este computador" });
        if (path === "/panel/datos") return send(res, 200, panelEvents(ctx.work));
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
        return res.end(PANEL_HTML);
      }
      if (req.method !== "POST") return send(res, 404, { error: "no existe" });
      const raw = await readBody(req);
      if (path === "/github") {
        if (opts.secret ? !verifySignature(opts.secret, raw, req.headers["x-hub-signature-256"] as string | undefined) : !isLocal(req)) {
          return send(res, 401, { error: "firma inválida (VIGIA_WEBHOOK_SECRET)" });
        }
        const kind = String(req.headers["x-github-event"] ?? "");
        const body = JSON.parse(raw.toString("utf8") || "{}");
        if (kind === "ping") return send(res, 200, { ok: true });
        const repo = body?.repository?.full_name as string | undefined;
        const relevant = kind === "push" || (kind === "pull_request" && ["opened", "synchronize", "reopened"].includes(body?.action));
        if (!relevant || !repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) return send(res, 202, { ignorado: kind || "sin evento" });
        return send(res, 202, { encolado: patrol(repo, `GitHub ${kind}`) });
      }
      if (!isLocal(req)) return send(res, 403, { error: "solo desde este computador" });
      const body = JSON.parse(raw.toString("utf8") || "{}");
      if (path === "/evento") {
        if (!body?.action || !Array.isArray(body?.hits)) return send(res, 400, { error: "se espera un registro de Guardia" });
        const job = enqueue("evento de Guardia", () => handleGuardia(ctx, watch, body as EvidenceRecord));
        // ?esperar=MS: Guardia espera el issue para mostrarlo en el mismo bloqueo (con tope).
        const wait = Math.min(Number(new URL(req.url ?? "/", "http://vigia").searchParams.get("esperar")) || 0, 8000);
        if (!wait) return send(res, 202, { recibido: true });
        const r = await Promise.race([job, new Promise<undefined>((ok) => setTimeout(() => ok(undefined), wait))]);
        return send(res, 200, { recibido: true, issue: r?.issue ?? null, nuevo: r?.nuevo ?? null });
      }
      if (path === "/patrullar") {
        const repo = String(body?.repo ?? "");
        if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return send(res, 400, { error: "se espera {\"repo\":\"dueño/repo\"}" });
        return send(res, 202, { encolado: patrol(repo, "pedido manual") });
      }
      return send(res, 404, { error: "no existe" });
    } catch (e) {
      return send(res, 400, { error: e instanceof Error ? e.message : String(e) });
    }
  }).listen(opts.port, opts.host);
}
