/**
 * Cobrança do Vertal Agent Pay (PURO; rede só pelo `fetch` injetado).
 *
 * Cofre de cartões = o que já existe no Vertal Dev (Carteira do perfil / Vertal Vibe Pay, função `wallet`, tabela
 * wallet_payment_methods): aqui chega só a referência pm_… + bandeira + final. O número e o CVC nunca passam por aqui:
 * o CVC de uma nova tentativa vira um token no iframe do Stripe (cvc_update) e só o token chega ao servidor.
 *
 *  - SimulatedPayGateway (padrão): não chama o Stripe. Determinístico (sem memória entre instâncias): os cenários de teste
 *    (CVC recusado na 1ª tentativa; resposta perdida que na verdade passou) saem do número da tentativa.
 *  - StripeTestGateway (VERTAL_AGENT_PAY_MODE=stripe_test): PaymentIntent no Stripe em MODO TESTE. Recusa qualquer chave
 *    que não seja sk_test_/rk_test_ (cobrança real é fase 2, com PR e OK próprios).
 *
 * Resultado de uma tentativa:
 *  - succeeded        pago
 *  - requires_action  o banco pediu autenticação (3DS) no navegador
 *  - declined         recusado; `cvc=true` quando o motivo é o código de segurança
 *  - uncertain        não sabemos (rede caiu, Stripe 5xx/429, "processing", conflito de idempotência): o pedido vai para
 *                     "verificando" e o Stripe é consultado antes de qualquer nova tentativa.
 */
import type { TestScenario } from "./merchants.ts";

export interface SavedPayCard {
  /** id da linha em wallet_payment_methods (ou "test" no modo stripe_test) */
  id: string;
  paymentMethodId: string;
  brand: string;
  last4: string;
  expMonth: number | null;
  expYear: number | null;
  country?: string | null;
}

export type PayOutcome =
  | { status: "succeeded"; reference: string }
  | { status: "requires_action"; reference: string; clientSecret: string }
  | { status: "declined"; reference: string | null; code: string; cvc: boolean }
  | { status: "uncertain"; reference: string | null; reason: string };

export interface IntentInfo {
  reference: string;
  status: string;
  amountMinor: number;
  currency: string;
  metadata: Record<string, string>;
  lastErrorCode: string | null;
  /** Só quando o banco ainda espera a autenticação (3DS): para o cliente concluir de novo no navegador. */
  clientSecret?: string | null;
}

export interface ChargeInput {
  customerId: string | null;
  paymentMethodId: string;
  amountMinor: number;
  currency: string;
  idempotencyKey: string;
  description: string;
  metadata: Record<string, string>;
  /** Token do CVC (cvc_update) criado no iframe do Stripe; só numa nova tentativa depois de CVC recusado. */
  cvcToken?: string | null;
  /** Só no modo simulado: cenário de teste da loja. */
  testScenario?: TestScenario;
  attempt: number;
}

export interface PayGateway {
  readonly kind: "simulated" | "stripe_test";
  charge(input: ChargeInput): Promise<PayOutcome>;
  /** null = não existe; lança = não deu para consultar (nunca confundir os dois). */
  retrieve(reference: string): Promise<IntentInfo | null>;
  /** Procura a cobrança de uma tentativa pela metadata (quando a resposta se perdeu e não temos a referência). */
  findByAttempt(attemptKey: string, ctx?: { testScenario?: TestScenario; attempt?: number }): Promise<IntentInfo | null>;
}

const CVC_CODES = new Set(["incorrect_cvc", "invalid_cvc"]);
export function isCvcDecline(code: unknown, declineCode?: unknown): boolean {
  return CVC_CODES.has(String(code ?? "")) || CVC_CODES.has(String(declineCode ?? ""));
}

export function cardExpired(card: Pick<SavedPayCard, "expMonth" | "expYear">, now = new Date()): boolean {
  if (!card.expMonth || !card.expYear) return false;
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() + 1;
  return card.expYear < y || (card.expYear === y && card.expMonth < m);
}

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

function form(obj: Record<string, string | number | boolean | Record<string, string> | null | undefined>): URLSearchParams {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) {
    if (v === null || v === undefined) continue;
    if (typeof v === "object") for (const [mk, mv] of Object.entries(v)) p.append(`${k}[${mk}]`, mv);
    else p.append(k, String(v));
  }
  return p;
}

