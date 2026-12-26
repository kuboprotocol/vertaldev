/**
 * Porta de servidor do Vertal Agent Pay (Vertal Chat e Vibe Code). PURO: banco, Stripe e relógio chegam injetados
 * (edge.ts liga as dependências; os testes usam versões em memória).
 *
 *   op "propose"  { merchant, items, lang }        → "needs_card" | "ready" (cartão do pedido + selo). Não cobra.
 *   op "pay"      { pending, approved, cvcToken? } → 1º toque cobra a tentativa 1; um toque depois de CVC recusado ou de
 *                                                    recusa abre UMA nova tentativa (até 3). Sempre exige approved === true.
 *   op "verify"   { pending }                      → pedido "verificando" (ou depois da autenticação do banco): consulta o
 *                                                    Stripe. Nunca cobra.
 *   op "history"  { lang }                         → últimos pedidos do cliente.
 *
 * Regras duras:
 *  - Nada é cobrado sem `approved === true` (o toque em "Pagar"). Um "sim" digitado nunca chega aqui como aprovação.
 *  - O selo (AES-GCM) prende usuário + superfície + loja + itens + valores + moeda + cartão e vence em 10 min.
 *  - Idempotência por tentativa (vap_<nonce>_a<n>, também no Stripe). Antes de QUALQUER nova tentativa a anterior é
 *    consultada; se ela pagou, o pedido fica pago e nada mais é cobrado. Uma tentativa cujo resultado não se estabeleceu
 *    é repetida com a MESMA chave (o Stripe devolve o resultado original em vez de cobrar de novo).
 *  - Trava otimista no livro: dois toques ao mesmo tempo não abrem duas tentativas.
 */
import {
  agentPayAllowed, attemptKey, cleanItems, convertLineUsdCents, MAX_ATTEMPTS, newNonce, openPayPending, payDoneLine, payError,
  RETRY_TTL_MS, sealPayPending,
  type AgentPayConfig, type AgentPaySurface, type PayErrorCode, type PayLang, type PayLine, type PayPending,
} from "./core.ts";
import { merchantFor } from "./merchants.ts";
import type { PayLedger, PayOrder, PayOrderStatus } from "./ledger.ts";
import { cardExpired, type IntentInfo, type PayGateway, type PayOutcome, type SavedPayCard } from "./payments.ts";
import { ensureMinimum, pricingFor, pricingNote, pricingRate, type Pricing } from "../vertalDomainBuy/core.ts";
import { countryFromTimeZone, formatMoney } from "../vertalDomainBuy/currency.ts";
import { rateFor } from "../vertalDomainBuy/fx.ts";

export interface AgentPayDeps {
  cfg: AgentPayConfig;
  gateway: PayGateway;
  ledger: PayLedger;
  sealSecret: string | null;
  getCard: (userId: string) => Promise<SavedPayCard | null>;
  /** Customer do Stripe do cliente (só fora do modo simulado e fora do cartão de teste). */
  getCustomerId: (userId: string) => Promise<string | null>;
  /** País do pedido (geolocalização), 3º na ordem da moeda. */
  requestCountry?: string | null;
  /** Fuso IANA do navegador, 4º na ordem da moeda. O do corpo vence. */
  clientTimeZone?: string | null;
  /** País do cliente no Stripe, 2º na ordem da moeda. */
  getCustomerCountry?: (userId: string) => Promise<string | null>;
  fxRate?: (currency: string) => Promise<{ rate: number; source: string } | null>;
  /** Moedas que a conta Stripe da Vertal aceita (a mesma lista da compra de domínio). */
  currencies: readonly string[];
  /** Chave pública para o campo do CVC (pk_test_ no modo stripe_test; null no simulado = a da Carteira). */
  publishableKey?: string | null;
  /** Janela da busca do Stripe: "não achei a tentativa" só vale depois dela (padrão 2 min). */
  verifyWindowMs?: number;
  now?: () => number;
  log?: (e: { userId: string; op: string; outcome: string; merchant?: string }) => void;
}

