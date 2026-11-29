// ============================================================
// Edge Function: dona-maria-pix (Painel Criativo → Dona Maria Pix)
// Cobrança das lojas criadas pela Dona Maria Pix, com a chave do PRÓPRIO dono da loja
// (cifrada em api_credentials, conector "abacatepay" ou "stripe"). O app publicado nunca
// recebe chave: ele só chama estas rotas.
//
//   POST /dona-maria-pix/checkout  { store_id, items:[{id,qty}] }  (público)
//        → AbacatePay: { order_id, provider, amount_cents, brCode, brCodeBase64, expiresAt, test_mode }
//        → Stripe:     { order_id, provider, amount_cents, url, test_mode }
//   POST /dona-maria-pix/status    { store_id, order_id }           (público)
//        → { status }  (consulta o provedor e grava PAID/EXPIRED)
//   POST /dona-maria-pix/webhook?store=<id>&webhookSecret=<segredo>  (AbacatePay, transparent.*)
//
//   POST /dona-maria-pix/access    (token da pessoa) → { allowed, sniperpay }  (a tela só abre com true)
//   POST /dona-maria-pix/sniperpay-access (token) → { enabled, connected?, test_mode? } (cartão SniperPay em
//        Conectores; responde mesmo com a Dona Maria Pix desligada: o conector vale para todo app brasileiro)
//
// SniperPay (VERTAL_SNIPERPAY_ENABLED): conector principal, mesma API v2 do AbacatePay em outra base URL.
// Sem migração nova: pedido SniperPay = provider 'abacatepay' + provider_ref "sniperpay:<id>" e loja
// com payment_provider null (= padrão). Ver _shared/sniperpay.ts e docs/SNIPERPAY-CONECTOR.md.
//
// Desligada por padrão: sem DONA_MARIA_PIX_ENABLED=true (avulso ou no VERTAL_GPU_CONFIG) responde 404 em tudo.
// Liga só para DONA_MARIA_PIX_USER_IDS (vazia = só o Laércio; "*" = todos); loja de outra conta = 404.
// Precisa da migração proposta em docs/dona-maria-pix/ (tabelas dona_maria_pix_*).
// verify_jwt = false (o comprador não tem conta); o preço vem SEMPRE do catálogo salvo.
// ============================================================

import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";
import { decryptSecret } from "../_shared/connectorCrypto.ts";
import { enforceRateLimit } from "../_shared/creative.ts";
import {
  abacatePixRequest,
  computeOrder,
  donaMariaPixAllowed,
  donaMariaPixServerOn,
  isPaymentProvider,
  isTestKey,
  mapAbacateStatus,
  mapStripeSession,
  normalizeCatalog,
  parseAbacateWebhook,
  safeEqual,
  sha256Hex,
  stripeCheckoutForm,
  choosePaymentProvider,
  type DonaMariaPaymentProvider,
  type OrderStatus,
} from "../_shared/donaMariaPix.ts";
import { fromDbOrder, loadSniperPayConfig, sniperpayAllowed, sniperpayModeFromHint, sniperpayUrl, toDbOrderProvider, toDbOrderRef, verifySniperPaySignature } from "../_shared/sniperpay.ts";

const ABACATE_API = "https://api.abacatepay.com/v2";
const STRIPE_API = "https://api.stripe.com/v1";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Row = Record<string, any>;

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

function enabled(): boolean {
  return donaMariaPixServerOn(Deno.env.toObject());
}

/** A loja só cobra se o DONO dela estiver liberado (DONA_MARIA_PIX_USER_IDS; vazia = só o Laércio). */
function ownerAllowed(store: Row | null): boolean {
  return !!store && donaMariaPixAllowed(Deno.env.toObject(), store.user_id);
}