function infoOf(json: Record<string, unknown>): IntentInfo {
  const err = (json.last_payment_error ?? null) as Record<string, unknown> | null;
  return {
    reference: String(json.id ?? ""),
    status: String(json.status ?? ""),
    amountMinor: Number(json.amount ?? 0),
    currency: String(json.currency ?? "").toUpperCase(),
    metadata: (json.metadata ?? {}) as Record<string, string>,
    lastErrorCode: err ? String(err.decline_code ?? err.code ?? "") || null : null,
    clientSecret: json.status === "requires_action" && typeof json.client_secret === "string" ? json.client_secret : null,
  };
}

export class StripeTestGateway implements PayGateway {
  readonly kind = "stripe_test" as const;
  private readonly key: string;
  private readonly fetchFn: FetchFn;
  constructor(key: string, fetchFn: FetchFn) {
    if (!/^(sk|rk)_test_/.test(String(key ?? ""))) throw new Error("agent_pay_test_key_required");
    this.key = key;
    this.fetchFn = fetchFn;
  }
  private async req(method: "GET" | "POST", path: string, body?: URLSearchParams, idempotencyKey?: string): Promise<{ status: number; json: Record<string, unknown> }> {
    const res = await this.fetchFn(`https://api.stripe.com/v1${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.key}`,
        "content-type": "application/x-www-form-urlencoded",
        "stripe-version": "2024-06-20",
        ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
      },
      ...(body ? { body: body.toString() } : {}),
      signal: AbortSignal.timeout(20_000),
    });
    const json = await res.json().catch(() => ({})) as Record<string, unknown>;
    return { status: res.status, json };
  }
  async charge(input: ChargeInput): Promise<PayOutcome> {
    const params = form({
      amount: input.amountMinor,
      currency: input.currency.toLowerCase(),
      customer: input.customerId,
      payment_method: input.paymentMethodId,
      "payment_method_types[]": "card",
      confirm: true,
      // Nova tentativa com CVC: o cliente está na tela (on-session). Primeira tentativa: cartão salvo, sem o cliente digitar nada.
      off_session: input.cvcToken || !input.customerId ? null : true,
      description: input.description.slice(0, 200),
      metadata: input.metadata,
    });
    if (input.cvcToken) params.append("payment_method_options[card][cvc_token]", input.cvcToken);
    let res: { status: number; json: Record<string, unknown> };
    try {
      res = await this.req("POST", "/payment_intents", params, input.idempotencyKey);
    } catch (e) {
      return { status: "uncertain", reference: null, reason: e instanceof Error && e.name === "TimeoutError" ? "timeout" : "network" };
    }
    const { status, json } = res;
    if (status < 300) {
      const id = String(json.id ?? "");
      if (json.status === "succeeded") return { status: "succeeded", reference: id };
      if (json.status === "requires_action" && typeof json.client_secret === "string") return { status: "requires_action", reference: id, clientSecret: json.client_secret };
      if (json.status === "processing") return { status: "uncertain", reference: id, reason: "processing" };
      const info = infoOf(json);
      return { status: "declined", reference: id || null, code: info.lastErrorCode ?? String(json.status ?? "unknown"), cvc: isCvcDecline(info.lastErrorCode) };
    }
    const err = (json.error ?? {}) as Record<string, unknown>;
    const pi = (err.payment_intent ?? null) as Record<string, unknown> | null;
    const ref = pi ? String(pi.id ?? "") || null : null;
    if (status === 429 || status >= 500 || status === 409) return { status: "uncertain", reference: ref, reason: `http_${status}` };
    if (err.code === "authentication_required" && pi && typeof pi.client_secret === "string") {
      return { status: "requires_action", reference: String(pi.id ?? ""), clientSecret: pi.client_secret };
    }
    return { status: "declined", reference: ref, code: String(err.decline_code ?? err.code ?? "card_declined"), cvc: isCvcDecline(err.code, err.decline_code) };
  }
  async retrieve(reference: string): Promise<IntentInfo | null> {
    if (!/^pi_[A-Za-z0-9]+$/.test(reference)) return null;
    const { status, json } = await this.req("GET", `/payment_intents/${reference}`);
    if (status === 404) return null;
    if (status >= 300) throw new Error(`stripe_${status}`);
    return infoOf(json);
  }
  async findByAttempt(attemptKey: string): Promise<IntentInfo | null> {
    if (!/^vap_[A-Za-z0-9_-]+$/.test(attemptKey)) return null;
    const q = encodeURIComponent(`metadata['vap_attempt']:'${attemptKey}'`);
    const { status, json } = await this.req("GET", `/payment_intents/search?query=${q}&limit=1`);
    if (status >= 300) throw new Error(`stripe_${status}`);
    const first = ((json.data as Record<string, unknown>[] | undefined) ?? [])[0];
    return first ? infoOf(first) : null;
  }
}

