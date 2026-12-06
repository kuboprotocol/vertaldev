/**
 * Ligação Deno da compra de domínio (fica fora dos arquivos do motor: lá entra só uma linha marcada DOMAIN_BUY).
 *
 *  - domainBuyEdge          creative-router {tool:"domain_buy", domain_buy:{op, surface, …}} — o cartão do pedido chama aqui.
 *  - domainBuyChatTurn      Vertal Chat: pedido de compra de domínio responde na hora (sem modelo) com a oferta + cartão.
 *  - domainBuyVibeTurn      Vibe Code: idem; o cartão aparece na mensagem (passo kind "domain_buy").
 *  - domainBuyBuilderTurn   /builder: oferta em texto com o botão "Comprar pra mim →" (abre o cartão no Vertal Chat).
 *
 * Flag desligada ou conta fora da lista → todas devolvem null/404 sem tocar no banco nem na rede.
 */
import { domainDeskUrlFrom } from "../vertalDomainDesk.ts";
import { detectLang, isDomainPurchase } from "../vertalPersonaV21.ts";
import { domainAsk } from "../navigatorIntentRouting.ts"; // roteamento estrito (só flags do Laércio)
import { domainFromText } from "../vertalDomainDesk.ts";
import { dnsServiceSecretFrom, isExplicitYes } from "../vertalDns/core.ts";
import {
  BUY_FOR_ME_LABEL, buyText, domainBuyAllowed, domainBuySealSecretFrom, guideLink, isBuyForMeReply, isLiveMode, loadDomainBuyConfig,
  normalizeBuyDomain, offerReply, OFFER_MARK_RE, plainBuyText, projectNameFromText,
  type BuyLang, type DomainBuyOffer, type DomainBuySurface,
} from "./core.ts";
import { MemoryLedger, type BuyLedger, type BuyOrder, type BuyOrderStatus } from "./ledger.ts";
import { SimulatedGateway, StripeGateway, type SavedCard } from "./payments.ts";
import { SandboxRegistrar, VertalAppRegistrar, type Registrant, type RegistrarPartner } from "./registrar.ts";
import { runDomainBuyRequest, type DomainBuyDeps } from "./server.ts";
import { cleanCountry, countryFromHeaders } from "./currency.ts";
import { rateFor, usdRates } from "./fx.ts";

type Env = Record<string, string | undefined>;
// deno-lint-ignore no-explicit-any
type Admin = any;
type Row = Record<string, unknown>;

/** Link do botão no /builder: abre o Vertal Chat já no cartão de compra (sem mandar mensagem ao modelo). */
export const CHAT_BUY_URL = "https://vertal.dev/creative/chat";
export function chatBuyLink(domain: string): string {
  return `${CHAT_BUY_URL}?buy_domain=${encodeURIComponent(domain)}`;
}

// ---------------------------------------------------------------------------
// Livro de pedidos no Supabase (tabela proposta; sem ela o modo real recusa e o teste usa memória)
// ---------------------------------------------------------------------------

const TABLE = "vertal_domain_buy_orders";
const memoryLedger = new MemoryLedger();

function toOrder(r: Row): BuyOrder {
  return {
    id: String(r.id), userId: String(r.user_id), idempotencyKey: String(r.idempotency_key), domain: String(r.domain),
    years: Number(r.years ?? 1), amountMinor: Number(r.amount_minor), currency: /^[A-Z]{3}$/.test(String(r.currency)) ? String(r.currency) : "BRL",
    usdCents: Number(r.amount_usd_cents ?? 0), status: String(r.status) as BuyOrderStatus,
    paymentReference: (r.payment_reference as string | null) ?? null, partnerOrderId: (r.partner_order_id as string | null) ?? null,
    sandbox: r.sandbox === true, error: (r.error as string | null) ?? null, createdAt: Date.parse(String(r.created_at ?? "")) || 0,
  };
}

