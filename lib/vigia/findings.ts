/** Forma común de un hallazgo, venga de Guardia o de la Patrulla. */
import type { IdentifierKind } from "./detect/identifiers";
import type { Jurisdiction } from "./laws";

export type FindingKind =
  /** Identificadores personales escritos en código, logs o archivos del repo. */
  | "pii_in_code_or_logs"
  /** Un agente intentó mandar datos personales fuera (API externa, MCP, prompt a un modelo). */
  | "pii_sent_external"
  /** Un agente tiene más permisos de los necesarios (MCP con escritura, permisos amplios). */
  | "agent_excessive_access"
  /** Credencial escrita en el repo. */
  | "secret_in_repo";

export interface Finding {
  id: string;
  kind: FindingKind;
  title: string;
  source: "guardia" | "github" | "agent-config";
  /** "owner/repo:src/log.ts:12" o similar. Nunca contiene el dato. */
  location: string;
  /** Línea o fragmento ya enmascarado. */
  evidence: string;
  identifiers: Partial<Record<IdentifierKind, number>>;
  jurisdictions: Jurisdiction[];
  /** Hay datos de salud u otros sensibles cerca del identificador. */
  sensitive: boolean;
  /** Para riesgos de configuración (agentes): solo "high" se traduce en exposición legal. */
  severity?: "low" | "medium" | "high";
  detectedAt: string;
}

const HEALTH = /\b(diagn[oó]stic\w*|salud|health|medical|m[eé]dic\w*|cl[ií]nic\w*|paciente\w*|patient\w*|enfermedad\w*|receta\w*|ex[aá]men\w*|biometr\w*|hiv|vih|c[aá]ncer)\b/i;

/** ¿El texto habla de salud? Activa la categoría de datos sensibles. */
export function looksSensitive(text: string): boolean {
  return HEALTH.test(text);
}
