/**
 * Artículos oficiales, copiados palabra por palabra por scripts/build-corpus.mjs
 * desde EUR-Lex, LeyChile y Planalto. Cada cita que muestra Vigía tiene que
 * estar dentro de uno de estos textos.
 */
import data from "../../../data/laws/articles.json";
import type { LawId } from "../laws";

export interface Article {
  id: string;
  law: LawId;
  article: string;
  source: string;
  text: string;
}

export const RETRIEVED: string = data.retrieved;
export const ARTICLES: Article[] = data.articles as Article[];

const BY_ID = new Map(ARTICLES.map((a) => [a.id, a]));

export function article(id: string): Article {
  const a = BY_ID.get(id);
  if (!a) throw new Error(`Artículo desconocido: ${id}`);
  return a;
}

/** "Ley 21.719 (Chile), art. 14 quinquies" */
export function cite(a: Article, lawName: string): string {
  return `${lawName}, art. ${a.article}`;
}
