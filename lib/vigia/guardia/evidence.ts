/**
 * Evidencia de Guardia: una línea JSON por decisión en <proyecto>/.vigia/evidence.jsonl.
 * Solo guarda tipo, país, ley y huella con sal. Nunca el valor del dato ni el texto.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import type { Decision } from "./core";

export interface EvidenceRecord {
  ts: string;
  session: string | null;
  event: string;
  tool: string | null;
  category: string | null;
  action: Decision["action"];
  laws: string[];
  hits: Array<{ kind: string; jurisdiction: string; fingerprint: string; field: string }>;
}

export function toEvidence(d: Decision, sessionId: string | undefined, now: Date): EvidenceRecord {
  return {
    ts: now.toISOString(),
    // La sesión se guarda con hash: sirve para agrupar, no para rastrear.
    session: sessionId ? createHash("sha256").update(sessionId).digest("hex").slice(0, 12) : null,
    event: d.event,
    tool: d.tool,
    category: d.category,
    action: d.action,
    laws: d.laws,
    hits: d.hits.map(({ kind, jurisdiction, fingerprint, field }) => ({ kind, jurisdiction, fingerprint, field })),
  };
}

/** Lee <dir>/.vigia/evidence.jsonl. Una línea dañada se salta. */
export function readEvidence(dir: string): EvidenceRecord[] {
  const file = join(dir, ".vigia", "evidence.jsonl");
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8").split("\n").filter(Boolean).flatMap((l) => {
    try { return [JSON.parse(l) as EvidenceRecord]; } catch { return []; }
  });
}

export function appendEvidence(dir: string, record: EvidenceRecord): string {
  const folder = join(dir, ".vigia");
  mkdirSync(folder, { recursive: true });
  const file = join(folder, "evidence.jsonl");
  appendFileSync(file, JSON.stringify(record) + "\n", "utf8");
  return file;
}