export interface AgentPayResponse {
  status: number;
  body: Record<string, unknown>;
}

const LANGS: PayLang[] = ["pt", "en", "es"];
const MONTH_MS = 30 * 24 * 60 * 60_000;
const DEFAULT_VERIFY_WINDOW_MS = 2 * 60_000;
const STALE_CHARGING_MS = 2 * 60_000;

const ok = (body: Record<string, unknown>): AgentPayResponse => ({ status: 200, body: { ok: true, ...body } });
function fail(status: number, lang: PayLang, code: PayErrorCode, extra: Record<string, unknown> = {}): AgentPayResponse {
  return { status, body: { ok: false, error: code, message: payError(lang, code), ...extra } };
}

function langOf(v: unknown): PayLang {
  return LANGS.includes(v as PayLang) ? (v as PayLang) : "pt";
}

function timeZoneOf(v: unknown): string | null {
  const t = typeof v === "string" ? v.trim() : "";
  return t && t.length <= 64 ? t : null;
}

/** Moeda pelo PAÍS do cliente: cartão salvo → cliente no Stripe → geolocalização → fuso do navegador → US$. Idioma nunca. */
async function pricingOf(deps: AgentPayDeps, userId: string, lang: PayLang, card: SavedPayCard | null, locale: unknown, timeZone: unknown): Promise<Pricing> {
  const cardCountry = card?.country ?? null;
  const customerCountry = !cardCountry && deps.getCustomerCountry ? await deps.getCustomerCountry(userId).catch(() => null) : null;
  return await pricingFor({
    lang, browserLocale: locale, currencies: deps.currencies, bufferPercent: deps.cfg.fxBufferPercent,
    hints: { cardCountry, customerCountry, requestCountry: deps.requestCountry ?? null, timeZoneCountry: countryFromTimeZone(timeZoneOf(timeZone) ?? deps.clientTimeZone) },
    rateOf: deps.fxRate ?? (async (c) => rateFor(c, null, {})),
  });
}

function money(minor: number, currency: string, locale: string | undefined, lang: PayLang): string {
  return formatMoney(minor, currency, locale || lang);
}

function orderSummary(p: Pick<PayPending, "lines">): string {
  return p.lines.map((l) => (l.qty > 1 ? `${l.qty} × ${l.label}` : l.label)).join(", ").slice(0, 200);
}

