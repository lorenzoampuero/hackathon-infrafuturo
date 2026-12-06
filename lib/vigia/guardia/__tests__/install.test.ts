import { describe, expect, it } from "vitest";
import { withGuardia, withoutGuardia } from "../install";
import { hookOutput } from "../output";
import { decide } from "../core";

const SCRIPT = "C:/x/dist/vigia-guardia.mjs";

describe("install", () => {
  it("agrega los tres hooks sin pisar los existentes", () => {
    const before = {
      model: "opus",
      hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "./mio.sh" }] }] },
    };
    const after = withGuardia(before, SCRIPT);
    expect(after.model).toBe("opus");
    expect(after.hooks?.PreToolUse).toHaveLength(2);
    expect(after.hooks?.PreToolUse?.[0].hooks[0].command).toBe("./mio.sh");
    expect(Object.keys(after.hooks ?? {})).toEqual(["PreToolUse", "UserPromptSubmit", "PostToolUse"]);
    expect(before.hooks.PreToolUse).toHaveLength(1);
  });

  it("instalar dos veces no duplica", () => {
    const twice = withGuardia(withGuardia({}, SCRIPT), SCRIPT);
    expect(twice.hooks?.PreToolUse).toHaveLength(1);
  });

  it("desinstalar deja la configuración como estaba", () => {
    const before = { hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "./mio.sh" }] }] } };
    expect(withoutGuardia(withGuardia(before, SCRIPT))).toEqual(before);
    expect(withoutGuardia(withGuardia({}, SCRIPT))).toEqual({});
  });
});

describe("hookOutput", () => {
  it("bloquea el prompt con el formato de Claude Code", () => {
    const d = decide({ hook_event_name: "UserPromptSubmit", prompt: "rut 12.345.678-5" });
    expect(hookOutput(d)).toMatchObject({ decision: "block" });
  });
  it("al enmascarar pide confirmación en vez de aprobar solo", () => {
    const d = decide({ hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { new_string: "12.345.678-5" } });
    expect(hookOutput(d)).toMatchObject({
      hookSpecificOutput: { permissionDecision: "ask", updatedInput: { new_string: "[RUT·CL]" } },
    });
  });
  it("sin datos no responde nada", () => {
    expect(hookOutput(decide({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: "ls" } }))).toBeNull();
  });
});
