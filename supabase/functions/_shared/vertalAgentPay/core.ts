/**
 * Vertal Agent Pay — o agente do Vertal Chat e do Vibe Code propõe uma compra e o cliente paga com um toque.
 *
 * Pedido do Laércio (06/12/2026): "Que o chat e o Vibe Code do Vertal Dev funcione assim também, faça tudo o que você
 * faz" — o jeito do Hark ao recarregar a carteira Lalamove. Fase 1 = pagamentos, generalizando o fluxo "compro o domínio
 * pra você" (PR #421) e o cofre de cartões do perfil (Carteira / Vertal Vibe Pay, PR #149):
 *
 *   1. Cartão do pedido: loja, itens, cada taxa, total na moeda do país do cliente, cartão (bandeira + final), "Pagar".
 *   2. Cobra SÓ no toque em "Pagar". "sim" digitado nunca cobra. Sem cartão salvo: formulário seguro do Stripe.
 *   3. Código de segurança (CVC) errado: campo seguro só do CVC (Stripe Elements) e novo toque para tentar de novo.
 *   4. Resultado incerto (rede caiu, Stripe 5xx, "processing"): pedido fica "verificando" e o Stripe é consultado antes de
 *      qualquer nova tentativa. Nunca cobra duas vezes (chave de idempotência por tentativa, reaproveitada quando o
 *      resultado da tentativa anterior não foi estabelecido).
 *   5. Uma linha de confirmação e o pedido no histórico.
 *
 * Módulo PURO (sem Deno, DOM, banco; rede só por `fetch` injetado): roda igual nas edge functions e no vitest.
 *
 * Flags (secret próprio OU chave dentro de VERTAL_GPU_CONFIG; o secret próprio vence) — tudo DESLIGADO por padrão:
 *   VERTAL_AGENT_PAY_ENABLED           "true" liga. Sem valor = desligado para todos.
 *   VERTAL_AGENT_PAY_USER_IDS          vazio = só a conta do Laércio; lista de ids; "*" = todos (decisão dele).
 *   VERTAL_AGENT_PAY_SURFACES          padrão "chat,code".
 *   VERTAL_AGENT_PAY_MODE              "simulated" (padrão: nada sai para o Stripe) | "stripe_test" (Stripe em modo teste,
 *                                      só com chave sk_test_/rk_test_; chave live é recusada). Cobrança real = fase 2.
 *   VERTAL_AGENT_PAY_STRIPE_TEST_KEY   chave secreta de TESTE (sk_test_/rk_test_) para o modo stripe_test.
 *   VERTAL_AGENT_PAY_STRIPE_TEST_PUBLISHABLE_KEY  pk_test_ para o campo do CVC no modo stripe_test.
 *   VERTAL_AGENT_PAY_TEST_PAYMENT_METHOD  cartão de teste do Stripe no modo stripe_test (padrão pm_card_visa).
 *   VERTAL_AGENT_PAY_MERCHANTS         lojas ligadas (padrão "vertal_test"; "vertal_credits" precisa dos pacotes abaixo).
 *   VERTAL_AGENT_PAY_CREDIT_PACKS      pacotes de créditos, ex.: "500:9.90,1500:24.90" (créditos:US$).
 *   VERTAL_AGENT_PAY_MAX_ORDER_USD     teto por pedido (padrão 50).
 *   VERTAL_AGENT_PAY_USER_CAP_USD      teto por cliente em 30 dias (padrão 100).
 *   VERTAL_AGENT_PAY_SEAL_SECRET       opcional (32+); sem ele a chave do selo é derivada da service role.
 *   VERTAL_AGENT_PAY_FX_BUFFER_PERCENT folga sobre o câmbio fora do dólar (padrão 3).
 */

type Env = Record<string, string | undefined>;

export const AGENT_PAY_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio
export type AgentPaySurface = "chat" | "code";
export const AGENT_PAY_SURFACES: readonly AgentPaySurface[] = ["chat", "code"];
export type PayLang = "pt" | "en" | "es";
export type PayMode = "simulated" | "stripe_test";

const TRUTHY = /^(1|true|yes|on|sim)$/i;
const FLAG_KEY = /^VERTAL_AGENT_PAY_[A-Z0-9_]+$/;

