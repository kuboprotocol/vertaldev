// Run with: deno test --allow-env supabase/functions/cloudflare-publish/index_test.ts
// (esm.sh imports need network; offline, map them to npm: with --import-map.)
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

(Deno as unknown as { serve: unknown }).serve = () => ({});
const { handleRequest, __setDeps, workerName, workerSource } = await import("./index.ts");

const USER = "11111111-1111-1111-1111-111111111111";
const PID = "abcdef12-3456-7890-abcd-ef1234567890";

function setup(opts: { env?: Record<string, string>; project?: any; uploadStatus?: number; vault?: any; vaultFile?: any; user?: string; quota?: number } = {}) {
  const updates: any[] = [];
  const calls: { method: string; url: string }[] = [];
  const project = opts.project === undefined
    ? { id: PID, user_id: USER, title: "Minha Loja Ótima", generated_code: "<h1>Olá</h1>" }
    : opts.project;
  const admin = {
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: project }), limit: () => ({ maybeSingle: async () => ({ data: opts.vaultFile ?? null }) }) }) }),
      update: (patch: any) => ({ eq: async () => (updates.push(patch), { error: null }) }),
    }),
    rpc: async (name: string) =>
      name === "get_cloudflare_publish_config" ? { data: opts.vault ?? [], error: null }
        : name === "vgk_quota_take" && opts.quota !== undefined ? { data: opts.quota, error: null }
        : { data: null, error: { code: "x" } },
  };
  const env = opts.env ?? { CLOUDFLARE_API_TOKEN: "t", CLOUDFLARE_ACCOUNT_ID: "acc" };
  __setDeps({
    getUser: async (h: string | null) => (h === "Bearer ok" ? { id: opts.user ?? USER } : null),
    admin: () => admin,
    env: (k: string) => env[k],
    fetch: async (url: string, init?: RequestInit) => {
      calls.push({ method: init?.method ?? "GET", url });
      if (url.endsWith("/workers/subdomain")) return new Response(JSON.stringify({ result: { subdomain: "kubo" } }));
      if (init?.method === "PUT") return new Response("{}", { status: opts.uploadStatus ?? 200 });
      return new Response("{}");
    },
  } as any);
  const call = async (body: unknown, auth = "Bearer ok") => {
    const res = await handleRequest(new Request("https://fn/cloudflare-publish", {
      method: "POST",
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }));
    return { status: res.status, body: await res.json() };
  };
  return { call, updates, calls };
}

Deno.test("worker names are DNS-safe and stable", () => {
  assertEquals(workerName(PID, "Minha Loja Ótima!"), "vertal-minha-loja-otima-abcdef12");
  assertEquals(workerName(PID, ""), "vertal-app-abcdef12");
  assert(workerName(PID, "x".repeat(200)).length <= 63);
});

Deno.test("worker source embeds the HTML safely", () => {
  const src = workerSource('</script><script>alert("x")</script>`${1}`');
  assert(src.includes(JSON.stringify('</script><script>alert("x")</script>`${1}`')));
});

Deno.test("rejects unauthenticated requests", async () => {
  assertEquals((await setup().call({ project_id: PID }, "Bearer no")).status, 401);
});

Deno.test("503 when Cloudflare is not configured", async () => {
  assertEquals((await setup({ env: {} }).call({ project_id: PID })).status, 503);
});

Deno.test("falls back to Supabase Vault when env is unset", async () => {
  const t = setup({ env: {}, vault: [{ api_token: "vt", account_id: "vacc" }] });
  const r = await t.call({ project_id: PID });
  assertEquals(r.status, 200);
  assert(t.calls.every((c) => c.url.includes("/accounts/vacc/")));
});

Deno.test("404 for someone else's project", async () => {
  const t = setup({ project: { id: PID, user_id: "other", title: "x", generated_code: "<p>" } });
  assertEquals((await t.call({ project_id: PID })).status, 404);
});

Deno.test("publishes and saves the workers.dev URL", async () => {
  const t = setup();
  const r = await t.call({ project_id: PID });
  assertEquals(r.status, 200);
  assertEquals(r.body.url, "https://vertal-minha-loja-otima-abcdef12.kubo.workers.dev");
  assertEquals(t.updates[0].published_url, r.body.url);
  assert(t.calls.some((c) => c.method === "PUT" && c.url.endsWith("/workers/scripts/vertal-minha-loja-otima-abcdef12")));
});

