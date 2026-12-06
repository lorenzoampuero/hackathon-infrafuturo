/**
 * De dónde salen los archivos de la patrulla. Solo lectura en ambos casos.
 *  - GitHub: API REST con un token de solo lectura (GITHUB_TOKEN o `gh auth token`).
 *  - Carpeta local: para probar sin red.
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { isScannable, type RepoFile } from "./scan";

const MAX_FILES = 300;
const MAX_BYTES = 200_000;
/** La copia de Vigía que usa el GitHub Action: no se patrulla a sí misma. */
const OWN = /^\.github\/vigia\//;

function ghToken(): string | null {
  try {
    // gh devuelve GITHUB_TOKEN/GH_TOKEN si existen: se quitan para obtener la sesión guardada.
    const { GITHUB_TOKEN: _a, GH_TOKEN: _b, ...env } = process.env;
    return execFileSync("gh", ["auth", "token"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env }).trim() || null;
  } catch {
    return null;
  }
}

export function githubToken(): string | null {
  return process.env.GITHUB_TOKEN?.trim() || ghToken();
}

/** GITHUB_TOKEN y la sesión de gh, en ese orden y sin repetir: para escribir (issues) se prueba uno y luego el otro. */
export function githubTokens(): string[] {
  return [...new Set([process.env.GITHUB_TOKEN?.trim(), ghToken()].filter((t): t is string => Boolean(t)))];
}

/**
 * Lee el repo con GITHUB_TOKEN y, si ese token no alcanza (401/403/404, p. ej. un token
 * sin acceso a ese repo privado), reintenta con la sesión de `gh`.
 */
export async function fetchGithubRepoFromEnv(repo: string, f: typeof fetch = fetch) {
  const envToken = process.env.GITHUB_TOKEN?.trim() || null;
  try {
    return await fetchGithubRepo(repo, envToken ?? ghToken(), f);
  } catch (e) {
    const gh = envToken ? ghToken() : null;
    if (!gh || !/HTTP (401|403|404)/.test(String(e))) throw e;
    if (process.env.VIGIA_DEBUG) console.error(`vigia: GITHUB_TOKEN no tiene acceso a ${repo}; uso la sesión de gh`);
    return fetchGithubRepo(repo, gh, f);
  }
}

export async function fetchGithubRepo(repo: string, token: string | null, f: typeof fetch = fetch): Promise<{ files: RepoFile[]; branch: string; commit: string }> {
  const headers: Record<string, string> = { Accept: "application/vnd.github+json", "User-Agent": "vigia-patrol", "X-GitHub-Api-Version": "2022-11-28" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const get = async (url: string, accept?: string) => {
    const r = await f(`https://api.github.com${url}`, { headers: accept ? { ...headers, Accept: accept } : headers });
    if (!r.ok) throw new Error(`GitHub ${url}: HTTP ${r.status}`);
    return r;
  };
  const meta = (await (await get(`/repos/${repo}`)).json()) as { default_branch: string };
  const branch = meta.default_branch;
  const ref = (await (await get(`/repos/${repo}/commits/${encodeURIComponent(branch)}`)).json()) as { sha: string };
  const tree = (await (await get(`/repos/${repo}/git/trees/${ref.sha}?recursive=1`)).json()) as { tree: unknown[] };
  const blobs = (tree.tree as Array<{ path: string; type: string; size?: number }>)
    .filter((t) => t.type === "blob" && !OWN.test(t.path) && (t.size ?? 0) <= MAX_BYTES && (isScannable(t.path) || /(^|\/)\.mcp\.json$|\.claude\/settings/.test(t.path)))
    .slice(0, MAX_FILES);
  const files: RepoFile[] = [];
  for (const b of blobs) {
    const r = await get(`/repos/${repo}/contents/${b.path.split("/").map(encodeURIComponent).join("/")}?ref=${ref.sha}`, "application/vnd.github.raw");
    files.push({ path: b.path, text: await r.text() });
  }
  return { files, branch, commit: ref.sha };
}

export function readLocalDir(dir: string): RepoFile[] {
  const out: RepoFile[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      if (name === "node_modules" || name === ".git" || name === ".vigia") continue;
      const p = join(d, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (st.size <= MAX_BYTES && out.length < MAX_FILES) {
        const rel = relative(dir, p).replace(/\\/g, "/");
        if (OWN.test(rel)) continue;
        if (isScannable(rel) || /\.mcp\.json$/.test(rel)) out.push({ path: rel, text: readFileSync(p, "utf8") });
      }
    }
  };
  walk(dir);
  return out;
}