/** Puxa as chaves VERTAL_AGENT_PAY_* de VERTAL_GPU_CONFIG (o secret próprio vence). Não lê nem muda outras chaves. */
export function agentPayEnvFrom(env: Env): Env {
  const out: Env = { ...(env ?? {}) };
  const raw = String(env?.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return out;
  let cfg: unknown;
  try {
    cfg = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return out;
  for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
    if (!FLAG_KEY.test(k) || String(out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
    else if (Array.isArray(v)) out[k] = v.filter((x) => typeof x === "string").join(",");
  }
  return out;
}

export interface CreditPack {
  credits: number;
  usdCents: number;
}

export interface AgentPayConfig {
  enabled: boolean;
  allUsers: boolean;
  userIds: string[];
  surfaces: AgentPaySurface[];
  mode: PayMode;
  /** Chave de teste do Stripe (só sk_test_/rk_test_; qualquer outra vira null). */
  stripeTestKey: string | null;
  stripeTestPublishableKey: string | null;
  testPaymentMethod: string;
  merchants: string[];
  creditPacks: CreditPack[];
  maxOrderUsdCents: number;
  userCapUsdCents: number;
  fxBufferPercent: number;
}

function num(v: unknown, def: number, min: number, max: number): number {
  const s = String(v ?? "").trim();
  const n = Number(s.replace(",", "."));
  return s !== "" && Number.isFinite(n) && n >= min && n <= max ? n : def;
}

/** Só chaves de TESTE do Stripe passam. Uma chave live aqui nunca é usada (fase 1 = modo teste). */
export function testKeyOnly(v: unknown, kind: "secret" | "publishable"): string | null {
  const s = String(v ?? "").trim();
  if (kind === "secret") return /^(sk|rk)_test_[A-Za-z0-9]{10,}$/.test(s) ? s : null;
  return /^pk_test_[A-Za-z0-9]{10,}$/.test(s) ? s : null;
}

export function parseCreditPacks(v: unknown): CreditPack[] {
  return String(v ?? "")
    .split(/[\s,;]+/)
    .map((p) => /^(\d{1,7}):(\d{1,4}(?:[.]\d{1,2})?)$/.exec(p.trim()))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => ({ credits: Number(m[1]), usdCents: Math.round(Number(m[2]) * 100) }))
    .filter((p) => p.credits > 0 && p.usdCents >= 50)
    .sort((a, b) => a.credits - b.credits)
    .slice(0, 8);
}

export function loadAgentPayConfig(envIn: Env): AgentPayConfig {
  const env = agentPayEnvFrom(envIn ?? {});
  const rawIds = String(env.VERTAL_AGENT_PAY_USER_IDS ?? "").trim();
  const allUsers = rawIds === "*";
  const userIds = (rawIds && !allUsers ? rawIds : AGENT_PAY_OWNER_IDS.join(","))
    .split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const rawSurfaces = String(env.VERTAL_AGENT_PAY_SURFACES ?? "").trim().toLowerCase();
  const surfaces = (rawSurfaces ? rawSurfaces.split(/[\s,;]+/) : [...AGENT_PAY_SURFACES])
    .filter((s): s is AgentPaySurface => (AGENT_PAY_SURFACES as readonly string[]).includes(s));
  const stripeTestKey = testKeyOnly(env.VERTAL_AGENT_PAY_STRIPE_TEST_KEY, "secret");
  const wantStripe = String(env.VERTAL_AGENT_PAY_MODE ?? "").trim().toLowerCase() === "stripe_test";
  const pm = String(env.VERTAL_AGENT_PAY_TEST_PAYMENT_METHOD ?? "").trim();
  const rawMerchants = String(env.VERTAL_AGENT_PAY_MERCHANTS ?? "").trim().toLowerCase();
  return {
    enabled: TRUTHY.test(String(env.VERTAL_AGENT_PAY_ENABLED ?? "").trim()),
    allUsers,
    userIds,
    surfaces,
    // stripe_test só com chave de teste válida; sem ela, simulado (nada sai daqui).
    mode: wantStripe && stripeTestKey ? "stripe_test" : "simulated",
    stripeTestKey,
    stripeTestPublishableKey: testKeyOnly(env.VERTAL_AGENT_PAY_STRIPE_TEST_PUBLISHABLE_KEY, "publishable"),
    testPaymentMethod: /^pm_[A-Za-z0-9_]{4,60}$/.test(pm) ? pm : "pm_card_visa",
    merchants: (rawMerchants ? rawMerchants.split(/[\s,;]+/) : ["vertal_test"]).filter((m) => /^[a-z0-9_]{2,40}$/.test(m)),
    creditPacks: parseCreditPacks(env.VERTAL_AGENT_PAY_CREDIT_PACKS),
    maxOrderUsdCents: Math.round(num(env.VERTAL_AGENT_PAY_MAX_ORDER_USD, 50, 1, 5_000) * 100),
    userCapUsdCents: Math.round(num(env.VERTAL_AGENT_PAY_USER_CAP_USD, 100, 0, 10_000) * 100),
    fxBufferPercent: num(env.VERTAL_AGENT_PAY_FX_BUFFER_PERCENT, 3, 0, 50),
  };
}

export function agentPayAllowed(cfg: AgentPayConfig, userId: string | null | undefined, surface: AgentPaySurface): boolean {
  if (!cfg.enabled || !cfg.surfaces.includes(surface)) return false;
  if (cfg.allUsers) return true;
  return !!userId && cfg.userIds.includes(String(userId).trim().toLowerCase());
}

// ---------------------------------------------------------------------------
// Pedido: itens e linhas
// ---------------------------------------------------------------------------

export interface RequestedItem {
  sku: string;
  qty: number;
}

/** Linha do cartão do pedido já na moeda do cliente (`amountMinor` nas casas do Stripe). */
export interface PayLine {
  label: string;
  qty: number;
  amountMinor: number;
  usdCents: number;
}

export function cleanItems(raw: unknown): RequestedItem[] {
  if (!Array.isArray(raw)) return [];
  const out: RequestedItem[] = [];
  for (const r of raw.slice(0, 10)) {
    const o = (r && typeof r === "object" ? r : {}) as Record<string, unknown>;
    const sku = String(o.sku ?? "").trim().toLowerCase();
    const qty = Math.floor(Number(o.qty ?? 1));
    if (/^[a-z0-9_.:-]{1,60}$/.test(sku) && qty >= 1 && qty <= 20) out.push({ sku, qty });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Conversão exata por linha (taxas pequenas não podem virar uma unidade inteira cada)
// ---------------------------------------------------------------------------

const ZERO_DECIMAL = new Set(["BIF", "CLP", "DJF", "GNF", "JPY", "KMF", "KRW", "MGA", "PYG", "RWF", "VND", "VUV", "XAF", "XOF", "XPF"]);
const THREE_DECIMAL = new Set(["BHD", "JOD", "KWD", "OMR", "TND"]);
const WHOLE_UNITS_TWO_DECIMAL = new Set(["ISK", "UGX"]);

/**
 * US$ (centavos) → `amount` do Stripe na moeda local, arredondado PARA CIMA na menor fração que o Stripe aceita
 * (centavo; unidade em JPY/KRW…; unidade inteira em ISK/UGX; múltiplo de 10 em KWD…). Em US$ fica igual.
 */
export function convertLineUsdCents(usdCents: number, currency: string, rate: number, bufferPercent: number): number {
  const c = currency.toUpperCase();
  if (c === "USD") return usdCents;
  const units = (usdCents / 100) * rate * (1 + bufferPercent / 100);
  if (ZERO_DECIMAL.has(c)) return Math.max(1, Math.ceil(units - 1e-9));
  if (WHOLE_UNITS_TWO_DECIMAL.has(c)) return Math.max(1, Math.ceil(units - 1e-9)) * 100;
  if (THREE_DECIMAL.has(c)) return Math.max(10, Math.ceil(units * 100 - 1e-9) * 10);
  return Math.max(1, Math.ceil(units * 100 - 1e-6));
}

// ---------------------------------------------------------------------------
// Selo do pedido pronto (AES-GCM): usuário + superfície + loja + itens + valores + moeda + cartão, 10 min
// ---------------------------------------------------------------------------

export interface PayPending {
  v: 1;
  userId: string;
  surface: AgentPaySurface;
  merchant: string;
  merchantName: string;
  items: RequestedItem[];
  lines: PayLine[];
  fees: PayLine[];
  totalMinor: number;
  currency: string;
  usdCents: number;
  country?: string | null;
  fxRate?: number;
  fxSource?: string;
  locale?: string;
  paymentMethodId: string;
  cardId: string;
  cardBrand: string;
  cardLast4: string;
  sandbox: boolean;
  mode: PayMode;
  nonce: string;
  exp: number;
}

export const PENDING_TTL_MS = 10 * 60_000;
/** Nova tentativa, verificação ou retomada num pedido que JÁ existe: o selo ainda vale até 30 min depois de vencer. */
export const RETRY_TTL_MS = 30 * 60_000;
const enc = new TextEncoder();
const dec = new TextDecoder();

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function unb64url(s: string): Uint8Array {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

async function sealKey(secret: string): Promise<CryptoKey> {
  const raw = await crypto.subtle.digest("SHA-256", enc.encode(`vertal-agent-pay:v1:${secret}`));
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export function agentPaySealSecretFrom(env: Env): string | null {
  const own = String(agentPayEnvFrom(env).VERTAL_AGENT_PAY_SEAL_SECRET ?? "").trim();
  if (own.length >= 32) return own;
  const sr = String(env?.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  return sr.length >= 20 ? `sr:${sr}` : null;
}

export async function sealPayPending(secret: string, p: Omit<PayPending, "v" | "exp">, nowMs: number): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body: PayPending = { v: 1, ...p, exp: nowMs + PENDING_TTL_MS };
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await sealKey(secret), enc.encode(JSON.stringify(body))));
  return `vap1.${b64url(iv)}.${b64url(ct)}`;
}

/**
 * Abre o selo; null se adulterado, de outro usuário/superfície ou vencido. `graceMs` deixa um selo vencido valer por mais
 * tempo (o servidor só usa isso num pedido que já existe; um pedido novo exige o selo dentro dos 10 min).
 */
export async function openPayPending(secret: string, sealed: unknown, userId: string, surface: AgentPaySurface, nowMs: number, graceMs = 0): Promise<PayPending | null> {
  if (typeof sealed !== "string" || sealed.length > 8000) return null;
  const m = /^vap1\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{20,})$/.exec(sealed);
  if (!m) return null;
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64url(m[1]) }, await sealKey(secret), unb64url(m[2]));
    const p = JSON.parse(dec.decode(pt)) as PayPending;
    if (p?.v !== 1 || p.userId !== userId || p.surface !== surface) return null;
    if (!(p.exp + graceMs > nowMs)) return null;
    if (!Number.isInteger(p.totalMinor) || p.totalMinor <= 0 || typeof p.nonce !== "string" || !/^[A-Z]{3}$/.test(String(p.currency))) return null;
    return p;
  } catch {
    return null;
  }
}

