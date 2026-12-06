/**
 * vigia install [carpeta]            instala Guardia en el proyecto (.claude/settings.json)
 * vigia uninstall [carpeta]          la quita sin tocar el resto de la configuración
 * vigia evidence [carpeta]           resume la evidencia de Guardia (.vigia/evidence.jsonl)
 * vigia patrol <dueño/repo>          patrulla un repo de GitHub en solo lectura
 * vigia patrol --dir <carpeta>       patrulla una carpeta local
 *     opciones: --empresa "Nombre"  --pyme  --ventas-eur N  --ventas-brl N
 *     en un PR: --repo <dueño/repo> --commit <sha> --ci  (falla si el PR agrega algo con multa)
 *     programada: --issues  el agente abre issues de lo nuevo (sin duplicar; --max-issues N)
 * vigia registro <dueño/repo>|--dir   inventario de IA del repo (agentes, MCP, modelos, riesgo)
 * vigia arreglar <dueño/repo>       el agente abre un PR verificado por cada hallazgo con arreglo seguro
 * vigia agent [--port 8787] [--repo dueño/repo]   agente de fondo: webhooks de GitHub y Guardia → Mistral → issues
 * vigia expediente <id>              escribe el expediente (Skyward JSON + memo del abogado)
 * vigia report                       genera la pantalla HTML del último informe
 * Todo se guarda en .vigia/ de la carpeta actual.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { ciResult } from "./ci";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { install, uninstall } from "./guardia/install";
import { readEvidence, type EvidenceRecord } from "./guardia/evidence";
import { LAWS, type LawId } from "./laws";
import { formatMoney, type CompanyProfile } from "./fines";
import { scanRepo } from "./patrol/scan";
import { fetchGithubRepoFromEnv, githubTokens, readLocalDir } from "./patrol/sources";
import { actOnReport, proponerArreglos, startAgent, type AgentCtx } from "./agent";
import { chatProvidersFromEnv, mistralChat, type ChatProvider } from "./legal/providers";
import { GUION, runDemoChecks } from "./demo";
import { buildReport, legalEngineFromEnv, loadPrevious, officialFromEnv, saveReport, type PatrolReport } from "./run";
import { lawyerMemo, skywardEvidence } from "./expediente";
import { renderReport } from "./report-html";
import { buildRegistro, registroMarkdown, tipoLabel, type RegistroIA } from "./registro";

const here = dirname(fileURLToPath(import.meta.url));

// Llaves: .env de la carpeta actual y luego el del repo de Vigía. Lo que ya está en el entorno manda.
for (const file of [join(process.cwd(), ".env"), join(here, "..", ".env")]) {
  if (existsSync(file)) try { process.loadEnvFile(file); } catch { /* .env mal formado: se ignora */ }
}
// Un valor que sigue siendo el texto de ejemplo "(aquí va …)" cuenta como vacío.
for (const [k, v] of Object.entries(process.env)) if (v?.trim().startsWith("(")) delete process.env[k];
const argv = process.argv.slice(2);
const cmd = argv[0];
const flag = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const has = (name: string) => argv.includes(name);
const positional = argv.slice(1).filter((a, i, all) => !a.startsWith("--") && !(i > 0 && all[i - 1].startsWith("--") && !["--pyme", "--global", "--ci", "--issues"].includes(all[i - 1])));
const work = process.cwd();

function saveRegistro(r: RegistroIA): RegistroIA {
  mkdirSync(join(work, ".vigia"), { recursive: true });
  writeFileSync(join(work, ".vigia", "registro-ia.json"), JSON.stringify(r, null, 2) + "\n", "utf8");
  writeFileSync(join(work, ".vigia", "registro-ia.md"), registroMarkdown(r), "utf8");
  return r;
}

/** Triage: Mistral rápido primero; con VIGIA_AGENT_IA=inkling, Inkling 2 Mini (Velum Labs) va primero. */
function agentProviders(): ChatProvider[] {
  const fast = process.env.MISTRAL_API_KEY ? [mistralChat(process.env.MISTRAL_API_KEY.trim(), fetch, process.env.VIGIA_AGENT_MODEL?.trim() || "mistral-small-latest")] : [];
  const rest = chatProvidersFromEnv().filter((p) => p.name !== "mistral");
  const list = [...fast, ...rest];
  if (process.env.VIGIA_AGENT_IA?.trim() === "inkling") list.sort((a, b) => Number(b.name === "inkling") - Number(a.name === "inkling"));
  return list;
}

function agentCtx(company: CompanyProfile, issueRepo?: string): AgentCtx {
  return {
    work, company, issueRepo, tokens: githubTokens(), providers: agentProviders(),
    maxIssues: flag("--max-issues") ? Number(flag("--max-issues")) : 5,
    log: (l) => console.log(`  ${new Date().toISOString().slice(11, 19)} ${l}`),
  };
}