/** POST /dona-maria-pix/access (com o token da pessoa): { allowed }. A tela só aparece com allowed=true. */
async function access(req: Request): Promise<Response> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return json(200, { allowed: false });
  const { data } = await admin().auth.getUser(token).catch(() => ({ data: null }));
  const uid = data?.user?.id ?? null;
  return json(200, { allowed: donaMariaPixAllowed(Deno.env.toObject(), uid), sniperpay: sniperpayOn(uid) });
}

function sniperpayOn(userId: string | null | undefined): boolean {
  return sniperpayAllowed(loadSniperPayConfig(Deno.env.toObject()), userId);
}

/** POST /dona-maria-pix/sniperpay-access: o cartão SniperPay em Conectores aparece só com enabled=true. */
async function sniperpayAccess(req: Request): Promise<Response> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) return json(200, { enabled: false });
  const db = admin();
  const { data } = await db.auth.getUser(token).catch(() => ({ data: null }));
  const uid = data?.user?.id ?? null;
  if (!sniperpayOn(uid)) return json(200, { enabled: false });
  const { data: cred } = await db.from("api_credentials").select("masked_hint").eq("user_id", uid).eq("connector_slug", "sniperpay").maybeSingle();
  const mode = cred ? sniperpayModeFromHint(cred.masked_hint) : null;
  return json(200, { enabled: true, connected: !!cred, ...(mode ? { test_mode: mode === "test" } : {}) });
}

/** Provedor da loja: escolha gravada; null = padrão (SniperPay com a flag, senão o primeiro conectado). */
async function storeProvider(db: ReturnType<typeof admin>, store: Row): Promise<DonaMariaPaymentProvider | null> {
  const sp = sniperpayOn(store.user_id);
  if (isPaymentProvider(store.payment_provider) && (store.payment_provider !== "sniperpay" || sp)) return store.payment_provider;
  const { data } = await db.from("api_credentials").select("connector_slug").eq("user_id", store.user_id).in("connector_slug", ["sniperpay", "abacatepay", "stripe"]);
  return choosePaymentProvider((data ?? []).map((r: Row) => r.connector_slug), null, { sniperpay: sp });
}

function v2Url(provider: DonaMariaPaymentProvider, route: string): string {
  return provider === "sniperpay" ? sniperpayUrl(loadSniperPayConfig(Deno.env.toObject()), route) : `${ABACATE_API}${route}`;
}

function admin() {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
}

async function loadStore(db: ReturnType<typeof admin>, storeId: unknown): Promise<Row | null> {
  if (typeof storeId !== "string" || !UUID.test(storeId)) return null;
  const { data } = await db
    .from("dona_maria_pix_stores")
    .select("id, user_id, name, payment_provider, products, published_url, webhook_secret_sha256")
    .eq("id", storeId)
    .maybeSingle();
  return data ?? null;
}

/** Chave do dono da loja para o conector, decifrada só aqui. */
async function ownerKey(db: ReturnType<typeof admin>, userId: string, provider: DonaMariaPaymentProvider): Promise<string | null> {
  const { data } = await db
    .from("api_credentials")
    .select("ciphertext, iv, tag")
    .eq("user_id", userId)
    .eq("connector_slug", provider)
    .maybeSingle();
  if (!data?.ciphertext) return null;
  try {
    return await decryptSecret({ ciphertext: data.ciphertext, iv: data.iv, tag: data.tag });
  } catch {
    return null;
  }
}

/** Volta para a loja publicada (Stripe success/cancel). Só https. */
function returnUrl(store: Row, req: Request, query: string): string {
  const base = typeof store.published_url === "string" && /^https:\/\//.test(store.published_url)
    ? store.published_url
    : (req.headers.get("origin") ?? "").startsWith("https://") ? req.headers.get("origin")! : "https://vertal.dev";
  return `${base.replace(/\/+$/, "")}/?${query}`;
}

