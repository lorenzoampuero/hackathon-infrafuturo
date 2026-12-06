/**
 * Multa máxima por hallazgo y por ley. Determinista: la regla, no el modelo,
 * decide qué artículo se infringe y qué tramo de multa aplica. Cada cifra sale
 * del texto oficial guardado en data/laws/articles.json (artículo de sanciones).
 *
 *  - Ley 21.719 art. 35: leve 5.000 UTM, grave 10.000, gravísima 20.000. El 2 % / 4 % de
 *    ingresos solo aplica a empresas no pyme que reinciden (art. 35, inciso final).
 *  - GDPR art. 83.4: 10 M€ o 2 % del volumen global; art. 83.5: 20 M€ o 4 %. Se toma el mayor.
 *  - LGPD art. 52 II: hasta 2 % de la facturación en Brasil, tope R$ 50 M por infracción.
 * La calificación final la hace la autoridad y la revisa el abogado: esto es exposición máxima.
 */
import type { Finding, FindingKind } from "./findings";
import { LAWS, lawStatus, type Jurisdiction, type LawId } from "./laws";

/** UTM de diciembre de 2026 según el SII (sii.cl/valores_y_fechas/utm/utm2026.htm). */
export const UTM_CLP_DEFAULT = 72_802;

export interface CompanyProfile {
  name: string;
  /** Pequeña o mediana empresa (Ley 20.416 en Chile; "pymes" en el AI Act). */
  sme: boolean;
  /** Volumen de negocio global del año anterior, en euros (GDPR). */
  globalTurnoverEUR?: number;
  /** Facturación en Brasil del último ejercicio, sin impuestos, en reales (LGPD). */
  brazilRevenueBRL?: number;
  /** Ingresos anuales del giro en Chile, en pesos (Ley 21.719, solo reincidencia). */
  chileRevenueCLP?: number;
  utmCLP?: number;
}

export type Tier = "leve" | "grave" | "gravisima" | "83.4" | "83.5" | "52.II";

export interface Exposure {
  law: LawId;
  lawName: string;
  /** Artículo que se habría infringido (id del corpus). */
  infringed: string;
  /** Literal o apartado concreto, cuando lo hay: "34 ter j)". */
  qualification: string;
  /** Artículo que fija la multa (id del corpus). */
  sanction: string;
  tier: Tier;
  currency: "CLP" | "EUR" | "BRL";
  maxAmount: number;
  /** Cómo se llegó a la cifra, en una línea. */
  basis: string;
  status: "vigente" | "exposicion_futura";
  enforceableFrom: string;
  /** Lo que solo el abogado puede decidir. */
  lawyerQuestion: string;
}

interface Rule { law: LawId; infringed: string; qualification: string; sanction: string; tier: Tier; lawyerQuestion: string }

/** Qué se infringe en cada país, según el tipo de hallazgo y si hay datos sensibles. */
function rulesFor(kind: FindingKind, sensitive: boolean, j: Jurisdiction): Rule[] {
  const security = kind === "pii_in_code_or_logs" || kind === "agent_excessive_access" || kind === "secret_in_repo";
  // Una mala configuración es un riesgo para el deber de seguridad, no una filtración:
  // se califica como grave (seguridad) y nunca como gravísima.
  if (kind === "agent_excessive_access" || kind === "secret_in_repo") sensitive = false;
  if (j === "CL" && (kind === "agent_excessive_access" || kind === "secret_in_repo")) return [{
    law: "cl-21719", infringed: "cl-21719:14-quinquies", qualification: "riesgo de 34 ter j) (grave)",
    sanction: "cl-21719:35", tier: "grave",
    lawyerQuestion: "¿Esta configuración basta para acreditar que faltaron medidas de seguridad (art. 14 quinquies), aunque todavía no haya un incidente?",
  }];
  if (j === "CL") {
    if (security && sensitive) return [{
      law: "cl-21719", infringed: "cl-21719:14-quinquies", qualification: "34 quáter d) (gravísima)",
      sanction: "cl-21719:35", tier: "gravisima",
      lawyerQuestion: "¿La exposición de datos de salud vulnera el deber de confidencialidad sobre datos sensibles (34 quáter d) o solo el deber de seguridad (34 ter j)?",
    }];
    if (security) return [{
      law: "cl-21719", infringed: "cl-21719:14-quinquies", qualification: "34 ter j) (grave)",
      sanction: "cl-21719:35", tier: "grave",
      lawyerQuestion: "¿Hay que reportar a la Agencia según el art. 14 sexies? ¿Existe riesgo razonable para los titulares?",
    }];
    return [{
      law: "cl-21719", infringed: "cl-21719:34-ter", qualification: sensitive ? "34 quáter e) (gravísima)" : "34 ter b) (grave)",
      sanction: "cl-21719:35", tier: sensitive ? "gravisima" : "grave",
      lawyerQuestion: "¿El envío al proveedor externo es una comunicación o cesión sin consentimiento, o hay un contrato de encargo que lo cubre?",
    }];
  }
  if (j === "EU") {
    if (kind === "pii_sent_external") return [{
      law: "eu-gdpr", infringed: sensitive ? "eu-gdpr:9" : "eu-gdpr:5", qualification: sensitive ? "art. 9 (categorías especiales)" : "art. 5 (principios)",
      sanction: "eu-gdpr:83", tier: "83.5",
      lawyerQuestion: "¿Existe base jurídica y contrato de encargado (art. 28) con el proveedor que recibió los datos?",
    }];
    return [{
      law: "eu-gdpr", infringed: "eu-gdpr:32", qualification: "art. 32 (seguridad del tratamiento)",
      sanction: "eu-gdpr:83", tier: "83.4",
      lawyerQuestion: "¿Es una violación de seguridad notificable en 72 horas (art. 33)?",
    }];
  }
  if (j === "BR") return [{
    law: "br-lgpd", infringed: security ? "br-lgpd:46" : sensitive ? "br-lgpd:11" : "br-lgpd:6",
    qualification: security ? "art. 46 (segurança)" : sensitive ? "art. 11 (dados sensíveis)" : "art. 6 (princípios)",
    sanction: "br-lgpd:52", tier: "52.II",
    lawyerQuestion: "¿Aplica la LGPD a este tratamiento (art. 3: datos tratados en Brasil u oferta a personas en Brasil) y corresponde comunicar el incidente a la ANPD y a los titulares (art. 48)?",
  }];
  return [];
}

