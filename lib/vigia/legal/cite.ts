/**
 * Motor legal: para un hallazgo, busca los artículos, pide al modelo que cite la
 * frase exacta que aplica y verifica cada cita contra el texto oficial.
 *
 *  1. Candidatos = artículos que fija la regla de multas + los mejores de la búsqueda.
 *  2. El modelo (Mistral → Claude → DeepSeek) elige artículo y copia la frase.
 *  3. verifyEvidence (copiado de Fencia) comprueba que la frase está en el artículo.
 *     Lo que no está, se descarta y se cuenta. Si no hay modelo, se cita en modo local.
 */
import { verifyEvidence, type EvidenceStatus } from "@/lib/core/evidence-verification";
import type { Finding } from "../findings";
import { exposures, type CompanyProfile } from "../fines";
import { LAWS, type LawId } from "../laws";
import { ARTICLES, article, type Article } from "./corpus";
import type { LiveStatus } from "./croma";
import type { ChatProvider } from "./providers";
import { tokens, type ArticleStore } from "./store";

export interface Citation {
  articleId: string;
  law: LawId;
  label: string;
  quote: string;
  reason: string;
  source: string;
  status: EvidenceStatus;
  /** Si la frase está en el texto vigente que entrega Croma hoy (ver croma.ts). */
  live?: LiveStatus;
}

export interface LegalAnalysis {
  citations: Citation[];
  provider: string;
  store: string;
  /** Citas que el modelo inventó o deformó y que el verificador rechazó. */
  rejected: number;
}

const KIND_QUERY: Record<Finding["kind"], string> = {
  pii_in_code_or_logs: "medidas de seguridad técnicas confidencialidad acceso no autorizado datos personales segurança",
  pii_sent_external: "comunicar ceder datos personales tercero consentimiento finalidad transferencia compartilhamento",
  agent_excessive_access: "medidas de seguridad acceso no autorizado protección desde el diseño segurança",
  secret_in_repo: "medidas de seguridad acceso no autorizado confidencialidad integridad segurança",
};

const SYSTEM = `Eres el motor legal de Vigía. Recibes un hallazgo técnico (ya sin datos personales) y artículos de ley oficiales.
Para cada artículo que aplique, copia LITERALMENTE una oración completa (de 12 a 70 palabras) que diga qué obligación o
sanción aplica al hallazgo. No copies solo un término suelto. No parafrasees: una cita que no esté palabra por palabra en el
artículo, o que tenga menos de 12 palabras, se descarta. No inventes artículos. Responde JSON:
{"citations":[{"article_id":"<id dado>","quote":"<frase copiada>","reason":"<una línea en español>"}]}`;

function sentences(text: string): string[] {
  // No se corta tras abreviaturas ("art. 6º", "arts. 7º"), y no se cita una oración que empiece a medias.
  return text.split(/(?<=[.;:])(?<!\barts?\.)(?<!\bn[º°o]\.)\s+(?=§|[A-ZÁÉÍÓÚ0-9a-z]\)?\s?)/i)
    .map((s) => s.trim())
    .filter((s) => s.length > 30 && s.length < 600 && !/^\d+[º°]/.test(s));
}

/** Sin modelo: la oración del artículo que más comparte términos con la consulta. */
function localQuote(a: Article, query: string): string {
  const q = new Set(tokens(query));
  let best = sentences(a.text)[0] ?? a.text.slice(0, 300);
  let bestScore = -1;
  for (const s of sentences(a.text)) {
    const score = tokens(s).filter((t) => q.has(t)).length;
    if (score > bestScore) { best = s; bestScore = score; }
  }
  return best;
}

function parseJson(raw: string): any {
  const m = raw.match(/\{[\s\S]*\}/);
  return m ? JSON.parse(m[0]) : null;
}