export async function runAgentPayRequest(deps: AgentPayDeps, surface: AgentPaySurface, userId: string, raw: unknown): Promise<AgentPayResponse> {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const lang = langOf(body.lang);
  if (!agentPayAllowed(deps.cfg, userId, surface)) return fail(404, lang, "off");
  const now = deps.now ?? (() => Date.now());
  const op = String(body.op ?? "");
  const log = (outcome: string, merchant?: string) => deps.log?.({ userId, op, outcome, ...(merchant ? { merchant } : {}) });

  if (op === "propose") {
    const merchant = merchantFor(deps.cfg, String(body.merchant ?? "").trim().toLowerCase());
    if (!merchant) return fail(404, lang, "unknown_merchant");
    const items = cleanItems(body.items);
    if (!items.length) return fail(400, lang, "invalid_input");
    const quote = merchant.quote(items, lang);
    if (!quote || !quote.lines.length) return fail(400, lang, "invalid_input");
    const sandbox = true; // fase 1: simulado ou Stripe em modo teste. Cobrança real = fase 2.
    if (!sandbox && !merchant.liveReady) return fail(409, lang, "merchant_not_ready");
    const usdCents = [...quote.lines, ...quote.fees].reduce((s, l) => s + l.usdCents, 0);
    if (usdCents > deps.cfg.maxOrderUsdCents) return fail(409, lang, "order_cap");
    const card = await deps.getCard(userId).catch(() => null);
    if (!card || cardExpired(card, new Date(now()))) {
      log(card ? "card_expired" : "needs_card", merchant.id);
      // Fase 1 (só teste): nunca manda o cliente salvar cartão (o formulário abriria o Stripe de produção). cardSetup=false.
      return ok({ status: "needs_card", cardSetup: false, ...(card ? { reason: "card_expired" } : {}), message: payError(lang, card ? "card_expired" : "unavailable") });
    }
    if (!deps.sealSecret) return fail(503, lang, "unavailable");
    const pricing = ensureMinimum(await pricingOf(deps, userId, lang, card, body.locale, body.timeZone ?? body.timezone), usdCents);
    const cur = pricing.choice.currency;
    const conv = (l: { label: string; qty: number; usdCents: number }): PayLine => ({ ...l, amountMinor: convertLineUsdCents(l.usdCents, cur, pricing.rate, pricing.bufferPercent) });
    const lines = quote.lines.map(conv);
    const fees = quote.fees.map(conv);
    const totalMinor = [...lines, ...fees].reduce((s, l) => s + l.amountMinor, 0);
    const merchantName = merchant.name[lang];
    const pending = await sealPayPending(deps.sealSecret, {
      userId, surface, merchant: merchant.id, merchantName, items, lines, fees, totalMinor, currency: cur, usdCents,
      country: pricing.choice.country, fxRate: pricingRate(pricing), fxSource: pricing.rateSource, locale: pricing.locale,
      paymentMethodId: card.paymentMethodId, cardId: card.id, cardBrand: card.brand, cardLast4: card.last4,
      sandbox, mode: deps.gateway.kind, nonce: newNonce(),
    }, now());
    log("ready", merchant.id);
    return ok({
      status: "ready",
      pending,
      order: {
        merchant: merchant.id, merchantName,
        lines: lines.map(({ label, qty, amountMinor }) => ({ label, qty, amountMinor })),
        fees: fees.map(({ label, qty, amountMinor }) => ({ label, qty, amountMinor })),
        totalMinor, currency: cur, locale: pricing.locale, country: pricing.choice.country,
        card: { brand: card.brand, last4: card.last4 }, sandbox, currencyNote: pricingNote(lang, pricing),
      },
    });
  }

  if (op === "history") {
    const rows = await deps.ledger.history(userId, 20).catch(() => [] as PayOrder[]);
    return ok({
      status: "ok",
      orders: rows.map((o) => ({
        merchantName: o.merchantName, summary: o.summary, amount: money(o.amountMinor, o.currency, undefined, lang), status: o.status,
        createdAt: new Date(o.createdAt).toISOString(), card: { brand: o.cardBrand, last4: o.cardLast4 }, sandbox: o.sandbox,
      })),
      durable: deps.ledger.durable,
    });
  }

  if (op === "pay" || op === "verify") {
    if (!deps.sealSecret) return fail(503, lang, "unavailable");
    const p = await openPayPending(deps.sealSecret, body.pending, userId, surface, now(), RETRY_TTL_MS);
    if (!p) return fail(400, lang, "confirmation_expired");
    if (!p.sandbox && !deps.ledger.durable) return fail(503, lang, "ledger_unavailable");
    if (p.mode !== deps.gateway.kind) return fail(409, lang, "confirmation_expired");
    const ctx = new PayCtx(deps, p, lang, now, log, surface);
    const existing = await deps.ledger.findByKey(userId, p.nonce).catch(() => null);
    if (op === "verify") return existing ? await ctx.verify(existing) : fail(400, lang, "confirmation_expired");

    // Só o toque em "Pagar" manda approved:true. Qualquer outra coisa não cobra.
    if (body.approved !== true) {
      log("not_approved", p.merchant);
      return ok({ status: "declined" });
    }
    const cvcToken = typeof body.cvcToken === "string" && /^[A-Za-z0-9_]{3,120}$/.test(body.cvcToken) ? body.cvcToken : null;
    if (!existing) return await ctx.first();
    return await ctx.again(existing, cvcToken);
  }

  return fail(400, lang, "invalid_input");
}

