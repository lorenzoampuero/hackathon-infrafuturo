/**
 * Instala o quita los hooks de Guardia en <proyecto>/.claude/settings.json.
 * Se instala a nivel de proyecto, no en la configuración global de la persona,
 * y se fusiona con lo que ya exista sin pisarlo.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const EVENTS = ["UserPromptSubmit", "PreToolUse", "PostToolUse"] as const;
const MARK = "vigia-guardia";

interface HookEntry { type: string; command: string; args?: string[]; timeout?: number; [k: string]: unknown }
interface Group { matcher?: string; hooks: HookEntry[] }
type Settings = { hooks?: Record<string, Group[]>; [k: string]: unknown };

const isOurs = (h: HookEntry) => Array.isArray(h.args) && h.args.some((a) => a.includes(MARK));

/** Devuelve la configuración nueva sin tocar la original. */
export function withGuardia(settings: Settings, scriptPath: string): Settings {
  const next: Settings = structuredClone(withoutGuardia(settings));
  next.hooks ??= {};
  for (const ev of EVENTS) {
    const entry: HookEntry = { type: "command", command: "node", args: [scriptPath], timeout: 10 };
    const group: Group = ev === "UserPromptSubmit" ? { hooks: [entry] } : { matcher: "*", hooks: [entry] };
    next.hooks[ev] = [...(next.hooks[ev] ?? []), group];
  }
  return next;
}

export function withoutGuardia(settings: Settings): Settings {
  const next: Settings = structuredClone(settings);
  if (!next.hooks) return next;
  for (const [ev, groups] of Object.entries(next.hooks)) {
    const kept = groups
      .map((g) => ({ ...g, hooks: g.hooks.filter((h) => !isOurs(h)) }))
      .filter((g) => g.hooks.length > 0);
    if (kept.length) next.hooks[ev] = kept;
    else delete next.hooks[ev];
  }
  if (!Object.keys(next.hooks).length) delete next.hooks;
  return next;
}

export function settingsPath(projectDir: string) {
  return join(projectDir, ".claude", "settings.json");
}

function load(file: string): Settings {
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Settings) : {};
}

function save(file: string, s: Settings) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(s, null, 2) + "\n", "utf8");
}

export function install(projectDir: string, scriptPath: string): string {
  const file = settingsPath(projectDir);
  save(file, withGuardia(load(file), scriptPath));
  return file;
}

export function uninstall(projectDir: string): string {
  const file = settingsPath(projectDir);
  if (existsSync(file)) save(file, withoutGuardia(load(file)));
  return file;
}

export { MARK };
