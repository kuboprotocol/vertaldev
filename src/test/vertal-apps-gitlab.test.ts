// @vitest-environment node
// Vertal Apps · "Enviar para o GitLab" (servidor puro + navegador). docs/VERTAL-APPS-INSTALAR.md
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() } } }));

import {
  commitActions,
  gitlabConfigFrom,
  gitlabErrorCode,
  gitlabPushAllowed,
  GITLAB_CLIENT_ID,
  GITLAB_PENDING_SLUG,
  GITLAB_REDIRECT_URI,
  GITLAB_SLUG,
  isGitlabOpName,
  parseGitlabOp,
  pkceChallenge,
  projectPath,
  runGitlabOp,
  safeReturnPath,
  sanitizeFiles,
  type GitlabDeps,
} from "../../supabase/functions/_shared/vertalAppsGitlab.ts";
import { GITLAB_CLIENT_ID as FLUXOS_GITLAB_ID } from "./_gitlabClientIdFromFluxos";
import { GITLAB_ERRORS, gitlabErrorText, vertalAppsGitlabEnabled, vertalAppsGitlabReturn } from "@/lib/vertalApps/gitlab";
import { APPS_TEXTS } from "@/lib/vertalApps/i18n";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const OWNER = "5441b397-7be8-44fc-87e8-8057fdb79a0e";
const P = "11111111-2222-4333-8444-555555555555";
const NOW = 1_800_000_000_000;

/** GitLab falso + armazenamento em memória. */
function fake(opts: { token?: Record<string, unknown> | null; projectExists?: boolean; tree?: string[]; tokenStatus?: number; expireFirstCall?: boolean } = {}) {
  const store = new Map<string, string>();
  if (opts.token !== null) store.set(GITLAB_SLUG, JSON.stringify(opts.token ?? { access_token: "at1", refresh_token: "rt1", expires_at: NOW + 3_600_000, scope: "api read_user", username: "laercio" }));
  const calls: Array<{ method: string; url: string; body: unknown; auth: string | null }> = [];
  let first401 = !!opts.expireFirstCall;
  const res = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const f = vi.fn(async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? "GET";
    const auth = new Headers(init.headers).get("Authorization");
    const body = typeof init.body === "string" && init.body.startsWith("{") ? JSON.parse(init.body) : init.body ? Object.fromEntries(new URLSearchParams(String(init.body))) : null;
    calls.push({ method, url, body, auth });
    if (url.endsWith("/oauth/token")) {
      if (opts.tokenStatus) return res(opts.tokenStatus, { error: "invalid_grant" });
      return res(200, { access_token: "at2", refresh_token: "rt2", expires_in: 7200, scope: "api read_user" });
    }
    if (first401 && url.includes("/api/v4/")) {
      first401 = false;
      return res(401, { message: "401 Unauthorized" });
    }
    if (url.endsWith("/api/v4/user")) return res(200, { username: "laercio" });
    if (url.includes("/api/v4/projects/laercio%2F")) return opts.projectExists ? res(200, { id: 77, default_branch: "main", web_url: "https://gitlab.com/laercio/agenda-11111111" }) : res(404, { message: "404 Project Not Found" });
    if (url.endsWith("/api/v4/projects") && method === "POST") return res(201, { id: 77, default_branch: "main", web_url: "https://gitlab.com/laercio/agenda-11111111" });
    if (url.includes("/repository/tree")) return res(200, (opts.tree ?? []).map((path) => ({ type: "blob", path })));
    if (url.endsWith("/repository/commits")) return res(201, { id: "c0ffee" });
    return res(500, {});
  });
  const deps: GitlabDeps = {
    fetch: f as unknown as GitlabDeps["fetch"],
    load: async (s) => store.get(s) ?? null,
    save: async (s, v) => void store.set(s, v),
    remove: async (s) => void store.delete(s),
    projectFiles: async (id) => (id === P ? { title: "Agenda", files: [{ path: "index.html", content: "<h1>oi</h1>" }, { path: "src/app.js", content: "x" }, { path: "../etc/passwd", content: "no" }] } : null),
    clientSecret: "secret",
    now: () => NOW,
    random: (n) => new Uint8Array(n).fill(7),
  };
  return { deps, store, calls };
}

