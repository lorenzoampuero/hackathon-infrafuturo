/**
 * Modelos de los sponsors por HTTP, sin SDK. Orden: Mistral → Claude → DeepSeek.
 * Si no hay ninguna llave, el motor legal sigue funcionando sin modelo (modo local).
 * Ningún texto con datos personales llega aquí: los hallazgos ya vienen enmascarados.
 */
export type Fetch = typeof fetch;

export interface ChatProvider {
  name: "mistral" | "inkling" | "anthropic" | "deepseek";
  /** Devuelve el texto de la respuesta; se le pide JSON. */
  json(system: string, user: string): Promise<string>;
}

export interface EmbeddingProvider {
  name: "mistral";
  embed(texts: string[]): Promise<number[][]>;
}

const env = (k: string) => (typeof process !== "undefined" ? process.env[k]?.trim() || undefined : undefined);

async function postJson(f: Fetch, url: string, headers: Record<string, string>, body: unknown): Promise<any> {
  const res = await f(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status} ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

export function mistralChat(key: string, f: Fetch = fetch, model = env("MISTRAL_MODEL") ?? "mistral-large-latest"): ChatProvider {
  return {
    name: "mistral",
    async json(system, user) {
      const r = await postJson(f, "https://api.mistral.ai/v1/chat/completions", { Authorization: `Bearer ${key}` }, {
        model, temperature: 0, response_format: { type: "json_object" },
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
      });
      return textOf(r.choices?.[0]?.message?.content);
    },
  };
}

/** Los modelos con razonamiento devuelven partes ("thinking" + "text"): se toma solo el texto final. */
export function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.filter((c) => c?.type === "text" && typeof c.text === "string").map((c) => c.text).join("");
  return "";
}

export function mistralEmbeddings(key: string, f: Fetch = fetch): EmbeddingProvider {
  return {
    name: "mistral",
    async embed(texts) {
      const r = await postJson(f, "https://api.mistral.ai/v1/embeddings", { Authorization: `Bearer ${key}` }, {
        model: "mistral-embed", input: texts,
      });
      return (r.data as Array<{ embedding: number[] }>).map((d) => d.embedding);
    },
  };
}

export function anthropicChat(key: string, f: Fetch = fetch, model = env("ANTHROPIC_MODEL") ?? "claude-sonnet-5-5"): ChatProvider {
  return {
    name: "anthropic",
    async json(system, user) {
      const r = await postJson(f, "https://api.anthropic.com/v1/messages", { "x-api-key": key, "anthropic-version": "2023-06-01" }, {
        model, max_tokens: 1500, temperature: 0, system,
        messages: [{ role: "user", content: `${user}\n\nResponde solo con el objeto JSON.` }],
      });
      return (r.content as Array<{ type: string; text?: string }>).filter((c) => c.type === "text").map((c) => c.text).join("");
    },
  };
}

export function deepseekChat(key: string, f: Fetch = fetch): ChatProvider {
  return {
    name: "deepseek",
    async json(system, user) {
      const r = await postJson(f, "https://api.deepseek.com/chat/completions", { Authorization: `Bearer ${key}` }, {
        model: "deepseek-chat", temperature: 0, response_format: { type: "json_object" },
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
      });
      return textOf(r.choices?.[0]?.message?.content);
    },
  };
}

/** Saca el primer objeto JSON de una respuesta que puede traer texto alrededor. */
export function firstJson(text: string): string {
  const s = text.indexOf("{"), e = text.lastIndexOf("}");
  return s >= 0 && e > s ? text.slice(s, e + 1) : text;
}

/**
 * Inkling 2 Mini vía la API de Velum Labs (organizadores de la hackathon), compatible con OpenAI.
 * No se pide response_format (no todos los servidores lo aceptan): se pide JSON en el texto.
 */
export function inklingChat(key: string, baseUrl: string, f: Fetch = fetch, model = env("INKLING_MODEL") ?? "inkling-2-mini"): ChatProvider {
  return {
    name: "inkling",
    async json(system, user) {
      const r = await postJson(f, `${baseUrl.replace(/\/$/, "")}/chat/completions`, { Authorization: `Bearer ${key}` }, {
        model, temperature: 0,
        messages: [{ role: "system", content: `${system}\nResponde solo con el objeto JSON, sin texto alrededor.` }, { role: "user", content: user }],
      });
      return firstJson(textOf(r.choices?.[0]?.message?.content));
    },
  };
}

export function inklingFromEnv(f: Fetch = fetch): ChatProvider | null {
  const k = env("INKLING_API_KEY"), u = env("INKLING_BASE_URL");
  return k && u ? inklingChat(k, u, f) : null;
}

/** Los proveedores que tienen llave en el entorno, en orden de preferencia. */
export function chatProvidersFromEnv(f: Fetch = fetch): ChatProvider[] {
  const out: ChatProvider[] = [];
  const m = env("MISTRAL_API_KEY"), a = env("ANTHROPIC_API_KEY"), d = env("DEEPSEEK_API_KEY");
  if (m) out.push(mistralChat(m, f));
  const ink = inklingFromEnv(f);
  if (ink) out.push(ink);
  if (a) out.push(anthropicChat(a, f));
  if (d) out.push(deepseekChat(d, f));
  return out;
}

export function embeddingsFromEnv(f: Fetch = fetch): EmbeddingProvider | null {
  const m = env("MISTRAL_API_KEY");
  return m ? mistralEmbeddings(m, f) : null;
}
