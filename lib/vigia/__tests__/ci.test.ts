import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { ciResult, fileAndLine } from "../ci";
import { ARTICLES } from "../legal/corpus";
import { LexicalStore } from "../legal/store";
import { scanRepo } from "../patrol/scan";
import { readLocalDir } from "../patrol/sources";
import { buildReport } from "../run";

const DEMO = join(__dirname, "../../../demo/clinica-andes");
const repo = "lorenzoampuero/vigia-demo-clinica-andes";
const company = { name: "x", sme: false };
const now = new Date("2026-12-06T10:00:00Z");

async function engine() {
  const store = new LexicalStore();
  await store.index(ARTICLES);
  return { store, providers: [] };
}

describe("Vigía en un Pull Request", () => {
  it("solo lo nuevo del PR con multa pone el check en rojo, con anotación en la línea", async () => {
    const baseFiles = readLocalDir(DEMO);
    const base = await buildReport(repo, "base", scanRepo(baseFiles, { repo, now }), company, await engine(), null, now);
    const headFiles = [...baseFiles, {
      path: "src/telemedicina.ts",
      text: 'import { log } from "./logger";\nexport function cita(p: { cpf: string }) {\n  log.info(`teleconsulta ${p.cpf}`);\n}\n',
    }];
    const head = await buildReport(repo, "head", scanRepo(headFiles, { repo, now }), company, await engine(), base, now);
    const ci = ciResult(head);
    expect(ci.failing).toHaveLength(1);
    expect(ci.failing[0].finding.location).toBe(`${repo}:src/telemedicina.ts:3`);
    expect(ci.annotations[0]).toMatch(/^::error file=src\/telemedicina\.ts,line=3,title=Vigía%3A /);
    expect(ci.annotations[0]).not.toContain("\n");
    expect(ci.markdown).toContain("este PR agrega 1 problema(s) con multa");
    expect(ci.markdown).toMatch(/ya estaban en la rama base/);
  });

  it("un PR que no agrega nada queda en verde aunque la rama base tenga problemas", async () => {
    const files = readLocalDir(DEMO);
    const base = await buildReport(repo, "base", scanRepo(files, { repo, now }), company, await engine(), null, now);
    const head = await buildReport(repo, "head", scanRepo(files, { repo, now }), company, await engine(), base, now);
    const ci = ciResult(head);
    expect(ci.failing).toEqual([]);
    expect(ci.markdown).toContain("no agrega datos personales");
  });

  it("separa archivo y línea de la ubicación", () => {
    const r = { repo } as never;
    expect(fileAndLine(r, `${repo}:a/b.ts:12`)).toEqual({ file: "a/b.ts", line: 12 });
    expect(fileAndLine(r, `${repo}:.mcp.json`)).toEqual({ file: ".mcp.json", line: null });
  });
});
