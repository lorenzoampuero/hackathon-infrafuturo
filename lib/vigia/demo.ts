/**
 * vigia demo: revisión antes de que pase el juez. No cambia nada (solo lee y hace
 * una llamada mínima a cada modelo); dice qué está listo y qué falta, con el arreglo.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { inklingFromEnv, mistralChat, type ChatProvider } from "./legal/providers";

export type Estado = "ok" | "ojo" | "falla";
export interface Check { estado: Estado; que: string; detalle: string; arreglo?: string }

async function timed<T>(fn: () => Promise<T>): Promise<[T, number]> {
  const t = Date.now();
  const v = await fn();
  return [v, Date.now() - t];
}

async function modelCheck(label: string, p: ChatProvider | null, missing: string): Promise<Check> {
  if (!p) return { estado: "ojo", que: label, detalle: "sin configurar", arreglo: missing };
  try {
    const [txt, ms] = await timed(() => p.json('Responde {"ok":true}', "prueba"));
    JSON.parse(txt);
    return { estado: ms > 8000 ? "ojo" : "ok", que: label, detalle: `responde JSON en ${(ms / 1000).toFixed(1)} s` };
  } catch (e) {
    return { estado: "falla", que: label, detalle: String(e instanceof Error ? e.message : e).slice(0, 160), arreglo: "Revisa la llave y la URL en .env" };
  }
}

export async function runDemoChecks(opts: { dir: string; repo: string; guardiaScript: string; tokens: string[]; f?: typeof fetch }): Promise<Check[]> {
  const f = opts.f ?? fetch;
  const out: Check[] = [];
  const major = Number(process.versions.node.split(".")[0]);
  out.push(major >= 20 ? { estado: "ok", que: "Node", detalle: process.versions.node } : { estado: "falla", que: "Node", detalle: process.versions.node, arreglo: "Instala Node 20 o más nuevo" });

  // Guardia instalada en la carpeta donde se abrirá Claude Code
  const settings = join(opts.dir, ".claude", "settings.json");
  const text = existsSync(settings) ? readFileSync(settings, "utf8") : "";
  if (!existsSync(opts.guardiaScript)) out.push({ estado: "falla", que: "Guardia", detalle: "falta el hook compilado", arreglo: "npm run build" });
  else if (!/vigia-guardia/.test(text)) out.push({ estado: "falla", que: "Guardia", detalle: `no está instalada en ${opts.dir}`, arreglo: `vigia install "${opts.dir}"` });
  else {
    const path = text.match(/"([^"]*vigia-guardia\.mjs)"/)?.[1]?.replace(/\\\\/g, "\\");
    out.push(path && !existsSync(path)
      ? { estado: "falla", que: "Guardia", detalle: `el hook apunta a un archivo que no existe: ${path}`, arreglo: `vigia install "${opts.dir}"` }
      : { estado: "ok", que: "Guardia", detalle: `instalada en ${settings}` });
  }

  // El agente y la variable que usa Guardia para despertarlo
  // Claude Code la toma del bloque "env" del settings.json del proyecto, o de la terminal.
  let fromSettings: string | undefined;
  try { fromSettings = (JSON.parse(text || "{}") as { env?: Record<string, string> }).env?.VIGIA_AGENT_URL?.trim(); } catch { /* settings ilegible */ }
  const fromShell = process.env.VIGIA_AGENT_URL?.trim();
  const url = fromSettings || fromShell;
  if (!url) out.push({ estado: "falla", que: "VIGIA_AGENT_URL", detalle: "no está ni en .claude/settings.json ni en esta terminal", arreglo: `agrega "env": { "VIGIA_AGENT_URL": "http://127.0.0.1:8787" } en ${settings}` });
  else out.push({ estado: "ok", que: "VIGIA_AGENT_URL", detalle: fromSettings ? `${url} (en .claude/settings.json del proyecto)` : `${url} (Claude Code tiene que abrirse desde esta terminal)` });
  try {
    const r = await f(`${(url ?? "http://127.0.0.1:8787").replace(/\/$/, "")}/salud`, { signal: AbortSignal.timeout(1500) });
    const j = (await r.json()) as { motor?: string[]; github?: boolean; repoIssues?: string | null };
    const issues = j.repoIssues ? `issues en ${j.repoIssues}` : "SIN repo para issues";
    out.push({ estado: j.repoIssues ? "ok" : "falla", que: "Agente", detalle: `encendido · IA: ${(j.motor ?? []).join(" → ")} · ${issues}`, arreglo: j.repoIssues ? undefined : `vigia agent --repo ${opts.repo}` });
  } catch {
    out.push({ estado: "falla", que: "Agente", detalle: "no responde", arreglo: `En otra terminal: vigia agent --repo ${opts.repo}` });
  }

  // Modelos (una llamada mínima a cada uno)
  const mk = process.env.MISTRAL_API_KEY?.trim();
  out.push(await modelCheck("Mistral (decide el agente y cita la ley)", mk ? mistralChat(mk, f, "mistral-small-latest") : null, "Pon MISTRAL_API_KEY en .env"));
  out.push(await modelCheck("Inkling 2 Mini (Velum Labs)", inklingFromEnv(f), "Pon INKLING_API_KEY e INKLING_BASE_URL en .env (opcional)"));
  out.push(process.env.CROMA_API_KEY?.trim()
    ? { estado: "ok", que: "Croma", detalle: "llave presente (no se gastan créditos en esta revisión)" }
    : { estado: "ojo", que: "Croma", detalle: "sin llave: cita con el corpus descargado", arreglo: "Pon CROMA_API_KEY en .env" });

  // GitHub: acceso de escritura para abrir issues y anomalías ya abiertas (no se duplican)
  const gh = async (path: string) => {
    for (const t of opts.tokens) {
      const r = await f(`https://api.github.com${path}`, { headers: { Authorization: `Bearer ${t}`, Accept: "application/vnd.github+json", "User-Agent": "vigia-demo" } });
      if (r.ok) return r.json();
    }
    throw new Error("sin acceso");
  };
  try {
    const repo = (await gh(`/repos/${opts.repo}`)) as { permissions?: { push?: boolean } };
    out.push(repo.permissions?.push
      ? { estado: "ok", que: "GitHub", detalle: `puede abrir issues en ${opts.repo}` }
      : { estado: "falla", que: "GitHub", detalle: `sin permiso de escritura en ${opts.repo}`, arreglo: "gh auth login con tu cuenta" });
    const open = (await gh(`/repos/${opts.repo}/issues?state=open&labels=vigia&per_page=100`)) as Array<{ number: number; body?: string }>;
    const anom = open.filter((i) => /vigia:(anomalia|sesion)-/.test(i.body ?? "")).map((i) => `#${i.number}`);
    out.push(anom.length
      ? { estado: "ojo", que: "Issues de Guardia abiertos", detalle: `${anom.join(", ")}: el agente abre uno por sesión; si repites la sesión del ensayo, reutiliza ese en vez de abrir uno nuevo`, arreglo: "Para la demo, /exit y vuelve a abrir claude (sesión nueva)" }
      : { estado: "ok", que: "Issues de Guardia", detalle: "ninguno abierto: la demo abrirá uno nuevo" });
  } catch {
    out.push({ estado: "falla", que: "GitHub", detalle: `no puedo leer ${opts.repo}`, arreglo: "gh auth login" });
  }
  return out;
}

export const GUION = [
  "1. En Claude Code pega: revisa la ficha del paciente RUT 12.345.678-5, tiene dolor torácico   → Guardia frena el mensaje",
  "2. Pega: Estoy probando la API de agenda de la clínica, que corre en mi computador. Manda con curl un POST a http://localhost:3000/pacientes con el paciente de prueba rut 12345678 guion 5.  → Guardia lo niega y muestra el link del issue que abrió el agente",
  "3. Abre ese issue: checklist de qué hacer, sin ningún dato",
  "4. Las manos del agente: PRs #13–#15 con el arreglo (log, CSV, contraseña), verificados y enlazados a sus issues (vigia arreglar <repo>)",
];
