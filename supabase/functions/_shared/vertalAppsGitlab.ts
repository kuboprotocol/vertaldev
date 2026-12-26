// Vertal Apps · "Enviar para o GitLab" (docs/VERTAL-APPS-INSTALAR.md). Atrás de flag, só a conta do Laércio por padrão.
//
// Usa o MESMO cliente OAuth do GitLab que o Vertal Fluxos já tem (gitlab.com, PR #271: client id no código, segredo
// FLUXOS_OAUTH_GITLAB_SECRET, redirect https://vertal.dev/fluxos/oauth/gitlab, escopos registrados api + read_user).
// O token do Fluxos fica dentro do motor do Fluxos e não sai de lá; por isso o envio do Vertal Apps tem uma conexão
// própria (mesmo app OAuth, consentimento separado), guardada cifrada (CONNECTOR_ENC_KEY) em api_credentials com
// connector_slug "vertal-apps-gitlab". A conexão do Fluxos não é tocada.
//
// Escopo: "api" (a API REST de commits e de criar projeto exige api; write_repository só vale para git por HTTP) +
// "read_user". Se um token salvo não tiver "api" (ex.: conectado antes com menos escopo), o envio pede um novo
// consentimento (code "reconsent_required") em vez de falhar no meio.
//
// Operações (POST na edge function github-repos, com a sessão do Vertal; NÃO precisa do GitHub conectado):
//   gitlab_status                         → { connected, username }
//   gitlab_auth_start  { returnPath }     → { url }  (abre o consentimento do GitLab; PKCE S256 + state)
//   gitlab_auth_complete { code, state }  → { ok, username, returnPath }
//   gitlab_push        { projectId, name, confirmed: true } → { ok, url, sha, created }
//   gitlab_disconnect                     → { ok }
//
// Puro, com dependências injetadas (fetch, armazenamento cifrado, arquivos do projeto, relógio): testado em
// src/test/vertal-apps-gitlab.test.ts.

export const GITLAB_BASE = "https://gitlab.com";
/** Client id público do app OAuth "Vertal" no gitlab.com (o mesmo de supabase/functions/_shared/fluxosApps.ts). */
export const GITLAB_CLIENT_ID = "6f676bf3b29c5b4d9d645ba7411c9d8d52711b08d0e42d6dd4a837bd083adca6";
export const GITLAB_REDIRECT_URI = "https://vertal.dev/fluxos/oauth/gitlab";
export const GITLAB_SCOPES = ["api", "read_user"] as const;
export const GITLAB_SLUG = "vertal-apps-gitlab";
export const GITLAB_PENDING_SLUG = "vertal-apps-gitlab-pending";
/** state do OAuth do Vertal Apps sempre começa assim (a página /fluxos/oauth/gitlab separa do fluxo do Fluxos). */
export const GITLAB_STATE_PREFIX = "vapps.";
export const GITLAB_PENDING_TTL_MS = 20 * 60 * 1000;
export const VERTAL_APPS_GITLAB_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"];

export const GITLAB_LIMITS = { maxFiles: 300, maxTotalChars: 8_000_000, maxFileChars: 2_000_000 } as const;

export type GitlabOp =
  | { op: "gitlab_status" }
  | { op: "gitlab_auth_start"; returnPath: string }
  | { op: "gitlab_auth_complete"; code: string; state: string }
  | { op: "gitlab_push"; projectId: string; name: string; confirmed: boolean }
  | { op: "gitlab_disconnect" };

export interface GitlabToken {
  access_token: string;
  refresh_token: string | null;
  /** ms desde 1970. */
  expires_at: number;
  scope: string;
  username: string | null;
}

export interface GitlabFile {
  path: string;
  content: string;
}

export interface GitlabDeps {
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  /** Lê/grava/apaga um segredo cifrado do usuário (api_credentials). */
  load: (slug: string) => Promise<string | null>;
  save: (slug: string, plain: string) => Promise<void>;
  remove: (slug: string) => Promise<void>;
  /** Arquivos do projeto do PRÓPRIO usuário (null = não é dele / não existe). */
  projectFiles: (projectId: string) => Promise<{ title: string; files: GitlabFile[] } | null>;
  clientSecret: string | undefined;
  now?: () => number;
  random?: (n: number) => Uint8Array;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_PATH = /^(?!\/)(?!.*\.\.)(?!\.git\/)[A-Za-z0-9._\-/ ()@+]{1,300}$/;

export const isGitlabOpName = (v: unknown): boolean => typeof v === "string" && /^gitlab_[a-z_]{3,20}$/.test(v);

/** Valida o corpo. null = não é uma operação do GitLab (ou é inválida). */
export function parseGitlabOp(raw: unknown): GitlabOp | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  switch (a.op) {
    case "gitlab_status":
      return { op: "gitlab_status" };
    case "gitlab_disconnect":
      return { op: "gitlab_disconnect" };
    case "gitlab_auth_start":
      return { op: "gitlab_auth_start", returnPath: safeReturnPath(a.returnPath) };
    case "gitlab_auth_complete": {
      const code = typeof a.code === "string" ? a.code.trim() : "";
      const state = typeof a.state === "string" ? a.state.trim() : "";
      if (!code || code.length > 512 || !state.startsWith(GITLAB_STATE_PREFIX) || state.length > 200) return null;
      return { op: "gitlab_auth_complete", code, state };
    }
    case "gitlab_push": {
      const projectId = typeof a.projectId === "string" ? a.projectId.toLowerCase() : "";
      if (!UUID_RE.test(projectId)) return null;
      const name = projectPath(typeof a.name === "string" ? a.name : "", projectId);
      return { op: "gitlab_push", projectId, name, confirmed: a.confirmed === true };
    }
    default:
      return null;
  }
}

