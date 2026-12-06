/**
 * Una patrulla completa: hallazgos → multa por ley → citas verificadas → informe.
 * Si hay llave de Croma, cada cita se confirma además contra el texto vigente de la ley.
 * El informe se guarda en .vigia/patrol/<repo>.json y la siguiente patrulla
 * lo usa para mostrar solo lo que cambió.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Finding } from "./findings";
import { exposures, type CompanyProfile, type Exposure, type Tier } from "./fines";
import type { LawId } from "./laws";
import { analyze, type LegalAnalysis } from "./legal/cite";
import { ARTICLES } from "./legal/corpus";
import { checkCorpus, cromaFromEnv, loadOfficialTexts, quoteStatus, type OfficialCheck, type OfficialText } from "./legal/croma";
import { chatProvidersFromEnv, embeddingsFromEnv, type ChatProvider } from "./legal/providers";
import { EmbeddingStore, LexicalStore, type ArticleStore } from "./legal/store";
import { diffPatrol } from "./patrol/scan";

export interface ReportItem { finding: Finding; exposures: Exposure[]; legal: LegalAnalysis }

export interface PatrolReport {
  repo: string;
  commit: string | null;
  ranAt: string;
  company: CompanyProfile;
  engine: { store: string; providers: string[] };
  /** Lo que Croma confirmó del texto vigente. null si no hay llave de Croma. */
  official?: OfficialCheck | null;
  items: ReportItem[];
  diff: { added: string[]; kept: string[]; resolved: Array<{ id: string; title: string }> };
}

const RANK: Record<Tier, number> = { gravisima: 6, "83.5": 5, grave: 4, "83.4": 3, "52.II": 2, leve: 1 };
const rank = (i: ReportItem) => Math.max(0, ...i.exposures.map((e) => RANK[e.tier] + (e.status === "vigente" ? 0.5 : 0)));

/** Embeddings de Mistral en memoria si hay llave; si no, BM25 local. */
export async function legalEngineFromEnv(): Promise<{ store: ArticleStore; providers: ChatProvider[] }> {
  const emb = embeddingsFromEnv();
  const candidates: ArticleStore[] = [];
  if (emb) candidates.push(new EmbeddingStore(emb));
  candidates.push(new LexicalStore());
  for (const s of candidates) {
    try {
      await s.index(ARTICLES);
      return { store: s, providers: chatProvidersFromEnv() };
    } catch (e) {
      if (process.env.VIGIA_DEBUG) console.error(`vigia: ${s.name} no disponible: ${String(e)}`);
    }
  }
  throw new Error("Sin motor de búsqueda");
}

export interface Official { texts: Map<LawId, OfficialText>; errors: string[] }

/** Texto vigente de las leyes que tocan estos hallazgos, desde Croma. null si no hay llave. */
export async function officialFromEnv(dir: string, findings: Finding[], company: CompanyProfile, now = new Date()): Promise<Official | null> {
  const client = cromaFromEnv();
  if (!client) return null;
  const laws = [...new Set(findings.flatMap((f) => exposures(f, company, now).map((e) => e.law)))];
  return loadOfficialTexts(client, laws, join(dir, ".vigia", "croma"), now.toISOString().slice(0, 10));
}

export const slug = (repo: string) => repo.replace(/[^\w.-]+/g, "__");

export function loadPrevious(dir: string, repo: string): PatrolReport | null {
  const file = join(dir, ".vigia", "patrol", `${slug(repo)}.json`);
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as PatrolReport) : null;
}

export async function buildReport(
  repo: string, commit: string | null, findings: Finding[], company: CompanyProfile,
  engine: { store: ArticleStore; providers: ChatProvider[] }, previous: PatrolReport | null, now = new Date(),
  official: Official | null = null,
): Promise<PatrolReport> {
  const items: ReportItem[] = [];
  for (const f of findings) {
    const legal = await analyze(f, company, engine);
    if (official) {
      for (const c of legal.citations) {
        const live = official.texts.get(c.law);
        if (live) c.live = quoteStatus(c.quote, live);
      }
    }
    items.push({ finding: f, exposures: exposures(f, company, now), legal });
  }
  items.sort((a, b) => rank(b) - rank(a));
  const d = diffPatrol(previous?.items.map((i) => i.finding) ?? [], findings);
  return {
    repo, commit, ranAt: now.toISOString(), company,
    engine: { store: engine.store.name, providers: engine.providers.map((p) => p.name) },
    official: official ? checkCorpus(ARTICLES, official.texts, official.errors) : null,
    items,
    diff: {
      added: previous ? d.added.map((f) => f.id) : findings.map((f) => f.id),
      kept: d.kept.map((f) => f.id),
      resolved: d.resolved.map((f) => ({ id: f.id, title: f.title })),
    },
  };
}

export function saveReport(dir: string, r: PatrolReport): string {
  const folder = join(dir, ".vigia", "patrol");
  mkdirSync(folder, { recursive: true });
  const file = join(folder, `${slug(r.repo)}.json`);
  writeFileSync(file, JSON.stringify(r, null, 2) + "\n", "utf8");
  writeFileSync(join(dir, ".vigia", "ultimo-informe.json"), JSON.stringify(r, null, 2) + "\n", "utf8");
  return file;
}
