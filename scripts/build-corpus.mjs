// Descarga el texto oficial de cada ley y guarda, palabra por palabra, los artículos
// que usa Vigía en data/laws/articles.json, cada uno con su URL de origen.
// Uso: node scripts/build-corpus.mjs
import { mkdirSync, writeFileSync } from "node:fs";

const SOURCES = {
  "eu-gdpr": "https://eur-lex.europa.eu/legal-content/ES/TXT/HTML/?uri=CELEX:32016R0679",
  "eu-ai-act": "https://eur-lex.europa.eu/legal-content/ES/TXT/HTML/?uri=CELEX:32024R1689",
  "cl-21719": "https://www.leychile.cl/Consulta/obtxml?opt=7&idNorma=1209272",
  "br-lgpd": "https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm",
};

// Qué artículos se guardan de cada ley.
const PICK = {
  "eu-gdpr": ["5", "9", "25", "32", "33", "34", "83"],
  "eu-ai-act": ["4", "50", "99"],
  "cl-21719": ["14 quinquies", "14 sexies", "16 bis", "34 ter", "34 quáter", "35"],
  "br-lgpd": ["6", "11", "46", "48", "52"],
};

const ENTITIES = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", ntilde: "ñ", ccedil: "ç", atilde: "ã", otilde: "õ", acirc: "â", ecirc: "ê", ocirc: "ô", ordm: "º", ordf: "ª", sect: "§", agrave: "à", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú", Ccedil: "Ç", Atilde: "Ã" };
const decode = (s) => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n] ?? m);
const toText = (html) => decode(html
  .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, "")
  .replace(/<\/(p|div|tr|li|h\d)>|<br\s*\/?>/gi, "\n")
  .replace(/<[^>]+>/g, " "))
  .replace(/[ \t ]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{2,}/g, "\n").trim();

async function fetchText(url) {
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (vigia corpus builder)" } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  // Si no es UTF-8 válido (Planalto sirve Latin-1), se relee como Latin-1.
  const utf8 = buf.toString("utf8");
  return toText(utf8.includes("�") ? buf.toString("latin1") : utf8);
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function cut(text, law, art) {
  let start, next;
  if (law === "br-lgpd") {
    // "Art. 6º As atividades…": el ordinal puede venir como º, ° o mal decodificado.
    start = new RegExp(`\\nArt\\. ${esc(art)}(?!\\d)\\S{0,2} `).exec(text);
    next = /\nArt\. \d+(?!\d)\S{0,2} /g;
  } else if (law === "cl-21719") {
    start = new RegExp(`Artículo ${esc(art)}\\.-`).exec(text);
    next = /Artículo \d+( [a-záéíóú]+)?\.-/g;
  } else {
    start = new RegExp(`\\nArtículo ${esc(art)}\\n`).exec(text);
    next = /\nArtículo \d+\n/g;
  }
  if (!start) throw new Error(`${law} art. ${art} no encontrado`);
  next.lastIndex = start.index + start[0].length;
  const end = next.exec(text)?.index ?? text.length;
  return text.slice(start.index, end).trim().replace(/\n/g, " ").replace(/\s+/g, " ").slice(0, 8000);
}

const out = [];
for (const [law, url] of Object.entries(SOURCES)) {
  const text = await fetchText(url);
  for (const art of PICK[law]) {
    const body = cut(text, law, art);
    out.push({ id: `${law}:${art.replace(/\s+/g, "-")}`, law, article: art, source: url, text: body });
    console.log(`${law} art. ${art}: ${body.length} caracteres`);
  }
}
mkdirSync("data/laws", { recursive: true });
writeFileSync("data/laws/articles.json", JSON.stringify({ retrieved: new Date().toISOString().slice(0, 10), articles: out }, null, 2) + "\n");
console.log(`${out.length} artículos → data/laws/articles.json`);
