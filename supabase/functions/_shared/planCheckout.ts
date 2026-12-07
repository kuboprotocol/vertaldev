// Checkout de planos do Vertal Dev (create-checkout) em USD ou BRL, com Pix.
//
// Por quê: a conta Stripe é a Vertal Company (BR). Ela não cobra cartão
// brasileiro em USD (Stripe responde currency_not_supported: "You can only
// charge Brazilian cards in BRL"). Então quem está no Brasil paga em reais
// (cartão brasileiro) ou com Pix. O Pix do Stripe só aceita pagamento único em
// BRL, por isso Pix compra um PASSE: Mensal = 30 dias, Anual = 365 dias,
// Vitalício = permanente (igual ao cartão vitalício).
//
// Arquivo puro (sem Deno/Stripe): usado pela Edge Function e pela página de
// preços (src/pages/PricingPage.tsx), para os valores mostrados e cobrados
// serem sempre os mesmos.

export type PlanPeriod = "monthly" | "annual" | "lifetime";
export type PayCurrency = "usd" | "brl";
export type PayMethod = "card" | "pix";

/** Valores em centavos. USD = preços de sempre; BRL ≈ R$ 5 por US$ 1, arredondados. */
export const PLAN_PRICES: Record<string, { name: string; usd: Record<PlanPeriod, number>; brl: Record<PlanPeriod, number> }> = {
  starter: {
    name: "Vertal Dev — Starter",
    usd: { monthly: 499, annual: 4790, lifetime: 2994 },
    brl: { monthly: 2490, annual: 23900, lifetime: 14900 },
  },
  pro: {
    name: "Vertal Dev — Pro",
    usd: { monthly: 1999, annual: 19190, lifetime: 11994 },
    brl: { monthly: 9900, annual: 94900, lifetime: 59900 },
  },
  premium_1: {
    name: "Vertal Dev — Premium 1",
    usd: { monthly: 4999, annual: 47990, lifetime: 29994 },
    brl: { monthly: 24900, annual: 239000, lifetime: 149900 },
  },
};

/** Dias de plano que um Pix compra (null = permanente). */
export const PIX_PASS_DAYS: Record<PlanPeriod, number | null> = { monthly: 30, annual: 365, lifetime: null };

/** Aviso mostrado onde o checkout continua em dólar. Texto do Laércio (28/11/2026). */
export const USD_CARD_NOTICE =
  "Pagamento em dólar: aceita apenas cartão internacional. Cartão brasileiro? Pague em reais ou com Pix.";

export function isPeriod(v: unknown): v is PlanPeriod {
  return v === "monthly" || v === "annual" || v === "lifetime";
}

export function normalizeCurrency(v: unknown): PayCurrency {
  return String(v ?? "").toLowerCase() === "brl" ? "brl" : "usd";
}

export function normalizeMethod(v: unknown): PayMethod {
  return String(v ?? "").toLowerCase() === "pix" ? "pix" : "card";
}

export function formatPlanPrice(cents: number, currency: PayCurrency): string {
  if (currency === "brl") {
    const reais = cents / 100;
    const hasCents = cents % 100 !== 0;
    return "R$ " + reais.toLocaleString("pt-BR", {
      minimumFractionDigits: hasCents ? 2 : 0,
      maximumFractionDigits: 2,
    });
  }
  return `$${(cents / 100).toFixed(2)}`;
}

export type CheckoutPlanError = "unknown_plan" | "bad_period" | "pix_requires_brl";

export interface CheckoutPlan {
  plan: string;
  period: PlanPeriod;
  currency: PayCurrency;
  method: PayMethod;
  amount: number;
  productName: string;
  /** "subscription" só para cartão mensal/anual. Pix e vitalício = "payment". */
  mode: "subscription" | "payment";
  recurringInterval: "month" | "year" | null;
  paymentMethodTypes: string[];
  /** Dias de plano do passe Pix (null = permanente ou não é Pix). */
  passDays: number | null;
  metadata: Record<string, string>;
}

/**
 * Monta o que o Checkout precisa. Pix força BRL (o Stripe só aceita Pix em BRL).
 * Devolve { error } para plano/período inválidos.
 */
export function buildCheckoutPlan(
  input: { plan: unknown; period: unknown; currency?: unknown; method?: unknown },
  userId: string,
): CheckoutPlan | { error: CheckoutPlanError } {
  const plan = String(input.plan ?? "");
  const cfg = PLAN_PRICES[plan];
  if (!cfg) return { error: "unknown_plan" };
  if (!isPeriod(input.period)) return { error: "bad_period" };
  const period = input.period;
  const method = normalizeMethod(input.method);
  const requested = normalizeCurrency(input.currency);
  if (method === "pix" && input.currency !== undefined && requested !== "brl") return { error: "pix_requires_brl" };
  const currency: PayCurrency = method === "pix" ? "brl" : requested;
  const amount = cfg[currency][period];
  const isPix = method === "pix";
  const recurring = !isPix && period !== "lifetime";
  const passDays = isPix ? PIX_PASS_DAYS[period] : null;
  const metadata: Record<string, string> = {
    supabase_user_id: userId,
    // Afiliados v2 (webhook único da conta Stripe): produto + Vertal ID.
    product: "vertal_dev",
    vertal_user_id: userId,
    plan,
    period,
    currency,
    method,
  };
  if (isPix) {
    metadata.kind = "plan_pass_pix";
    metadata.pass_days = passDays === null ? "lifetime" : String(passDays);
  }
  return {
    plan,
    period,
    currency,
    method,
    amount,
    productName: isPix && passDays ? `${cfg.name} — ${passDays} dias (Pix)` : cfg.name,
    mode: recurring ? "subscription" : "payment",
    recurringInterval: recurring ? (period === "monthly" ? "month" : "year") : null,
    paymentMethodTypes: isPix ? ["pix"] : ["card"],
    passDays,
    metadata,
  };
}