function lastReport(): PatrolReport {
  const file = join(work, ".vigia", "ultimo-informe.json");
  if (!existsSync(file)) throw new Error('No hay informe. Corre "vigia patrol" primero.');
  return JSON.parse(readFileSync(file, "utf8")) as PatrolReport;
}

async function main() {
  switch (cmd) {
    case "install": {
      const dir = resolve(positional[0] ?? work);
      // En la carpeta de usuario, .claude/settings.json es la config global de Claude Code:
      // instalaría Guardia en todos los proyectos. Se pide la carpeta del proyecto.
      if (dir === resolve(homedir()) && !has("--global")) {
        console.log("Estás en tu carpeta de usuario: aquí Guardia quedaría activa en TODOS tus proyectos.\nEntra a la carpeta del proyecto y corre `vigia install`, o usa `vigia install <carpeta>`.\n(Si de verdad la quieres en todos: `vigia install --global`.)");
        process.exitCode = 1;
        break;
      }
      const script = join(here, "vigia-guardia.mjs");
      if (!existsSync(script)) throw new Error(`No encuentro ${script}. Corre "npm run build" primero.`);
      console.log(`Guardia instalada en ${install(dir, script)}`);
      console.log("Abre Claude Code en esa carpeta y acepta los hooks cuando te lo pida.");
      break;
    }
    case "uninstall":
      console.log(`Guardia quitada de ${uninstall(resolve(positional[0] ?? work))}`);
      break;
    case "evidence": {
      const file = join(resolve(positional[0] ?? work), ".vigia", "evidence.jsonl");
      if (!existsSync(file)) { console.log("Sin evidencia todavía."); break; }
      const rows = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as EvidenceRecord);
      const people = new Set(rows.flatMap((r) => r.hits.map((h) => h.fingerprint)));
      const byAction = new Map<string, number>(), byLaw = new Map<string, number>();
      for (const r of rows) {
        byAction.set(r.action, (byAction.get(r.action) ?? 0) + 1);
        for (const l of r.laws) byLaw.set(l, (byLaw.get(l) ?? 0) + 1);
      }
      console.log(`${rows.length} eventos · ${people.size} identificadores distintos (por huella, sin el dato)`);
      for (const [a, n] of byAction) console.log(`  ${a}: ${n}`);
      for (const [l, n] of byLaw) console.log(`  ${LAWS[l as LawId]?.name ?? l}: ${n}`);
      break;
    }
    case "patrol": {
      const company: CompanyProfile = {
        name: flag("--empresa") ?? "Clínica Andes SpA (demo)",
        sme: has("--pyme"),
        globalTurnoverEUR: flag("--ventas-eur") ? Number(flag("--ventas-eur")) : undefined,
        brazilRevenueBRL: flag("--ventas-brl") ? Number(flag("--ventas-brl")) : undefined,
      };
      const dir = flag("--dir");
      let repo: string, commit: string | null, files;
      if (dir) {
        // --repo da el mismo nombre a dos carpetas (rama base y PR) para compararlas.
        repo = flag("--repo") ?? `local/${basename(resolve(dir))}`; commit = flag("--commit") ?? null; files = readLocalDir(resolve(dir));
      } else {
        repo = positional[0];
        if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("Uso: vigia patrol <dueño/repo> | --dir <carpeta>");
        const gh = await fetchGithubRepoFromEnv(repo);
        files = gh.files; commit = gh.commit;
      }
      const registro = saveRegistro(buildRegistro(files, repo));
      const findings = scanRepo(files, { repo });
      const engine = await legalEngineFromEnv();
      const official = await officialFromEnv(work, findings, company);
      const report = await buildReport(repo, commit, findings, company, engine, loadPrevious(work, repo), new Date(), official);
      saveReport(work, report);
      console.log(`Patrulla de ${repo}${commit ? ` @ ${commit.slice(0, 7)}` : ""}: ${files.length} archivos leídos en solo lectura`);
      console.log(`Motor legal: ${engine.providers.map((p) => p.name).join(" → ") || "local (sin llaves de modelo)"} · búsqueda: ${engine.store.name}`);
      if (!report.official) console.log("Fuente oficial: sin llave de Croma (CROMA_API_KEY); se usa el corpus descargado");
      else {
        for (const l of report.official.laws) {
          const ok = l.articles.filter((a) => a.status === "confirmada").length;
          const missing = l.articles.filter((a) => a.status === "no_disponible").map((a) => a.article);
          const changed = l.articles.filter((a) => a.status === "distinta").map((a) => a.article);
          console.log(`Croma · ${l.name}${l.versionDate ? ` (versión desde ${l.versionDate})` : ""}: ${ok}/${l.articles.length} artículos iguales al texto vigente`
            + (changed.length ? ` · CAMBIARON: ${changed.join(", ")}` : "")
            + (missing.length ? ` · no disponibles en Croma: ${missing.join(", ")}` : ""));
        }
        for (const e of report.official.errors) console.log(`Croma no respondió: ${e}`);
      }
      console.log(`Registro de IA: ${registro.resumen.total} sistema(s), ${registro.resumen.alto} de riesgo alto · .vigia/registro-ia.md`);
      console.log(`${report.diff.added.length} nuevos ·${report.diff.kept.length} siguen abiertos · ${report.diff.resolved.length} resueltos\n`);
      for (const it of report.items) {
        const worst = it.exposures[0];
        console.log(`${report.diff.added.includes(it.finding.id) ? "NUEVO " : "      "}[${it.finding.id}] ${it.finding.title}`);
        for (const e of it.exposures) {
          console.log(`        ${e.lawName} ${e.qualification}: hasta ${formatMoney(e)}${e.status === "exposicion_futura" ? ` (exigible desde ${e.enforceableFrom})` : " (vigente)"}`);
        }
        if (!worst) {
          console.log(it.finding.kind === "agent_excessive_access"
            ? `        riesgo de configuración (${it.finding.severity ?? "?"}): se corrige, pero no se le asigna multa`
            : "        sin ley asociada (no hay datos personales de un país identificado)");
        }
        const live = it.legal.citations.filter((c) => c.live === "confirmada").length;
        console.log(`        ${it.legal.citations.length} cita(s) verificada(s) · motor ${it.legal.provider}`
          + (report.official ? ` · ${live} confirmada(s) hoy en Croma` : ""));
      }
      console.log(`\nInforme: .vigia/ultimo-informe.json · "vigia report" para la pantalla · "vigia expediente <id>" para el abogado`);
      if (has("--issues")) {
        // Patrulla programada (cron): el agente decide y abre issues de lo nuevo, sin duplicar.
        if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("--issues necesita un repo de GitHub (dueño/repo o --repo)");
        console.log("\nAgente:");
        const res = await actOnReport(agentCtx(company, repo), report, registro, dir ? undefined : files);
        if (!res.length) console.log("  nada nuevo que reportar");
      }
      if (has("--ci")) {
        const ci = ciResult(report);
        for (const a of ci.annotations) console.log(a);
        if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, ci.markdown + "\n", "utf8");
        writeFileSync(join(work, ".vigia", "resumen-pr.md"), ci.markdown + "\n", "utf8");
        if (ci.failing.length) {
          console.log(`\nVigía: este PR agrega ${ci.failing.length} problema(s) con multa. Check en rojo.`);
          process.exitCode = 1;
        } else console.log("\nVigía: nada nuevo con multa en este PR. Check en verde.");
      }
      break;
    }
    case "arreglar": {
      // El agente propone un PR verificado para cada hallazgo actual que tenga arreglo seguro.
      const repo = positional[0];
      if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("Uso: vigia arreglar <dueño/repo>");
      const company: CompanyProfile = { name: flag("--empresa") ?? "Clínica Andes SpA (demo)", sme: has("--pyme") };
      const src = await fetchGithubRepoFromEnv(repo);
      const findings = scanRepo(src.files, { repo });
      const engine = await legalEngineFromEnv();
      const report = await buildReport(repo, src.commit, findings, company, engine, loadPrevious(work, repo), new Date(), null);
      console.log(`Patrulla de ${repo} @ ${src.commit.slice(0, 7)}: ${findings.length} hallazgos. Busco los que tienen arreglo seguro…`);
      const prs = await proponerArreglos(agentCtx(company, repo), report, src.files);
      console.log(prs.length ? `\n${prs.length} PR(s) con arreglo:\n${prs.map((p) => `  ${p.pr}`).join("\n")}` : "\nNingún hallazgo tiene un arreglo automático seguro.");
      break;
    }
    case "agent": {
      const port = Number(flag("--port") ?? 8787);
      const host = flag("--host") ?? "127.0.0.1";
      const secret = process.env.VIGIA_WEBHOOK_SECRET?.trim() || undefined;
      const ctx = agentCtx({ name: flag("--empresa") ?? "Clínica Andes SpA (demo)", sme: has("--pyme") }, flag("--repo") ?? process.env.VIGIA_REPO?.trim());
      startAgent(ctx, { port, host, secret });
      console.log(`Vigía agente escuchando en http://${host}:${port}`);
      console.log(`  IA: ${ctx.providers.map((p) => p.name).join(" → ") || "sin llave: decide con reglas"} · leyes: ${process.env.CROMA_API_KEY ? "Croma (texto vigente)" : "corpus descargado"} · GitHub: ${ctx.tokens.length ? "sí" : "no (acciones quedan en .vigia/acciones)"}`);
      console.log(`  issues de Guardia/anomalías en: ${ctx.issueRepo ?? "(ninguno; usa --repo dueño/repo)"} · webhooks GitHub: ${secret ? "con firma" : "solo locales (define VIGIA_WEBHOOK_SECRET para exponerlo)"}`);
      console.log("  POST /evento (Guardia) · POST /github (webhook) · POST /patrullar {repo} · GET /salud");
      console.log("  Para que Guardia lo despierte: $env:VIGIA_AGENT_URL = \"http://127.0.0.1:" + port + "\"");
      if (host !== "127.0.0.1" && host !== "localhost" && !secret) console.log("  OJO: escuchas fuera de este computador sin VIGIA_WEBHOOK_SECRET; /github rechazará todo lo remoto.");
      await new Promise(() => {});
      break;
    }
    case "demo": {
      const repo = flag("--repo") ?? process.env.VIGIA_REPO?.trim() ?? "lorenzoampuero/vigia-demo-clinica-andes";
      const dir = resolve(flag("--dir") ?? positional[0] ?? work);
      console.log(`Revisión antes del pitch · proyecto de Claude Code: ${dir} · repo: ${repo}\n`);
      const checks = await runDemoChecks({ dir, repo, guardiaScript: join(here, "vigia-guardia.mjs"), tokens: githubTokens() });
      const icon = { ok: "[ OK ]", ojo: "[ OJO]", falla: "[FALLA]" } as const;
      for (const c of checks) {
        console.log(`${icon[c.estado]} ${c.que}: ${c.detalle}`);
        if (c.arreglo && c.estado !== "ok") console.log(`         arreglo: ${c.arreglo}`);
      }
      const bad = checks.filter((c) => c.estado === "falla").length;
      console.log(bad ? `\n${bad} cosa(s) por arreglar antes de la demo.` : "\nTodo listo para la demo.");
      console.log(`\nGuion en vivo (menos de 1 minuto):\n${GUION.map((l) => `  ${l}`).join("\n")}`);
      if (bad) process.exitCode = 1;
      break;
    }
    case "registro": {
      const dir = flag("--dir");
      let repo: string, files;
      if (dir) { repo = flag("--repo") ?? `local/${basename(resolve(dir))}`; files = readLocalDir(resolve(dir)); }
      else {
        repo = positional[0];
        if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("Uso: vigia registro <dueño/repo> | --dir <carpeta>");
        files = (await fetchGithubRepoFromEnv(repo)).files;
      }
      const r = saveRegistro(buildRegistro(files, repo));
      console.log(`Registro de IA de ${repo}: ${r.resumen.total} sistema(s) · ${r.resumen.alto} alto · ${r.resumen.medio} medio · ${r.resumen.bajo} bajo · Guardia ${r.guardia ? "instalada" : "NO instalada"}`);
      for (const s of r.sistemas) console.log(`  [${s.riesgo}] ${tipoLabel(s.tipo)} ${s.nombre} (${s.donde}): ${s.motivo}`);
      console.log("Guardado en .vigia/registro-ia.json y .vigia/registro-ia.md");
      break;
    }
    case "expediente": {
      const r = lastReport();
      const id = positional[0];
      const item = r.items.find((i) => i.finding.id === id) ?? (id ? undefined : r.items[0]);
      if (!item) throw new Error(`No existe el hallazgo ${id}`);
      const folder = join(work, ".vigia", "expedientes");
      mkdirSync(folder, { recursive: true });
      const json = join(folder, `${item.finding.id}.skyward.json`);
      const md = join(folder, `${item.finding.id}.abogado.md`);
      writeFileSync(json, JSON.stringify(skywardEvidence(r, item), null, 2) + "\n", "utf8");
      writeFileSync(md, lawyerMemo(r, item), "utf8");
      console.log(`Expediente para Skyward: ${json}\nMemo para el abogado: ${md}`);
      break;
    }
    case "report": {
      const file = join(work, ".vigia", "reporte.html");
      const guardia = readEvidence(work);
      const regFile = join(work, ".vigia", "registro-ia.json");
      const registro = existsSync(regFile) ? (JSON.parse(readFileSync(regFile, "utf8")) as RegistroIA) : undefined;
      writeFileSync(file, renderReport(lastReport(), guardia, registro), "utf8");
      console.log(`Pantalla: ${file}${guardia.length ? ` (incluye ${guardia.length} evento(s) de Guardia)` : ""}`);
      break;
    }
    default:
      console.log("Uso: vigia <install|uninstall|evidence|patrol|arreglar|registro|agent|demo|expediente|report>");
  }
}

main().catch((e) => {
  console.error(`vigia: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
