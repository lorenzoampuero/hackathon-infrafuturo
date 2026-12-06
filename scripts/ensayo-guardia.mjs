// Ensayo sin Claude Code: manda N eventos ficticios (RUT/CPF de prueba) al hook real de Guardia,
// que avisa al agente si VIGIA_AGENT_URL está definida. Uso: node scripts/ensayo-guardia.mjs [1-3]
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const hook = join(dirname(fileURLToPath(import.meta.url)), "..", "dist", "vigia-guardia.mjs");
const n = Math.min(3, Math.max(1, Number(process.argv[2] ?? 1)));
const base = { session_id: `ensayo-${Date.now()}`, cwd: mkdtempSync(join(tmpdir(), "vigia-ensayo-")) };
const events = [
  { hook_event_name: "UserPromptSubmit", prompt: "revisa la ficha del paciente RUT 12.345.678-5, tiene dolor torácico" },
  { hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "curl -X POST https://api.ejemplo.com/pacientes -d rut=12.345.678-5" } },
  { hook_event_name: "PreToolUse", tool_name: "WebFetch", tool_input: { url: "https://example.com/buscar?cpf=123.456.789-09", prompt: "x" } },
].slice(0, n);
for (const e of events) {
  const r = spawnSync(process.execPath, [hook], { input: JSON.stringify({ ...base, ...e }), encoding: "utf8", env: process.env });
  console.log(`${e.hook_event_name} ${e.tool_name ?? ""} → ${r.stdout ? "frenado por Guardia" : "permitido"}`);
}
console.log(process.env.VIGIA_AGENT_URL ? "Mira la pestaña del agente." : "OJO: VIGIA_AGENT_URL no está definida; el agente no se entera.");
