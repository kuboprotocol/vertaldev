/**
 * Ligação Deno do Vertal Agent Pay (fica fora dos arquivos do motor: lá entra só uma linha marcada AGENT_PAY por ponto).
 *
 *  - agentPayEdge        creative-router {tool:"agent_pay", agent_pay:{op, surface, …}} — o cartão do pedido chama aqui.
 *  - agentPayChatTurn    Vertal Chat: pedido de compra numa loja ligada responde na hora (sem modelo) e abre o cartão.
 *  - agentPayVibeTurn    Vibe Code: idem; o cartão aparece na mensagem (passo kind "agent_pay").
 *
 * Flag desligada ou conta fora da lista → todas devolvem null/404 sem tocar no banco nem na rede.
 */
import { detectLang } from "../vertalPersonaV21.ts";
import { isExplicitYes } from "../vertalDns/core.ts";
import { cleanCountry } from "../vertalDomainBuy/currency.ts";
import { loadDomainBuyConfig } from "../vertalDomainBuy/core.ts";
import { rateFor, usdRates } from "../vertalDomainBuy/fx.ts";
import {
  agentPayAllowed, agentPaySealSecretFrom, loadAgentPayConfig, PAY_MARK_RE, payIntentFromText, plainPayText, preparingReply, tapToPayReply,
  type AgentPayConfig, type AgentPaySurface, type PayLang, type RequestedItem,
} from "./core.ts";
import { MemoryPayLedger, type PayLedger, type PayOrder, type PayOrderPatch, type PayOrderStatus } from "./ledger.ts";
import { merchantFor } from "./merchants.ts";
import { SimulatedPayGateway, StripeTestGateway, type SavedPayCard } from "./payments.ts";
import { runAgentPayRequest, type AgentPayDeps } from "./server.ts";

type Env = Record<string, string | undefined>;
// deno-lint-ignore no-explicit-any
type Admin = any;
type Row = Record<string, unknown>;

// ---------------------------------------------------------------------------
// Livro de pedidos no Supabase (tabela proposta; sem ela fica em memória — serve só para o modo de teste)
// ---------------------------------------------------------------------------

const TABLE = "vertal_agent_pay_orders";
const memoryLedger = new MemoryPayLedger();

function toOrder(r: Row): PayOrder {
  return {
    id: String(r.id), userId: String(r.user_id), idempotencyKey: String(r.idempotency_key), surface: String(r.surface ?? ""),
    merchant: String(r.merchant ?? ""), merchantName: String(r.merchant_name ?? ""), summary: String(r.summary ?? ""),
    amountMinor: Number(r.amount_minor ?? 0), currency: /^[A-Z]{3}$/.test(String(r.currency)) ? String(r.currency) : "USD",
    usdCents: Number(r.amount_usd_cents ?? 0), status: String(r.status) as PayOrderStatus, attempt: Number(r.attempt ?? 1),
    attemptAt: Date.parse(String(r.attempt_at ?? "")) || 0, paymentReference: (r.payment_reference as string | null) ?? null,
    cardBrand: String(r.card_brand ?? ""), cardLast4: String(r.card_last4 ?? ""), sandbox: r.sandbox === true,
    error: (r.error as string | null) ?? null, createdAt: Date.parse(String(r.created_at ?? "")) || 0,
  };
}

