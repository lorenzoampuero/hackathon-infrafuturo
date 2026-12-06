/**
 * Croma (usecroma.com, sponsor): el texto vigente de cada ley, desde la fuente oficial.
 *  - Ley 21.719 (Chile): Ley Chile de la BCN  → POST /cl/leychile/norm/v1
 *  - LGPD (Brasil): Planalto                   → POST /br/planalto/law/v1
 * Una llamada por ley trae la ley entera (1 crédito). Se guarda un día en .vigia/croma/.
 *
 * Con ese texto Vigía confirma dos cosas en cada patrulla:
 *  1. que cada artículo de su corpus sigue igual en la versión vigente, y
 *  2. que cada frase citada en un hallazgo está, palabra por palabra, en esa versión.
 * Si Croma no trae el texto completo, lo que falta se marca "no disponible", no "distinto".
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { LawId } from "../laws";
import type { Article } from "./corpus";
import type { Fetch } from "./providers";

export type LiveStatus = "confirmada" | "distinta" | "no_disponible";

export interface OfficialText {
  law: LawId;
  name: string;
  url: string;
  /** Qué tan al día está el dato en Croma. */
  asOf: string | null;
  /** Desde cuándo rige la versión que entrega Croma. */
  versionDate: string | null;
  fetchedOn: string;
  /** false si Croma entrega el texto cortado: lo que no aparezca no se puede confirmar. */
  complete: boolean;
  text: string;
}

export interface ArticleCheck { articleId: string; article: string; status: LiveStatus; found: number; total: number }

export interface OfficialLawCheck {
  law: LawId; name: string; url: string; asOf: string | null; versionDate: string | null; complete: boolean;
  articles: ArticleCheck[];
}

export interface OfficialCheck { provider: "croma"; laws: OfficialLawCheck[]; errors: string[] }

/** Dónde está cada ley en Croma. Las leyes europeas no están en Croma: se quedan con EUR-Lex. */
export const CROMA_LAWS: Partial<Record<LawId, { path: string; body: Record<string, unknown> }>> = {
  "cl-21719": { path: "/cl/leychile/norm/v1", body: { norm_id: "1209272", limit: 500 } },
  "br-lgpd": { path: "/br/planalto/law/v1", body: { law_id: "lei-13709-2018" } },
};

const BASE = "https://api.croma.run";

/** Para comparar: mismas comillas, espacios y mayúsculas. */
export function normalize(t: string): string {
  return t.normalize("NFC").replace(/[“”«»"]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
}

const ENDS_OK = /[.;:)"'»”]$/;

export class CromaClient {
  constructor(private key: string, private f: Fetch = fetch) {}

  private async post(path: string, body: unknown): Promise<any> {
    const res = await this.f(`${BASE}${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${this.key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Croma ${path}: HTTP ${res.status} ${(await res.text()).slice(0, 160)}`);
    const j = (await res.json()) as any;
    return j.data ?? j;
  }

  async fetchLaw(law: LawId, today: string): Promise<OfficialText> {
    const where = CROMA_LAWS[law];
    if (!where) throw new Error(`Croma no tiene ${law}`);
    const d = await this.post(where.path, where.body);
    if (d.found === false) throw new Error(`Croma no encontró ${law}`);
    if (d.norm) {
      const parts: Array<{ text?: string | null }> = d.norm.articles ?? [];
      const texts = parts.map((p) => (p.text ?? "").trim()).filter(Boolean);
      return {
        law, name: d.norm.name, url: d.norm.official_url, asOf: d.as_of ?? null, versionDate: d.norm.current_version_date ?? null,
        fetchedOn: today,
        // Una parte que termina a media palabra viene cortada.
        complete: !d.norm.has_more && texts.every((t) => ENDS_OK.test(t)),
        text: texts.join("\n"),
      };
    }
    const l = d.law;
    return {
      law, name: l.name, url: l.consolidated_url ?? l.official_url, asOf: d.as_of ?? null, versionDate: null, fetchedOn: today,
      complete: !l.content?.has_more && (l.content?.text?.length ?? 0) >= (l.content?.total_length ?? 0),
      text: l.content?.text ?? "",
    };
  }
}

export function cromaFromEnv(f: Fetch = fetch): CromaClient | null {
  const key = process.env.CROMA_API_KEY?.trim();
  return key ? new CromaClient(key, f) : null;
}

/** Trae las leyes pedidas, usando la copia del día si ya existe. Un fallo no detiene la patrulla. */
export async function loadOfficialTexts(
  client: CromaClient, laws: LawId[], cacheDir: string, today = new Date().toISOString().slice(0, 10),
): Promise<{ texts: Map<LawId, OfficialText>; errors: string[] }> {
  const texts = new Map<LawId, OfficialText>();
  const errors: string[] = [];
  mkdirSync(cacheDir, { recursive: true });
  for (const law of laws.filter((l) => CROMA_LAWS[l])) {
    const file = join(cacheDir, `${law}.json`);
    if (existsSync(file)) {
      const cached = JSON.parse(readFileSync(file, "utf8")) as OfficialText;
      if (cached.fetchedOn === today) { texts.set(law, cached); continue; }
    }
    try {
      const t = await client.fetchLaw(law, today);
      writeFileSync(file, JSON.stringify(t) + "\n", "utf8");
      texts.set(law, t);
    } catch (e) {
      errors.push(String(e instanceof Error ? e.message : e));
    }
  }
  return { texts, errors };
}

/** ¿Está esta frase, palabra por palabra, en el texto vigente? */
export function quoteStatus(quote: string, live: OfficialText): LiveStatus {
  if (normalize(live.text).includes(normalize(quote))) return "confirmada";
  return live.complete ? "distinta" : "no_disponible";
}

const sentencesOf = (t: string) => t.split(/(?<=[.;:])\s+/).map(normalize).filter((s) => s.length > 40);

/**
 * ¿Sigue igual el artículo? Se busca cada oración en el texto vigente. Las notas que
 * Planalto agrega o quita ("(VETADO)", "(Incluído pela Lei…)") hacen que no todas
 * calcen: desde el 60 % se considera el mismo artículo.
 */
export function articleStatus(a: Article, live: OfficialText): ArticleCheck {
  const body = normalize(live.text);
  const parts = sentencesOf(a.text);
  const found = parts.filter((p) => body.includes(p)).length;
  const ok = parts.length > 0 && found / parts.length >= 0.6;
  return {
    articleId: a.id, article: a.article, found, total: parts.length,
    status: ok ? "confirmada" : live.complete ? "distinta" : "no_disponible",
  };
}

export function checkCorpus(articles: Article[], texts: Map<LawId, OfficialText>, errors: string[] = []): OfficialCheck {
  return {
    provider: "croma",
    errors,
    laws: [...texts.values()].map((t) => ({
      law: t.law, name: t.name, url: t.url, asOf: t.asOf, versionDate: t.versionDate, complete: t.complete,
      articles: articles.filter((a) => a.law === t.law).map((a) => articleStatus(a, t)),
    })),
  };
}
