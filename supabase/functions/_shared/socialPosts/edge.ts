// Posts automáticos · ligação no Supabase (Deno). Usa:
//   - fluxos_connections + motor do Vertal Fluxos (handleFluxosApps, sem a cobrança dele) para publicar
//     com a conta que o PRÓPRIO usuário conectou — nenhum OAuth novo;
//   - runGateway (texto novo a cada post);
//   - deductCredits/refundCharge (créditos, idempotente por chave);
//   - creative_messages (aviso na conversa quando a série para).
// Flag: SOCIAL_POSTS_ENABLED=true + SOCIAL_POSTS_USER_IDS. Fora dela: 404 e o tick não faz nada.
//
// Modo "via navegador": publica pelo Vertal Navigator (Worker /api/navigator/internal/social, x-navigator-token =
// NAVIGATOR_INTERNAL_TOKEN, mesmo segredo do kubo-secrets) com a sessão que o próprio usuário abriu na rede.
// Só para quem tem a flag do Navigator/KYC (VERTAL_KYC_HANDOFF_*). No Worker: NAVIGATOR_SOCIAL=on.
import { runGateway } from "../aiGateway.ts";
import { kycAllowed, loadKycConfig } from "../kycHandoff.ts";
import { deductCredits, enforceRateLimit, refundCharge, sanitizeError, supaAdmin } from "../creative.ts";
import { handleFluxosApps } from "../fluxosAppsHandler.ts";
import { browserErrorClass, NETWORKS, socialApiAllowed, socialEnvFrom, socialPostsAllowed, socialSimulated, type Delivery, type SocialNetwork } from "./core.ts";
import { handleSocialOp, socialTick, type PublishResult, type SeriesRow, type SocialDeps, type SocialStore } from "./handler.ts";
import { socialReadiness, socialReadinessLine, socialReadyEnabled } from "./readiness.ts";

// deno-lint-ignore no-explicit-any
type Admin = any;
type User = { id: string; email?: string | null };

const NOTIFY_TITLE = "Posts automáticos";

export function supabaseSocialStore(admin: Admin): SocialStore {
  return {
    async connections(userId) {
      const { data } = await admin.from("fluxos_connections").select("app_key, status, screen_name").eq("user_id", userId);
      return data ?? [];
    },
    async insertSeries(row) {
      const { data, error } = await admin.from("social_post_series").insert(row).select("*").single();
      if (error) throw new Error(`insert series: ${error.message}`);
      return data as SeriesRow;
    },
    async getSeries(userId, id) {
      const { data } = await admin.from("social_post_series").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
      return (data ?? null) as SeriesRow | null;
    },
    async listSeries(userId) {
      const { data } = await admin.from("social_post_series").select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(50);
      return (data ?? []) as SeriesRow[];
    },
    async updateSeries(id, patch, expectNextRunAt) {
      let q = admin.from("social_post_series").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", id);
      if (expectNextRunAt !== undefined) q = expectNextRunAt === null ? q.is("next_run_at", null) : q.eq("next_run_at", expectNextRunAt);
      const { data, error } = await q.select("id");
      if (error) throw new Error(`update series: ${error.message}`);
      return (data ?? []).length > 0;
    },
    async dueSeries(nowIso, limit) {
      const { data } = await admin.from("social_post_series").select("*").eq("status", "active").lte("next_run_at", nowIso)
        .order("next_run_at", { ascending: true }).limit(limit);
      return (data ?? []) as SeriesRow[];
    },
    async insertPost(row) {
      const { error } = await admin.from("social_posts").insert(row);
      if (error) console.error("[social] registrar post falhou:", error.message);
    },
    async recentTexts(userId, network, limit) {
      const { data } = await admin.from("social_posts").select("text").eq("user_id", userId).eq("network", network).eq("status", "posted")
        .order("created_at", { ascending: false }).limit(limit);
      return (data ?? []).map((r: { text: string }) => r.text);
    },
    async countPostedSince(userId, network, sinceIso) {
      const { count } = await admin.from("social_posts").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("network", network)
        .eq("status", "posted").gte("created_at", sinceIso);
      return count ?? 0;
    },
  };
}