describe("GitLab · entrada e flags", () => {
  it("só reconhece ops gitlab_* e valida campos", () => {
    expect(isGitlabOpName("gitlab_push")).toBe(true);
    expect(isGitlabOpName("export_project")).toBe(false);
    expect(parseGitlabOp({ op: "gitlab_push", projectId: P.toUpperCase(), name: "Agenda de Cortes!" })).toEqual({ op: "gitlab_push", projectId: P, name: "agenda-de-cortes-11111111", confirmed: false });
    expect(parseGitlabOp({ op: "gitlab_push", projectId: "x" })).toBeNull();
    expect(parseGitlabOp({ op: "gitlab_auth_complete", code: "c", state: "outro.x" })).toBeNull();
    expect(projectPath("", P)).toBe("app-11111111");
  });
  it("returnPath só interno", () => {
    expect(safeReturnPath("/apps/x/?menu=1")).toBe("/apps/x/?menu=1");
    for (const bad of ["https://evil.io", "//evil.io", "/\\evil", "javascript:alert(1)", 3]) expect(safeReturnPath(bad)).toBe("/apps/");
  });
  it("padrão = só a conta do Laércio; VERTAL_GPU_CONFIG pode abrir ou desligar", () => {
    expect(gitlabPushAllowed(gitlabConfigFrom({}), OWNER)).toBe(true);
    expect(gitlabPushAllowed(gitlabConfigFrom({}), "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee")).toBe(false);
    expect(gitlabPushAllowed(gitlabConfigFrom({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_APPS_GITLAB_PUSH_USER_IDS: "*" }) }), "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee")).toBe(true);
    expect(gitlabPushAllowed(gitlabConfigFrom({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_APPS_GITLAB_PUSH_ENABLED: "false" }) }), OWNER)).toBe(false);
    expect(gitlabPushAllowed(gitlabConfigFrom({ VERTAL_GPU_CONFIG: "{lixo" }), OWNER)).toBe(true);
  });
  it("usa o MESMO cliente OAuth do GitLab que o Vertal Fluxos (PR #271) e o redirect já registrado", () => {
    expect(GITLAB_CLIENT_ID).toBe(FLUXOS_GITLAB_ID);
    expect(GITLAB_REDIRECT_URI).toBe("https://vertal.dev/fluxos/oauth/gitlab");
  });
});

describe("GitLab · OAuth", () => {
  it("auth_start: escopo api + read_user, PKCE S256, state vapps. guardado", async () => {
    const { deps, store } = fake({ token: null });
    const r = await runGitlabOp({ op: "gitlab_auth_start", returnPath: "/apps/x/" }, deps);
    const u = new URL(String(r.body.url));
    expect(u.origin + u.pathname).toBe("https://gitlab.com/oauth/authorize");
    expect(u.searchParams.get("scope")).toBe("api read_user");
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    const pending = JSON.parse(store.get(GITLAB_PENDING_SLUG)!);
    expect(u.searchParams.get("state")).toBe(pending.state);
    expect(pending.state.startsWith("vapps.")).toBe(true);
    expect(u.searchParams.get("code_challenge")).toBe(await pkceChallenge(pending.verifier));
  });
  it("auth_complete: troca o código (com verifier), guarda token + usuário, state de uso único", async () => {
    const { deps, store, calls } = fake({ token: null });
    await runGitlabOp({ op: "gitlab_auth_start", returnPath: "/apps/x/" }, deps);
    const state = JSON.parse(store.get(GITLAB_PENDING_SLUG)!).state;
    const r = await runGitlabOp({ op: "gitlab_auth_complete", code: "abc", state }, deps);
    expect(r.body).toMatchObject({ ok: true, username: "laercio", returnPath: "/apps/x/", scopeOk: true });
    const tokenCall = calls.find((c) => c.url.endsWith("/oauth/token"))!;
    expect(tokenCall.body).toMatchObject({ grant_type: "authorization_code", code: "abc", redirect_uri: GITLAB_REDIRECT_URI, client_id: GITLAB_CLIENT_ID });
    expect((tokenCall.body as Record<string, string>).code_verifier).toBeTruthy();
    expect(JSON.parse(store.get(GITLAB_SLUG)!)).toMatchObject({ access_token: "at2", refresh_token: "rt2", username: "laercio" });
    expect((await runGitlabOp({ op: "gitlab_auth_complete", code: "abc", state }, deps)).body.code).toBe("gitlab_state");
  });
  it("state errado ou vencido é recusado", async () => {
    const { deps, store } = fake({ token: null });
    store.set(GITLAB_PENDING_SLUG, JSON.stringify({ state: "vapps.a", verifier: "v", exp: NOW - 1 }));
    expect((await runGitlabOp({ op: "gitlab_auth_complete", code: "c", state: "vapps.a" }, deps)).body.code).toBe("gitlab_state");
    store.set(GITLAB_PENDING_SLUG, JSON.stringify({ state: "vapps.a", verifier: "v", exp: NOW + 1000 }));
    expect((await runGitlabOp({ op: "gitlab_auth_complete", code: "c", state: "vapps.b" }, deps)).body.code).toBe("gitlab_state");
  });
  it("sem o segredo do cliente no servidor: erro claro", async () => {
    const { deps } = fake({ token: null });
    expect((await runGitlabOp({ op: "gitlab_auth_start", returnPath: "/" }, { ...deps, clientSecret: undefined })).body.code).toBe("gitlab_not_configured");
  });
});

