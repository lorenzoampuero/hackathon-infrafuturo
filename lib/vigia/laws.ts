/**
 * Catálogo mínimo de leyes y marcos. El motor legal (Mistral, con el texto vigente de Croma) cita el
 * artículo; aquí solo vive la identidad de cada norma y desde cuándo rige.
 */
export type Jurisdiction = "CL" | "BR" | "US" | "EU" | "GLOBAL";

export type LawId = "cl-21719" | "br-lgpd" | "eu-gdpr" | "eu-ai-act" | "us-ccpa" | "us-hipaa" | "pci-dss";

export interface Law {
  id: LawId;
  name: string;
  jurisdiction: Jurisdiction;
  /** true si es ley con multas; false si es un marco voluntario o contractual. */
  binding: boolean;
  /** Fecha desde la que se puede multar (ISO). */
  enforceableFrom: string;
}

export const LAWS: Record<LawId, Law> = {
  "cl-21719": { id: "cl-21719", name: "Ley 21.719 (Chile)", jurisdiction: "CL", binding: true, enforceableFrom: "2027-10-15" },
  "br-lgpd": { id: "br-lgpd", name: "LGPD (Brasil)", jurisdiction: "BR", binding: true, enforceableFrom: "2021-08-01" },
  "eu-gdpr": { id: "eu-gdpr", name: "GDPR (UE)", jurisdiction: "EU", binding: true, enforceableFrom: "2018-05-25" },
  "eu-ai-act": { id: "eu-ai-act", name: "EU AI Act", jurisdiction: "EU", binding: true, enforceableFrom: "2025-08-02" },
  "us-ccpa": { id: "us-ccpa", name: "CCPA/CPRA (California)", jurisdiction: "US", binding: true, enforceableFrom: "2020-07-01" },
  "us-hipaa": { id: "us-hipaa", name: "HIPAA (EE. UU.)", jurisdiction: "US", binding: true, enforceableFrom: "2003-04-14" },
  "pci-dss": { id: "pci-dss", name: "PCI DSS v4.0", jurisdiction: "GLOBAL", binding: false, enforceableFrom: "2025-03-31" },
};

/** "vigente" si ya se puede multar en `today`; si no, "exposición futura". */
export function lawStatus(id: LawId, today: Date = new Date()): "vigente" | "exposicion_futura" {
  return today >= new Date(LAWS[id].enforceableFrom) ? "vigente" : "exposicion_futura";
}