class PayCtx {
  constructor(
    private readonly deps: AgentPayDeps,
    private readonly p: PayPending,
    private readonly lang: PayLang,
    private readonly now: () => number,
    private readonly log: (outcome: string, merchant?: string) => void,
    private readonly surface: AgentPaySurface,
  ) {}

  private scenario() {
    if (this.deps.gateway.kind !== "simulated") return undefined;
    return merchantFor(this.deps.cfg, this.p.merchant)?.testScenario?.(this.p.items);
  }

  private paidBody(o: Pick<PayOrder, "sandbox">) {
    const p = this.p;
    return {
      status: "paid",
      message: payDoneLine(this.lang, { merchantName: p.merchantName, amount: money(p.totalMinor, p.currency, p.locale, this.lang), cardBrand: p.cardBrand, cardLast4: p.cardLast4, sandbox: o.sandbox }),
      sandbox: o.sandbox,
    };
  }

  private async cardStillSame(): Promise<boolean> {
    const card = await this.deps.getCard(this.p.userId).catch(() => null);
    return !!card && card.paymentMethodId === this.p.paymentMethodId;
  }

  /** Primeiro toque: cria o pedido e cobra a tentativa 1. */
  async first(): Promise<AgentPayResponse> {
    const { deps, p, lang, now } = this;
    if (!(p.exp > now())) return fail(400, lang, "confirmation_expired"); // pedido novo: só com o selo dentro dos 10 min
    if (!(await this.cardStillSame())) return fail(409, lang, "card_changed");
    // Livro fora do ar não é "limite do mês": nada é cobrado e a mensagem diz a verdade.
    const spent = await deps.ledger.spentUsdCents(now() - MONTH_MS, p.userId, p.sandbox).catch(() => null);
    if (spent === null) {
      this.log("ledger_unavailable", p.merchant);
      return fail(503, lang, "ledger_unavailable");
    }
    if (spent + p.usdCents > deps.cfg.userCapUsdCents) {
      this.log("user_cap", p.merchant);
      return fail(409, lang, "user_cap");
    }
    const order = await deps.ledger.insert({
      userId: p.userId, idempotencyKey: p.nonce, surface: this.surface, merchant: p.merchant, merchantName: p.merchantName,
      summary: orderSummary(p), amountMinor: p.totalMinor, currency: p.currency, usdCents: p.usdCents, status: "charging",
      attempt: 1, attemptAt: now(), paymentReference: null, cardBrand: p.cardBrand, cardLast4: p.cardLast4, sandbox: p.sandbox, error: null,
    }).catch(() => null);
    if (!order) {
      // Outro toque ganhou a corrida: devolve o estado dele, nunca cobra de novo.
      const again = await deps.ledger.findByKey(p.userId, p.nonce).catch(() => null);
      return again ? this.stateOf(again) : fail(503, lang, "ledger_unavailable");
    }
    return await this.attempt(order, 1, null);
  }

  /** Toque num pedido que já existe (CVC, recusa, incerto, clique duplo). */
  async again(o: PayOrder, cvcToken: string | null): Promise<AgentPayResponse> {
    const { deps, p, lang, now } = this;
    if (o.status === "paid") return ok(this.paidBody(o));
    if (o.status === "charging" && now() - o.attemptAt < STALE_CHARGING_MS) return fail(409, lang, "in_progress");
    if (o.status === "charging" || o.status === "verifying" || o.status === "needs_authentication") {
      // Resultado ainda não estabelecido: verifica e NÃO cobra neste toque.
      return await this.verify(o);
    }
    // needs_cvc / failed → antes de tentar de novo, confirma que a tentativa anterior não pagou.
    let prev: IntentInfo | null;
    try {
      prev = await this.lookup(o);
    } catch {
      return await this.toVerifying(o, "lookup_failed");
    }
    if (prev && prev.status === "succeeded" && this.matches(prev)) {
      await deps.ledger.update(o.id, { status: "paid", paymentReference: prev.reference, error: null });
      this.log("paid_on_check", p.merchant);
      return ok(this.paidBody(o));
    }
    const reuse = o.error === "uncertain_not_found";
    const next = reuse ? o.attempt : o.attempt + 1;
    if (next > MAX_ATTEMPTS) return fail(409, lang, "too_many_attempts");
    if (o.status === "needs_cvc" && !cvcToken) return ok(this.needsCvcBody(o.attempt));
    if (!(await this.cardStillSame())) return fail(409, lang, "card_changed");
    const locked = await deps.ledger.update(o.id, { status: "charging", attempt: next, attemptAt: now(), paymentReference: null, error: null }, [o.status]).catch(() => false);
    if (!locked) return fail(409, lang, "in_progress");
    return await this.attempt({ ...o, attempt: next, attemptAt: now() }, next, o.status === "needs_cvc" ? cvcToken : null);
  }