/** Ação do Vertal Fluxos para cada rede (apps do motor: twitter, facebook, instagram, linkedin, bluesky). */
export function fluxosActionFor(network: SocialNetwork, p: { text: string; link: string | null; imageUrl: string | null; target: Record<string, string> }):
  { app: string; key: string; parameters: Record<string, unknown> } | { error: string } {
  const app = NETWORKS[network].fluxosApp;
  if (!app) return { error: "network_not_supported" };
  switch (network) {
    case "x": return { app, key: "createTweet", parameters: { tweet: p.text } };
    case "facebook":
      if (!p.target.pageId) return { error: "target_required" };
      return { app, key: "createPagePost", parameters: { pageId: p.target.pageId, message: p.text, ...(p.link ? { link: p.link } : {}) } };
    case "instagram":
      if (!p.target.igUserId) return { error: "target_required" };
      if (!p.imageUrl) return { error: "needs_image" };
      return { app, key: "publishImage", parameters: { igUserId: p.target.igUserId, imageUrl: p.imageUrl, caption: p.text } };
    case "linkedin":
      return p.link
        ? { app, key: "createLinkPost", parameters: { text: p.text, url: p.link, visibility: "PUBLIC" } }
        : { app, key: "createTextPost", parameters: { text: p.text, visibility: "PUBLIC" } };
    case "bluesky": return { app, key: "createPost", parameters: { text: p.text } };
    default: return { error: "network_not_available" };
  }
}

/** Id do post na resposta do motor (texto compacto). */
export function postIdFrom(result: unknown): string | null {
  const s = typeof result === "string" ? result : JSON.stringify(result ?? "");
  const m = s.match(/"(?:id|post_id|uri)"\s*:\s*"([^"]{1,200})"/);
  return m ? m[1] : null;
}

/** Worker do vertal.dev (rota interna do Navigator para posts). */
export function navigatorSocialUrl(env: (k: string) => string | undefined): string {
  return `${(env("NAVIGATOR_WORKER_URL") || "https://vertal.dev").replace(/\/+$/, "")}/api/navigator/internal/social`;
}

