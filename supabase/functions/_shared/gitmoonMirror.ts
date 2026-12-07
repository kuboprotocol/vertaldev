// Vertal Chat: "espelhe o repositório X do GitHub no GitMoon" (github-repos ops mirror_to_gitmoon /
// gitmoon_import_status). Regressão 2026-12-07: o chat não tinha como fazer isso e dizia "Sincronização
// concluída!" sem ter copiado nada. Agora o GitMoon importa o repositório (todas as branches e tags) na conta
// GitMoon da pessoa (tenant vd_<user_id>, ligado ao Vertal ID) e, por padrão, segue o GitHub como espelho
// (pull mirror, a cada hora). Puro (sem Deno/npm): a edge function injeta fetch/espera; os testes também.
// Gate: vertal_ecosystem_config 'gitmoon_connector' (mesma lista do conector GitMoon). Docs: docs/GITMOON-CONECTOR.md

import { gitmoonRepoUrl } from "./gitmoonConnector.ts";

// deno-lint-ignore no-explicit-any
type Json = Record<string, any>;
export type GmFetch = (path: string, init?: { method?: string; body?: string }) => Promise<{ status: number; body: Json }>;
export type GhFetch = (path: string) => Promise<{ status: number; body: Json }>;

export interface MirrorDeps {
  gm: GmFetch;
  gh: GhFetch;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

export interface MirrorArgs {
  repo: string; // "dono/repo" (já validado por normalizeRepo)
  githubToken: string;
  userId: string;
  email?: string | null;
  name?: string | null;
  mirror: boolean;
  gitmoonStartUrl?: string | null;
  /** Quanto esperar o import terminar antes de responder (repos pequenos terminam em segundos). */
  waitMs?: number;
}

export interface MirrorResult {
  status: number;
  body: Record<string, unknown>;
}

const enc = (s: string) => s.split("/").map(encodeURIComponent).join("/");

/** Código de erro para a resposta do GitMoon (Service API). */
export function gitmoonErrorCode(status: number, code?: unknown): string {
  if (status === 401 || status === 503) return "gitmoon_unavailable";
  if (status === 403) return "gitmoon_not_allowed";
  if (status === 429) return "gitmoon_rate_limited";
  if (status === 422 && code === "remote_error") return "gitmoon_remote_error";
  if (status === 422) return "bad_request";
  if (status === 404) return "gitmoon_import_not_found";
  return "gitmoon_error";
}

function importBody(imp: Json | null | undefined, startUrl: string | null | undefined): Record<string, unknown> {
  if (!imp) return {};
  const progress = (imp.progress ?? {}) as Json;
  const git = (progress.git ?? {}) as Json;
  return {
    import_id: imp.id ?? null,
    import_status: imp.status ?? null,
    import_error: imp.error ?? null,
    refs: typeof git.refs === "number" ? git.refs : typeof progress.refs === "number" ? progress.refs : null,
    gitmoon_url: imp.repositoryId ? gitmoonRepoUrl(startUrl, String(imp.repositoryId)) : null,
  };
}

/** Importa (e espelha) um repositório do GitHub no GitMoon da pessoa. */
export async function mirrorGithubToGitmoon(deps: MirrorDeps, a: MirrorArgs): Promise<MirrorResult> {
  // 1) O repositório existe e a conexão do GitHub enxerga (privado precisa do token com escopo repo).
  const g = await deps.gh(`/repos/${enc(a.repo)}`);
  if (g.status !== 200) {
    const code = g.status === 401 ? "not_connected" : g.status === 403 ? "forbidden" : g.status === 404 ? "not_found" : "github_error";
    return { status: g.status === 401 ? 401 : 400, body: { ok: false, code, detail: String(g.body?.message ?? "").slice(0, 200) } };
  }
  const fullName = String(g.body.full_name ?? a.repo);
  const isPrivate = g.body.private === true;
  const githubUrl = String(g.body.html_url ?? `https://github.com/${fullName}`);
  const repoName = fullName.split("/").pop() || "imported";

  // 2) Conta GitMoon da pessoa (tenant do Vertal Dev; depois do Vertal ID é a conta real dela).
  const externalId = `vd_${a.userId}`;
  const t = await deps.gm("/tenants", {
    method: "POST",
    body: JSON.stringify({ externalId, name: a.name ?? a.email ?? "Vertal Dev user", email: a.email ?? undefined, metadata: { source: "vertal-dev" } }),
  });
  if (t.status >= 300) {
    return { status: 502, body: { ok: false, code: gitmoonErrorCode(t.status, t.body?.error?.code), detail: String(t.body?.error?.message ?? "").slice(0, 200) } };
  }

  // 3) Import (+ espelho). O token do GitHub vai só no corpo, para o cofre do GitMoon (repo privado e espelho).
  const r = await deps.gm(`/tenants/${encodeURIComponent(externalId)}/imports`, {
    method: "POST",
    body: JSON.stringify({
      url: `https://github.com/${fullName}.git`,
      name: repoName,
      token: a.githubToken,
      username: "x-access-token",
      visibility: "PRIVATE",
      mirror: a.mirror,
      issues: false,
      description: `Mirror of ${githubUrl}`,
    }),
  });
  if (r.status >= 300) {
    return {
      status: r.status === 429 ? 429 : 400,
      body: { ok: false, code: gitmoonErrorCode(r.status, r.body?.error?.code), detail: String(r.body?.error?.message ?? "").slice(0, 200) },
    };
  }
  const repo = (r.body.repository ?? {}) as Json;
  const gitmoonUrl = repo.id ? gitmoonRepoUrl(a.gitmoonStartUrl, String(repo.id)) : null;
  const base = {
    ok: true,
    repo: fullName,
    github_url: githubUrl,
    github_private: isPrivate,
    gitmoon_repo_id: repo.id ?? null,
    gitmoon_name: repo.name ?? repoName,
    pull_mirror: r.body.pullMirror === true,
  };
  if (r.body.existing === true) {
    const ib = r.body.import ? importBody({ ...(r.body.import as Json), repositoryId: repo.id }, a.gitmoonStartUrl) : {};
    return { status: 200, body: { ...base, existing: true, ...ib, gitmoon_url: gitmoonUrl } };
  }

  // 4) Espera um pouco o import terminar (o worker do GitMoon começa logo em seguida).
  let imp = r.body.import as Json | undefined;
  const deadline = deps.now() + Math.max(0, a.waitMs ?? 40_000);
  while (imp?.id && imp.status !== "done" && imp.status !== "failed" && deps.now() < deadline) {
    await deps.sleep(3000);
    const s = await deps.gm(`/tenants/${encodeURIComponent(externalId)}/imports/${encodeURIComponent(String(imp.id))}`);
    if (s.status === 200 && s.body.import) imp = s.body.import as Json;
  }
  const ib = importBody({ ...(imp ?? {}), repositoryId: imp?.repositoryId ?? repo.id }, a.gitmoonStartUrl);
  const failed = imp?.status === "failed";
  return {
    status: 200,
    body: { ...base, existing: false, ...ib, gitmoon_url: gitmoonUrl, ...(failed ? { ok: false, code: "gitmoon_import_failed" } : {}) },
  };
}

/** Estado de um import (para o chat responder "terminou?" depois). */
export async function gitmoonImportStatus(
  deps: Pick<MirrorDeps, "gm">,
  a: { userId: string; importId?: string; repo?: string; gitmoonStartUrl?: string | null },
): Promise<MirrorResult> {
  const externalId = `vd_${a.userId}`;
  let imp: Json | null = null;
  let status = 404;
  let code: unknown;
  if (a.importId) {
    const s = await deps.gm(`/tenants/${encodeURIComponent(externalId)}/imports/${encodeURIComponent(a.importId)}`);
    status = s.status;
    code = s.body?.error?.code;
    if (s.status === 200 && s.body.import) imp = s.body.import as Json;
  }
  // Sem id (ou id errado): o import mais recente desse repositório do GitHub.
  if (!imp && a.repo) {
    const src = encodeURIComponent(`https://github.com/${a.repo}`);
    const l = await deps.gm(`/tenants/${encodeURIComponent(externalId)}/imports?source=${src}`);
    status = l.status;
    code = l.body?.error?.code;
    const list = Array.isArray(l.body?.imports) ? (l.body.imports as Json[]) : [];
    if (l.status === 200) status = list.length ? 200 : 404;
    imp = list[0] ?? null;
  }
  if (!imp) {
    return { status: status === 404 ? 404 : 400, body: { ok: false, code: gitmoonErrorCode(status === 200 ? 404 : status, code) } };
  }
  const failed = imp.status === "failed";
  const pullMirror = imp.mirror === true;
  return {
    status: 200,
    body: { ok: !failed, ...(failed ? { code: "gitmoon_import_failed" } : {}), ...(a.repo ? { repo: a.repo } : {}), pull_mirror: pullMirror, ...importBody(imp, a.gitmoonStartUrl) },
  };
}

/** Resumo para o agente/usuário (sem token, sem id interno de tenant). */
export function summarizeGitmoonMirror(d: Record<string, unknown>): string {
  const url = d.gitmoon_url ? String(d.gitmoon_url) : "";
  const st = String(d.import_status ?? "");
  const done = String(d.import_status ?? "") === "done" || d.existing === true;
  // O espelho só existe depois que a cópia termina (o GitMoon cria o pull mirror no fim do import).
  const mirror = d.pull_mirror ? (done ? " Espelho ligado: o GitMoon puxa as mudanças do GitHub a cada hora." : " O espelho (atualização a cada hora) é ligado quando a cópia terminar.") : "";
  const name = String(d.gitmoon_name ?? d.repo ?? "");
  if (d.existing) return `O repositório ${name} já está no seu GitMoon (nada foi duplicado): ${url}.${mirror}`;
  if (st === "done") {
    const refs = typeof d.refs === "number" ? ` (${d.refs} branches/tags)` : "";
    if (!d.repo) return `Pronto: a cópia para o GitMoon terminou${refs}: ${url}.`;
    return `Pronto: ${String(d.repo ?? name)} do GitHub foi copiado para o seu GitMoon como ${name}${refs}: ${url}.${mirror} O repositório no GitHub continua igual.`;
  }
  if (st === "failed") return `O GitMoon não conseguiu importar ${String(d.repo ?? name)}: ${String(d.import_error ?? "erro desconhecido")}. Nada foi alterado no GitHub.`;
  const imp = d.import_id ? `, import ${String(d.import_id)}` : "";
  const how = d.repo ? `{"op":"gitmoon_import_status","repo":"${String(d.repo)}"}` : "gitmoon_import_status";
  return `Importação de ${String(d.repo ?? name)} para o GitMoon em andamento (estado: ${st || "na fila"}${imp}); repositórios grandes levam alguns minutos. Ainda NÃO terminou: não diga que está pronto. O repositório já aparece aqui (vazio até terminar): ${url}.${mirror} Para conferir depois: ${how}.`;
}
