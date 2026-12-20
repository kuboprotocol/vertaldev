// Vertal Chat → GitMoon: criar e listar repositórios na conta GitMoon da PRÓPRIA pessoa (ops github
// gitmoon_create_repo / gitmoon_list_repos, edge function github-repos). Fix 2026-12-20: o chat não tinha
// operação para isso; o modelo tentou um MCP com a chave de provisionamento (sem escopo repo:write), inventou
// o host api.gitmoon.dev (não existe: HTTP 0) e o Navigator não achou o formulário. Agora é uma chamada só,
// pela Service API do GitMoon como app "vertal-dev", no tenant vd_<user_id> (depois do Vertal ID é a conta
// real da pessoa). A chave de serviço fica no servidor; o modelo nunca vê chave nenhuma.
// Puro (sem Deno/npm): a edge function injeta o fetch; os testes também.
// Gate: vertal_ecosystem_config 'gitmoon_connector' (mesma lista do conector GitMoon). Docs: docs/GITMOON-CONECTOR.md

import { gitmoonRepoUrl } from "./gitmoonConnector.ts";
import { gitmoonErrorCode, type GmFetch } from "./gitmoonMirror.ts";

export const GITMOON_PUBLIC_SITE = "https://gitmoon.dev";

export interface GitmoonCreateRepoArgs {
  userId: string;
  email?: string | null;
  name?: string | null;
  repo: { name: string; description?: string; private: boolean; readme: boolean };
  gitmoonStartUrl?: string | null;
}

export interface GitmoonRepoResult {
  status: number;
  body: Record<string, unknown>;
}

const tenantId = (userId: string) => `vd_${userId}`;

async function ensureTenant(gm: GmFetch, a: { userId: string; email?: string | null; name?: string | null }): Promise<GitmoonRepoResult | null> {
  const t = await gm("/tenants", {
    method: "POST",
    body: JSON.stringify({ externalId: tenantId(a.userId), name: a.name ?? a.email ?? "Vertal Dev user", email: a.email ?? undefined, metadata: { source: "vertal-dev" } }),
  });
  if (t.status >= 300) {
    return { status: 502, body: { ok: false, code: gitmoonErrorCode(t.status, t.body?.error?.code), detail: String(t.body?.error?.message ?? "").slice(0, 200) } };
  }
  return null;
}

/** README inicial (o repositório já abre com conteúdo e com a branch main apontando para um commit). */
export function initialReadme(name: string, description?: string): string {
  return `# ${name}\n\n${description ? `${description}\n\n` : ""}Criado pelo Vertal Chat (Vertal Dev).\n`;
}

/** Links do repositório: página pública (repo público) e painel (abre já logado pelo Vertal ID). */
export function gitmoonRepoLinks(repositoryId: string, isPublic: boolean, startUrl?: string | null): { gitmoon_url: string; public_url: string | null } {
  return {
    gitmoon_url: gitmoonRepoUrl(startUrl ?? null, repositoryId),
    public_url: isPublic ? `${GITMOON_PUBLIC_SITE}/r/${encodeURIComponent(repositoryId)}` : null,
  };
}

/** Cria (ou reaproveita, se já existe com esse nome) um repositório no GitMoon da pessoa. */
export async function gitmoonCreateRepo(gm: GmFetch, a: GitmoonCreateRepoArgs): Promise<GitmoonRepoResult> {
  const tenantErr = await ensureTenant(gm, a);
  if (tenantErr) return tenantErr;
  const r = await gm(`/tenants/${encodeURIComponent(tenantId(a.userId))}/repositories`, {
    method: "POST",
    body: JSON.stringify({
      name: a.repo.name,
      ...(a.repo.description ? { description: a.repo.description } : {}),
      visibility: a.repo.private ? "PRIVATE" : "PUBLIC",
      defaultBranch: "main",
    }),
  });
  if (r.status >= 300) {
    return { status: r.status === 422 ? 400 : 502, body: { ok: false, code: gitmoonErrorCode(r.status, r.body?.error?.code), detail: String(r.body?.error?.message ?? "").slice(0, 200) } };
  }
  const repo = (r.body?.repository ?? r.body?.repo ?? {}) as Record<string, unknown>;
  const id = typeof repo.id === "string" ? repo.id : null;
  if (!id) return { status: 502, body: { ok: false, code: "gitmoon_error", detail: "repository id missing" } };
  const created = r.body?.created !== false;
  const visibility = String(repo.visibility ?? (a.repo.private ? "PRIVATE" : "PUBLIC")).toUpperCase();
  const isPublic = visibility === "PUBLIC";
  let headSha: string | null = null;
  let readme = false;
  if (created && a.repo.readme) {
    const c = await gm(`/repositories/${encodeURIComponent(id)}/commits`, {
      method: "POST",
      body: JSON.stringify({
        message: "Primeiro commit: README",
        branch: "main",
        replace: false,
        authorName: a.name ?? "Vertal Chat",
        files: [{ path: "README.md", content: initialReadme(String(repo.name ?? a.repo.name), a.repo.description) }],
      }),
    });
    if (c.status < 300) {
      readme = true;
      const sha = (c.body?.commit as Record<string, unknown> | undefined)?.sha ?? c.body?.headSha;
      headSha = typeof sha === "string" ? sha : null;
    }
  }
  return {
    status: 200,
    body: {
      ok: true,
      created,
      already_existed: !created,
      repository_id: id,
      name: repo.name ?? a.repo.name,
      slug: repo.slug ?? null,
      visibility,
      private: !isPublic,
      // Repositório que já existia mantém a visibilidade dele (nada é alterado).
      visibility_mismatch: !created && isPublic === a.repo.private,
      readme,
      head_sha: headSha,
      ...gitmoonRepoLinks(id, isPublic, a.gitmoonStartUrl),
    },
  };
}

/** Lista os repositórios do GitMoon da pessoa (mais recentes primeiro). */
export async function gitmoonListRepos(gm: GmFetch, a: { userId: string; email?: string | null; name?: string | null; max: number; gitmoonStartUrl?: string | null }): Promise<GitmoonRepoResult> {
  const tenantErr = await ensureTenant(gm, a);
  if (tenantErr) return tenantErr;
  const r = await gm(`/tenants/${encodeURIComponent(tenantId(a.userId))}/repositories`);
  if (r.status >= 300) return { status: 502, body: { ok: false, code: gitmoonErrorCode(r.status, r.body?.error?.code) } };
  const list = Array.isArray(r.body?.repositories) ? r.body.repositories as Array<Record<string, unknown>> : [];
  const repos = list.slice(0, Math.max(1, a.max)).map((x) => {
    const id = String(x.id ?? "");
    const isPublic = String(x.visibility ?? "").toUpperCase() === "PUBLIC";
    return { name: x.name, visibility: x.visibility, updated_at: x.updatedAt ?? null, ...gitmoonRepoLinks(id, isPublic, a.gitmoonStartUrl) };
  });
  return { status: 200, body: { ok: true, total: list.length, repos } };
}