function amount(rule: Rule, p: CompanyProfile): Pick<Exposure, "currency" | "maxAmount" | "basis"> {
  const utm = p.utmCLP ?? UTM_CLP_DEFAULT;
  switch (rule.tier) {
    case "leve": case "grave": case "gravisima": {
      const units = { leve: 5_000, grave: 10_000, gravisima: 20_000 }[rule.tier];
      return { currency: "CLP", maxAmount: units * utm, basis: `${units.toLocaleString("es-CL")} UTM × $${utm.toLocaleString("es-CL")} (art. 35)` };
    }
    case "83.4": case "83.5": {
      const [fixed, pct] = rule.tier === "83.4" ? [10_000_000, 0.02] : [20_000_000, 0.04];
      const byTurnover = (p.globalTurnoverEUR ?? 0) * pct;
      return byTurnover > fixed
        ? { currency: "EUR", maxAmount: byTurnover, basis: `${pct * 100} % del volumen global (art. ${rule.tier}), mayor que ${fixed / 1e6} M€` }
        : { currency: "EUR", maxAmount: fixed, basis: `${fixed / 1e6} M€ (art. ${rule.tier}); el ${pct * 100} % del volumen es menor o no se informó` };
    }
    case "52.II": {
      const cap = 50_000_000;
      if (p.brazilRevenueBRL == null) return { currency: "BRL", maxAmount: cap, basis: "tope de R$ 50 M por infracción (art. 52 II); falta la facturación en Brasil para afinar" };
      const v = Math.min(p.brazilRevenueBRL * 0.02, cap);
      return { currency: "BRL", maxAmount: v, basis: `2 % de la facturación en Brasil, con tope de R$ 50 M (art. 52 II)` };
    }
  }
}

export function exposures(f: Pick<Finding, "kind" | "sensitive" | "jurisdictions" | "severity">, p: CompanyProfile, today = new Date()): Exposure[] {
  const out: Exposure[] = [];
  // Riesgos de configuración medios o bajos: se reportan, pero sin cifra de multa.
  if (f.kind === "agent_excessive_access" && f.severity !== "high") return out;
  for (const j of f.jurisdictions) {
    for (const rule of rulesFor(f.kind, f.sensitive, j)) {
      out.push({
        law: rule.law, lawName: LAWS[rule.law].name, infringed: rule.infringed, qualification: rule.qualification,
        sanction: rule.sanction, tier: rule.tier, ...amount(rule, p),
        status: lawStatus(rule.law, today), enforceableFrom: LAWS[rule.law].enforceableFrom,
        lawyerQuestion: rule.lawyerQuestion,
      });
    }
  }
  return out;
}

export function formatMoney(e: Pick<Exposure, "currency" | "maxAmount">): string {
  const n = Math.round(e.maxAmount);
  if (e.currency === "CLP") return `$${n.toLocaleString("es-CL")} CLP`;
  if (e.currency === "EUR") return `€${n.toLocaleString("es-ES")}`;
  return `R$ ${n.toLocaleString("pt-BR")}`;
}