export function newNonce(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(18)));
}

/** Chave de idempotência da tentativa n (a mesma tentativa nunca cobra duas vezes no Stripe). */
export function attemptKey(nonce: string, attempt: number): string {
  return `vap_${nonce}_a${attempt}`;
}

export const MAX_ATTEMPTS = 3;

// ---------------------------------------------------------------------------
// Pedido do cliente no texto (Vertal Chat / Vibe Code): só lojas ligadas, sem modelo
// ---------------------------------------------------------------------------

export type PayIntent = { kind: "propose"; merchant: string; items: RequestedItem[] };

const TEST_RE = /\b(?:compra|pagamento|pedido)\s+de\s+teste\b|\btest\s+(?:purchase|payment|order)\b|\bcompra\s+de\s+prueba\b|\bpago\s+de\s+prueba\b/i;
const CVC_RE = /\b(?:cvc|cvv|c[oó]digo de seguran[cç]a|security code|c[oó]digo de seguridad)\b/i;
const UNCERTAIN_RE = /\b(?:incert[oa]|verificando|uncertain|unclear|dudos[oa]|timeout)\b/i;
const CREDITS_RE = /\b(?:recarreg\w*|compr\w*|adicion\w*|buy|top\s?up|add|recarg\w*)\b[^\n]{0,30}?\bcr[eé]dit(?:o|os|s)?\b/i;