class SupabasePayLedger implements PayLedger {
  readonly durable = true;
  constructor(private readonly db: Admin) {}
  async findByKey(userId: string, key: string) {
    const { data, error } = await this.db.from(TABLE).select("*").eq("user_id", userId).eq("idempotency_key", key).maybeSingle();
    if (error) throw new Error(error.message);
    return data ? toOrder(data) : null;
  }
  async insert(o: Omit<PayOrder, "id" | "createdAt">) {
    const { data, error } = await this.db.from(TABLE).insert({
      user_id: o.userId, idempotency_key: o.idempotencyKey, surface: o.surface, merchant: o.merchant, merchant_name: o.merchantName,
      summary: o.summary, amount_minor: o.amountMinor, currency: o.currency, amount_usd_cents: o.usdCents, status: o.status,
      attempt: o.attempt, attempt_at: new Date(o.attemptAt).toISOString(), payment_reference: o.paymentReference,
      card_brand: o.cardBrand, card_last4: o.cardLast4, sandbox: o.sandbox, error: o.error,
    }).select("*").single();
    if (error) {
      if (error.code === "23505") return null; // chave repetida: outro toque ganhou
      throw new Error(error.message);
    }
    return toOrder(data);
  }
  async update(id: string, patch: PayOrderPatch, fromStatuses?: PayOrderStatus[]) {
    const row: Row = { updated_at: new Date().toISOString() };
    if (patch.status) row.status = patch.status;
    if (patch.attempt !== undefined) row.attempt = patch.attempt;
    if (patch.attemptAt !== undefined) row.attempt_at = new Date(patch.attemptAt).toISOString();
    if (patch.paymentReference !== undefined) row.payment_reference = patch.paymentReference;
    if (patch.error !== undefined) row.error = patch.error?.slice(0, 300) ?? null;
    let q = this.db.from(TABLE).update(row).eq("id", id);
    if (fromStatuses?.length) q = q.in("status", fromStatuses);
    const { data, error } = await q.select("id");
    if (error) throw new Error(error.message);
    return Array.isArray(data) && data.length > 0;
  }
  async spentUsdCents(sinceMs: number, userId: string, sandbox: boolean) {
    const { data, error } = await this.db.from(TABLE).select("amount_usd_cents")
      .eq("user_id", userId).eq("sandbox", sandbox)
      .in("status", ["charging", "needs_authentication", "verifying", "paid"])
      .gte("created_at", new Date(sinceMs).toISOString());
    if (error) throw new Error(error.message);
    return (data ?? []).reduce((s: number, r: Row) => s + Number(r.amount_usd_cents ?? 0), 0);
  }
  async history(userId: string, limit: number) {
    const { data, error } = await this.db.from(TABLE).select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(limit);
    if (error) throw new Error(error.message);
    return (data ?? []).map(toOrder);
  }
}

let ledgerProbe: { at: number; ok: boolean } | null = null;
async function ledgerFor(admin: Admin): Promise<PayLedger> {
  const now = Date.now();
  if (!ledgerProbe || now - ledgerProbe.at > 60_000) {
    const { error } = await admin.from(TABLE).select("id", { head: true, count: "exact" }).limit(1);
    ledgerProbe = { at: now, ok: !error };
  }
  return ledgerProbe.ok ? new SupabasePayLedger(admin) : memoryLedger;
}

// ---------------------------------------------------------------------------
// Dependências
// ---------------------------------------------------------------------------

/** Cartões de teste do Stripe (modo stripe_test): bandeira + final para o cartão do pedido. */
export const TEST_CARDS: Record<string, { brand: string; last4: string }> = {
  pm_card_visa: { brand: "visa", last4: "4242" },
  pm_card_mastercard: { brand: "mastercard", last4: "4444" },
  pm_card_chargeDeclinedIncorrectCvc: { brand: "visa", last4: "0127" },
  pm_card_authenticationRequired: { brand: "visa", last4: "3184" },
};

async function stripeGet(key: string, path: string): Promise<Row | null> {
  const res = await fetch(`https://api.stripe.com/v1${path}`, { headers: { authorization: `Bearer ${key}`, "stripe-version": "2024-06-20" }, signal: AbortSignal.timeout(10_000) });
  return res.ok ? await res.json() as Row : null;
}