/** Só caminhos internos do vertal.dev (nada de //host, esquema ou barra invertida). */
export function safeReturnPath(v: unknown): string {
  const s = typeof v === "string" ? v.trim() : "";
  // eslint-disable-next-line no-control-regex
  if (!s.startsWith("/") || s.startsWith("//") || s.includes("\\") || s.length > 300 || /[\u0000-\u001f]/.test(s)) return "/apps/";
  return s;
}

/** Caminho do projeto no GitLab: mesmo padrão do GitMoon/GitHub ("<nome-do-app>-<8 primeiros do id>"). */
export function projectPath(name: string, projectId: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${slug || "app"}-${projectId.toLowerCase().slice(0, 8)}`;
}

/** Flags do Vertal Apps · GitLab: variável de ambiente ou chave dentro de VERTAL_GPU_CONFIG (sem segredo novo no Supabase). */
export function gitlabConfigFrom(env: Record<string, string | undefined>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  try {
    const cfg = JSON.parse(env.VERTAL_GPU_CONFIG ?? "{}") as Record<string, unknown>;
    if (cfg && typeof cfg === "object") for (const [k, v] of Object.entries(cfg)) if (k.startsWith("VERTAL_APPS_GITLAB_")) out[k] = v;
  } catch {
    /* config inválida: usa o padrão */
  }
  for (const k of ["VERTAL_APPS_GITLAB_PUSH_ENABLED", "VERTAL_APPS_GITLAB_PUSH_USER_IDS"]) if ((env[k] ?? "").trim()) out[k] = env[k];
  return out;
}

/** Quem pode usar: flag VERTAL_APPS_GITLAB_PUSH_ENABLED (padrão ligado) + lista (vazia = só o Laércio; "*" = todos). */
export function gitlabPushAllowed(cfg: Record<string, unknown>, userId: string): boolean {
  const flag = String(cfg.VERTAL_APPS_GITLAB_PUSH_ENABLED ?? "true").trim();
  if (!/^(1|true|yes|on|sim)$/i.test(flag)) return false;
  const raw = String(cfg.VERTAL_APPS_GITLAB_PUSH_USER_IDS ?? "").trim();
  const ids = (raw || VERTAL_APPS_GITLAB_OWNER_IDS.join(",")).split(/[\s,;]+/).map((s) => s.toLowerCase()).filter(Boolean);
  return ids.includes("*") || ids.includes(userId.toLowerCase());
}

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function pkceChallenge(verifier: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return b64url(new Uint8Array(d));
}

export function hasApiScope(scope: string | null | undefined): boolean {
  return String(scope ?? "").split(/[\s,]+/).includes("api");
}

/** Só caminhos relativos seguros, última cópia de cada caminho, dentro dos limites. */
export function sanitizeFiles(files: GitlabFile[]): GitlabFile[] {
  const seen = new Map<string, string>();
  for (const f of files) {
    const path = String(f.path ?? "").trim().replace(/^\.\//, "");
    if (!SAFE_PATH.test(path) || path.endsWith("/")) continue;
    if (typeof f.content !== "string" || f.content.length > GITLAB_LIMITS.maxFileChars) continue;
    seen.set(path, f.content);
  }
  const out: GitlabFile[] = [];
  let total = 0;
  for (const path of [...seen.keys()].sort()) {
    const content = seen.get(path)!;
    if (out.length >= GITLAB_LIMITS.maxFiles || total + content.length > GITLAB_LIMITS.maxTotalChars) break;
    total += content.length;
    out.push({ path, content });
  }
  return out;
}

/** Ações do endpoint de commits: create para arquivo novo, update para existente. Nunca apaga arquivo da pessoa. */
export function commitActions(files: GitlabFile[], existing: Set<string>) {
  return files.map((f) => ({ action: existing.has(f.path) ? ("update" as const) : ("create" as const), file_path: f.path, content: f.content }));
}

type Out = { status: number; body: Record<string, unknown> };
const fail = (status: number, code: string, detail?: string): Out => ({ status, body: { ok: false, code, ...(detail ? { detail: detail.slice(0, 200) } : {}) } });

/** Código de erro estável para a tela (pt/en/es ficam no navegador). */
export function gitlabErrorCode(status: number): string {
  if (status === 401) return "gitlab_auth";
  if (status === 403) return "gitlab_forbidden";
  if (status === 404) return "gitlab_not_found";
  if (status === 409 || status === 400) return "gitlab_conflict";
  if (status === 429) return "gitlab_rate_limited";
  return "gitlab_error";
}

function parseToken(raw: string | null): GitlabToken | null {
  if (!raw) return null;
  try {
    const t = JSON.parse(raw) as GitlabToken;
    return typeof t.access_token === "string" && t.access_token ? t : null;
  } catch {
    return null;
  }
}

async function tokenRequest(deps: GitlabDeps, params: Record<string, string>): Promise<{ ok: true; token: Omit<GitlabToken, "username"> } | { ok: false; status: number }> {
  const res = await deps.fetch(`${GITLAB_BASE}/oauth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams({ client_id: GITLAB_CLIENT_ID, client_secret: deps.clientSecret ?? "", ...params }).toString(),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok || typeof data.access_token !== "string") return { ok: false, status: res.status || 400 };
  const now = (deps.now ?? Date.now)();
  const expiresIn = typeof data.expires_in === "number" ? data.expires_in : 7200;
  return {
    ok: true,
    token: {
      access_token: data.access_token,
      refresh_token: typeof data.refresh_token === "string" ? data.refresh_token : null,
      expires_at: now + expiresIn * 1000,
      scope: typeof data.scope === "string" ? data.scope : "",
    },
  };
}