  /** Uma tentativa de cobrança (chave vap_<nonce>_a<n>). */
  private async attempt(o: PayOrder, n: number, cvcToken: string | null): Promise<AgentPayResponse> {
    const { deps, p, lang } = this;
    const key = attemptKey(p.nonce, n);
    const customerId = deps.gateway.kind === "simulated" || p.cardId === "test" ? null : await deps.getCustomerId(p.userId).catch(() => null);
    const outcome: PayOutcome = await deps.gateway.charge({
      customerId, paymentMethodId: p.paymentMethodId, amountMinor: p.totalMinor, currency: p.currency, idempotencyKey: key,
      description: `${p.merchantName}: ${orderSummary(p)}`,
      metadata: {
        product: "vertal_agent_pay", vertal_user_id: p.userId, merchant: p.merchant, vap_nonce: p.nonce, vap_attempt: key,
        surface: this.surface, usd_cents: String(p.usdCents), fx_rate: String(p.fxRate ?? 1), country: p.country ?? "",
      },
      cvcToken, testScenario: this.scenario(), attempt: n,
    }).catch((): PayOutcome => ({ status: "uncertain", reference: null, reason: "network" }));
    switch (outcome.status) {
      case "succeeded":
        await deps.ledger.update(o.id, { status: "paid", paymentReference: outcome.reference, error: null });
        this.log("paid", p.merchant);
        return ok(this.paidBody(o));
      case "requires_action":
        await deps.ledger.update(o.id, { status: "needs_authentication", paymentReference: outcome.reference });
        this.log("needs_authentication", p.merchant);
        return ok({ status: "needs_authentication", clientSecret: outcome.clientSecret, paymentMethodId: p.paymentMethodId, publishableKey: deps.publishableKey ?? null });
      case "declined":
        if (outcome.cvc) {
          await deps.ledger.update(o.id, { status: "needs_cvc", paymentReference: outcome.reference, error: "cvc" });
          this.log("needs_cvc", p.merchant);
          return ok(this.needsCvcBody(n));
        }
        await deps.ledger.update(o.id, { status: "failed", paymentReference: outcome.reference, error: `declined:${outcome.code}`.slice(0, 120) });
        this.log("card_declined", p.merchant);
        return fail(402, lang, "card_declined", { canRetry: n < MAX_ATTEMPTS });
      default:
        return await this.toVerifying(o, `uncertain:${outcome.reason}`, outcome.reference);
    }
  }

  private needsCvcBody(attempt: number) {
    const { deps, p, lang } = this;
    return {
      status: "needs_cvc", message: payError(lang, "needs_cvc"), card: { brand: p.cardBrand, last4: p.cardLast4 },
      attemptsLeft: Math.max(0, MAX_ATTEMPTS - attempt), publishableKey: deps.publishableKey ?? null, simulated: deps.gateway.kind === "simulated",
    };
  }