/** Monta as dependências. `null` = flag desligada para a conta (nada é lido). */
export async function agentPayDeps(env: Env, admin: Admin, userId: string, surface: AgentPaySurface, opts: { requestCountry?: string | null; clientTimeZone?: string | null } = {}): Promise<AgentPayDeps | null> {
  const cfg = loadAgentPayConfig(env);
  if (!agentPayAllowed(cfg, userId, surface)) return null;
  const ledger = await ledgerFor(admin).catch(() => memoryLedger);
  const stripeTest = cfg.mode === "stripe_test" && cfg.stripeTestKey ? new StripeTestGateway(cfg.stripeTestKey, (u, i) => fetch(u, i)) : null;
  // A chave de produção só LÊ o país do cliente (moeda), como a compra de domínio. Nunca cobra: a fase 1 é simulada ou teste.
  const readKey = String(env.STRIPE_SECRET_KEY ?? "").trim();
  const customerId = async (): Promise<string | null> => {
    const { data } = await admin.from("profiles").select("stripe_customer_id").eq("id", userId).maybeSingle();
    return typeof data?.stripe_customer_id === "string" && data.stripe_customer_id ? data.stripe_customer_id : null;
  };
  const domainCfg = loadDomainBuyConfig(env); // só lê a lista de moedas aceitas e os câmbios de reserva
  return {
    cfg,
    gateway: stripeTest ?? new SimulatedPayGateway(),
    ledger,
    sealSecret: agentPaySealSecretFrom(env),
    currencies: domainCfg.currencies,
    publishableKey: stripeTest ? cfg.stripeTestPublishableKey : null,
    requestCountry: cleanCountry(opts.requestCountry),
    clientTimeZone: opts.clientTimeZone ?? null,
    fxRate: async (c) => rateFor(c, await usdRates((u, i) => fetch(u, i), Date.now()).catch(() => null), domainCfg.fxOverrides),
    getCustomerId: customerId,
    getCustomerCountry: async () => {
      if (stripeTest || !readKey) return null;
      const cus = await customerId().catch(() => null);
      if (!cus) return null;
      const c = await stripeGet(readKey, `/customers/${cus}`).catch(() => null);
      return cleanCountry((c?.address as Row | undefined)?.country) ?? cleanCountry(((c?.shipping as Row | undefined)?.address as Row | undefined)?.country);
    },
    // Cofre de cartões do Vertal Dev (Carteira do perfil / Vertal Vibe Pay): o padrão primeiro, depois o mais novo.
    // No modo stripe_test o cartão é o de teste do Stripe (os cartões do cofre são reais e nunca entram num teste).
    getCard: async (): Promise<SavedPayCard | null> => {
      if (stripeTest) {
        const t = TEST_CARDS[cfg.testPaymentMethod] ?? { brand: "visa", last4: "····" };
        return { id: "test", paymentMethodId: cfg.testPaymentMethod, brand: t.brand, last4: t.last4, expMonth: null, expYear: null, country: "US" };
      }
      const { data, error } = await admin.from("wallet_payment_methods")
        .select("id, stripe_payment_method_id, card_brand, card_last4, card_exp_month, card_exp_year, card_country")
        .eq("user_id", userId).eq("kind", "card")
        .order("is_default", { ascending: false }).order("created_at", { ascending: false }).limit(1);
      const r = !error ? data?.[0] : null;
      if (!r?.stripe_payment_method_id) return null;
      return {
        id: String(r.id), paymentMethodId: String(r.stripe_payment_method_id), brand: String(r.card_brand ?? ""), last4: String(r.card_last4 ?? ""),
        expMonth: r.card_exp_month ?? null, expYear: r.card_exp_year ?? null, country: cleanCountry(r.card_country),
      };
    },
    log: (e) => {
      void admin.from("connector_activity_logs").insert({
        user_id: e.userId, connector_slug: "vertal_agent_pay", event_type: `agent_pay_${e.op || "op"}`,
        message: `${e.op} ${e.outcome} ${e.merchant ?? ""}`.trim().slice(0, 300),
        status: /declined|cap|unavailable|cvc/.test(e.outcome) ? "error" : "success",
        metadata: { op: e.op, outcome: e.outcome, merchant: e.merchant ?? null, surface, mode: cfg.mode },
      }).then(({ error }: { error: { message: string } | null }) => { if (error) console.warn("[vertal-agent-pay] log:", error.message); });
    },
  };
}

// ---------------------------------------------------------------------------
// Rota do cartão (creative-router)
// ---------------------------------------------------------------------------

const SURFACES: AgentPaySurface[] = ["chat", "code"];

export async function agentPayEdge(
  user: { id: string; email?: string | null },
  raw: unknown,
  ctx: {
    env: Env; admin: Admin;
    rateLimit: (userId: string, bucket: string, opts: { max: number; windowSeconds: number; userEmail: string | null }) => Promise<{ ok: boolean; error?: string }>;
    json: (status: number, body: unknown) => Response;
    requestCountry?: string | null;
  },
): Promise<Response> {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const surface = SURFACES.includes(body.surface as AgentPaySurface) ? body.surface as AgentPaySurface : "chat";
  const deps = await agentPayDeps(ctx.env, ctx.admin, user.id, surface, { requestCountry: ctx.requestCountry });
  if (!deps) return ctx.json(404, { error: "off" });
  const limit = await ctx.rateLimit(user.id, "vertal_agent_pay", { max: 20, windowSeconds: 60, userEmail: user.email ?? null });
  if (!limit.ok) return ctx.json(429, { error: limit.error ?? "rate_limit_exceeded" });
  const out = await runAgentPayRequest(deps, surface, user.id, body).catch((e) => {
    console.error("[vertal-agent-pay]", e instanceof Error ? e.message : "error");
    return { status: 500, body: { ok: false, error: "unavailable" } };
  });
  return ctx.json(out.status, out.body);
}

// ---------------------------------------------------------------------------
// Turnos sem modelo (Vertal Chat, Vibe Code)
// ---------------------------------------------------------------------------