/** Modo simulado: nada sai daqui. Referências sim_… nunca existem no Stripe. */
/**
 * Cartão da FASE 1 (só teste). O modo simulado usa um cartão de teste simulado (nada sai para o Stripe) e o modo
 * stripe_test usa o cartão de teste do Stripe escolhido. Os cartões da Carteira (wallet_payment_methods) são REAIS e
 * nunca entram na fase 1 — por isso o cartão do pedido nunca pede "Cartão para a compra" nem abre a página de cartão do
 * Stripe de produção (cs_live_…). Cobrança com o cartão salvo = fase 2.
 */
export const SIMULATED_TEST_CARD: Readonly<SavedPayCard> = Object.freeze({
  id: "test", paymentMethodId: "pm_simulated_visa", brand: "visa", last4: "4242", expMonth: null, expYear: null, country: null,
});

export const STRIPE_TEST_CARDS: Record<string, { brand: string; last4: string }> = {
  pm_card_visa: { brand: "visa", last4: "4242" },
  pm_card_mastercard: { brand: "mastercard", last4: "4444" },
  pm_card_chargeDeclinedIncorrectCvc: { brand: "visa", last4: "0127" },
  pm_card_authenticationRequired: { brand: "visa", last4: "3184" },
};

export function phase1TestCard(gatewayKind: PayGateway["kind"], testPaymentMethod: string): SavedPayCard {
  if (gatewayKind !== "stripe_test") return { ...SIMULATED_TEST_CARD };
  const t = STRIPE_TEST_CARDS[testPaymentMethod] ?? { brand: "visa", last4: "····" };
  return { id: "test", paymentMethodId: testPaymentMethod, brand: t.brand, last4: t.last4, expMonth: null, expYear: null, country: "US" };
}

export class SimulatedPayGateway implements PayGateway {
  readonly kind = "simulated" as const;
  async charge(input: ChargeInput): Promise<PayOutcome> {
    const tag = input.idempotencyKey.slice(4, 28);
    if (input.testScenario === "cvc_first" && !input.cvcToken) return { status: "declined", reference: `sim_cvc_${tag}`, code: "incorrect_cvc", cvc: true };
    // "Resposta perdida": a cobrança passou, mas a resposta não chegou. Só a consulta (findByAttempt) descobre.
    if (input.testScenario === "uncertain_first" && input.attempt === 1) return { status: "uncertain", reference: null, reason: "network" };
    return { status: "succeeded", reference: `sim_ok_${tag}` };
  }
  async retrieve(reference: string): Promise<IntentInfo | null> {
    if (reference.startsWith("sim_ok_")) return { reference, status: "succeeded", amountMinor: 0, currency: "", metadata: {}, lastErrorCode: null };
    if (reference.startsWith("sim_cvc_")) return { reference, status: "requires_payment_method", amountMinor: 0, currency: "", metadata: {}, lastErrorCode: "incorrect_cvc" };
    return null;
  }
  async findByAttempt(attemptKey: string, ctx: { testScenario?: TestScenario; attempt?: number } = {}): Promise<IntentInfo | null> {
    if (ctx.testScenario === "uncertain_first" && ctx.attempt === 1) {
      return { reference: `sim_ok_${attemptKey.slice(4, 28)}`, status: "succeeded", amountMinor: 0, currency: "", metadata: { vap_attempt: attemptKey }, lastErrorCode: null };
    }
    return null;
  }
}
