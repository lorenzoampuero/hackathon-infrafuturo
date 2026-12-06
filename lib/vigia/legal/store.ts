/**
 * Búsqueda de artículos. Dos implementaciones con la misma interfaz:
 *  - EmbeddingStore: embeddings de Mistral, en memoria.
 *  - LexicalStore: BM25 local, sin red ni llaves. Es el respaldo de la demo.
 */
import type { LawId } from "../laws";
import type { Article } from "./corpus";
import type { EmbeddingProvider } from "./providers";

export interface Hit { article: Article; score: number }

export interface ArticleStore {
  name: string;
  index(articles: Article[]): Promise<void>;
  search(query: string, k: number, laws?: LawId[]): Promise<Hit[]>;
}

const STOP = new Set("a al como con de del el en es la las lo los o para por que se su sus un una y e do da dos das no na nas ou os as ao à".split(" "));

export function tokens(text: string): string[] {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .split(/[^a-z0-9]+/).filter((t) => t.length > 2 && !STOP.has(t))
    // Raíz mínima: "seguridad/seguranca", "personales/pessoais" comparten prefijo.
    .map((t) => t.slice(0, 7));
}

export class LexicalStore implements ArticleStore {
  name = "local-bm25";
  private docs: Array<{ a: Article; tf: Map<string, number>; len: number }> = [];
  private df = new Map<string, number>();
  private avg = 1;

  async index(articles: Article[]) {
    this.docs = articles.map((a) => {
      const tf = new Map<string, number>();
      const toks = tokens(a.text);
      for (const t of toks) tf.set(t, (tf.get(t) ?? 0) + 1);
      return { a, tf, len: toks.length };
    });
    this.df.clear();
    for (const d of this.docs) for (const t of d.tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
    this.avg = this.docs.reduce((s, d) => s + d.len, 0) / Math.max(1, this.docs.length);
  }

  async search(query: string, k: number, laws?: LawId[]): Promise<Hit[]> {
    const q = [...new Set(tokens(query))];
    const N = this.docs.length;
    return this.docs
      .filter((d) => !laws || laws.includes(d.a.law))
      .map((d) => {
        let score = 0;
        for (const t of q) {
          const f = d.tf.get(t);
          if (!f) continue;
          const idf = Math.log(1 + (N - (this.df.get(t) ?? 0) + 0.5) / ((this.df.get(t) ?? 0) + 0.5));
          score += idf * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (d.len / this.avg))));
        }
        return { article: d.a, score };
      })
      .filter((h) => h.score > 0)
      .sort((x, y) => y.score - x.score)
      .slice(0, k);
  }
}

const cosine = (a: number[], b: number[]) => {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return dot / (Math.sqrt(na) * Math.sqrt(nb) || 1);
};

export class EmbeddingStore implements ArticleStore {
  name = "memoria+mistral-embed";
  private rows: Array<{ a: Article; v: number[] }> = [];
  constructor(private emb: EmbeddingProvider) {}
  async index(articles: Article[]) {
    const vecs = await this.emb.embed(articles.map((a) => a.text));
    this.rows = articles.map((a, i) => ({ a, v: vecs[i] }));
  }
  async search(query: string, k: number, laws?: LawId[]) {
    const [q] = await this.emb.embed([query]);
    return this.rows.filter((r) => !laws || laws.includes(r.a.law))
      .map((r) => ({ article: r.a, score: cosine(q, r.v) }))
      .sort((x, y) => y.score - x.score).slice(0, k);
  }
}