describe("GitLab · envio do código", () => {
  it("só depois do clique (confirmed)", async () => {
    const { deps } = fake();
    expect((await runGitlabOp({ op: "gitlab_push", projectId: P, name: "agenda-11111111", confirmed: false }, deps)).body.code).toBe("confirmation_required");
  });
  it("projeto novo: cria PRIVADO no namespace da pessoa e faz 1 commit com create", async () => {
    const { deps, calls } = fake();
    const r = await runGitlabOp({ op: "gitlab_push", projectId: P, name: "agenda-11111111", confirmed: true }, deps);
    expect(r.body).toMatchObject({ ok: true, created: true, sha: "c0ffee", url: "https://gitlab.com/laercio/agenda-11111111", files: 2 });
    const create = calls.find((c) => c.method === "POST" && c.url.endsWith("/api/v4/projects"))!;
    expect(create.body).toMatchObject({ visibility: "private", path: "agenda-11111111" });
    const commit = calls.find((c) => c.url.endsWith("/repository/commits"))!;
    expect((commit.body as { actions: Array<{ action: string; file_path: string }> }).actions).toEqual([
      expect.objectContaining({ action: "create", file_path: "index.html" }),
      expect.objectContaining({ action: "create", file_path: "src/app.js" }),
    ]);
    expect(calls.every((c) => !c.url.endsWith("/oauth/token"))).toBe(true); // token ainda válido
  });
  it("projeto existente: update no que já existe, create no novo, nunca delete", async () => {
    const { deps, calls } = fake({ projectExists: true, tree: ["index.html", "README.md"] });
    await runGitlabOp({ op: "gitlab_push", projectId: P, name: "agenda-11111111", confirmed: true }, deps);
    const actions = (calls.find((c) => c.url.endsWith("/repository/commits"))!.body as { actions: Array<{ action: string; file_path: string }> }).actions;
    expect(actions.map((a) => `${a.action}:${a.file_path}`)).toEqual(["update:index.html", "create:src/app.js"]);
  });
  it("token vencendo: renova antes (refresh troca o refresh token) e guarda o novo", async () => {
    const { deps, store, calls } = fake({ token: { access_token: "old", refresh_token: "rt1", expires_at: NOW + 10_000, scope: "api", username: "laercio" } });
    const r = await runGitlabOp({ op: "gitlab_push", projectId: P, name: "agenda-11111111", confirmed: true }, deps);
    expect(r.body.ok).toBe(true);
    expect(calls[0].body).toMatchObject({ grant_type: "refresh_token", refresh_token: "rt1" });
    expect(JSON.parse(store.get(GITLAB_SLUG)!)).toMatchObject({ access_token: "at2", refresh_token: "rt2" });
    expect(calls.filter((c) => c.url.includes("/api/v4/")).every((c) => c.auth === "Bearer at2")).toBe(true);
  });
  it("401 no meio: renova uma vez e repete", async () => {
    const { deps, calls } = fake({ expireFirstCall: true });
    const r = await runGitlabOp({ op: "gitlab_push", projectId: P, name: "agenda-11111111", confirmed: true }, deps);
    expect(r.body.ok).toBe(true);
    expect(calls.filter((c) => c.url.endsWith("/oauth/token"))).toHaveLength(1);
  });
  it("token sem escopo api: pede novo consentimento (não quebra a conexão)", async () => {
    const { deps, store } = fake({ token: { access_token: "a", refresh_token: "r", expires_at: NOW + 3_600_000, scope: "read_user", username: "laercio" } });
    expect((await runGitlabOp({ op: "gitlab_push", projectId: P, name: "x-11111111", confirmed: true }, deps)).body.code).toBe("reconsent_required");
    expect(store.has(GITLAB_SLUG)).toBe(true);
  });
  it("sem conexão / projeto de outra pessoa / refresh recusado", async () => {
    expect((await runGitlabOp({ op: "gitlab_push", projectId: P, name: "x", confirmed: true }, fake({ token: null }).deps)).body.code).toBe("gitlab_not_connected");
    expect((await runGitlabOp({ op: "gitlab_push", projectId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee", name: "x", confirmed: true }, fake().deps)).body.code).toBe("project_not_found");
    const exp = fake({ token: { access_token: "a", refresh_token: "r", expires_at: NOW - 1, scope: "api", username: "l" }, tokenStatus: 400 });
    expect((await runGitlabOp({ op: "gitlab_push", projectId: P, name: "x", confirmed: true }, exp.deps)).body.code).toBe("gitlab_not_connected");
  });
  it("caminhos perigosos ficam de fora; códigos de erro estáveis", () => {
    expect(sanitizeFiles([{ path: "../a", content: "x" }, { path: ".git/config", content: "x" }, { path: "/abs", content: "x" }, { path: "ok.txt", content: "x" }]).map((f) => f.path)).toEqual(["ok.txt"]);
    expect(commitActions([{ path: "a", content: "1" }], new Set(["a", "b"]))).toEqual([{ action: "update", file_path: "a", content: "1" }]);
    expect([401, 403, 404, 400, 429, 500].map(gitlabErrorCode)).toEqual(["gitlab_auth", "gitlab_forbidden", "gitlab_not_found", "gitlab_conflict", "gitlab_rate_limited", "gitlab_error"]);
  });
});

describe("GitLab · navegador", () => {
  it("retorno do OAuth: só state vapps. é do Vertal Apps (o do Fluxos segue igual)", () => {
    expect(vertalAppsGitlabReturn("?code=c&state=vapps.x")).toEqual({ code: "c", state: "vapps.x" });
    expect(vertalAppsGitlabReturn("?code=c&state=fluxos-xyz")).toBeNull();
    expect(vertalAppsGitlabReturn("?state=vapps.x")).toBeNull();
    const page = readFileSync(`${ROOT}src/pages/FluxosOAuthCallbackPage.tsx`, "utf8");
    expect(page).toContain("vertalAppsGitlabReturn(window.location.search)");
    expect(page).toContain("callFluxosApps({ op: 'complete', app, params })"); // fluxo do Fluxos intacto
  });
  it("erros em pt, en e es com as mesmas chaves", () => {
    const keys = Object.keys(GITLAB_ERRORS.pt).sort();
    expect(Object.keys(GITLAB_ERRORS.en).sort()).toEqual(keys);
    expect(Object.keys(GITLAB_ERRORS.es).sort()).toEqual(keys);
    expect(gitlabErrorText("es", "nao-existe")).toBe(GITLAB_ERRORS.es.default);
    for (const l of ["pt", "en", "es"] as const) expect(APPS_TEXTS[l].sendGitlab).toBeTruthy();
  });
  it("flag do navegador desligada = cartão como antes", () => {
    expect(vertalAppsGitlabEnabled({})).toBe(false);
    expect(vertalAppsGitlabEnabled({ VITE_VERTAL_APPS_GITLAB_PUSH: "true" })).toBe(true);
    const card = readFileSync(`${ROOT}src/vertal-apps/CodeStorage.tsx`, "utf8");
    expect(card).toContain('<a href="/connectors/gitlab"'); // atalho antigo continua com a flag desligada
    expect(card).toContain("pushToGitlab(projectId, appName)");
  });
});