/**
 * Validade nova de um passe Pix: soma ao que ainda resta (comprar de novo
 * antes de acabar não perde dias). null = permanente.
 */
export function passExpiry(passDays: number | null, currentExpiry: string | null | undefined, now: Date): string | null {
  if (passDays === null) return null;
  const cur = currentExpiry ? new Date(currentExpiry).getTime() : NaN;
  const base = Number.isFinite(cur) && cur > now.getTime() ? cur : now.getTime();
  return new Date(base + passDays * 86_400_000).toISOString();
}

/** Para a página: sugere reais para quem parece estar no Brasil (idioma pt-BR ou fuso do Brasil). */
const BR_TIMEZONES = new Set([
  "America/Sao_Paulo", "America/Bahia", "America/Fortaleza", "America/Recife", "America/Maceio",
  "America/Belem", "America/Manaus", "America/Cuiaba", "America/Campo_Grande", "America/Porto_Velho",
  "America/Boa_Vista", "America/Rio_Branco", "America/Eirunepe", "America/Araguaina", "America/Santarem",
  "America/Noronha",
]);

export function looksBrazilian(languages: readonly string[] | undefined, timeZone: string | undefined): boolean {
  if (timeZone && BR_TIMEZONES.has(timeZone)) return true;
  return (languages ?? []).some((l) => String(l).toLowerCase() === "pt-br");
}

/**
 * Recargas avulsas de créditos da página de preços (botões "recharge_<n>").
 * Pagamento único: aceita cartão e, em BRL, também Pix. O webhook credita via
 * metadata.kind = "credit_topup" + credit_orders (uma vez por pedido).
 */
export const TOPUP_PRICES: Record<string, { credits: number; usd: number; brl: number }> = {
  recharge_50: { credits: 50, usd: 499, brl: 2490 },
  recharge_150: { credits: 150, usd: 1299, brl: 6490 },
  recharge_350: { credits: 350, usd: 2499, brl: 12490 },
};

export interface CheckoutTopup {
  key: string;
  credits: number;
  currency: PayCurrency;
  method: PayMethod;
  amount: number;
  label: string;
  paymentMethodTypes: string[];
}

export function buildTopup(input: { plan: unknown; currency?: unknown; method?: unknown }): CheckoutTopup | null {
  const key = String(input.plan ?? "");
  const t = TOPUP_PRICES[key];
  if (!t) return null;
  const method = normalizeMethod(input.method);
  const currency: PayCurrency = method === "pix" ? "brl" : normalizeCurrency(input.currency);
  return {
    key,
    credits: t.credits,
    currency,
    method,
    amount: t[currency],
    label: `Vertal Dev — ${t.credits} credits`,
    paymentMethodTypes: method === "pix" ? ["pix"] : ["card"],
  };
}

/**
 * Textos em português da página de preços para quem paga em reais. Ficam aqui
 * (e não no PricingPage.tsx, que é guardado em inglês por site-copy.test.ts).
 */
export const BRL_COPY = {
  perMonth: "por mês",
  perYear: "por ano",
  oneTime: "pagamento único",
  forever: "para sempre",
  subscribeCard: "Assinar com cartão",
  payCard: "Pagar com cartão",
  buyCard: "Comprar com cartão",
  payPix: "Pagar com Pix",
  buyPix: "Comprar com Pix",
  pixDays: (days: number) => `Pagar com Pix · ${days} dias`,
  generatingPix: "Gerando Pix…",
  brlHeadline: "Preços em reais: cartão brasileiro ou Pix.",
  switchToUsd: "Cartão internacional? Pagar em dólar",
  switchToBrl: "Pagar em reais ou com Pix",
  checkoutError: "Não conseguimos abrir o pagamento. Tente de novo.",
} as const;

/**
 * Pix de recarga que não foi pago (checkout.session.async_payment_failed):
 * o pedido em credit_orders não pode ficar "pending" para sempre. Devolve o
 * pedido a marcar como "failed" ou null quando o evento não é de recarga.
 */
export function failedTopupOrder(
  session: { id?: string | null; metadata?: Record<string, string> | null } | null | undefined,
): { orderId: string; patch: { status: "failed"; metadata: Record<string, string> } } | null {
  const m = session?.metadata ?? null;
  if (!m || m.kind !== "credit_topup" || !m.order_id) return null;
  return {
    orderId: String(m.order_id),
    patch: { status: "failed", metadata: { reason: "async_payment_failed", stripe_session_id: String(session?.id ?? "") } },
  };
}
