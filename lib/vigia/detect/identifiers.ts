/**
 * Detector de identificadores nacionales por país.
 *
 * Cada identificador se valida con su dígito verificador (no basta el formato),
 * y el país del identificador fija qué ley aplica. Portado y ampliado desde el
 * motor Python de fencia-gate (rules.py: RUT y Luhn).
 */
import { createHash } from "node:crypto";
import type { Jurisdiction, LawId } from "../laws";

export type IdentifierKind = "rut_cl" | "cpf_br" | "ssn_us" | "dni_es" | "nie_es" | "card";

export interface IdentifierMatch {
  kind: IdentifierKind;
  label: string;
  jurisdiction: Jurisdiction;
  laws: LawId[];
  start: number;
  end: number;
  /** Huella con sal: permite contar repeticiones sin guardar el dato. */
  fingerprint: string;
}

// ------------------------------------------------------------ validadores

export function rutIsValid(raw: string): boolean {
  const clean = raw.replace(/[.\-\s]/g, "").toUpperCase();
  if (clean.length < 2) return false;
  const body = clean.slice(0, -1);
  const dv = clean.slice(-1);
  if (!/^\d+$/.test(body)) return false;
  let total = 0;
  let factor = 2;
  for (let i = body.length - 1; i >= 0; i--) {
    total += Number(body[i]) * factor;
    factor = factor === 7 ? 2 : factor + 1;
  }
  const expected = 11 - (total % 11);
  const expectedDv = expected === 11 ? "0" : expected === 10 ? "K" : String(expected);
  return dv === expectedDv;
}

export function cpfIsValid(raw: string): boolean {
  const d = raw.replace(/\D/g, "");
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const check = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return check(9) === Number(d[9]) && check(10) === Number(d[10]);
}

export function ssnIsValid(raw: string): boolean {
  const m = /^(\d{3})-(\d{2})-(\d{4})$/.exec(raw);
  if (!m) return false;
  const [, area, group, serial] = m;
  if (area === "000" || area === "666" || area[0] === "9") return false;
  if (group === "00" || serial === "0000") return false;
  // Números publicitarios conocidos que nunca fueron asignados.
  if (raw === "123-45-6789" || raw === "078-05-1120") return false;
  return true;
}

const DNI_LETTERS = "TRWAGMYFPDXBNJZSQVHLCKE";

export function dniIsValid(raw: string): boolean {
  const m = /^(\d{8})-?([A-Z])$/i.exec(raw);
  return !!m && DNI_LETTERS[Number(m[1]) % 23] === m[2].toUpperCase();
}

export function nieIsValid(raw: string): boolean {
  const m = /^([XYZ])-?(\d{7})-?([A-Z])$/i.exec(raw);
  if (!m) return false;
  const prefix = "XYZ".indexOf(m[1].toUpperCase());
  return DNI_LETTERS[Number(`${prefix}${m[2]}`) % 23] === m[3].toUpperCase();
}

export function luhnIsValid(raw: string): boolean {
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let n = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

// ------------------------------------------------------------ reglas

interface Rule {
  kind: IdentifierKind;
  label: string;
  jurisdiction: Jurisdiction;
  laws: LawId[];
  pattern: RegExp;
  valid: (s: string) => boolean;
}

const RULES: Rule[] = [
  { kind: "rut_cl", label: "RUT", jurisdiction: "CL", laws: ["cl-21719"],
    pattern: /\b\d{1,2}\.?\d{3}\.?\d{3}-[\dkK]\b/g, valid: rutIsValid },
  { kind: "cpf_br", label: "CPF", jurisdiction: "BR", laws: ["br-lgpd"],
    pattern: /\b\d{3}\.?\d{3}\.?\d{3}-\d{2}\b|\b\d{11}\b/g, valid: cpfIsValid },
  { kind: "ssn_us", label: "SSN", jurisdiction: "US", laws: ["us-ccpa"],
    pattern: /\b\d{3}-\d{2}-\d{4}\b/g, valid: ssnIsValid },
  { kind: "dni_es", label: "DNI", jurisdiction: "EU", laws: ["eu-gdpr"],
    pattern: /\b\d{8}-?[A-Za-z]\b/g, valid: dniIsValid },
  { kind: "nie_es", label: "NIE", jurisdiction: "EU", laws: ["eu-gdpr"],
    pattern: /\b[XYZxyz]-?\d{7}-?[A-Za-z]\b/g, valid: nieIsValid },
  { kind: "card", label: "Tarjeta", jurisdiction: "GLOBAL", laws: ["pci-dss"],
    pattern: /\b(?:\d[ -]?){12,18}\d\b/g, valid: luhnIsValid },
];

export function fingerprint(value: string, salt: string): string {
  const normalized = value.replace(/[.\-\s]/g, "").toUpperCase();
  return createHash("sha256").update(`${salt}:${normalized}`).digest("hex").slice(0, 16);
}

/** Busca identificadores válidos. Si dos se solapan, gana el que empieza antes. */
export function findIdentifiers(text: string, salt = "vigia"): IdentifierMatch[] {
  const found: IdentifierMatch[] = [];
  for (const rule of RULES) {
    for (const m of text.matchAll(rule.pattern)) {
      const value = m[0];
      if (!rule.valid(value)) continue;
      const start = m.index ?? 0;
      found.push({
        kind: rule.kind, label: rule.label, jurisdiction: rule.jurisdiction, laws: rule.laws,
        start, end: start + value.length, fingerprint: fingerprint(value, salt),
      });
    }
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const kept: IdentifierMatch[] = [];
  for (const f of found) {
    const last = kept[kept.length - 1];
    if (!last || f.start >= last.end) kept.push(f);
  }
  return kept;
}

/** Reemplaza cada identificador por una etiqueta sin el dato: "[RUT·CL]". */
export function maskIdentifiers(text: string, salt = "vigia"): { text: string; matches: IdentifierMatch[] } {
  const matches = findIdentifiers(text, salt);
  let out = "";
  let cursor = 0;
  for (const m of matches) {
    out += text.slice(cursor, m.start) + `[${m.label}·${m.jurisdiction}]`;
    cursor = m.end;
  }
  return { text: out + text.slice(cursor), matches };
}

/** Leyes que aplican al conjunto de identificadores encontrados, sin repetir. */
export function lawsFor(matches: IdentifierMatch[]): LawId[] {
  return [...new Set(matches.flatMap((m) => m.laws))];
}