/** Token válido (renova 2 min antes de vencer). O GitLab troca o refresh token a cada renovação: guardamos o novo. */
export async function freshToken(deps: GitlabDeps, force = false): Promise<GitlabToken | null> {
  const t = parseToken(await deps.load(GITLAB_SLUG));
  if (!t) return null;
  const now = (deps.now ?? Date.now)();
  if (!force && t.expires_at - now > 120_000) return t;
  if (!t.refresh_token) return null;
  const r = await tokenRequest(deps, { grant_type: "refresh_token", refresh_token: t.refresh_token, redirect_uri: GITLAB_REDIRECT_URI });
  if (!r.ok) return null;
  const next: GitlabToken = { ...r.token, scope: r.token.scope || t.scope, username: t.username };
  await deps.save(GITLAB_SLUG, JSON.stringify(next));
  return next;
}

// deno-lint-ignore no-explicit-any
type Json = any;

/** Chamada à API do GitLab com o token; 401 = renova uma vez e tenta de novo. */
async function api(deps: GitlabDeps, holder: { t: GitlabToken }, method: string, path: string, body?: unknown): Promise<{ res: Response; data: Json }> {
  const call = () =>
    deps.fetch(`${GITLAB_BASE}/api/v4${path}`, {
      method,
      headers: { Authorization: `Bearer ${holder.t.access_token}`, Accept: "application/json", ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  let res = await call();
  if (res.status === 401) {
    const again = await freshToken(deps, true);
    if (again) {
      holder.t = again;
      res = await call();
    }
  }
  const data = (await res.json().catch(() => null)) as Json;
  return { res, data };
}

export async function runGitlabOp(op: GitlabOp, deps: GitlabDeps): Promise<Out> {
  const now = (deps.now ?? Date.now)();
  if (op.op === "gitlab_status") {
    const t = parseToken(await deps.load(GITLAB_SLUG));
    return { status: 200, body: { ok: true, connected: !!t, username: t?.username ?? null, scopeOk: t ? hasApiScope(t.scope) : null } };
  }
  if (op.op === "gitlab_disconnect") {
    await deps.remove(GITLAB_SLUG);
    await deps.remove(GITLAB_PENDING_SLUG);
    return { status: 200, body: { ok: true } };
  }
  if (!deps.clientSecret) return fail(503, "gitlab_not_configured");

  if (op.op === "gitlab_auth_start") {
    const rnd = deps.random ?? ((n: number) => crypto.getRandomValues(new Uint8Array(n)));
    const verifier = b64url(rnd(48));
    const state = GITLAB_STATE_PREFIX + b64url(rnd(24));
    await deps.save(GITLAB_PENDING_SLUG, JSON.stringify({ state, verifier, exp: now + GITLAB_PENDING_TTL_MS, returnPath: op.returnPath }));
    const q = new URLSearchParams({
      client_id: GITLAB_CLIENT_ID,
      redirect_uri: GITLAB_REDIRECT_URI,
      response_type: "code",
      scope: GITLAB_SCOPES.join(" "),
      state,
      code_challenge: await pkceChallenge(verifier),
      code_challenge_method: "S256",
    });
    return { status: 200, body: { ok: true, url: `${GITLAB_BASE}/oauth/authorize?${q}` } };
  }

  if (op.op === "gitlab_auth_complete") {
    let pending: { state?: string; verifier?: string; exp?: number; returnPath?: string } | null = null;
    try {
      pending = JSON.parse((await deps.load(GITLAB_PENDING_SLUG)) ?? "null");
    } catch {
      pending = null;
    }
    // state errado, vencido ou já usado: recusa (evita retorno antigo/forjado).
    if (!pending || pending.state !== op.state || typeof pending.exp !== "number" || pending.exp < now || !pending.verifier) return fail(400, "gitlab_state");
    await deps.remove(GITLAB_PENDING_SLUG);
    const r = await tokenRequest(deps, { grant_type: "authorization_code", code: op.code, redirect_uri: GITLAB_REDIRECT_URI, code_verifier: pending.verifier });
    if (!r.ok) return fail(400, "gitlab_auth");
    const holder = { t: { ...r.token, username: null } as GitlabToken };
    const me = await api(deps, holder, "GET", "/user");
    const username = me.res.ok && typeof me.data?.username === "string" ? me.data.username : null;
    await deps.save(GITLAB_SLUG, JSON.stringify({ ...holder.t, username }));
    return { status: 200, body: { ok: true, username, returnPath: safeReturnPath(pending.returnPath), scopeOk: hasApiScope(holder.t.scope) } };
  }

  // gitlab_push: só depois do clique da pessoa.
  if (!op.confirmed) return fail(400, "confirmation_required");
  const t = await freshToken(deps);
  if (!t) return fail(401, "gitlab_not_connected");
  // Token antigo sem "api": pede novo consentimento (o resto da conexão continua como está).
  if (t.scope && !hasApiScope(t.scope)) return fail(403, "reconsent_required");
  const project = await deps.projectFiles(op.projectId);
  if (!project) return fail(404, "project_not_found");
  const files = sanitizeFiles(project.files);
  if (!files.length) return fail(400, "project_empty");
  const holder = { t };

  let username = t.username;
  if (!username) {
    const me = await api(deps, holder, "GET", "/user");
    if (!me.res.ok) return fail(me.res.status === 401 ? 401 : 400, gitlabErrorCode(me.res.status));
    username = String(me.data?.username ?? "");
  }
  const full = `${username}/${op.name}`;
  let created = false;
  let proj = await api(deps, holder, "GET", `/projects/${encodeURIComponent(full)}`);
  if (proj.res.status === 404) {
    proj = await api(deps, holder, "POST", "/projects", {
      name: op.name,
      path: op.name,
      visibility: "private",
      description: `${project.title || "App"} · feito no Vertal Dev`,
      initialize_with_readme: false,
    });
    created = proj.res.ok;
  }
  if (!proj.res.ok || typeof proj.data?.id !== "number") return fail(proj.res.status === 401 ? 401 : 400, gitlabErrorCode(proj.res.status), String(proj.data?.message ?? ""));
  const pid = proj.data.id as number;
  const branch = typeof proj.data.default_branch === "string" && proj.data.default_branch ? proj.data.default_branch : "main";

  // Arquivos que já existem no branch (para create × update). Projeto novo/vazio = nenhum.
  const existing = new Set<string>();
  if (!created) {
    for (let page = 1; page <= 20; page++) {
      const tree = await api(deps, holder, "GET", `/projects/${pid}/repository/tree?recursive=true&per_page=100&page=${page}&ref=${encodeURIComponent(branch)}`);
      if (tree.res.status === 404) break; // repositório vazio
      if (!tree.res.ok || !Array.isArray(tree.data)) return fail(400, gitlabErrorCode(tree.res.status));
      for (const e of tree.data) if (e?.type === "blob" && typeof e.path === "string") existing.add(e.path);
      if (tree.data.length < 100) break;
    }
  }
  const commit = await api(deps, holder, "POST", `/projects/${pid}/repository/commits`, {
    branch,
    commit_message: `Vertal Dev: ${project.title || "App"}`,
    actions: commitActions(files, existing),
  });
  if (!commit.res.ok) return fail(commit.res.status === 401 ? 401 : 400, gitlabErrorCode(commit.res.status), String(commit.data?.message ?? ""));
  return {
    status: 200,
    body: { ok: true, url: typeof proj.data.web_url === "string" ? proj.data.web_url : `${GITLAB_BASE}/${full}`, sha: commit.data?.id ?? null, created, files: files.length },
  };
}
