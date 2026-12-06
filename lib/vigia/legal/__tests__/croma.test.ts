import { describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { article } from "../corpus";
import { articleStatus, CromaClient, loadOfficialTexts, quoteStatus, type OfficialText } from "../croma";

const lgpd46 = article("br-lgpd:46");
const cl14 = article("cl-21719:14-quinquies");
const cl35 = article("cl-21719:35");

/** Respuestas con la forma real de Croma ({ data: … }). */
function fakeCroma(calls: string[]) {
  return (async (url: string, init: any) => {
    calls.push(String(url));
    expect(init.headers.Authorization).toBe("Bearer k");
    if (String(url).endsWith("/cl/leychile/norm/v1")) {
      return new Response(JSON.stringify({ data: { as_of: "2026-11-04T11:01:50Z", norm: {
        name: "Ley 21719", official_url: "https://www.bcn.cl/leychile/navegar?idNorma=1209272", current_version_date: "2026-12-01",
        has_more: false,
        // Como en Croma hoy: la parte larga viene cortada a media palabra.
        articles: [{ text: "Encabezado." }, { text: `${cl14.text}\nlos organismos pú` }],
      } } }));
    }
    return new Response(JSON.stringify({ data: { as_of: "2026-12-05T09:35:03Z", law: {
      name: "Lei nº 13.709, de 14 de agosto de 2018", official_url: "https://www.planalto.gov.br/l13709.htm",
      content: { text: `Texto anterior. ${lgpd46.text} Texto posterior.`, total_length: 99999, has_more: false },
    } } }));
  }) as unknown as typeof fetch;
}

describe("Croma: texto vigente de la ley", () => {
  it("lee Ley Chile y Planalto, y detecta cuando el texto viene cortado", async () => {
    const calls: string[] = [];
    const c = new CromaClient("k", fakeCroma(calls));
    const cl = await c.fetchLaw("cl-21719", "2026-12-06");
    const br = await c.fetchLaw("br-lgpd", "2026-12-06");
    expect(calls).toEqual(["https://api.croma.run/cl/leychile/norm/v1", "https://api.croma.run/br/planalto/law/v1"]);
    expect(cl.versionDate).toBe("2026-12-01");
    expect(cl.complete).toBe(false);
    expect(br.name).toContain("13.709");
  });

  it("confirma lo que está, y lo que falta en un texto cortado queda 'no disponible', no 'distinto'", async () => {
    const c = new CromaClient("k", fakeCroma([]));
    const cl = await c.fetchLaw("cl-21719", "2026-12-06");
    expect(articleStatus(cl14, cl).status).toBe("confirmada");
    expect(articleStatus(cl35, cl).status).toBe("no_disponible");
    expect(quoteStatus("c) Las infracciones gravísimas serán sancionadas con multa de hasta 20.000 unidades tributarias mensuales.", cl)).toBe("no_disponible");
  });

  it("si el texto está completo y la frase ya no aparece, avisa que la ley cambió", () => {
    const live: OfficialText = { law: "br-lgpd", name: "LGPD", url: "u", asOf: null, versionDate: null, fetchedOn: "x", complete: true, text: "Art. 46. Texto nuevo, distinto al anterior." };
    expect(quoteStatus("Os agentes de tratamento devem adotar medidas de segurança", live)).toBe("distinta");
    expect(articleStatus(lgpd46, live).status).toBe("distinta");
  });

  it("compara sin importar espacios ni saltos de línea", async () => {
    const br = await new CromaClient("k", fakeCroma([])).fetchLaw("br-lgpd", "2026-12-06");
    expect(quoteStatus("Os agentes   de tratamento\ndevem adotar medidas de segurança", br)).toBe("confirmada");
  });

  it("usa la copia del día y no gasta créditos de nuevo", async () => {
    const calls: string[] = [];
    const dir = mkdtempSync(join(tmpdir(), "vigia-croma-"));
    const c = new CromaClient("k", fakeCroma(calls));
    await loadOfficialTexts(c, ["cl-21719", "br-lgpd", "eu-gdpr"], dir, "2026-12-06");
    const again = await loadOfficialTexts(c, ["cl-21719", "br-lgpd"], dir, "2026-12-06");
    expect(calls).toHaveLength(2); // el GDPR no está en Croma y la segunda vez sale de la copia
    expect([...again.texts.keys()].sort()).toEqual(["br-lgpd", "cl-21719"]);
  });

  it("si Croma falla, la patrulla sigue y anota el error", async () => {
    const failing = (async () => new Response("nope", { status: 401 })) as unknown as typeof fetch;
    const r = await loadOfficialTexts(new CromaClient("k", failing), ["br-lgpd"], mkdtempSync(join(tmpdir(), "vigia-croma-")), "2026-12-06");
    expect(r.texts.size).toBe(0);
    expect(r.errors[0]).toContain("401");
  });
});