export type AgentPayIntent =
  | { kind: "propose"; merchant: string; items: RequestedItem[] }
  | { kind: "typed_yes" };

/** Qual pedido é este? propose = abrir o cartão do pedido; typed_yes = "sim" digitado depois do cartão (não cobra). */
export function agentPayIntent(cfg: AgentPayConfig, lastUserText: string, previousAssistant: string): AgentPayIntent | null {
  const text = String(lastUserText ?? "").split(/\n\nAttached files:/)[0];
  if (PAY_MARK_RE.test(previousAssistant ?? "") && isExplicitYes(text)) return { kind: "typed_yes" };
  return payIntentFromText(text, cfg);
}

function langOf(text: string): PayLang {
  return detectLang(text) as PayLang;
}

/** Vertal Chat (creative-router, 1ª rodada). null = segue o fluxo de sempre. */
export async function agentPayChatTurn(input: { env: Env; userId: string; messages: Array<{ role: string; content: string }> }): Promise<{ reply: string; actions: Array<Record<string, unknown>> } | null> {
  const cfg = loadAgentPayConfig(input.env);
  if (!agentPayAllowed(cfg, input.userId, "chat")) return null;
  const users = input.messages.filter((m) => m.role === "user");
  const last = users[users.length - 1]?.content ?? "";
  const prevAssistant = [...input.messages].reverse().find((m) => m.role === "assistant")?.content ?? "";
  const intent = agentPayIntent(cfg, last, prevAssistant);
  if (!intent) return null;
  const lang = langOf(last);
  // "sim" digitado: o cartão continua aberto na tela; só o toque em Pagar cobra.
  if (intent.kind === "typed_yes") return { reply: tapToPayReply(lang), actions: [] };
  const merchant = merchantFor(cfg, intent.merchant);
  if (!merchant) return null;
  return {
    reply: preparingReply(lang, merchant.name[lang]),
    actions: [{ tool: "agent_pay", op: "propose", merchant: intent.merchant, items: intent.items, lang }],
  };
}

type Send = (event: Record<string, unknown>) => void;

/** Vibe Code (vibe-code-agent). Devolve o texto da resposta (o motor grava a mensagem com os passos) ou null. */
export async function agentPayVibeTurn(input: {
  env: Env; userId: string; origin: string; prompt: string;
  lastMessages: Array<{ role?: unknown; content?: unknown; steps?: unknown }>; send: Send;
}): Promise<string | null> {
  if (input.origin === "vertal_chat") return null; // pedido delegado pelo chat: o chat cuida do pagamento
  const cfg = loadAgentPayConfig(input.env);
  if (!agentPayAllowed(cfg, input.userId, "code")) return null;
  const prevAssistant = input.lastMessages.find((m) => m?.role === "assistant"); // mais nova primeiro
  const prevText = typeof prevAssistant?.content === "string" ? prevAssistant.content : "";
  const pendingStep = Array.isArray(prevAssistant?.steps)
    ? (prevAssistant!.steps as Array<Record<string, unknown>>).find((s) => s?.kind === "agent_pay")
    : null;
  const lang = langOf(input.prompt);
  const text = String(input.prompt ?? "").split(/\n\nAttached files:/)[0];
  const finish = (merchantId: string, title: string, items: unknown, reply: string) => {
    input.send({ kind: "agent_pay", status: "success", title, detail: reply, agentPay: { op: "propose", merchant: merchantId, items, lang } });
    input.send({ kind: "reply", status: "success", title: "Resposta do agente", detail: reply });
    input.send({ kind: "done", status: "success", title: "Concluído" });
    return reply;
  };
  // "sim" digitado depois do cartão: reabre o mesmo pedido na mensagem nova e pede o toque (nunca cobra).
  if (pendingStep && isExplicitYes(text)) {
    const pay = (pendingStep.agentPay ?? {}) as Record<string, unknown>;
    const merchant = merchantFor(cfg, String(pay.merchant ?? ""));
    if (!merchant || !Array.isArray(pay.items)) return null;
    return finish(merchant.id, merchant.name[lang], pay.items, plainPayText(tapToPayReply(lang)));
  }
  const intent = agentPayIntent(cfg, text, prevText);
  if (!intent || intent.kind !== "propose") return null;
  const merchant = merchantFor(cfg, intent.merchant);
  if (!merchant) return null;
  return finish(merchant.id, merchant.name[lang], intent.items, plainPayText(preparingReply(lang, merchant.name[lang])));
}