  private async toVerifying(o: PayOrder, why: string, reference: string | null = o.paymentReference): Promise<AgentPayResponse> {
    await this.deps.ledger.update(o.id, { status: "verifying", paymentReference: reference, error: why.slice(0, 120) }).catch(() => false);
    this.log("verifying", this.p.merchant);
    return ok({ status: "verifying", message: payError(this.lang, "verifying") });
  }

  /** IntentInfo da tentativa atual; null = não existe no Stripe; lança = não deu para consultar. */
  private async lookup(o: PayOrder): Promise<IntentInfo | null> {
    if (o.paymentReference) return await this.deps.gateway.retrieve(o.paymentReference);
    return await this.deps.gateway.findByAttempt(attemptKey(this.p.nonce, o.attempt), { testScenario: this.scenario(), attempt: o.attempt });
  }

  /** A cobrança achada é mesmo deste pedido? (o modo simulado não tem metadata real). */
  private matches(info: IntentInfo): boolean {
    if (this.deps.gateway.kind === "simulated") return true;
    return info.metadata?.vap_nonce === this.p.nonce && info.amountMinor === this.p.totalMinor && info.currency === this.p.currency;
  }

  /** Consulta o Stripe e acerta o status. Nunca cobra. */
  async verify(o: PayOrder): Promise<AgentPayResponse> {
    const { deps, p, lang, now } = this;
    const verifying = () => ok({ status: "verifying", message: payError(lang, "verifying") });
    if (!["verifying", "needs_authentication", "charging"].includes(o.status)) return this.stateOf(o);
    if (o.status === "charging" && now() - o.attemptAt < STALE_CHARGING_MS) return verifying();
    let info: IntentInfo | null;
    try {
      info = await this.lookup(o);
    } catch {
      return verifying();
    }
    const set = (status: PayOrderStatus, extra: Partial<PayOrder> = {}) => deps.ledger.update(o.id, { status, ...extra }, [o.status]).catch(() => false);
    if (info) {
      if (info.status === "succeeded") {
        if (!this.matches(info)) return verifying();
        await set("paid", { paymentReference: info.reference, error: null });
        this.log("paid_on_verify", p.merchant);
        return ok(this.paidBody(o));
      }
      if (info.status === "requires_action" && info.clientSecret) {
        await set("needs_authentication", { paymentReference: info.reference });
        return ok({ status: "needs_authentication", clientSecret: info.clientSecret, paymentMethodId: p.paymentMethodId, publishableKey: deps.publishableKey ?? null });
      }
      if (info.status === "processing" || info.status === "requires_action" || info.status === "requires_confirmation") return verifying();
      // requires_payment_method / canceled: a tentativa não pagou.
      if (info.lastErrorCode && /cvc/.test(info.lastErrorCode)) {
        await set("needs_cvc", { paymentReference: info.reference, error: "cvc" });
        return ok(this.needsCvcBody(o.attempt));
      }
      await set("failed", { paymentReference: info.reference, error: `declined:${info.lastErrorCode ?? info.status}`.slice(0, 120) });
      return fail(402, lang, "card_declined", { canRetry: o.attempt < MAX_ATTEMPTS });
    }
    if (now() - o.attemptAt < (deps.verifyWindowMs ?? DEFAULT_VERIFY_WINDOW_MS)) return verifying();
    // A tentativa não existe no Stripe depois da janela: nada foi cobrado. A próxima tentativa reusa a MESMA chave.
    await set("failed", { error: "uncertain_not_found" });
    this.log("uncertain_not_found", p.merchant);
    return fail(402, lang, "card_declined", { canRetry: true, notCharged: true });
  }

  private stateOf(o: PayOrder): AgentPayResponse {
    if (o.status === "paid") return ok(this.paidBody(o));
    if (o.status === "needs_cvc") return ok(this.needsCvcBody(o.attempt));
    if (o.status === "verifying" || o.status === "charging" || o.status === "needs_authentication") return ok({ status: "verifying", message: payError(this.lang, "verifying") });
    return fail(402, this.lang, "card_declined", { canRetry: o.attempt < MAX_ATTEMPTS });
  }
}
