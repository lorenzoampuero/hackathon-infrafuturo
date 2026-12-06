import { describe, expect, it } from "vitest";
import { ARTICLES, article } from "../corpus";
import { analyze } from "../cite";
import { LexicalStore, EmbeddingStore } from "../store";
import { mistralChat, type ChatProvider } from "../providers";
import { exposures, formatMoney, UTM_CLP_DEFAULT } from "../../fines";
import type { Finding } from "../../findings";

const finding: Finding = {
  id: "f1", kind: "pii_in_code_or_logs", title: "Log imprime RUT y diagnóstico de pacientes",
  source: "github", location: "clinica/api-agenda:src/agenda.ts:42",
  evidence: 'logger.info(`paciente [RUT·CL] diagnóstico ${d}`)', identifiers: { rut_cl: 1 },
  jurisdictions: ["CL"], sensitive: true, detectedAt: "2026-12-05T10:00:00Z",
};
const profile = { name: "Clínica Andes SpA", sme: false };

describe("corpus", () => {
  it("tiene los artículos oficiales que usan las reglas", () => {
    expect(ARTICLES.length).toBeGreaterThanOrEqual(20);
    expect(article("cl-21719:35").text).toContain("20.000 unidades tributarias mensuales");
    expect(article("eu-gdpr:83").text).toContain("20 000 000 EUR");
    expect(article("br-lgpd:52").text).toContain("R$ 50.000.000,00");
  });
});

describe("multas", () => {
  it("Ley 21.719: datos de salud expuestos = gravísima, 20.000 UTM, exposición futura", () => {
    const [e] = exposures(finding, profile, new Date("2026-12-05"));
    expect(e.tier).toBe("gravisima");
    expect(e.maxAmount).toBe(20_000 * UTM_CLP_DEFAULT);
    expect(formatMoney(e)).toBe("$1.456.040.000 CLP");
    expect(e.status).toBe("exposicion_futura");
  });
  it("Ley 21.719: falla de seguridad sin datos sensibles = grave, 10.000 UTM", () => {
    const [e] = exposures({ ...finding, sensitive: false }, profile);
    expect(e.tier).toBe("grave");
    expect(e.maxAmount).toBe(10_000 * UTM_CLP_DEFAULT);
  });
  it("GDPR toma el mayor entre monto fijo y porcentaje", () => {
    const f = { ...finding, jurisdictions: ["EU" as const] };
    expect(exposures(f, { ...profile, globalTurnoverEUR: 100e6 })[0].maxAmount).toBe(10e6);
    expect(exposures(f, { ...profile, globalTurnoverEUR: 2e9 })[0].maxAmount).toBe(40e6);
    expect(exposures(f, profile)[0].status).toBe("vigente");
  });
  it("LGPD: 2 % con tope de R$ 50 M", () => {
    const f = { ...finding, jurisdictions: ["BR" as const] };
    expect(exposures(f, { ...profile, brazilRevenueBRL: 100e6 })[0].maxAmount).toBe(2e6);
    expect(exposures(f, { ...profile, brazilRevenueBRL: 1e10 })[0].maxAmount).toBe(50e6);
  });
});