/** Pedido de compra numa loja ligada? (o texto do cliente decide a loja; o preço vem sempre do servidor). */
export function payIntentFromText(text: string, cfg: Pick<AgentPayConfig, "merchants" | "creditPacks">): PayIntent | null {
  const t = String(text ?? "").split(/\n\nAttached files:/)[0].trim();
  if (!t || t.length > 400) return null;
  if (cfg.merchants.includes("vertal_test") && TEST_RE.test(t)) {
    const sku = CVC_RE.test(t) ? "teste-cvc" : UNCERTAIN_RE.test(t) ? "teste-incerto" : "teste";
    return { kind: "propose", merchant: "vertal_test", items: [{ sku, qty: 1 }] };
  }
  if (cfg.merchants.includes("vertal_credits") && cfg.creditPacks.length && CREDITS_RE.test(t)) {
    const n = Number((/(\d{2,7})\s*(?:cr[eé]dit)/i.exec(t.replace(/[.](?=\d{3}\b)/g, "")) ?? [])[1] ?? 0);
    const pack = cfg.creditPacks.find((p) => p.credits === n) ?? cfg.creditPacks[0];
    return { kind: "propose", merchant: "vertal_credits", items: [{ sku: `pack-${pack.credits}`, qty: 1 }] };
  }
  return null;
}

