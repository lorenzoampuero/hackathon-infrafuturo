import { describe, expect, it } from "vitest";
import { firstJson, inklingChat } from "../legal/providers";

describe("Inkling 2 Mini (Velum Labs, compatible con OpenAI)", () => {
  it("llama a /chat/completions de la URL base y devuelve solo el JSON", async () => {
    let url = "", body: any = null;
    const f = (async (u: string, init?: RequestInit) => {
      url = u; body = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Claro:\n{"accion":"avisar"}\nListo.' } }] }));
    }) as typeof fetch;
    const p = inklingChat("k", "https://api.ejemplo-velum.test/v1/", f, "inkling-2-mini");
    expect(JSON.parse(await p.json("sys", "user"))).toEqual({ accion: "avisar" });
    expect(url).toBe("https://api.ejemplo-velum.test/v1/chat/completions");
    expect(body.model).toBe("inkling-2-mini");
    expect(body.response_format).toBeUndefined();
  });

  it("firstJson deja pasar texto sin llaves", () => {
    expect(firstJson("nada")).toBe("nada");
  });
});