class SupabaseLedger implements BuyLedger {
  readonly durable = true;
  private readonly db: Admin;
  constructor(db: Admin) {
    this.db = db;
  }
  async findByKey(userId: string, key: string) {
    const { data, error } = await this.db.from(TABLE).select("*").eq("user_id", userId).eq("idempotency_key", key).maybeSingle();
    if (error) throw new Error(error.message);
    return data ? toOrder(data) : null;
  }
  async findActiveForDomain(userId: string, domain: string, sinceMs: number) {
    const { data, error } = await this.db.from(TABLE).select("*").eq("user_id", userId).eq("domain", domain)
      .in("status", ["charging", "needs_authentication", "charged", "registering", "registered"])
      .gte("created_at", new Date(sinceMs).toISOString()).limit(1);
    if (error) throw new Error(error.message);
    return data?.[0] ? toOrder(data[0]) : null;
  }
  async insert(o: Omit<BuyOrder, "id" | "createdAt">) {
    const { data, error } = await this.db.from(TABLE).insert({
      user_id: o.userId, idempotency_key: o.idempotencyKey, domain: o.domain, years: o.years, amount_minor: o.amountMinor,
      currency: o.currency, amount_usd_cents: o.usdCents, status: o.status, sandbox: o.sandbox,
    }).select("*").single();
    if (error) {
      if (error.code === "23505") return null; // chave repetida: outro clique ganhou
      throw new Error(error.message);
    }
    return toOrder(data);
  }
  async update(id: string, patch: Partial<Pick<BuyOrder, "status" | "paymentReference" | "partnerOrderId" | "error">>) {
    const row: Row = { updated_at: new Date().toISOString() };
    if (patch.status) row.status = patch.status;
    if (patch.paymentReference !== undefined) row.payment_reference = patch.paymentReference;
    if (patch.partnerOrderId !== undefined) row.partner_order_id = patch.partnerOrderId;
    if (patch.error !== undefined) row.error = patch.error?.slice(0, 300) ?? null;
    const { error } = await this.db.from(TABLE).update(row).eq("id", id);
    if (error) throw new Error(error.message);
  }
  async spentUsdCents(sinceMs: number, userId?: string) {
    let q = this.db.from(TABLE).select("amount_usd_cents")
      .in("status", ["charging", "needs_authentication", "charged", "registering", "registered"])
      .eq("sandbox", false).gte("created_at", new Date(sinceMs).toISOString());
    if (userId) q = q.eq("user_id", userId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data ?? []).reduce((s: number, r: Row) => s + Number(r.amount_usd_cents ?? 0), 0);
  }
}

let ledgerProbe: { at: number; ok: boolean } | null = null;
async function ledgerFor(admin: Admin): Promise<BuyLedger> {
  const now = Date.now();
  if (!ledgerProbe || now - ledgerProbe.at > 60_000) {
    const { error } = await admin.from(TABLE).select("id", { head: true, count: "exact" }).limit(1);
    ledgerProbe = { at: now, ok: !error };
  }
  return ledgerProbe.ok ? new SupabaseLedger(admin) : memoryLedger;
}

// ---------------------------------------------------------------------------
// Dependências
// ---------------------------------------------------------------------------

async function confirmedEmail(admin: Admin, userId: string): Promise<string | null> {
  const { data, error } = await admin.auth.admin.getUserById(userId);
  const u = data?.user;
  return !error && u?.email && u.email_confirmed_at ? String(u.email) : null;
}

async function stripeGet(key: string, path: string): Promise<Row | null> {
  const res = await fetch(`https://api.stripe.com/v1${path}`, { headers: { authorization: `Bearer ${key}`, "stripe-version": "2024-06-20" }, signal: AbortSignal.timeout(10_000) });
  return res.ok ? await res.json() as Row : null;
}

