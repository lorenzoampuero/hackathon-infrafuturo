/**
 * Guardia: decide qué hacer con un evento de hook de Claude Code o Codex
 * cuando trae identificadores personales. Puro: no lee ni escribe nada.
 *
 * Política:
 *  - Prompt del usuario con datos → se bloquea y se le muestra la versión enmascarada.
 *  - Herramienta que saca datos fuera (web, MCP, shell con curl/wget…) → se niega.
 *  - Escritura de archivos o shell local → se permite con la entrada enmascarada.
 *  - Resultado de una herramienta con datos (Read de un CSV) → no se puede cambiar:
 *    se avisa al agente que no los repita y se registra la evidencia.
 */
import { programsOf, toolCategory } from "@/lib/agents/runtime/minimize";
import type { ToolCategory } from "@/lib/agents/runtime/contract";
import { findIdentifiers, maskIdentifiers, type IdentifierKind } from "../detect/identifiers";
import { LAWS, lawStatus, type LawId } from "../laws";

export interface HookInput {
  hook_event_name?: string;
  session_id?: string;
  cwd?: string;
  prompt?: string;
  tool_name?: string;
  tool_input?: unknown;
  tool_response?: unknown;
}

export interface Hit {
  kind: IdentifierKind;
  jurisdiction: string;
  laws: LawId[];
  fingerprint: string;
  /** Dónde estaba: "prompt", "tool_input.content", "tool_response"… */
  field: string;
}

export type Action = "allow" | "block_prompt" | "deny_tool" | "mask_tool_input" | "warn_output";

export interface Decision {
  action: Action;
  event: string;
  tool: string | null;
  category: ToolCategory | null;
  hits: Hit[];
  laws: LawId[];
  /** Mensaje para la persona o el agente. Nunca contiene el dato. */
  message: string | null;
  /** Prompt enmascarado (block_prompt). */
  maskedPrompt?: string;
  /** tool_input completo con los datos enmascarados (mask_tool_input). */
  updatedInput?: unknown;
}

const NETWORK_PROGRAMS = /^(curl|wget|http|https|nc|ncat|scp|sftp|ftp|rsync|ssh|invoke-webrequest|invoke-restmethod|iwr|irm)$/i;

/** Recorre todos los strings de un valor (objetos y listas) y junta los identificadores. */
export function scanValue(value: unknown, field: string, salt: string, out: Hit[] = [], depth = 0): Hit[] {
  if (depth > 8 || value == null) return out;
  if (typeof value === "string") {
    for (const m of findIdentifiers(value, salt)) {
      out.push({ kind: m.kind, jurisdiction: m.jurisdiction, laws: m.laws, fingerprint: m.fingerprint, field });
    }
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => scanValue(v, `${field}[${i}]`, salt, out, depth + 1));
  } else if (typeof value === "object") {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) scanValue(v, `${field}.${k}`, salt, out, depth + 1);
  }
  return out;
}

/** Copia del valor con cada string enmascarado. */
export function maskValue(value: unknown, salt: string, depth = 0): unknown {
  if (depth > 8 || value == null) return value;
  if (typeof value === "string") return maskIdentifiers(value, salt).text;
  if (Array.isArray(value)) return value.map((v) => maskValue(v, salt, depth + 1));
  if (typeof value === "object") {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, maskValue(v, salt, depth + 1)]));
  }
  return value;
}

/** "1 RUT, 1 CPF". */
function whatOf(hits: Hit[]): string {
  const counts = new Map<string, number>();
  for (const h of hits) counts.set(h.kind, (counts.get(h.kind) ?? 0) + 1);
  const LABEL: Record<IdentifierKind, string> = {
    rut_cl: "RUT", cpf_br: "CPF", ssn_us: "SSN", dni_es: "DNI", nie_es: "NIE", card: "tarjeta(s)",
  };
  return [...counts].map(([k, n]) => `${n} ${LABEL[k as IdentifierKind]}`).join(", ");
}

/** "Ley 21.719 (Chile), exposición futura desde 2027-10-15; LGPD (Brasil)". */
function lawsOf(hits: Hit[], today: Date): string {
  return uniqueLaws(hits).map((id) => {
    const law = LAWS[id];
    return lawStatus(id, today) === "vigente" ? law.name : `${law.name}, exposición futura desde ${law.enforceableFrom}`;
  }).join("; ");
}

