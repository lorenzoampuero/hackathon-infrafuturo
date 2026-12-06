import { describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readEvidence, type EvidenceRecord } from "../guardia/evidence";
import { ARTICLES } from "../legal/corpus";
import { LexicalStore } from "../legal/store";
import { scanRepo } from "../patrol/scan";
import { readLocalDir } from "../patrol/sources";
import { renderReport } from "../report-html";
import { buildReport } from "../run";

const DEMO = join(__dirname, "../../../demo/clinica-andes");
const repo = "lorenzoampuero/vigia-demo-clinica-andes";
const now = new Date("2026-12-06T10:00:00Z");

const ev = (action: EvidenceRecord["action"], fp: string, ts: string): EvidenceRecord => ({
  ts, session: "abc", event: "PreToolUse", tool: "Bash", category: "external_send", action,
  laws: ["cl-21719"], hits: [{ kind: "rut_cl", jurisdiction: "CL", fingerprint: fp, field: "command" }],
});

async function report() {
  const store = new LexicalStore();
  await store.index(ARTICLES);
  return buildReport(repo, "abc1234", scanRepo(readLocalDir(DEMO), { repo, now }), { name: "Clínica Andes", sme: false }, { store, providers: [] }, null, now);
}

describe("reporte único Guardia + Patrulla", () => {
  it("muestra lo que frenó Guardia, sin datos, junto a la patrulla y el expediente", async () => {
    const html = renderReport(await report(), [
      ev("deny_tool", "f1", "2026-12-06T09:00:00Z"),
      ev("block_prompt", "f1", "2026-12-06T09:05:00Z"),
      ev("mask_tool_input", "f2", "2026-12-06T09:10:00Z"),
    ]);
    expect(html).toContain("Guardia en Claude Code");
    expect(html).toContain("Envío externo negado");
    expect(html).toContain("RUT·CL");
    expect(html).toContain("Ley 21.719 (Chile)");
    expect(html).toMatch(/Datos frenados antes de salir<\/span><b>2</);
    expect(html).toMatch(/Identificadores distintos<\/span><b>2</);
    expect(html).toContain("Patrulla en GitHub");
    expect(html).toMatch(/expedientes\/[0-9a-f]+\.skyward\.json/);
    expect(html).not.toContain("12.345.678-5");
  });

  it("sin eventos de Guardia explica cómo instalarla", async () => {
    expect(renderReport(await report())).toContain("vigia install");
  });

  it("lee evidence.jsonl y salta líneas dañadas", () => {
    const dir = mkdtempSync(join(tmpdir(), "vigia-ev-"));
    mkdirSync(join(dir, ".vigia"));
    writeFileSync(join(dir, ".vigia", "evidence.jsonl"), JSON.stringify(ev("deny_tool", "f", now.toISOString())) + "\n{roto\n");
    expect(readEvidence(dir)).toHaveLength(1);
    expect(readEvidence(join(dir, "no-existe"))).toEqual([]);
  });
});