async function stripePost(key: string, path: string, params: URLSearchParams): Promise<boolean> {
  const res = await fetch(`https://api.stripe.com/v1${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/x-www-form-urlencoded", "stripe-version": "2024-06-20" },
    body: params.toString(), signal: AbortSignal.timeout(10_000),
  });
  await res.body?.cancel().catch(() => {});
  return res.ok;
}

// ---------------------------------------------------------------------------
// País do pedido (cf-ipcountry) para a moeda — 3º na ordem (cartão → cliente → pedido → US$)
// ---------------------------------------------------------------------------

const requestCountries = new Map<string, { country: string; at: number }>();
const REQUEST_COUNTRY_TTL_MS = 2 * 60_000;

/** Guarda o país do pedido atual do usuário (o turno do chat não recebe o Request). Só país válido; some em 2 min. */
export function domainBuyRememberCountry(userId: string, country: string | null | undefined): void {
  const c = cleanCountry(country);
  if (!userId || !c) return;
  if (requestCountries.size > 5000) requestCountries.clear();
  requestCountries.set(userId, { country: c, at: Date.now() });
}

/**
 * País do pedido pelos cabeçalhos de geolocalização (se o Supabase repassar). O Accept-Language não conta (o idioma não
 * decide a moeda); sem geolocalização quem resolve é o fuso do navegador (domainBuyRememberTimeZone).
 * O motor chama numa linha nova (DOMAIN_BUY) e guarda com domainBuyRememberCountry: as linhas antigas, que só liam
 * cf-ipcountry, ficam como estão.
 */
export function domainBuyCountryFromHeaders(headers: { get(name: string): string | null } | null | undefined): string | null {
  return countryFromHeaders(headers);
}

function rememberedCountry(userId: string): string | null {
  const r = requestCountries.get(userId);
  return r && Date.now() - r.at < REQUEST_COUNTRY_TTL_MS ? r.country : null;
}

// Fuso IANA do navegador (Intl.DateTimeFormat().resolvedOptions().timeZone) — 4º na ordem da moeda, depois da
// geolocalização. O turno do chat/Vibe Code/builder não recebe o corpo do cartão: o motor guarda numa linha DOMAIN_BUY.
const clientTimeZones = new Map<string, { tz: string; at: number }>();

/** Guarda o fuso do navegador do usuário (só nome IANA plausível; some em 2 min). */
export function domainBuyRememberTimeZone(userId: string, timeZone: unknown): void {
  const tz = typeof timeZone === "string" ? timeZone.trim() : "";
  if (!userId || !tz || tz.length > 64 || !/^[A-Za-z][A-Za-z0-9_+\-/]*$/.test(tz)) return;
  if (clientTimeZones.size > 5000) clientTimeZones.clear();
  clientTimeZones.set(userId, { tz, at: Date.now() });
}

function rememberedTimeZone(userId: string): string | null {
  const r = clientTimeZones.get(userId);
  return r && Date.now() - r.at < REQUEST_COUNTRY_TTL_MS ? r.tz : null;
}

/** Monta as dependências da porta de servidor. `null` = flag desligada para a conta (nada é lido). */
export async function domainBuyDeps(env: Env, admin: Admin, userId: string, surface: DomainBuySurface, opts: { requestCountry?: string | null } = {}): Promise<DomainBuyDeps | null> {
  const cfg = loadDomainBuyConfig(env);
  if (!domainBuyAllowed(cfg, userId, surface)) return null;
  const stripeKey = String(env.STRIPE_SECRET_KEY ?? "").trim();
  const serviceSecret = dnsServiceSecretFrom(env);
  const ledger = await ledgerFor(admin).catch(() => memoryLedger);
  const live = isLiveMode(cfg, { stripeKey: !!stripeKey, serviceSecret: !!serviceSecret, ledger: ledger.durable });
  const sandboxPartner = new SandboxRegistrar((u, i) => fetch(u, i), cfg);
  let partner: RegistrarPartner = sandboxPartner;
  if (cfg.registrar === "vertal_app" && serviceSecret) {
    const email = await confirmedEmail(admin, userId).catch(() => null);
    if (email) {
      const real = new VertalAppRegistrar({ fetch: (u, i) => fetch(u, i), baseUrl: cfg.partnerUrl, serviceSecret, identity: { userId, email } });
      // Fora do modo real o balcão só cota: o registro é simulado (nunca manda pedido "pago" sem cobrança de verdade).
      partner = live ? real : {
        id: "vertal_app", sandbox: true,
        requiredRegistrantFields: (d) => real.requiredRegistrantFields(d),
        quote: (d) => real.quote(d),
        register: (i) => sandboxPartner.register(i),
        orderStatus: (id) => sandboxPartner.orderStatus(id),
      };
    }
  }
  const customerId = async (): Promise<string | null> => {
    const { data } = await admin.from("profiles").select("stripe_customer_id").eq("id", userId).maybeSingle();
    return typeof data?.stripe_customer_id === "string" && data.stripe_customer_id ? data.stripe_customer_id : null;
  };
  // País do cartão: coluna card_country do cofre; sem ela, o PaymentMethod no Stripe (card.country + país de cobrança).
  const pmInfo = new Map<string, Promise<Row | null>>();
  const paymentMethod = (pm: string): Promise<Row | null> => {
    if (!stripeKey || !/^pm_[A-Za-z0-9]+$/.test(pm)) return Promise.resolve(null);
    if (!pmInfo.has(pm)) pmInfo.set(pm, stripeGet(stripeKey, `/payment_methods/${pm}`).catch(() => null));
    return pmInfo.get(pm)!;
  };
  let lastPm: string | null = null;
  return {
    cfg, live, partner, ledger,
    requestCountry: cleanCountry(opts.requestCountry) ?? rememberedCountry(userId),
    clientTimeZone: rememberedTimeZone(userId),
    fxRate: async (c) => rateFor(c, await usdRates((u, i) => fetch(u, i), Date.now()).catch(() => null), cfg.fxOverrides),
    getCustomerCountry: async () => {
      const cus = stripeKey ? await customerId().catch(() => null) : null;
      if (cus) {
        const c = await stripeGet(stripeKey, `/customers/${cus}`).catch(() => null);
        const country = cleanCountry((c?.address as Row | undefined)?.country) ?? cleanCountry(((c?.shipping as Row | undefined)?.address as Row | undefined)?.country);
        if (country) return country;
      }
      const pm = lastPm ? await paymentMethod(lastPm) : null;
      return cleanCountry(((pm?.billing_details as Row | undefined)?.address as Row | undefined)?.country);
    },
    payments: live ? new StripeGateway(stripeKey, (u, i) => fetch(u, i)) : new SimulatedGateway(),
    sealSecret: domainBuySealSecretFrom(env),
    // Cofre de cartões do Vertal Dev (Vertal Vibe Pay): o padrão primeiro, depois o mais novo.
    getCard: async (): Promise<SavedCard | null> => {
      const { data, error } = await admin.from("wallet_payment_methods")
        .select("id, stripe_payment_method_id, card_brand, card_last4, card_exp_month, card_exp_year, card_country")
        .eq("user_id", userId).eq("kind", "card")
        .order("is_default", { ascending: false }).order("created_at", { ascending: false }).limit(1);
      const r = !error ? data?.[0] : null;
      if (!r?.stripe_payment_method_id) return null;
      const pmId = String(r.stripe_payment_method_id);
      lastPm = pmId;
      const country = cleanCountry(r.card_country) ?? cleanCountry(((await paymentMethod(pmId))?.card as Row | undefined)?.country);
      return { id: String(r.id), paymentMethodId: pmId, brand: String(r.card_brand ?? ""), last4: String(r.card_last4 ?? ""), expMonth: r.card_exp_month ?? null, expYear: r.card_exp_year ?? null, country };
    },
    getCustomerId: customerId,
    // Titular = o próprio cliente: e-mail confirmado do Auth + dados do Customer do Stripe (nome, telefone, endereço, CPF/CNPJ).
    getRegistrant: async (): Promise<Partial<Registrant>> => {
      const { data: auth } = await admin.auth.admin.getUserById(userId);
      const email = auth?.user?.email_confirmed_at ? String(auth.user.email ?? "") : "";
      const { data: profile } = await admin.from("profiles").select("display_name").eq("id", userId).maybeSingle();
      const out: Partial<Registrant> = { email, name: String(profile?.display_name ?? "").trim() || undefined };
      const cus = stripeKey ? await customerId() : null;
      if (cus) {
        const c = await stripeGet(stripeKey, `/customers/${cus}?expand[]=tax_ids`).catch(() => null);
        const a = (c?.address ?? {}) as Row;
        if (typeof c?.name === "string" && c.name.trim()) out.name = c.name.trim();
        if (typeof c?.phone === "string" && c.phone) out.phone = c.phone.replace(/\D/g, "");
        if (a.line1) out.address1 = String(a.line1);
        if (a.line2) out.address2 = String(a.line2);
        if (a.city) out.city = String(a.city);
        if (a.state) out.state = String(a.state);
        if (a.postal_code) out.postalCode = String(a.postal_code);
        if (a.country) out.country = String(a.country);
        const tax = ((c?.tax_ids as Row | undefined)?.data as Row[] | undefined)?.find((t) => t.type === "br_cpf" || t.type === "br_cnpj");
        if (tax?.value) out.taxId = String(tax.value).replace(/\D/g, "");
      }
      return out;
    },
    saveRegistrant: stripeKey ? async (_u, f) => {
      const cus = await customerId();
      if (!cus) return false;
      const p = new URLSearchParams();
      if (f.name) p.set("name", f.name);
      if (f.phone) p.set("phone", `+${f.phoneCountryCode || "55"}${f.phone}`);
      const addr: Array<[keyof Registrant, string]> = [["address1", "line1"], ["address2", "line2"], ["city", "city"], ["state", "state"], ["postalCode", "postal_code"], ["country", "country"]];
      for (const [k, sk] of addr) if (f[k]) p.set(`address[${sk}]`, String(f[k]));
      const okCustomer = [...p.keys()].length ? await stripePost(stripeKey, `/customers/${cus}`, p) : true;
      if (f.taxId) await stripePost(stripeKey, `/customers/${cus}/tax_ids`, new URLSearchParams({ type: f.taxId.length === 14 ? "br_cnpj" : "br_cpf", value: f.taxId }));
      return okCustomer;
    } : undefined,
    guideUrl: (d) => guideLink(domainDeskUrlFrom(env), d),
    log: (e) => {
      void admin.from("connector_activity_logs").insert({
        user_id: e.userId, connector_slug: "vertal_domain_buy", event_type: `domain_buy_${e.op || "op"}`,
        message: `${e.op} ${e.outcome} ${e.domain ?? ""}`.trim().slice(0, 300), status: /declined|failed|cap|unavailable/.test(e.outcome) ? "error" : "success",
        metadata: { op: e.op, outcome: e.outcome, domain: e.domain ?? null, surface, live },
      }).then(({ error }: { error: { message: string } | null }) => { if (error) console.warn("[vertal-domain-buy] log:", error.message); });
    },
  };
}

// ---------------------------------------------------------------------------
// Rota do cartão (creative-router)
// ---------------------------------------------------------------------------

const SURFACES: DomainBuySurface[] = ["chat", "code", "builder"];

export async function domainBuyEdge(
  user: { id: string; email?: string | null },
  raw: unknown,
  ctx: {
    env: Env; admin: Admin;
    rateLimit: (userId: string, bucket: string, opts: { max: number; windowSeconds: number; userEmail: string | null }) => Promise<{ ok: boolean; error?: string }>;
    json: (status: number, body: unknown) => Response;
    /** Cabeçalho cf-ipcountry do pedido (moeda: 3º na ordem). */
    requestCountry?: string | null;
  },
): Promise<Response> {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const surface = SURFACES.includes(body.surface as DomainBuySurface) ? body.surface as DomainBuySurface : "chat";
  const deps = await domainBuyDeps(ctx.env, ctx.admin, user.id, surface, { requestCountry: ctx.requestCountry });
  if (!deps) return ctx.json(404, { error: "off" });
  const limit = await ctx.rateLimit(user.id, "vertal_domain_buy", { max: 20, windowSeconds: 60, userEmail: user.email ?? null });
  if (!limit.ok) return ctx.json(429, { error: limit.error ?? "rate_limit_exceeded" });
  const out = await runDomainBuyRequest(deps, surface, user.id, body).catch((e) => {
    console.error("[vertal-domain-buy]", e instanceof Error ? e.message : e);
    return { status: 500, body: { ok: false, error: "unavailable" } };
  });
  return ctx.json(out.status, out.body);
}

// ---------------------------------------------------------------------------
// Turnos sem modelo (chat, Vibe Code, builder)
// ---------------------------------------------------------------------------

const SUGGESTED_RE = /(?:Sugiro|I suggest|Te sugiero)\s+\*\*([a-z0-9.-]+\.[a-z.]{2,})\*\*/i;
const PLAIN_SUGGESTED_RE = /(?:Sugiro|I suggest|Te sugiero)\s+([a-z0-9.-]+\.[a-z.]{2,}):/i;

/** Qual pedido de domínio é este? offer = cotar e oferecer; prepare = o cliente disse "compre" à oferta anterior. */
export function domainBuyIntent(lastUserText: string, previousAssistant: string, opts: { strict?: boolean } = {}): { kind: "offer" } | { kind: "prepare"; domain: string } | null {
  const text = String(lastUserText ?? "").split(/\n\nAttached files:/)[0];
  if (isBuyForMeReply(text) && OFFER_MARK_RE.test(previousAssistant ?? "")) {
    const domain = normalizeBuyDomain(domainFromText(text)) ?? normalizeBuyDomain(SUGGESTED_RE.exec(previousAssistant)?.[1]);
    if (domain) return { kind: "prepare", domain };
  }
  // strict (flags do Laércio: VERTAL_PERSONA_V3_* / VERTAL_KYC_HANDOFF_*): abrir/agir num link vai para o Navigator;
  // o cartão só sai para comprar, registrar ou consultar um domínio. Fora da flag: o detector de sempre.
  if (domainAsk(text, opts.strict === true, isDomainPurchase)) return { kind: "offer" };
  return null;
}

async function quoteOffer(deps: DomainBuyDeps, userId: string, surface: DomainBuySurface, text: string, lang: BuyLang, projectName: string | null): Promise<DomainBuyOffer | null> {
  const out = await runDomainBuyRequest(deps, surface, userId, {
    op: "quote", lang, domain: domainFromText(text), name: projectNameFromText(text) ?? projectName ?? "", projectName: projectName ?? projectNameFromText(text) ?? "",
  }).catch(() => null);
  return out?.body?.offer ? out.body.offer as DomainBuyOffer : null;
}

/** Vertal Chat (creative-router, 1ª rodada). null = segue o fluxo de sempre. */
export async function domainBuyChatTurn(input: { env: Env; admin: Admin; userId: string; messages: Array<{ role: string; content: string }>; requestCountry?: string | null; strictRouting?: boolean }): Promise<{ reply: string; actions: Array<Record<string, unknown>> } | null> {
  const users = input.messages.filter((m) => m.role === "user");
  const last = users[users.length - 1]?.content ?? "";
  const prevAssistant = [...input.messages].reverse().find((m) => m.role === "assistant")?.content ?? "";
  const intent = domainBuyIntent(last, prevAssistant, { strict: input.strictRouting });
  if (!intent) return null;
  const deps = await domainBuyDeps(input.env, input.admin, input.userId, "chat", { requestCountry: input.requestCountry });
  if (!deps) return null;
  const lang = detectLang(last) as BuyLang;
  if (intent.kind === "prepare") {
    return { reply: buyText(lang).opened(intent.domain), actions: [{ tool: "domain_buy", op: "prepare", domain: intent.domain, lang }] };
  }
  const offer = await quoteOffer(deps, input.userId, "chat", last, lang, null);
  if (!offer) return null; // registro fora do ar: o chat responde como antes (guia)
  return { reply: offerReply(offer), actions: offer.suggested ? [{ tool: "domain_buy", op: "offer", offer }] : [] };
}

type Send = (event: Record<string, unknown>) => void;

/** Vibe Code (vibe-code-agent). Devolve o texto da resposta (o motor grava a mensagem com os passos) ou null. */
export async function domainBuyVibeTurn(input: {
  env: Env; admin: Admin; userId: string; origin: string; prompt: string; projectId: string | null;
  lastMessages: Array<{ role?: unknown; content?: unknown; steps?: unknown }>; send: Send;
  /** Cabeçalho cf-ipcountry (moeda: 3º na ordem). */
  requestCountry?: string | null;
  /** Flags do Laércio: roteamento estrito link → Navigator (ver navigatorIntentRouting.ts). */
  strictRouting?: boolean;
}): Promise<string | null> {
  if (input.origin === "vertal_chat") return null; // pedido delegado pelo chat: o chat cuida do domínio
  const prevAssistant = input.lastMessages.find((m) => m?.role === "assistant"); // mais nova primeiro
  const prevText = typeof prevAssistant?.content === "string" ? prevAssistant.content : "";
  const pendingStep = Array.isArray(prevAssistant?.steps)
    ? (prevAssistant!.steps as Array<Record<string, unknown>>).find((s) => s?.kind === "domain_buy")
    : null;
  // "sim" ou "compre" depois do cartão: a resposta agora é texto puro (sem a marca **Comprar pra mim**), então o passo
  // domain_buy da mensagem anterior é o que diz que havia uma oferta aberta.
  const typedYes = !!pendingStep && (isExplicitYes(input.prompt) || isBuyForMeReply(String(input.prompt ?? "").split(/\n\nAttached files:/)[0]));
  const intent = typedYes
    ? { kind: "prepare" as const, domain: normalizeBuyDomain(domainFromText(input.prompt)) ?? normalizeBuyDomain(((pendingStep!.domainBuy ?? {}) as Row).domain) ?? normalizeBuyDomain(SUGGESTED_RE.exec(prevText)?.[1]) ?? normalizeBuyDomain(PLAIN_SUGGESTED_RE.exec(prevText)?.[1]) ?? "" }
    : domainBuyIntent(input.prompt, prevText, { strict: input.strictRouting });
  if (!intent || (intent.kind === "prepare" && !intent.domain)) return null;
  const deps = await domainBuyDeps(input.env, input.admin, input.userId, "code", { requestCountry: input.requestCountry });
  if (!deps) return null;
  const lang = detectLang(input.prompt) as BuyLang;
  let projectName: string | null = null;
  if (input.projectId) {
    const { data } = await input.admin.from("projects").select("title").eq("id", input.projectId).eq("user_id", input.userId).maybeSingle();
    projectName = typeof data?.title === "string" && data.title.trim() ? data.title.trim().slice(0, 60) : null;
  }
  const t = buyText(lang);
  let reply: string;
  if (intent.kind === "prepare") {
    // "compre"/"sim" digitado só reabre o cartão do pedido: quem cobra é o toque em Aprovar (pedido do Laércio, 14:02).
    input.send({ kind: "domain_buy", status: "success", title: `Pedido de ${intent.domain}`, detail: plainBuyText(t.tapToApprove(intent.domain)), domainBuy: { op: "prepare", domain: intent.domain, lang, projectName } });
    reply = plainBuyText(typedYes ? t.tapToApprove(intent.domain) : t.opened(intent.domain)); // Vibe Code mostra texto puro
  } else {
    const offer = await quoteOffer(deps, input.userId, "code", input.prompt, lang, projectName);
    if (!offer) return null;
    input.send({
      kind: "domain_buy", status: "success",
      title: offer.suggested ? `Domínio livre: ${offer.suggested}` : "Nenhuma variação livre",
      detail: offer.suggested ?? "", domainBuy: { op: "offer", offer, domain: offer.suggested, lang, projectName },
    });
    reply = plainBuyText(offerReply(offer)); // Vibe Code mostra texto puro (sem ** nem [rótulo](link) crus)
  }
  input.send({ kind: "reply", status: "success", title: "Resposta do agente", detail: reply });
  input.send({ kind: "done", status: "success", title: "Concluído" });
  return reply;
}

/** /builder (generate-code): oferta em texto, com "Comprar pra mim →" abrindo o cartão no Vertal Chat. */
export async function domainBuyBuilderTurn(env: Env, admin: Admin, userId: string, lastUserText: string, requestCountry?: string | null): Promise<string | null> {
  const text = String(lastUserText ?? "").split(/\n\nAttached files:/)[0];
  if (!isDomainPurchase(text)) return null;
  const deps = await domainBuyDeps(env, admin, userId, "builder", { requestCountry });
  if (!deps) return null;
  const lang = detectLang(text) as BuyLang;
  const offer = await quoteOffer(deps, userId, "builder", text, lang, null);
  if (!offer) return null;
  return offerReply(offer, { buyForMeLink: offer.suggested ? chatBuyLink(offer.suggested) : null })
    .replace(`**${BUY_FOR_ME_LABEL[lang]}**`, `**${BUY_FOR_ME_LABEL[lang]} →**`);
}

/** VERTAL Code AI (vertal-code-ai): {action:"domain_buy", op, …}. Cobrança só com approved:true (ou "sim" digitado com VERTAL_DOMAIN_BUY_CODE_TYPED_YES). */
export async function domainBuyCodeAiEdge(userId: string, body: unknown, env: Env, admin: Admin, requestCountry?: string | null): Promise<{ status: number; body: Record<string, unknown> }> {
  const deps = await domainBuyDeps(env, admin, userId, "code", { requestCountry });
  if (!deps) return { status: 404, body: { ok: false, error: "off" } };
  return await runDomainBuyRequest(deps, "code", userId, body).catch(() => ({ status: 500, body: { ok: false, error: "unavailable" } }));
}