async function navigatorSocial(env: (k: string) => string | undefined, body: Record<string, unknown>, timeoutMs: number): Promise<Record<string, unknown>> {
  const token = env("NAVIGATOR_INTERNAL_TOKEN") ?? "";
  if (!token) return { ok: false, errorClass: "transient", message: "navigator_not_configured" };
  try {
    const res = await fetch(navigatorSocialUrl(env), {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-navigator-token": token },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await res.json().catch(() => ({})) as Record<string, unknown>;
    if (res.status === 404) return { ok: false, errorClass: "transient", message: "navigator_social_off" };
    return data;
  } catch (e) {
    // Sem resposta depois de mandar publicar: pode ter saído. Nunca repete às cegas.
    return { ok: false, errorClass: body.op === "post" ? "uncertain" : "transient", message: `navigator: ${String((e as Error)?.message ?? e).slice(0, 120)}` };
  }
}

/** Publica pelo navegador do usuário. errorClass do navd → classe do servidor (login pausa, spam para, unconfirmed não repete). */
export async function publishViaBrowser(env: (k: string) => string | undefined, userId: string, network: SocialNetwork, p: { text: string; link: string | null; imageUrl: string | null; target: Record<string, string> }): Promise<PublishResult> {
  const text = p.link && !p.text.includes(p.link) ? `${p.text}\n${p.link}` : p.text;
  const r = await navigatorSocial(env, { userId, op: "post", network, text, imageUrl: p.imageUrl, target: p.target }, 170_000);
  if (r.ok === true) return { ok: true, id: typeof r.url === "string" ? r.url : null };
  const cls = browserErrorClass(r.errorClass ?? r.status);
  return { ok: false, errorClass: cls, code: cls === "login_required" ? "browser_login_required" : String(r.errorClass ?? r.status ?? "browser_error"), message: `${String(r.errorClass ?? r.status ?? "erro")}: ${String(r.message ?? "")}`.slice(0, 600) };
}

/** Leitor de env dos posts: segredo avulso ou chave em VERTAL_GPU_CONFIG (o avulso vence). */
export function socialEnv(): (k: string) => string | undefined {
  return socialEnvFrom((k) => Deno.env.get(k));
}

function makeDeps(admin: Admin, userRef: (id: string) => Promise<User>, envOverride: Record<string, string> = {}): SocialDeps {
  const base = socialEnv();
  const env = (k: string) => envOverride[k] ?? base(k);
  return {
    store: supabaseSocialStore(admin),
    env,
    now: () => new Date(),
    async generate(system, user) {
      const gw = await runGateway({
        messages: [{ role: "system", content: system }, { role: "user", content: user }],
        kind: "chat", tier: "flash", temperature: 0.9, maxTokens: 400, noCache: true,
      });
      return gw.content;
    },
    browserAllowed: (userId) => kycAllowed(loadKycConfig(Deno.env.toObject()), userId),
    // Aberto para todos (27/12/2026): só o navegador a 3 créditos; a API fica para SOCIAL_POSTS_API_USER_IDS.
    apiAllowed: (userId) => socialApiAllowed(env, userId),
    async balance(userId) {
      const { data: adm } = await admin.rpc("is_admin", { p_user_id: userId });
      if (adm) return null; // admin: deductCredits não cobra
      const { data: sub } = await admin.from("subscriptions").select("edits_limit,edits_used").eq("user_id", userId).eq("is_active", true).maybeSingle();
      return sub ? Math.max(0, Number(sub.edits_limit ?? 0) - Number(sub.edits_used ?? 0)) : 0;
    },
    async browserCheck(userId, network) {
      if (socialSimulated(env, userId)) return { ok: true, signedIn: true }; // teste: nada abre na rede
      const r = await navigatorSocial(env, { userId, op: "check", network }, 90_000);
      return { ok: r.ok === true, signedIn: r.signedIn === true, errorClass: typeof r.errorClass === "string" ? r.errorClass : undefined, message: typeof r.message === "string" ? r.message : undefined };
    },
    async publish(userId, network, payload, delivery?: Delivery): Promise<PublishResult> {
      // Teste (SOCIAL_POSTS_SIMULATE_USER_IDS): não publica na rede; "#falha-simulada" simula falha (com devolução).
      if (socialSimulated(env, userId)) {
        return /#falha-simulada/i.test(payload.text)
          ? { ok: false, errorClass: "transient", code: "simulated_failure", message: "simulated_failure: falha simulada (teste)" }
          : { ok: true, id: `simulado:${network}:${Date.now()}` };
      }
      if (delivery === "browser") return await publishViaBrowser(env, userId, network, payload);
      const a = fluxosActionFor(network, payload);
      if ("error" in a) return { ok: false, message: a.error, code: a.error };
      // Sem chatCharge: a cobrança é a do post (deductCredits abaixo), não a da ação do Fluxos.
      const res = await handleFluxosApps(await userRef(userId), { op: "run", app: a.app, kind: "action", key: a.key, parameters: a.parameters });
      const body = await res.json().catch(() => ({})) as { ok?: boolean; result?: unknown; error?: string; message?: string };
      if (res.ok && body.ok) return { ok: true, id: postIdFrom(body.result) };
      return { ok: false, status: res.status === 502 ? undefined : res.status, code: body.error, message: `${body.error ?? "erro"}: ${body.message ?? ""}`.slice(0, 600) };
    },
    async charge(userId, amount, key, meta) {
      const r = await deductCredits(userId, amount, `social_post_${String(meta.network ?? "rede")}`, meta, null, key, { rateLimit: false });
      return r.ok ? { ok: true } : { ok: false, error: r.error };
    },
    async refund(userId, amount, key) {
      await refundCharge(userId, amount, "social_post", key);
    },
    async notify(userId, conversationId, text) {
      let convId: string | null = null;
      if (conversationId) {
        const { data } = await admin.from("creative_conversations").select("id").eq("id", conversationId).eq("user_id", userId).maybeSingle();
        convId = data?.id ?? null;
      }
      if (!convId) {
        const { data } = await admin.from("creative_conversations").select("id").eq("user_id", userId).eq("title", NOTIFY_TITLE).eq("archived", false)
          .order("updated_at", { ascending: false }).limit(1);
        convId = data?.[0]?.id ?? null;
      }
      if (!convId) {
        const { data, error } = await admin.from("creative_conversations").insert({
          user_id: userId, title: NOTIFY_TITLE, description: "Avisos dos seus posts automáticos", model_used: "vertal-agent",
        }).select("id").single();
        if (error) { console.error("[social] criar conversa falhou:", error.message); return; }
        convId = data.id;
      }
      const { error } = await admin.from("creative_messages").insert({ conversation_id: convId, role: "assistant", content: text.slice(0, 4000), tokens_used: 0, is_free: true });
      if (error) console.error("[social] aviso no chat falhou:", error.message);
      await admin.from("creative_conversations").update({ updated_at: new Date().toISOString() }).eq("id", convId);
    },
  };
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" } });
}

/** creative-router, tool "social_posts" (sessão do usuário). */
export async function socialPostsEdge(user: User, raw: unknown): Promise<Response> {
  if (!socialPostsAllowed(socialEnv(), user)) return json(404, { error: "not_found" });
  const limit = await enforceRateLimit(user.id, "social_posts", { max: 30, windowSeconds: 60, userEmail: user.email ?? null });
  if (!limit.ok) return json(429, { error: limit.error });
  const admin = supaAdmin();
  const deps = makeDeps(admin, async () => user);
  try {
    const r = await handleSocialOp(deps, user, (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>);
    return json(r.status, r.body);
  } catch (e) {
    console.error("[social] op falhou:", sanitizeError(e));
    return json(500, { error: "social_failed" });
  }
}

function timingSafeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

/** pg_cron → creative-router com o cabeçalho x-vertal-social-key (= SOCIAL_POSTS_CRON_KEY). */
export async function socialPostsTickEdge(req: Request): Promise<Response> {
  const key = req.headers.get("x-vertal-social-key") ?? "";
  const senv = socialEnv();
  if (!timingSafeEqual(key, senv("SOCIAL_POSTS_CRON_KEY") ?? "")) return json(401, { error: "unauthorized" });
  if ((senv("SOCIAL_POSTS_ENABLED") ?? "").toLowerCase() !== "true") return json(200, { ok: true, disabled: true });
  const admin = supaAdmin();
  const users = new Map<string, User>();
  const deps = makeDeps(admin, async (id) => {
    if (!users.has(id)) {
      const { data } = await admin.auth.admin.getUserById(id);
      users.set(id, { id, email: data?.user?.email ?? null });
    }
    return users.get(id)!;
  });
  const work = socialTick(deps).then((r) => console.log("[social] tick", JSON.stringify(r))).catch((e) => console.error("[social] tick falhou:", sanitizeError(e)));
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (rt?.waitUntil) { rt.waitUntil(work); return json(202, { ok: true, queued: true }); }
  await work;
  return json(200, { ok: true });
}

/**
 * Ponte de serviço (Dona Maria → Vertal Dev): publica com a conexão do Vertal Fluxos do MESMO usuário
 * Vertal (users.vertal_user_id na Dona Maria = auth.users.id aqui). Nada de OAuth novo: a pessoa conecta
 * em vertal.dev/connectors. Só "networks" e "publish"; o "sim" é o cartão da própria Dona Maria.
 * Cabeçalho x-vertal-social-service = SOCIAL_POSTS_SERVICE_KEY; liga com SOCIAL_POSTS_SERVICE_ENABLED=true.
 * Créditos do Vertal Dev: SOCIAL_POSTS_SERVICE_CREDITS (padrão 0 — a Dona Maria é grátis para o lojista).
 */
export async function socialPostsServiceEdge(req: Request): Promise<Response> {
  const key = req.headers.get("x-vertal-social-service") ?? "";
  if (!timingSafeEqual(key, Deno.env.get("SOCIAL_POSTS_SERVICE_KEY") ?? "")) return json(401, { error: "unauthorized" });
  if ((Deno.env.get("SOCIAL_POSTS_SERVICE_ENABLED") ?? "").toLowerCase() !== "true") return json(404, { error: "not_found" });
  const body = await req.json().catch(() => ({})) as Record<string, unknown>;
  const userId = String(body.userId ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return json(400, { error: "bad_user" });
  const op = String(body.op ?? "");
  if (op !== "networks" && op !== "publish" && op !== "targets") return json(400, { error: "invalid_op" });
  const admin = supaAdmin();
  const { data } = await admin.auth.admin.getUserById(userId);
  if (!data?.user) return json(404, { error: "user_not_found" });
  const user = { id: userId, email: data.user.email ?? null };
  const limit = await enforceRateLimit(userId, "social_posts_service", { max: 30, windowSeconds: 60, userEmail: user.email });
  if (!limit.ok) return json(429, { error: limit.error });
  if (op === "targets") {
    // Página do Facebook / conta do Instagram da conexão do Vertal Fluxos (lista de opções do motor).
    const n = NETWORKS[String(body.network) as SocialNetwork];
    if (!n?.target || !n.fluxosApp) return json(400, { error: "no_target" });
    const r = await handleFluxosApps(user, { op: "options", app: n.fluxosApp, key: n.target.optionsKey, parameters: {} });
    return json(r.status, await r.json().catch(() => ({})));
  }
  const credits = Deno.env.get("SOCIAL_POSTS_SERVICE_CREDITS") ?? "0";
  // Dona Maria: só API (conexão do Vertal Fluxos), nunca o navegador nem o gate da API do chat.
  const deps: SocialDeps = { ...makeDeps(admin, async () => user, { SOCIAL_POSTS_CREDITS: credits, SOCIAL_POSTS_CREDITS_X_LINK: credits }), apiAllowed: undefined, browserAllowed: () => false, balance: undefined };
  try {
    const r = await handleSocialOp(deps, user, { ...body, op, via: undefined, delivery: undefined, conversationId: undefined, approved: op === "publish" ? body.approved === true : undefined });
    return json(r.status, r.body);
  } catch (e) {
    console.error("[social] serviço falhou:", sanitizeError(e));
    return json(500, { error: "social_failed" });
  }
}

/**
 * SOCIAL_READY: regra do Vertal Chat para "posta no X a cada N horas", com o estado REAL desta conta
 * (flag dos posts automáticos + conexão do X em Conectores). null = kill switch VERTAL_SOCIAL_READY=off ou erro.
 */
export async function socialReadinessEdge(user: User): Promise<string | null> {
  const env = socialEnv();
  if (!socialReadyEnabled(env)) return null;
  try {
    const rows = await supabaseSocialStore(supaAdmin()).connections(user.id);
    const browser = kycAllowed(loadKycConfig(Deno.env.toObject()), user.id);
    return socialReadinessLine(socialReadiness(env, user, rows, { browser }), env);
  } catch (e) {
    console.warn("[social] readiness falhou:", sanitizeError(e));
    return null;
  }
}
