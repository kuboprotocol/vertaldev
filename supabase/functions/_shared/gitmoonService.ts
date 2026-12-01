// Cliente server-to-server da API de serviço do GitMoon (v1).
// Cada usuário do Vertal vira um tenant gratuito no GitMoon (externalId = user.id),
// e cada app criado no Vertal Code / Vertal Chat vira um repositório com commit.
// A chave GITMOON_SERVICE_KEY fica só nos segredos do Supabase — nunca no navegador.

/** Tokens do plano gratuito que todo usuário do Vertal recebe (igual ao Starter). */
export const GITMOON_FREE_TOKENS = 2500;

const DEFAULT_BASE = "https://gitmoom-production.up.railway.app/api/service/v1";

export interface GitMoonTenant {
  id: string;
  externalId: string;
  name: string;
  tokensRemaining: number;
  repositoryCount: number;
}

export interface GitMoonRepository {
  id: string;
  name: string;
  slug: string;
  defaultBranch: string;
}

export interface GitMoonFile {
  path: string;
  content: string;
  encoding?: "utf8" | "base64";
}

export class GitMoonError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
    this.name = "GitMoonError";
  }
}

function config() {
  const key = Deno.env.get("GITMOON_SERVICE_KEY");
  if (!key) throw new GitMoonError(503, "service_disabled", "GITMOON_SERVICE_KEY não configurada");
  const base = (Deno.env.get("GITMOON_SERVICE_URL") ?? DEFAULT_BASE).replace(/\/$/, "");
  return { key, base };
}

async function call<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const { key, base } = config();
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      "User-Agent": "VertalService",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const err = data?.error ?? {};
    throw new GitMoonError(res.status, String(err.code ?? "gitmoon_error"), String(err.message ?? res.statusText));
  }
  return data as T;
}

/** Garante o tenant gratuito do usuário. Idempotente: não concede tokens duas vezes. */
export async function ensureTenant(externalId: string, name: string): Promise<GitMoonTenant> {
  const { tenant } = await call<{ tenant: GitMoonTenant }>("POST", "/tenants", {
    externalId,
    name: name.slice(0, 120) || "Usuário Vertal",
    metadata: { source: "vertal", plan: "free" },
  });
  return tenant;
}

/** Cria (ou recupera, pelo mesmo nome) o repositório de um app do usuário. */
export async function ensureRepository(
  externalId: string,
  name: string,
  description = "",
): Promise<GitMoonRepository> {
  const { repository } = await call<{ repository: GitMoonRepository }>(
    "POST",
    `/tenants/${encodeURIComponent(externalId)}/repositories`,
    { name, description: description.slice(0, 280), visibility: "PRIVATE" },
  );
  return repository;
}

/** Grava um snapshot completo dos arquivos no branch padrão. */
export async function commitFiles(
  repositoryId: string,
  files: GitMoonFile[],
  message: string,
  authorName = "Vertal",
): Promise<{ sha: string | null; headSha: string }> {
  const res = await call<{ commit: { sha: string } | null; headSha: string }>(
    "POST",
    `/repositories/${encodeURIComponent(repositoryId)}/commits`,
    { message, replace: true, authorName, files },
  );
  return { sha: res.commit?.sha ?? null, headSha: res.headSha };
}
