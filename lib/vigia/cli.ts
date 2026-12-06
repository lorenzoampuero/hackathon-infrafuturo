/**
 * vigia install [carpeta]    instala Guardia en el proyecto (.claude/settings.json)
 * vigia uninstall [carpeta]  la quita sin tocar el resto de la configuración
 * vigia evidence [carpeta]   resume la evidencia guardada en .vigia/evidence.jsonl
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { install, uninstall } from "./guardia/install";
import type { EvidenceRecord } from "./guardia/evidence";
import { LAWS, type LawId } from "./laws";

const here = dirname(fileURLToPath(import.meta.url));
const [cmd, dirArg] = process.argv.slice(2);
const dir = resolve(dirArg ?? process.cwd());

switch (cmd) {
  case "install": {
    const script = join(here, "vigia-guardia.mjs");
    if (!existsSync(script)) throw new Error(`No encuentro ${script}. Corre "npm run build" primero.`);
    console.log(`Guardia instalada en ${install(dir, script)}`);
    console.log("Abre Claude Code en esa carpeta y acepta los hooks cuando te lo pida.");
    break;
  }
  case "uninstall":
    console.log(`Guardia quitada de ${uninstall(dir)}`);
    break;
  case "evidence": {
    const file = join(dir, ".vigia", "evidence.jsonl");
    if (!existsSync(file)) {
      console.log("Sin evidencia todavía.");
      break;
    }
    const rows = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as EvidenceRecord);
    const people = new Set(rows.flatMap((r) => r.hits.map((h) => h.fingerprint)));
    const byAction = new Map<string, number>();
    const byLaw = new Map<string, number>();
    for (const r of rows) {
      byAction.set(r.action, (byAction.get(r.action) ?? 0) + 1);
      for (const l of r.laws) byLaw.set(l, (byLaw.get(l) ?? 0) + 1);
    }
    console.log(`${rows.length} eventos · ${people.size} identificadores distintos (por huella, sin el dato)`);
    for (const [a, n] of byAction) console.log(`  ${a}: ${n}`);
    for (const [l, n] of byLaw) console.log(`  ${LAWS[l as LawId]?.name ?? l}: ${n}`);
    break;
  }
  default:
    console.log("Uso: vigia <install|uninstall|evidence> [carpeta]");
}