export async function analyze(
  finding: Finding,
  profile: CompanyProfile,
  deps: { store: ArticleStore; providers: ChatProvider[] },
): Promise<LegalAnalysis> {
  const laws = [...new Set(exposures(finding, profile).map((e) => e.law))];
  const anchors = [...new Set(exposures(finding, profile).flatMap((e) => [e.infringed, e.sanction]))].map(article);
  const query = `${KIND_QUERY[finding.kind]} ${finding.sensitive ? "datos de salud sensibles dados sensíveis" : ""} ${finding.title}`;
  const searched = laws.length ? (await deps.store.search(query, 4, laws)).map((h) => h.article) : [];
  const candidates = [...new Map([...anchors, ...searched].map((a) => [a.id, a])).values()];
  const label = (a: Article) => `${LAWS[a.law].name}, art. ${a.article}`;

  const check = (a: Article, quote: string, reason: string): Citation => ({
    articleId: a.id, law: a.law, label: label(a), quote, reason, source: a.source,
    status: verifyEvidence(quote, a.text).status,
  });

  // La frase que fija la multa la elige la regla, no el modelo: el tramo (grave, 83.4…) ya está decidido.
  const TIER_SENTENCE: Record<string, RegExp> = {
    leve: /leves serán sancionadas/,
    grave: /graves serán sancionadas/,
    gravisima: /gravísimas serán sancionadas/,
    "83.4": /10 000 000 EUR/,
    "83.5": /20 000 000 EUR/,
    "52.II": /50\.000\.000,00/,
  };
  const tierQuote = (a: Article, tier: string) => sentences(a.text).find((s) => TIER_SENTENCE[tier].test(s)) ?? localQuote(a, query);
  const exps = exposures(finding, profile);
  const sanctionCitations = (): Citation[] => [...new Map(exps.map((e) => [e.sanction, e.tier])).entries()]
    .map(([id, tier]) => check(article(id), tierQuote(article(id), tier), `Fija la multa del tramo que aplica (${tier}).`));
  const words = (s: string) => s.trim().split(/\s+/).length;

  for (const p of deps.providers) {
    try {
      const user = JSON.stringify({
        hallazgo: { tipo: finding.kind, titulo: finding.title, ubicacion: finding.location, evidencia_enmascarada: finding.evidence, datos_sensibles: finding.sensitive },
        articulos: candidates.map((a) => ({ id: a.id, ley: LAWS[a.law].name, articulo: a.article, texto: a.text })),
      });
      const parsed = parseJson(await p.json(SYSTEM, user));
      const raw: Array<{ article_id?: string; quote?: string; reason?: string }> = parsed?.citations ?? [];
      const ids = new Set(candidates.map((a) => a.id));
      const all = raw.filter((c) => c.article_id && ids.has(c.article_id) && c.quote)
        .map((c) => check(article(c.article_id!), c.quote!, c.reason ?? ""));
      // Un término suelto ("datos sensibles") se verifica fácil pero no sirve al abogado: se descarta.
      const ok = all.filter((c) => (c.status === "verified" || c.status === "partial") && words(c.quote) >= 12);
      const rejected = raw.length - ok.length;
      if (ok.length) {
        // La frase del tramo de multa va siempre, aunque el modelo haya citado otra parte de ese artículo.
        const fines = sanctionCitations().filter((c) => !ok.some((o) => o.articleId === c.articleId && o.quote === c.quote));
        return { citations: [...ok, ...fines], provider: p.name, store: deps.store.name, rejected };
      }
    } catch (e) {
      // Siguiente proveedor.
      if (process.env.VIGIA_DEBUG) console.error(`vigia: ${p.name} falló: ${String(e).slice(0, 200)}`);
    }
  }

  // Modo local: una cita por artículo ancla, elegida por coincidencia de términos.
  // En el artículo de sanciones se busca la frase del tramo que aplica (grave, 83.4…).
  const citations = anchors.map((a) => {
    const tier = exps.find((e) => e.sanction === a.id)?.tier;
    return check(a, tier ? tierQuote(a, tier) : localQuote(a, query), tier
      ? `Fija la multa del tramo que aplica (${tier}).`
      : "Artículo que se habría infringido, según la regla de Vigía para este tipo de hallazgo.");
  });
  return { citations, provider: "local", store: deps.store.name, rejected: 0 };
}

export { ARTICLES };