/** Marca do texto da resposta que diz "há um cartão do pedido aberto" (para tratar o "sim" digitado depois). */
export const PAY_MARK_RE = /(?:toque em|tap|toca)\s+(?:\*\*)?(?:Pagar|Pay)(?:\*\*)?/i;

// ---------------------------------------------------------------------------
// Textos para o cliente (no idioma dele; sem nome de motor, de provedor de pagamento nem de chave)
// ---------------------------------------------------------------------------

export type PayErrorCode =
  | "off" | "invalid_input" | "unavailable" | "unknown_merchant" | "merchant_not_ready" | "order_cap" | "user_cap"
  | "card_changed" | "card_declined" | "card_expired" | "confirmation_expired" | "in_progress" | "too_many_attempts"
  | "needs_cvc" | "verifying" | "ledger_unavailable";

const ERR: Record<PayLang, Record<PayErrorCode, string>> = {
  pt: {
    off: "Pagamentos pelo chat ainda não estão liberados para a sua conta.",
    invalid_input: "Não entendi o pedido. Diga o que quer comprar.",
    unavailable: "Não consegui preparar o pagamento agora. Nada foi cobrado.",
    unknown_merchant: "Ainda não compro nessa loja pelo chat.",
    merchant_not_ready: "Essa loja ainda não está pronta para pagamentos de verdade.",
    order_cap: "Esse pedido passa do limite por compra.",
    user_cap: "Você chegou ao limite de compras deste mês.",
    card_changed: "O cartão mudou desde que preparei o pedido. Nada foi cobrado; confira o pedido de novo.",
    card_declined: "O cartão foi recusado. Nada foi cobrado.",
    card_expired: "Esse cartão está vencido. Salve outro cartão para continuar.",
    confirmation_expired: "Esse pedido venceu. Nada foi cobrado; peça de novo que eu preparo.",
    in_progress: "Esse pagamento já está em andamento.",
    too_many_attempts: "Foram três tentativas sem sucesso. Não tento mais este pedido; use outro cartão.",
    needs_cvc: "O banco recusou o código de segurança. Digite o CVC do cartão e toque em Pagar de novo.",
    verifying: "Estou conferindo com o banco se o pagamento passou. Nada será cobrado de novo enquanto isso.",
    ledger_unavailable: "Pagamentos estão indisponíveis agora. Nada foi cobrado.",
  },
  en: {
    off: "Payments in chat aren't enabled for your account yet.",
    invalid_input: "I didn't get the order. Tell me what you want to buy.",
    unavailable: "I couldn't prepare the payment right now. Nothing was charged.",
    unknown_merchant: "I can't buy from that store in chat yet.",
    merchant_not_ready: "That store isn't ready for real payments yet.",
    order_cap: "This order is above the per-purchase limit.",
    user_cap: "You've reached this month's purchase limit.",
    card_changed: "Your card changed since I prepared the order. Nothing was charged; please review it again.",
    card_declined: "The card was declined. Nothing was charged.",
    card_expired: "That card has expired. Save another card to continue.",
    confirmation_expired: "This order expired. Nothing was charged; ask again and I'll prepare it.",
    in_progress: "This payment is already in progress.",
    too_many_attempts: "Three attempts didn't go through. I won't try this order again; use another card.",
    needs_cvc: "The bank rejected the security code. Enter the card's CVC and tap Pay again.",
    verifying: "I'm checking with the bank whether the payment went through. Nothing will be charged again meanwhile.",
    ledger_unavailable: "Payments are unavailable right now. Nothing was charged.",
  },
  es: {
    off: "Los pagos en el chat aún no están habilitados para tu cuenta.",
    invalid_input: "No entendí el pedido. Dime qué quieres comprar.",
    unavailable: "No pude preparar el pago ahora. No se cobró nada.",
    unknown_merchant: "Aún no compro en esa tienda desde el chat.",
    merchant_not_ready: "Esa tienda aún no está lista para pagos reales.",
    order_cap: "Este pedido supera el límite por compra.",
    user_cap: "Llegaste al límite de compras de este mes.",
    card_changed: "Tu tarjeta cambió desde que preparé el pedido. No se cobró nada; revísalo de nuevo.",
    card_declined: "La tarjeta fue rechazada. No se cobró nada.",
    card_expired: "Esa tarjeta está vencida. Guarda otra tarjeta para continuar.",
    confirmation_expired: "Este pedido venció. No se cobró nada; pídelo de nuevo y lo preparo.",
    in_progress: "Este pago ya está en curso.",
    too_many_attempts: "Tres intentos no pasaron. No intentaré este pedido de nuevo; usa otra tarjeta.",
    needs_cvc: "El banco rechazó el código de seguridad. Escribe el CVC de la tarjeta y toca Pagar de nuevo.",
    verifying: "Estoy verificando con el banco si el pago pasó. No se cobrará de nuevo mientras tanto.",
    ledger_unavailable: "Los pagos no están disponibles ahora. No se cobró nada.",
  },
};

