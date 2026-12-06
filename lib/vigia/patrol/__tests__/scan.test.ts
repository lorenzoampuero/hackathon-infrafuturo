import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { diffPatrol, scanRepo } from "../scan";
import { readLocalDir } from "../sources";
import { exposures } from "../../fines";

const DEMO = join(__dirname, "../../../../demo/clinica-andes");
const now = new Date("2026-12-05T08:00:00Z");

describe("patrulla sobre el repo de demo", () => {
  const findings = scanRepo(readLocalDir(DEMO), { repo: "demo/clinica-andes", now });
  const byKind = (k: string) => findings.filter((f) => f.kind === k);

  it("encuentra el log que imprime RUT y diagnóstico, como dato sensible de Chile", () => {
    const log = findings.find((f) => f.location.endsWith("src/agenda.ts:12"));
    expect(log?.kind).toBe("pii_in_code_or_logs");
    expect(log?.jurisdictions).toEqual(["CL"]);
    expect(log?.sensitive).toBe(true);
  });

  it("no marca el log que usa solo un id interno", () => {
    expect(findings.some((f) => f.location.endsWith("src/agenda.ts:18"))).toBe(false);
  });

  it("cuenta los RUT y el CPF del CSV, con su país, sin guardar el valor", () => {
    const csv = findings.find((f) => f.location.includes("pacientes_prueba.csv"));
    expect(csv?.identifiers).toEqual({ rut_cl: 3, cpf_br: 1 });
    expect([...(csv?.jurisdictions ?? [])].sort()).toEqual(["BR", "CL"]);
    expect(csv?.sensitive).toBe(true);
    expect(JSON.stringify(findings)).not.toContain("12.345.678-5");
    expect(JSON.stringify(findings)).not.toContain("529.982.247-25");
  });

  it("el mismo hallazgo tiene multa vigente hoy (LGPD) y futura (Ley 21.719)", () => {
    const csv = findings.find((f) => f.location.includes("pacientes_prueba.csv"))!;
    const e = exposures(csv, { name: "x", sme: false }, new Date("2026-12-05"));
    expect(e.map((x) => `${x.law}:${x.status}`).sort()).toEqual(["br-lgpd:vigente", "cl-21719:exposicion_futura"]);
  });

  it("revisa la configuración del agente con las reglas de Fencia", () => {
    const rules = findings.filter((f) => f.source === "github" && f.title.startsWith("Agente")).map((f) => f.title);
    expect(rules.join(" | ")).toMatch(/permissions bypassed/);
    expect(byKind("secret_in_repo").length + byKind("agent_excessive_access").length).toBeGreaterThanOrEqual(3);
    // Heredan el país de los datos del repo.
    expect(byKind("agent_excessive_access").every((f) => f.jurisdictions.includes("CL"))).toBe(true);
  });

  it("encuentra la contraseña de la URL de conexión y no la guarda", () => {
    const s = byKind("secret_in_repo").find((f) => f.location.includes(".mcp.json"));
    expect(s).toBeDefined();
    expect(s?.evidence).toContain("agenda:****@");
    expect(JSON.stringify(findings)).not.toContain("demo-password-123");
  });

  it("una mala configuración no se califica como filtración de salud ni lleva multa si es baja", () => {
    const agent = byKind("agent_excessive_access");
    expect(agent.every((f) => !f.sensitive)).toBe(true);
    const low = agent.find((f) => f.severity === "low")!;
    const high = agent.find((f) => f.severity === "high")!;
    const p = { name: "x", sme: false };
    expect(exposures(low, p)).toEqual([]);
    expect(exposures(high, p)[0].tier).toBe("grave");
  });

  it("los ids son estables y la diferencia muestra solo lo que cambió", () => {
    const again = scanRepo(readLocalDir(DEMO), { repo: "demo/clinica-andes", now });
    expect(diffPatrol(findings, again).added).toEqual([]);
    const fixed = again.filter((f) => !f.location.includes("pacientes_prueba.csv"));
    const d = diffPatrol(findings, fixed);
    expect(d.resolved).toHaveLength(1);
    expect(d.added).toHaveLength(0);
  });
});