async function checkout(req: Request, body: Row): Promise<Response> {
  const db = admin();
  const store = await loadStore(db, body.store_id);
  if (!store || !ownerAllowed(store)) return json(404, { error: "store_not_found" });
  const provider = await storeProvider(db, store);
  if (!provider) return json(409, { error: "payments_not_connected" });

  // Teto por loja: ninguém enche a conta do dono de cobranças falsas.
  const limit = await enforceRateLimit(store.user_id, "dona_maria_pix_checkout", { max: 30, windowSeconds: 60 });
  if (!limit.ok) return json(429, { error: "rate_limited" });

  const catalog = normalizeCatalog(store.products);
  const order = computeOrder(catalog, body.items);
  if (!order.ok) return json(400, { error: order.error });

  const key = await ownerKey(db, store.user_id, provider);
  if (!key) return json(409, { error: "payments_not_connected" });
  const testMode = isTestKey(provider, key);

  const { data: created, error: insErr } = await db
    .from("dona_maria_pix_orders")
    .insert({ store_id: store.id, provider: toDbOrderProvider(provider), amount_cents: order.amount_cents, items: order.lines, test_mode: testMode })
    .select("id")
    .single();
  if (insErr || !created) return json(500, { error: "order_failed" });
  const orderId = created.id as string;

  if (provider === "abacatepay" || provider === "sniperpay") {
    const res = await fetch(v2Url(provider, "/transparents/create"), {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(abacatePixRequest({ orderId, storeId: store.id, storeName: store.name, amount_cents: order.amount_cents })),
    });
    const out = await res.json().catch(() => null) as Row | null;
    if (!res.ok || !out?.data?.id) {
      await db.from("dona_maria_pix_orders").update({ status: "CANCELLED" }).eq("id", orderId);
      console.warn(`[dona-maria-pix] ${provider}`, res.status, String(out?.error ?? "").slice(0, 160));
      return json(502, { error: "provider_error" });
    }
    await db.from("dona_maria_pix_orders").update({ provider_ref: toDbOrderRef(provider, out.data.id) }).eq("id", orderId);
    return json(200, {
      order_id: orderId,
      provider,
      amount_cents: order.amount_cents,
      brCode: out.data.brCode,
      brCodeBase64: out.data.brCodeBase64,
      expiresAt: out.data.expiresAt,
      test_mode: testMode || out.data.devMode === true,
    });
  }

  const form = new URLSearchParams(stripeCheckoutForm({
    orderId,
    storeId: store.id,
    lines: order.lines,
    successUrl: returnUrl(store, req, `pedido=${orderId}&pago=1`),
    cancelUrl: returnUrl(store, req, `pedido=${orderId}&cancelado=1`),
  }));
  const res = await fetch(`${STRIPE_API}/checkout/sessions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/x-www-form-urlencoded", "Idempotency-Key": orderId },
    body: form,
  });
  const out = await res.json().catch(() => null) as Row | null;
  if (!res.ok || !out?.id || !out?.url) {
    await db.from("dona_maria_pix_orders").update({ status: "CANCELLED" }).eq("id", orderId);
    console.warn("[dona-maria-pix] stripe", res.status, String(out?.error?.code ?? "").slice(0, 80));
    return json(502, { error: "provider_error" });
  }
  await db.from("dona_maria_pix_orders").update({ provider_ref: out.id }).eq("id", orderId);
  return json(200, { order_id: orderId, provider, amount_cents: order.amount_cents, url: out.url, test_mode: testMode });
}

async function setStatus(db: ReturnType<typeof admin>, orderId: string, status: OrderStatus) {
  await db.from("dona_maria_pix_orders")
    .update({ status, ...(status === "PAID" ? { paid_at: new Date().toISOString() } : {}) })
    .eq("id", orderId)
    .neq("status", status);
}

async function status(body: Row): Promise<Response> {
  const db = admin();
  const store = await loadStore(db, body.store_id);
  if (!store || !ownerAllowed(store) || typeof body.order_id !== "string" || !UUID.test(body.order_id)) return json(404, { error: "order_not_found" });
  const { data: order } = await db
    .from("dona_maria_pix_orders")
    .select("id, provider, provider_ref, status")
    .eq("id", body.order_id)
    .eq("store_id", store.id)
    .maybeSingle();
  if (!order) return json(404, { error: "order_not_found" });
  if (order.status !== "PENDING" || !order.provider_ref) return json(200, { status: order.status });
  const real = fromDbOrder(order);
  const realProvider = real.provider as DonaMariaPaymentProvider;

  const key = await ownerKey(db, store.user_id, realProvider);
  if (!key) return json(200, { status: order.status });

  let next: OrderStatus = "PENDING";
  if (realProvider === "abacatepay" || realProvider === "sniperpay") {
    const res = await fetch(v2Url(realProvider, `/transparents/check?id=${encodeURIComponent(real.ref ?? "")}`), {
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
    });
    const out = await res.json().catch(() => null) as Row | null;
    if (res.ok) next = mapAbacateStatus(out?.data?.status);
  } else {
    const res = await fetch(`${STRIPE_API}/checkout/sessions/${encodeURIComponent(order.provider_ref)}`, {
      headers: { Authorization: `Bearer ${key}` },
    });
    const out = await res.json().catch(() => null) as Row | null;
    if (res.ok) next = mapStripeSession(out);
  }
  if (next !== order.status) await setStatus(db, order.id, next);
  return json(200, { status: next });
}

async function webhook(req: Request, url: URL): Promise<Response> {
  const db = admin();
  const store = await loadStore(db, url.searchParams.get("store"));
  const secret = url.searchParams.get("webhookSecret") ?? req.headers.get("x-webhook-secret") ?? "";
  // Sem segredo cadastrado para a loja, nada é processado (nunca confia só no corpo).
  if (!ownerAllowed(store) || !store?.webhook_secret_sha256 || !secret || !safeEqual(await sha256Hex(secret), store.webhook_secret_sha256)) {
    return json(401, { error: "unauthorized" });
  }
  const raw = await req.text();
  let body: unknown = null;
  try { body = JSON.parse(raw); } catch { body = null; }
  const evt = parseAbacateWebhook(body);
  if (!evt) return json(200, { ignored: true });
  // SniperPay (?provider=sniperpay): o corpo vem assinado em X-Webhook-Signature; sem assinatura válida, recusa.
  if (url.searchParams.get("provider") === "sniperpay" && !(await verifySniperPaySignature(raw, req.headers.get("x-webhook-signature")))) return json(401, { error: "unauthorized" });
  // O pedido precisa ser desta loja e desta cobrança (AbacatePay: id; SniperPay: "sniperpay:<id>").
  const { data: order } = await db
    .from("dona_maria_pix_orders")
    .select("id, status")
    .eq("store_id", store.id)
    .eq("provider", "abacatepay")
    .in("provider_ref", [evt.chargeId, toDbOrderRef("sniperpay", evt.chargeId)])
    .maybeSingle();
  if (!order) return json(200, { ignored: true });
  if (order.status !== evt.status) await setStatus(db, order.id, evt.status);
  return json(200, { ok: true });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method === "POST" && new URL(req.url).pathname.replace(/\/+$/, "").endsWith("/sniperpay-access")) {
    return await sniperpayAccess(req).catch(() => json(200, { enabled: false }));
  }
  if (!enabled()) return json(404, { error: "not_found" });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  const url = new URL(req.url);
  const route = url.pathname.replace(/\/+$/, "").split("/").pop();
  try {
    if (route === "webhook") return await webhook(req, url);
    if (route === "access") return await access(req);
    const body = (await req.json().catch(() => ({}))) as Row;
    if (route === "checkout") return await checkout(req, body);
    if (route === "status") return await status(body);
    return json(404, { error: "not_found" });
  } catch (e) {
    console.error("[dona-maria-pix]", e instanceof Error ? e.message : "erro");
    return json(500, { error: "internal_error" });
  }
});
