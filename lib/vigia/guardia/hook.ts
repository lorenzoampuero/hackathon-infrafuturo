/**
 * Ejecutable del hook: Claude Code manda el evento por stdin y lee la respuesta por stdout.
 * Falla abierto: si algo se rompe, no responde nada y el agente sigue (un hook roto
 * no debe dejar a un equipo sin trabajar). La evidencia se guarda en <cwd>/.vigia/.
 */
import { decide, type HookInput } from "./core";
import { appendEvidence, toEvidence } from "./evidence";
import { hookOutput } from "./output";

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const c of process.stdin) chunks.push(c as Buffer);
  // Sin BOM: PowerShell lo antepone al hacer pipe y rompe JSON.parse.
  return Buffer.concat(chunks).toString("utf8").replace(/^﻿/, "");
}

async function main() {
  try {
    const input = JSON.parse(await readStdin()) as HookInput;
    const now = new Date();
    const decision = decide(input, { salt: process.env.VIGIA_SALT ?? "vigia", today: now });
    if (decision.action === "allow") return;
    try {
      appendEvidence(process.env.VIGIA_EVIDENCE_DIR ?? input.cwd ?? process.cwd(), toEvidence(decision, input.session_id, now));
    } catch {
      // Sin evidencia igual se protege el dato.
    }
    const out = hookOutput(decision);
    if (out) process.stdout.write(JSON.stringify(out));
  } catch (err) {
    // Fail-open. Con VIGIA_DEBUG=1 se ve la causa en stderr.
    if (process.env.VIGIA_DEBUG) process.stderr.write(`vigia: ${String(err)}\n`);
  }
}

void main();
