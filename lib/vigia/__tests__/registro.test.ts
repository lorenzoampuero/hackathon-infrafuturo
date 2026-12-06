import { describe, expect, it } from "vitest";
import { join } from "node:path";
import { buildRegistro, registroMarkdown } from "../registro";
import { readLocalDir } from "../patrol/sources";

const demo = join(__dirname, "..", "..", "..", "demo", "clinica-andes");

describe("registro de IA", () => {
  it("inventaria el demo: MCP con base de datos y agente sin permisos = riesgo alto", () => {
    const r = buildRegistro(readLocalDir(demo), "local/clinica-andes", new Date("2026-12-06T00:00:00Z"));
    const mcp = r.sistemas.find((s) => s.tipo === "servidor_mcp" && s.nombre === "base-pacientes");
    expect(mcp?.riesgo).toBe("alto");
    expect(mcp?.detalle).not.toContain("demo-password-123");
    expect(mcp?.detalle).toContain("****");
    const agente = r.sistemas.find((s) => s.tipo === "agente");
    expect(agente?.riesgo).toBe("alto");
    expect(agente?.motivo).toMatch(/bypassPermissions/);
    expect(r.guardia).toBe(false);
    expect(r.resumen.alto).toBeGreaterThanOrEqual(2);
    expect(r.sistemas[0].riesgo).toBe("alto");
    expect(registroMarkdown(r)).not.toContain("demo-password-123");
  });

  it("detecta SDKs, modelos, instrucciones y Guardia instalada", () => {
    const r = buildRegistro([
      { path: "package.json", text: JSON.stringify({ dependencies: { "@mistralai/mistralai": "^1", express: "^4" } }) },
      { path: "src/ia.ts", text: 'const model = "mistral-small-latest";' },
      { path: "CLAUDE.md", text: "Reglas\nNo tocar prod" },
      { path: ".claude/settings.json", text: JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ command: "node vigia-guardia.mjs" }] }] } }) },
      { path: ".mcp.json", text: JSON.stringify({ mcpServers: { docs: { command: "npx", args: ["@acme/docs-mcp@1.2.0"] } } }) },
    ], "acme/app");
    expect(r.guardia).toBe(true);
    expect(r.sistemas.find((s) => s.tipo === "sdk_modelo")?.nombre).toBe("Mistral");
    expect(r.sistemas.some((s) => s.tipo === "modelo" && s.nombre === "mistral-small-latest")).toBe(true);
    expect(r.sistemas.some((s) => s.tipo === "instrucciones")).toBe(true);
    expect(r.sistemas.find((s) => s.nombre === "docs")?.riesgo).toBe("bajo");
    expect(r.sistemas.find((s) => s.tipo === "agente")?.riesgo).toBe("bajo");
  });
});
