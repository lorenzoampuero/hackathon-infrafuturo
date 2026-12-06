/**
 * Traduce una decisión de Guardia al JSON que Claude Code espera por stdout.
 * Esquema verificado contra code.claude.com/docs/en/hooks (2026-12-05):
 *  - UserPromptSubmit: {"decision":"block","reason"}; el prompt no se puede reemplazar.
 *  - PreToolUse: hookSpecificOutput.permissionDecision (+ updatedInput, que reemplaza toda la entrada).
 *    Al enmascarar se usa "ask" y no "allow": Guardia nunca aprueba sola algo que la persona
 *    tendría que confirmar; le muestra la entrada ya enmascarada.
 *  - PostToolUse: hookSpecificOutput.additionalContext agrega el aviso junto al resultado.
 */
import type { Decision } from "./core";

export function hookOutput(d: Decision): Record<string, unknown> | null {
  switch (d.action) {
    case "block_prompt":
      return { decision: "block", reason: d.message };
    case "deny_tool":
      return {
        hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: d.message },
      };
    case "mask_tool_input":
      return {
        hookSpecificOutput: {
          hookEventName: "PreToolUse", permissionDecision: "ask",
          permissionDecisionReason: d.message, updatedInput: d.updatedInput,
        },
      };
    case "warn_output":
      return { hookSpecificOutput: { hookEventName: "PostToolUse", additionalContext: d.message } };
    default:
      return null;
  }
}