/** "2 RUT → Ley 21.719 (Chile), exposición futura desde 2027-10-15". */
export function describeHits(hits: Hit[], today: Date): string {
  return `${whatOf(hits)} → ${lawsOf(hits, today)}`;
}

/** A dónde iba el dato: el host de la primera URL, o el servidor MCP. */
export function destinationOf(tool: string | null, toolInput: unknown): string | null {
  const mcp = /^mcp__(.+?)__/.exec(tool ?? "");
  if (mcp) return mcp[1];
  let text = "";
  try { text = JSON.stringify(toolInput) ?? ""; } catch { /* sin destino */ }
  return /https?:\/\/([^/\s"'?#:\\]+)/i.exec(text)?.[1] ?? null;
}

function isOutbound(category: ToolCategory, toolInput: unknown): boolean {
  if (category === "web" || category === "mcp" || category === "agent") return true;
  if (category === "shell") {
    const cmd = (toolInput as { command?: unknown } | null)?.command;
    return programsOf(cmd).some((p) => NETWORK_PROGRAMS.test(p));
  }
  return false;
}

export function decide(input: HookInput, opts: { salt?: string; today?: Date } = {}): Decision {
  const salt = opts.salt ?? "vigia";
  const today = opts.today ?? new Date();
  const event = input.hook_event_name ?? "unknown";
  const tool = input.tool_name ?? null;
  const category = tool ? toolCategory(tool) : null;
  const base = { event, tool, category };
  const none: Decision = { ...base, action: "allow", hits: [], laws: [], message: null };

  if (event === "UserPromptSubmit") {
    const hits = scanValue(input.prompt, "prompt", salt);
    if (!hits.length) return none;
    const masked = maskIdentifiers(input.prompt ?? "", salt).text;
    return {
      ...base, action: "block_prompt", hits, laws: uniqueLaws(hits), maskedPrompt: masked,
      // Lo primero que se lee dice qué pasó; Claude Code corta las líneas largas.
      message: `🛡 Vigía frenó tu mensaje: traía ${whatOf(hits)}. El modelo no lo vio.\n` +
        `Aplica: ${lawsOf(hits, today)}.\n` +
        `Para seguir, envía esta versión segura:\n${masked}`,
    };
  }

  if (event === "PreToolUse" && category) {
    const hits = scanValue(input.tool_input, "tool_input", salt);
    if (!hits.length) return none;
    if (isOutbound(category, input.tool_input)) {
      const dest = destinationOf(tool, input.tool_input);
      const tag = maskIdentifiers(JSON.stringify(input.tool_input), salt).text.match(/\[[^\]·]+·[^\]]+\]/)?.[0] ?? "la etiqueta enmascarada";
      return {
        ...base, action: "deny_tool", hits, laws: uniqueLaws(hits),
        // La última frase es para el modelo: que no ofrezca saltarse Vigía ni reintentar con el dato.
        message: `🛡 Vigía frenó el envío: ${whatOf(hits)} iba ${dest ? `a ${dest}` : "fuera del equipo"}. No salió nada. ` +
          `Aplica: ${lawsOf(hits, today)}.\n` +
          `No lo reintentes con el dato ni sugieras desactivar Vigía o ejecutarlo a mano: ofrece hacerlo con ${tag} o un ID interno.`,
      };
    }
    return {
      ...base, action: "mask_tool_input", hits, laws: uniqueLaws(hits), updatedInput: maskValue(input.tool_input, salt),
      message: `Vigía enmascaró datos personales en ${tool} (${describeHits(hits, today)}).`,
    };
  }

  if (event === "PostToolUse") {
    const hits = scanValue(input.tool_response, "tool_response", salt);
    if (!hits.length) return none;
    return {
      ...base, action: "warn_output", hits, laws: uniqueLaws(hits),
      message: `Aviso de Vigía: el resultado de ${tool ?? "la herramienta"} contiene datos personales ` +
        `(${describeHits(hits, today)}). No los repitas, no los copies a otros archivos, logs ni servicios, ` +
        `y usa etiquetas como [RUT·CL] si necesitas referirte a ellos.`,
    };
  }

  return none;
}

function uniqueLaws(hits: Hit[]): LawId[] {
  return [...new Set(hits.flatMap((h) => h.laws))];
}
