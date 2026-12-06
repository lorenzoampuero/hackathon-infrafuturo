import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AnomalyWatch, handleGuardia, openFixPR, openIssue, triage, verifySignature, type AgentCtx, type AgentEvent } from "../agent";
import type { Arreglo } from "../arreglos";
import type { EvidenceRecord } from "../guardia/evidence";
import type { ChatProvider } from "../legal/providers";

const rec = (ts: string, action: EvidenceRecord["action"] = "block_prompt"): EvidenceRecord => ({
  ts, session: "s1", event: "UserPromptSubmit", tool: undefined, category: "prompt", action, laws: ["cl-21719"],
  hits: [{ kind: "rut_cl", jurisdiction: "CL", fingerprint: "abc", field: "prompt" }],
} as unknown as EvidenceRecord);

const fake = (answer: unknown, seen: string[] = []): ChatProvider => ({
  name: "mistral",
  async json(_s, user) { seen.push(user); return typeof answer === "string" ? answer : JSON.stringify(answer); },
});

describe("agente de fondo", () => {
  it("marca una ráfaga de 3 bloqueos en 10 minutos, una sola vez", () => {
    const w = new AnomalyWatch();
    expect(w.observe(rec("2026-12-06T10:00:00Z"))).toBeNull();
    expect(w.observe(rec("2026-12-06T10:01:00Z", "mask_tool_input"))).toBeNull();
    expect(w.observe(rec("2026-12-06T10:02:00Z"))).toBeNull();
    expect(w.observe(rec("2026-12-06T10:03:00Z"))).toMatchObject({ sesion: "s1", cuenta: 3 });
    expect(w.observe(rec("2026-12-06T10:04:00Z"))).toBeNull();
  });

  it("el modelo no puede bajar el piso que ponen las reglas, y no ve datos personales", async () => {
    const seen: string[] = [];
    const ev: AgentEvent = { fuente: "patrulla", repo: "a/b", piso: "abrir_issue", resumen: "RUT 12.345.678-5 en logs", datos: { evidencia: "paciente 12.345.678-5" } };
    const t = await triage(ev, [fake({ accion: "ignorar", prioridad: "baja", resumen: "nada", razon: "x" }, seen)]);
    expect(t.accion).toBe("abrir_issue");
    expect(t.motor).toBe("mistral");
    expect(seen.join("")).not.toContain("12.345.678-5");
  });

  it("sin modelo o con respuesta inválida decide con reglas", async () => {
    const ev: AgentEvent = { fuente: "anomalia", piso: "abrir_issue", resumen: "ráfaga", datos: {} };
    expect((await triage(ev, [])).motor).toBe("reglas");
    const t = await triage(ev, [fake("no es json")]);
    expect(t).toMatchObject({ motor: "reglas", accion: "abrir_issue", prioridad: "alta" });
  });

  it("verifica la firma de GitHub", () => {
    const body = Buffer.from('{"zen":"x"}');
    const sig = `sha256=${createHmac("sha256", "s3cr3t").update(body).digest("hex")}`;
    expect(verifySignature("s3cr3t", body, sig)).toBe(true);
    expect(verifySignature("otra", body, sig)).toBe(false);
    expect(verifySignature("s3cr3t", body, undefined)).toBe(false);
  });

  it("no duplica issues: si ya hay uno abierto con la marca, lo reutiliza", async () => {
    const calls: string[] = [];
    const f = (async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method} ${url}`);
      if (init?.method === "GET") return new Response(JSON.stringify([{ body: "x\n<!-- vigia:h1 -->", html_url: "https://github.com/a/b/issues/7" }]));
      return new Response(JSON.stringify({ html_url: "https://github.com/a/b/issues/8" }));
    }) as typeof fetch;
    const ctx = { work: tmpdir(), providers: [], tokens: ["t"], company: { name: "x" }, f } as unknown as AgentCtx;
    expect(await openIssue(ctx, "a/b", "h1", "t", "b")).toEqual({ url: "https://github.com/a/b/issues/7", nuevo: false });
    expect(await openIssue(ctx, "a/b", "h2", "t", "b")).toEqual({ url: "https://github.com/a/b/issues/8", nuevo: true });
    expect(calls.filter((c) => c.startsWith("POST"))).toHaveLength(1);
  });

  it("Guardia → anomalía → issue en el repo configurado; queda en la bitácora", async () => {
    const work = mkdtempSync(join(tmpdir(), "vigia-agent-"));
    let posted: any = null;
    const f = (async (_url: string, init?: RequestInit) => {
      if (init?.method === "GET") return new Response("[]");
      posted = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ html_url: "https://github.com/a/b/issues/9" }));
    }) as typeof fetch;
    const ctx: AgentCtx = { work, providers: [fake({ accion: "abrir_issue", prioridad: "alta", resumen: "Alguien insiste con RUT", razon: "3 en 3 min" })], tokens: ["t"], issueRepo: "a/b", company: { name: "x" } as AgentCtx["company"], f };
    const w = new AnomalyWatch();
    await handleGuardia(ctx, w, rec("2026-12-06T10:00:00Z"));
    await handleGuardia(ctx, w, rec("2026-12-06T10:01:00Z"));
    const r = await handleGuardia(ctx, w, rec("2026-12-06T10:02:00Z"));
    expect(r.issue).toBe("https://github.com/a/b/issues/9");
    expect(posted.labels).toEqual(["vigia", "guardia", "prioridad:alta"]);
    expect(posted.body).toContain("### Qué hacer");
    expect(posted.body).toContain("<!-- vigia:sesion-s1 -->");
    const log = readFileSync(join(work, ".vigia", "agente.jsonl"), "utf8").trim().split("\n");
    expect(log).toHaveLength(3);
  });

  it("un envío frenado (deny_tool) abre issue al tiro, sin esperar la ráfaga; uno por sesión", async () => {
    const work = mkdtempSync(join(tmpdir(), "vigia-agent-"));
    const posts: any[] = [];
    const f = (async (_url: string, init?: RequestInit) => {
      if (init?.method === "GET") return new Response(JSON.stringify(posts.map((p, i) => ({ body: p.body, html_url: `https://github.com/a/b/issues/${i + 1}` }))));
      posts.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ html_url: `https://github.com/a/b/issues/${posts.length}` }));
    }) as typeof fetch;
    // El modelo intenta bajarlo a "registrar": el piso de reglas lo mantiene en issue.
    const ctx: AgentCtx = { work, providers: [fake({ accion: "registrar", prioridad: "baja", resumen: "nada", razon: "x" })], tokens: ["t"], issueRepo: "a/b", company: { name: "x" } as AgentCtx["company"], f };
    const w = new AnomalyWatch();
    const deny = { ...rec("2026-12-06T10:00:00Z", "deny_tool"), event: "PreToolUse", tool: "Bash", category: "shell" } as EvidenceRecord;
    const r = await handleGuardia(ctx, w, deny);
    expect(r).toMatchObject({ accion: "abrir_issue", issue: "https://github.com/a/b/issues/1", nuevo: true });
    expect(posts[0].title).toContain("Bash");
    expect(posts[0].body).toContain("<!-- vigia:sesion-s1 -->");
    const again = await handleGuardia(ctx, w, { ...deny, ts: "2026-12-06T10:01:00Z" });
    expect(again).toMatchObject({ nuevo: false });
    expect(posts).toHaveLength(1);
  });

  it("abre el PR del arreglo en una rama propia, lo enlaza al issue y no lo duplica", async () => {
    const calls: Array<{ m: string; url: string; body?: any }> = [];
    let prs: any[] = [];
    const f = (async (url: string, init?: RequestInit) => {
      const m = init?.method ?? "GET";
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ m, url, body });
      const json = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status });
      if (m === "GET" && url.includes("/pulls?")) return json(prs);
      if (m === "GET" && url.endsWith("/repos/a/b")) return json({ default_branch: "main" });
      if (m === "GET" && url.includes("/git/ref/heads/main")) return json({ object: { sha: "base-sha" } });
      if (m === "POST" && url.endsWith("/git/refs")) return json({});
      if (m === "GET" && url.includes("/contents/src/agenda.ts")) return json({ sha: "file-sha" });
      if (m === "PUT") return json({});
      if (m === "POST" && url.endsWith("/pulls")) { prs = [{ html_url: "https://github.com/a/b/pull/12" }]; return json({ html_url: "https://github.com/a/b/pull/12", number: 12 }); }
      if (m === "POST" && url.includes("/comments")) return json({});
      return json({}, 404);
    }) as typeof fetch;
    const ctx = { work: tmpdir(), providers: [], tokens: ["t"], company: { name: "x" }, f } as unknown as AgentCtx;
    const a: Arreglo = { findingId: "abc123", path: "src/agenda.ts", antes: "log(rut)", despues: "log([rut omitido])", que: "deja de imprimir el RUT" };

    expect(await openFixPR(ctx, "a/b", "[Vigía] Log que imprime datos personales", a, "LGPD vigente", 4)).toEqual({ url: "https://github.com/a/b/pull/12", nuevo: true });
    expect(calls.find((c) => c.url.endsWith("/git/refs"))?.body).toEqual({ ref: "refs/heads/vigia/arreglo-abc123", sha: "base-sha" });
    const put = calls.find((c) => c.m === "PUT")!;
    expect(Buffer.from(put.body.content, "base64").toString("utf8")).toBe("log([rut omitido])");
    expect(put.body).toMatchObject({ branch: "vigia/arreglo-abc123", sha: "file-sha" });
    const pr = calls.find((c) => c.m === "POST" && c.url.endsWith("/pulls"))!.body;
    expect(pr).toMatchObject({ head: "vigia/arreglo-abc123", base: "main" });
    expect(pr.body).toContain("Closes #4");
    expect(pr.body).toContain("Verificado");
    expect(calls.some((c) => c.url.endsWith("/issues/4/comments"))).toBe(true);

    expect(await openFixPR(ctx, "a/b", "[Vigía] Log", a, "x", 4)).toEqual({ url: "https://github.com/a/b/pull/12", nuevo: false });
    expect(calls.filter((c) => c.m === "POST" && c.url.endsWith("/pulls"))).toHaveLength(1);
  });
});