describe("motor legal", () => {
  it("sin modelo cita los artículos ancla con frases que existen en el texto oficial", async () => {
    const store = new LexicalStore();
    await store.index(ARTICLES);
    const r = await analyze(finding, profile, { store, providers: [] });
    expect(r.provider).toBe("local");
    expect(r.citations.map((c) => c.articleId)).toEqual(["cl-21719:14-quinquies", "cl-21719:35"]);
    expect(r.citations.every((c) => c.status === "verified")).toBe(true);
    // En el artículo de sanciones cita el tramo que corresponde, no otro.
    expect(r.citations[1].quote).toContain("gravísimas");
    expect(r.citations[1].quote).toContain("20.000");
    const grave = await analyze({ ...finding, sensitive: false }, profile, { store, providers: [] });
    expect(grave.citations[1].quote).toMatch(/graves serán sancionadas con multa de hasta 10\.000/);
  });

  it("en GDPR y LGPD cita el apartado de la multa que aplica", async () => {
    const store = new LexicalStore();
    await store.index(ARTICLES);
    const eu = await analyze({ ...finding, jurisdictions: ["EU"] }, profile, { store, providers: [] });
    expect(eu.citations.find((c) => c.articleId === "eu-gdpr:83")?.quote).toContain("10 000 000 EUR");
    const br = await analyze({ ...finding, jurisdictions: ["BR"] }, profile, { store, providers: [] });
    expect(br.citations.find((c) => c.articleId === "br-lgpd:52")?.quote).toContain("50.000.000,00");
  });

  it("descarta citas inventadas por el modelo y se queda con las verdaderas", async () => {
    const real = article("cl-21719:14-quinquies").text.slice(0, 120);
    const fake: ChatProvider = {
      name: "mistral",
      json: async () => JSON.stringify({ citations: [
        { article_id: "cl-21719:14-quinquies", quote: real, reason: "seguridad" },
        { article_id: "cl-21719:35", quote: "La multa será de un millón de dólares por cada RUT.", reason: "inventada" },
        { article_id: "eu-gdpr:99", quote: "no existe", reason: "fuera de los candidatos" },
        { article_id: "cl-21719:14-quinquies", quote: "principio de seguridad", reason: "término suelto" },
      ] }),
    };
    const store = new LexicalStore();
    await store.index(ARTICLES);
    const r = await analyze(finding, profile, { store, providers: [fake] });
    expect(r.provider).toBe("mistral");
    // La verdadera del modelo + la frase del tramo de multa, que pone la regla.
    expect(r.citations.map((c) => c.articleId)).toEqual(["cl-21719:14-quinquies", "cl-21719:35"]);
    expect(r.citations[0].status).toBe("verified");
    expect(r.citations[1].quote).toContain("gravísimas serán sancionadas");
    // Inventada, fuera de los candidatos y término suelto.
    expect(r.rejected).toBe(3);
  });

  it("si el modelo falla, pasa al siguiente y luego a modo local", async () => {
    const broken: ChatProvider = { name: "mistral", json: async () => { throw new Error("429"); } };
    const store = new LexicalStore();
    await store.index(ARTICLES);
    const r = await analyze(finding, profile, { store, providers: [broken] });
    expect(r.provider).toBe("local");
  });

  it("la búsqueda local encuentra el deber de seguridad en cada ley", async () => {
    const store = new LexicalStore();
    await store.index(ARTICLES);
    expect((await store.search("medidas de seguridad acceso no autorizado", 1, ["cl-21719"]))[0].article.id).toBe("cl-21719:14-quinquies");
    expect((await store.search("medidas técnicas seguridad del tratamiento", 1, ["eu-gdpr"]))[0].article.id).toBe("eu-gdpr:32");
  });

  it("habla con Mistral con el formato de su API", async () => {
    let sent: any;
    const fakeFetch = (async (url: string, init: any) => {
      sent = { url, body: JSON.parse(init.body), auth: init.headers.Authorization };
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"citations":[]}' } }] }));
    }) as typeof fetch;
    await mistralChat("k", fakeFetch).json("s", "u");
    expect(sent.url).toBe("https://api.mistral.ai/v1/chat/completions");
    expect(sent.auth).toBe("Bearer k");
    expect(sent.body.response_format).toEqual({ type: "json_object" });
  });

  it("lee la respuesta de Mistral cuando viene con razonamiento (thinking + text)", async () => {
    const content = [{ type: "thinking", thinking: [{ type: "text", text: "pienso {no json}" }] }, { type: "text", text: '{"citations":[]}' }];
    const fakeFetch = (async () => new Response(JSON.stringify({ choices: [{ message: { content } }] }))) as unknown as typeof fetch;
    expect(await mistralChat("k", fakeFetch).json("s", "u")).toBe('{"citations":[]}');
  });

  it("EmbeddingStore ordena por similitud", async () => {
    const store = new EmbeddingStore({ name: "mistral", embed: async (t) => t.map((s) => [s.includes("seguridad") ? 1 : 0, 1]) });
    await store.index(ARTICLES.filter((a) => a.law === "cl-21719"));
    const [top] = await store.search("seguridad", 1);
    expect(top.article.text).toContain("seguridad");
  });
});