export function payError(lang: PayLang, code: PayErrorCode): string {
  return ERR[lang]?.[code] ?? ERR.pt[code];
}

export function brandName(brand: string): string {
  const b = String(brand ?? "").toLowerCase();
  const map: Record<string, string> = { visa: "Visa", mastercard: "Mastercard", amex: "Amex", elo: "Elo", hipercard: "Hipercard", discover: "Discover", diners: "Diners", jcb: "JCB", unionpay: "UnionPay" };
  return map[b] ?? (b ? b.charAt(0).toUpperCase() + b.slice(1) : "Cartão");
}

const DONE: Record<PayLang, (what: string, amount: string, card: string, sandbox: boolean) => string> = {
  pt: (w, a, c, s) => s ? `Pronto (modo teste): ${w}, ${a} no ${c}. Nada foi cobrado.` : `Pago: ${w}, ${a} no ${c}.`,
  en: (w, a, c, s) => s ? `Done (test mode): ${w}, ${a} on ${c}. Nothing was charged.` : `Paid: ${w}, ${a} on ${c}.`,
  es: (w, a, c, s) => s ? `Listo (modo de prueba): ${w}, ${a} en ${c}. No se cobró nada.` : `Pagado: ${w}, ${a} en ${c}.`,
};

/** Linha única de confirmação depois do pagamento. `amount` já formatado. */
export function payDoneLine(lang: PayLang, input: { merchantName: string; amount: string; cardBrand: string; cardLast4: string; sandbox: boolean }): string {
  return DONE[lang](input.merchantName, input.amount, `${brandName(input.cardBrand)} •••• ${input.cardLast4}`, input.sandbox);
}

const PREPARING: Record<PayLang, (merchant: string) => string> = {
  pt: (m) => `Preparei o pedido em ${m}. Confira os itens e as taxas no cartão abaixo e toque em **Pagar**; nada é cobrado antes disso.`,
  en: (m) => `I prepared the order at ${m}. Check the items and fees on the card below and tap **Pay**; nothing is charged before that.`,
  es: (m) => `Preparé el pedido en ${m}. Revisa los artículos y las tasas en la tarjeta de abajo y toca **Pagar**; no se cobra nada antes.`,
};
export function preparingReply(lang: PayLang, merchantName: string): string {
  return PREPARING[lang](merchantName);
}

const TAP: Record<PayLang, string> = {
  pt: "Para pagar, toque em **Pagar** no cartão do pedido. Uma resposta digitada não faz a cobrança.",
  en: "To pay, tap **Pay** on the order card. A typed reply doesn't make the charge.",
  es: "Para pagar, toca **Pagar** en la tarjeta del pedido. Una respuesta escrita no hace el cobro.",
};
export function tapToPayReply(lang: PayLang): string {
  return TAP[lang];
}

/** Texto puro para o Vibe Code (sem ** de markdown). */
export function plainPayText(md: string): string {
  return String(md ?? "").replace(/\*\*([^*]+)\*\*/g, "$1");
}
