/**
 * Cobrança no cartão salvo do cliente (PURO; rede só pelo `fetch` injetado).
 *
 * "Cofre de cartões" = o que já existe no Vertal Dev (Vertal Vibe Pay, função `wallet`, tabela wallet_payment_methods):
 * o número é digitado no Stripe Elements e vira um PaymentMethod do Customer do Stripe (profiles.stripe_customer_id,
 * coluna só do servidor); aqui chega só a referência pm_… + bandeira + final. Nenhum número de cartão passa pelo chat,
 * pelo modelo ou por este código.
 *
 *  - StripeGateway: PaymentIntent off_session (confirm=true) com chave de idempotência; estorno com chave própria.
 *    A cobrança vai na moeda do país do cliente (`amount` nas casas do Stripe: JPY sem casas, KWD três…); o estorno é
 *    do PaymentIntent inteiro, então sai na MESMA moeda da cobrança.
 *  - SimulatedGateway (modo teste): não chama o Stripe; devolve uma referência sim_… — nada é cobrado.
 */

export interface SavedCard {
  /** id da linha em wallet_payment_methods */
  id: string;
  paymentMethodId: string;
  brand: string;
  last4: string;
  expMonth: number | null;
  expYear: number | null;
  /** País de emissão do cartão (Stripe PaymentMethod card.country) — 1º na escolha da moeda. */
  country?: string | null;
}

export type ChargeOutcome =
  | { status: "succeeded"; reference: string }
  | { status: "requires_action"; reference: string; clientSecret: string }
  | { status: "declined"; reference: string | null; code: string };

export interface PaymentGateway {
  readonly simulated: boolean;
  charge(input: { customerId: string; paymentMethodId: string; amountMinor: number; currency: string; idempotencyKey: string; description: string; metadata: Record<string, string> }): Promise<ChargeOutcome>;
  /** Relê uma cobrança (depois da autenticação 3DS no navegador). */
  retrieve(reference: string): Promise<{ status: string; amountMinor: number; currency: string; metadata: Record<string, string>; paymentMethodId: string | null } | null>;
  refund(input: { reference: string; idempotencyKey: string }): Promise<{ ok: boolean; reference: string | null }>;
}

export function cardExpired(card: Pick<SavedCard, "expMonth" | "expYear">, now = new Date()): boolean {
  if (!card.expMonth || !card.expYear) return false;
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() + 1;
  return card.expYear < y || (card.expYear === y && card.expMonth < m);
}

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

function form(obj: Record<string, string | number | boolean | Record<string, string>>): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === "object") for (const [mk, mv] of Object.entries(v)) p.append(`${k}[${mk}]`, mv);
    else p.append(k, String(v));
  }
  return p.toString();
}

export class StripeGateway implements PaymentGateway {
  readonly simulated = false;
  private readonly key: string;
  private readonly fetchFn: FetchFn;
  constructor(key: string, fetchFn: FetchFn) {
    this.key = key;
    this.fetchFn = fetchFn;
  }
  private async req(method: "GET" | "POST", path: string, body?: string, idempotencyKey?: string): Promise<{ status: number; json: Record<string, unknown> }> {
    const res = await this.fetchFn(`https://api.stripe.com/v1${path}`, {
      method,
      headers: {
        authorization: `Bearer ${this.key}`,
        "content-type": "application/x-www-form-urlencoded",
        "stripe-version": "2024-06-20",
        ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
      },
      ...(body ? { body } : {}),
      signal: AbortSignal.timeout(20_000),
    });
    const json = await res.json().catch(() => ({})) as Record<string, unknown>;
    return { status: res.status, json };
  }
  async charge(input: { customerId: string; paymentMethodId: string; amountMinor: number; currency: string; idempotencyKey: string; description: string; metadata: Record<string, string> }): Promise<ChargeOutcome> {
    const { status, json } = await this.req("POST", "/payment_intents", form({
      amount: input.amountMinor,
      currency: input.currency.toLowerCase(),
      customer: input.customerId,
      payment_method: input.paymentMethodId,
      off_session: true,
      confirm: true,
      description: input.description.slice(0, 200),
      metadata: input.metadata,
    }), input.idempotencyKey);
    if (status < 300) {
      const id = String(json.id ?? "");
      if (json.status === "succeeded") return { status: "succeeded", reference: id };
      if (json.status === "requires_action" && typeof json.client_secret === "string") return { status: "requires_action", reference: id, clientSecret: json.client_secret };
      return { status: "declined", reference: id || null, code: String(json.status ?? "unknown") };
    }
    const err = (json.error ?? {}) as Record<string, unknown>;
    const pi = (err.payment_intent ?? null) as Record<string, unknown> | null;
    if (err.code === "authentication_required" && pi && typeof pi.client_secret === "string") {
      return { status: "requires_action", reference: String(pi.id ?? ""), clientSecret: pi.client_secret };
    }
    return { status: "declined", reference: pi ? String(pi.id ?? "") || null : null, code: String(err.decline_code ?? err.code ?? "card_declined") };
  }
  async retrieve(reference: string) {
    if (!/^pi_[A-Za-z0-9]+$/.test(reference)) return null;
    const { status, json } = await this.req("GET", `/payment_intents/${reference}`);
    if (status >= 300) return null;
    return {
      status: String(json.status ?? ""),
      amountMinor: Number(json.amount ?? 0),
      currency: String(json.currency ?? "").toUpperCase(),
      metadata: (json.metadata ?? {}) as Record<string, string>,
      paymentMethodId: typeof json.payment_method === "string" ? json.payment_method : null,
    };
  }
  async refund(input: { reference: string; idempotencyKey: string }) {
    const { status, json } = await this.req("POST", "/refunds", form({ payment_intent: input.reference, reason: "requested_by_customer" }), input.idempotencyKey);
    return { ok: status < 300, reference: typeof json.id === "string" ? json.id : null };
  }
}

/** Modo teste: nada sai daqui. Referências sim_… nunca existem no Stripe. */
export class SimulatedGateway implements PaymentGateway {
  readonly simulated = true;
  async charge(input: { idempotencyKey: string }): Promise<ChargeOutcome> {
    return { status: "succeeded", reference: `sim_${input.idempotencyKey.slice(0, 24)}` };
  }
  async retrieve(reference: string) {
    return reference.startsWith("sim_") ? { status: "succeeded", amountMinor: 0, currency: "", metadata: {}, paymentMethodId: null } : null;
  }
  async refund(input: { reference: string }) {
    return { ok: true, reference: `sim_re_${input.reference.slice(4, 20)}` };
  }
}
