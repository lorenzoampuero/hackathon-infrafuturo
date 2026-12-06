import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { parseLocation, proponerArreglo } from "../arreglos";
import { scanRepo } from "../patrol/scan";
import { readLocalDir } from "../patrol/sources";

const DEMO = join(__dirname, "../../../demo/clinica-andes");
const repo = "demo/clinica-andes";

describe("arreglos que propone el agente", () => {
  const files = readLocalDir(DEMO);
  const findings = scanRepo(files, { repo });
  const find = (pred: (t: string, loc: string) => boolean) => findings.find((f) => pred(f.title, f.location))!;

  it("lee la ubicación del hallazgo", () => {
    expect(parseLocation(repo, `${repo}:src/agenda.ts:12`)).toEqual({ path: "src/agenda.ts", line: 12 });
    expect(parseLocation(repo, `${repo}:.claude/settings.json`)).toEqual({ path: ".claude/settings.json", line: 0 });
    expect(parseLocation(repo, "otro/repo:x.ts:1")).toBeNull();
  });

  it("el log deja de imprimir RUT y diagnóstico, y el resto del mensaje queda igual", () => {
    const f = find((t) => t.startsWith("Log que imprime"));
    const a = proponerArreglo(repo, f, files)!;
    expect(a.path).toBe("src/agenda.ts");
    const line = a.despues.split("\n")[11];
    expect(line).toContain("[rut omitido]");
    expect(line).toContain("[diagnostico omitido]");
    expect(line).toContain("${fecha.toISOString()}");
    expect(a.despues.split("\n")).toHaveLength(a.antes.split("\n").length);
  });

  it("el CSV queda con etiquetas, sin ningún RUT ni CPF real", () => {
    const f = find((t, loc) => t.includes("identificador") && loc.includes("pacientes_prueba.csv"));
    const a = proponerArreglo(repo, f, files)!;
    expect(a.despues).toContain("[RUT·CL]");
    expect(a.despues).toContain("[CPF·BR]");
    expect(a.despues).not.toMatch(/\d{1,2}\.\d{3}\.\d{3}-[\dkK]/);
  });

  it("la contraseña de la URL pasa a una variable de entorno, y pide rotarla", () => {
    const f = find((t, loc) => t.startsWith("Credencial") && loc.includes(".mcp.json"));
    const a = proponerArreglo(repo, f, files)!;
    expect(a.despues).toContain("postgresql://agenda:${DB_PASSWORD}@db.clinica-andes.example");
    expect(a.despues).not.toContain("demo-password-123");
    expect(a.despuesDeMergear).toMatch(/rota/);
  });

  it("los permisos del agente no se arreglan solos: los decide una persona", () => {
    const f = findings.find((x) => x.kind === "agent_excessive_access")!;
    expect(proponerArreglo(repo, f, files)).toBeNull();
  });

  it("no propone nada si el cambio no hace desaparecer el hallazgo", () => {
    const f = find((t) => t.startsWith("Log que imprime"));
    const sinArchivo = files.filter((x) => x.path !== "src/agenda.ts");
    expect(proponerArreglo(repo, f, sinArchivo)).toBeNull();
  });
});
