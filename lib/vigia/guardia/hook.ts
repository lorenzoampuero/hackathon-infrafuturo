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
    const record = toEvidence(decision, input.session_id, now);
    try {
      appendEvidence(process.env.VIGIA_EVIDENCE_DIR ?? input.cwd ?? process.cwd(), record);
    } catch {
      // Sin evidencia igual se protege el dato.
    }
    // Despierta al agente de fondo (vigia agent). Solo viaja el registro enmascarado; si no responde, se sigue.
    // Cuando niega un envío, espera un poco el issue que abre el agente para mostrarlo en el mismo bloqueo.
    const agent = process.env.VIGIA_AGENT_URL?.trim();
    const esperar = decision.action === "deny_tool" ? Number(process.env.VIGIA_ESPERA_MS ?? 4000) : 0;
    if (agent) {
      try {
        const r = await fetch(`${agent.replace(/\/$/, "")}/evento${esperar ? `?esperar=${esperar - 500}` : ""}`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(record), signal: AbortSignal.timeout(esperar || 800),
        });
        const issue = esperar ? ((await r.json()) as { issue?: string | null }).issue : null;
        if (issue && decision.message) {
          const n = /\/issues\/(\d+)/.exec(issue)?.[1];
          decision.message += `\nEl agente de Vigía ya abrió el issue${n ? ` #${n}` : ""} para el equipo: ${issue}`;
        }
      } catch { /* agente apagado o lento: Guardia no depende de él */ }
    }
    const out = hookOutput(decision);
    if (out) process.stdout.write(JSON.stringify(out));
  } catch (err) {
    // Fail-open. Con VIGIA_DEBUG=1 se ve la causa en stderr.
    if (process.env.VIGIA_DEBUG) process.stderr.write(`vigia: ${String(err)}\n`);
  }
}

void main();