Deno.test("upload failure does not mark the project published", async () => {
  const t = setup({ uploadStatus: 403 });
  assertEquals((await t.call({ project_id: PID })).status, 502);
  assertEquals(t.updates.length, 0);
});

// PUBLISH_WEB_VAULT
const OWNER = "5441b397-7be8-44fc-87e8-8057fdb79a0e";
const vaultProject = (uid: string) => ({ id: PID, user_id: uid, title: "Jogo", generated_code: null });

Deno.test("vault project: owner publishes body.html when the project has vault files", async () => {
  const t = setup({ user: OWNER, project: vaultProject(OWNER), vaultFile: { path: "index.html" } });
  const r = await t.call({ project_id: PID, html: "<h1>jogo</h1>" });
  assertEquals(r.status, 200);
  assertEquals(r.body.url, "https://vertal-jogo-abcdef12.kubo.workers.dev");
});

Deno.test("vault project: flag off or other user keeps no_code", async () => {
  const off = setup({ user: OWNER, project: vaultProject(OWNER), vaultFile: { path: "a" }, env: { CLOUDFLARE_API_TOKEN: "t", CLOUDFLARE_ACCOUNT_ID: "acc", VERTAL_PUBLISH_WEB_VAULT_ENABLED: "false" } });
  assertEquals((await off.call({ project_id: PID, html: "<p>" })).status, 400);
  const other = setup({ project: vaultProject(USER), vaultFile: { path: "a" } });
  assertEquals((await other.call({ project_id: PID, html: "<p>" })).status, 400);
});

Deno.test("vault project: no vault files → no_code; generated_code wins over body.html", async () => {
  const none = setup({ user: OWNER, project: vaultProject(OWNER) });
  assertEquals((await none.call({ project_id: PID, html: "<p>" })).status, 400);
  const t = setup({ user: OWNER, project: { id: PID, user_id: OWNER, title: "x", generated_code: "<b>orig</b>" }, vaultFile: { path: "a" } });
  assertEquals((await t.call({ project_id: PID, html: "<p>novo</p>" })).status, 200);
});

Deno.test("publishWebVaultAllowed reads env and VERTAL_GPU_CONFIG", async () => {
  const { publishWebVaultAllowed } = await import("./index.ts");
  assert(publishWebVaultAllowed(() => undefined, OWNER));
  assert(!publishWebVaultAllowed(() => undefined, USER));
  assert(publishWebVaultAllowed((k) => (k === "VERTAL_GPU_CONFIG" ? JSON.stringify({ VERTAL_PUBLISH_WEB_VAULT_ENABLED: "all" }) : undefined), USER));
  assert(!publishWebVaultAllowed((k) => (k === "VERTAL_PUBLISH_WEB_VAULT_ENABLED" ? "false" : undefined), OWNER));
});

Deno.test("rollout: any user publishes a vault game within the daily quota; over it → 429; kill switch → 503", async () => {
  const allEnv = { CLOUDFLARE_API_TOKEN: "t", CLOUDFLARE_ACCOUNT_ID: "acc", VERTAL_PUBLISH_WEB_VAULT_ENABLED: "all" };
  const ok = setup({ project: vaultProject(USER), vaultFile: { path: "a" }, env: allEnv, quota: 1 });
  assertEquals((await ok.call({ project_id: PID, html: "<p>jogo</p>" })).status, 200);
  const over = setup({ project: vaultProject(USER), vaultFile: { path: "a" }, env: allEnv, quota: 0 });
  const r = await over.call({ project_id: PID, html: "<p>jogo</p>" });
  assertEquals(r.status, 429);
  assertEquals(r.body.error, "daily_quota");
  const nofn = setup({ project: vaultProject(USER), vaultFile: { path: "a" }, env: allEnv });
  assertEquals((await nofn.call({ project_id: PID, html: "<p>jogo</p>" })).status, 429); // fail-closed without the SQL function
  const killed = setup({ project: vaultProject(USER), vaultFile: { path: "a" }, env: { ...allEnv, VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VGK_KILL: "web" }) }, quota: 1 });
  assertEquals((await killed.call({ project_id: PID, html: "<p>jogo</p>" })).status, 503);
});
