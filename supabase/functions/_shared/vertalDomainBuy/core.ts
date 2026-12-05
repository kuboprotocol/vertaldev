/**
 * "Compro o domínio pra você" — Vertal Chat, Vibe Code / VERTAL Code AI e /builder.
 *
 * Pedido do Laércio (05/12/2026 13:59 e 14:02): no Vibe Code ele pediu "compra o domínio da SunKAI" e recebeu só o
 * passo a passo. Agora o agente age como o Hark: confere se o nome está livre e o preço de verdade, sugere UMA opção
 * ("eu compro pra você") e mantém o guia ("Comprar domínio →") como alternativa. Se o cliente quiser, mostra o
 * cartão do pedido (domínio, anos, total, renovação, titular e o cartão salvo com bandeira + final). Só cobra
 * quando o cliente toca em Aprovar. Sem cartão salvo, abre o formulário seguro do cartão (Stripe Elements; o número
 * nunca passa pelo chat, pelo modelo nem pelo nosso servidor) e segue sozinho para o cartão do pedido.
 *
 * Este módulo é PURO (sem Deno, DOM, banco; rede só pelo `fetch` injetado): roda igual nas edge functions e no vitest.
 *
 * Flags (secret próprio OU chave dentro de VERTAL_GPU_CONFIG; o secret próprio vence) — tudo DESLIGADO por padrão:
 *   VERTAL_DOMAIN_BUY_ENABLED        "true" liga. Sem valor = desligado para todos.
 *   VERTAL_DOMAIN_BUY_USER_IDS       vazio = só a conta do Laércio; lista de ids; "*" = todos (decisão dele).
 *   VERTAL_DOMAIN_BUY_SURFACES       padrão "chat,code,builder".
 *   VERTAL_DOMAIN_BUY_LIVE           "true" = cobrança REAL no cartão + registro REAL no parceiro. Padrão: modo teste
 *                                    (nada é cobrado nem registrado; o cartão do pedido diz "modo teste").
 *   VERTAL_DOMAIN_BUY_REGISTRAR      "sandbox" (padrão; disponibilidade real por RDAP, preço de tabela, registro simulado)
 *                                    ou "vertal_app" (balcão de domínios do vertal.app: Porkbun / ResellerClub).
 *   VERTAL_DOMAIN_BUY_PARTNER_URL    padrão https://vertal.app (só https).
 *   VERTAL_DOMAIN_BUY_USER_CAP_USD   teto por cliente em 30 dias (padrão 100).
 *   VERTAL_DOMAIN_BUY_SPEND_CAP_USD  teto de todos os clientes somados em 30 dias (padrão 150, igual ao balcão).
 *   VERTAL_DOMAIN_BUY_MAX_ORDER_USD  teto por pedido (padrão 60; domínio premium nunca entra).
 *   VERTAL_DOMAIN_BUY_CODE_TYPED_YES "true" = no Vibe Code um "sim" digitado também aprova. Padrão: só o toque em Aprovar.
 *   VERTAL_DOMAIN_BUY_SEAL_SECRET    opcional (32+); sem ele a chave do selo é derivada da service role.
 *   VERTAL_DOMAIN_BUY_MARGIN_PERCENT / _MARGIN_MIN_USD   só no modo sandbox (no parceiro o preço vem do balcão). 25 / 3.
 *   VERTAL_DOMAIN_BUY_FX_BUFFER_PERCENT  folga sobre o câmbio em toda moeda fora do dólar (padrão 3).
 *   VERTAL_DOMAIN_BUY_USD_<MOEDA>    câmbio manual de reserva (unidades por US$ 1) quando a cotação ao vivo falha:
 *                                    VERTAL_DOMAIN_BUY_USD_BRL (padrão 5.60), VERTAL_DOMAIN_BUY_USD_EUR, _USD_JPY…
 *   VERTAL_DOMAIN_BUY_CURRENCIES     moedas que o Stripe da Vertal aceita (padrão: lista do Stripe para conta BR).
 *
 * Moeda (regra do Laércio, 05/12/2026 14:36): preço e cobrança na moeda do PAÍS do cliente (currency.ts), não do idioma.
 */
import {
  chooseCurrency, clientLocale, convertUsdCents, currencyNote, effectiveRate, fallbackToUsd, formatMoney, meetsStripeMinimum,
  STRIPE_BR_PRESENTMENT, type CurrencyChoice,
} from "./currency.ts";
import { fxOverridesFrom } from "./fx.ts";

export { formatMoney } from "./currency.ts";

type Env = Record<string, string | undefined>;

export const DOMAIN_BUY_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio
export const DEFAULT_PARTNER_URL = "https://vertal.app";
export type DomainBuySurface = "chat" | "code" | "builder";
export const DOMAIN_BUY_SURFACES: readonly DomainBuySurface[] = ["chat", "code", "builder"];
export type BuyLang = "pt" | "en" | "es";

const TRUTHY = /^(1|true|yes|on|sim)$/i;
const FLAG_KEY = /^VERTAL_DOMAIN_BUY_[A-Z0-9_]+$/;

/** Puxa as chaves VERTAL_DOMAIN_BUY_* de VERTAL_GPU_CONFIG (o secret próprio vence). Não lê nem muda outras chaves. */
export function domainBuyEnvFrom(env: Env): Env {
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

export interface DomainBuyConfig {
  enabled: boolean;
  allUsers: boolean;
  userIds: string[];
  surfaces: DomainBuySurface[];
  live: boolean;
  registrar: "sandbox" | "vertal_app";
  partnerUrl: string;
  userCapUsdCents: number;
  spendCapUsdCents: number;
  maxOrderUsdCents: number;
  codeTypedYes: boolean;
  usdBrl: number;
  fxBufferPercent: number;
  /** Câmbio manual por moeda (reserva da cotação ao vivo). BRL sempre tem (VERTAL_DOMAIN_BUY_USD_BRL, padrão 5.60). */
  fxOverrides: Record<string, number>;
  /** Moedas que o Stripe da Vertal aceita cobrar (maiúsculas). */
  currencies: string[];
  marginPercent: number;
  marginMinUsd: number;
}

function num(v: unknown, def: number, min: number, max: number): number {
  const n = Number(String(v ?? "").trim().replace(",", "."));
  return Number.isFinite(n) && String(v ?? "").trim() !== "" && n >= min && n <= max ? n : def;
}

export function loadDomainBuyConfig(envIn: Env): DomainBuyConfig {
  const env = domainBuyEnvFrom(envIn ?? {});
  const rawIds = String(env.VERTAL_DOMAIN_BUY_USER_IDS ?? "").trim();
  const allUsers = rawIds === "*";
  const userIds = (rawIds && !allUsers ? rawIds : DOMAIN_BUY_OWNER_IDS.join(","))
    .split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const rawSurfaces = String(env.VERTAL_DOMAIN_BUY_SURFACES ?? "").trim().toLowerCase();
  const surfaces = (rawSurfaces ? rawSurfaces.split(/[\s,;]+/) : [...DOMAIN_BUY_SURFACES])
    .filter((s): s is DomainBuySurface => (DOMAIN_BUY_SURFACES as readonly string[]).includes(s));
  let partnerUrl = DEFAULT_PARTNER_URL;
  const rawUrl = String(env.VERTAL_DOMAIN_BUY_PARTNER_URL ?? "").trim();
  if (rawUrl) {
    try {
      const u = new URL(rawUrl);
      if (u.protocol === "https:" && !u.username && !u.password) partnerUrl = u.origin;
    } catch { /* inválida: padrão */ }
  }
  const usdBrl = num(env.VERTAL_DOMAIN_BUY_USD_BRL, 5.6, 1, 50);
  const rawCur = String(env.VERTAL_DOMAIN_BUY_CURRENCIES ?? "").trim().toUpperCase();
  const currencies = rawCur ? [...new Set(["USD", ...rawCur.split(/[\s,;]+/).filter((c) => /^[A-Z]{3}$/.test(c))])] : [...STRIPE_BR_PRESENTMENT];
  const registrar = String(env.VERTAL_DOMAIN_BUY_REGISTRAR ?? "").trim().toLowerCase() === "vertal_app" ? "vertal_app" : "sandbox";
  return {
    enabled: TRUTHY.test(String(env.VERTAL_DOMAIN_BUY_ENABLED ?? "").trim()),
    allUsers,
    userIds,
    surfaces,
    live: TRUTHY.test(String(env.VERTAL_DOMAIN_BUY_LIVE ?? "").trim()),
    registrar,
    partnerUrl,
    userCapUsdCents: Math.round(num(env.VERTAL_DOMAIN_BUY_USER_CAP_USD, 100, 0, 10_000) * 100),
    spendCapUsdCents: Math.round(num(env.VERTAL_DOMAIN_BUY_SPEND_CAP_USD, 150, 0, 100_000) * 100),
    maxOrderUsdCents: Math.round(num(env.VERTAL_DOMAIN_BUY_MAX_ORDER_USD, 60, 1, 5_000) * 100),
    codeTypedYes: TRUTHY.test(String(env.VERTAL_DOMAIN_BUY_CODE_TYPED_YES ?? "").trim()),
    usdBrl,
    fxBufferPercent: num(env.VERTAL_DOMAIN_BUY_FX_BUFFER_PERCENT, 3, 0, 50),
    marginPercent: num(env.VERTAL_DOMAIN_BUY_MARGIN_PERCENT, 25, 0, 300),
    marginMinUsd: num(env.VERTAL_DOMAIN_BUY_MARGIN_MIN_USD, 3, 0, 100),
    fxOverrides: { ...fxOverridesFrom(env), BRL: usdBrl },
    currencies,
  };
}

export function domainBuyAllowed(cfg: DomainBuyConfig, userId: string | null | undefined, surface: DomainBuySurface): boolean {
  if (!cfg.enabled || !cfg.surfaces.includes(surface)) return false;
  if (cfg.allUsers) return true;
  return !!userId && cfg.userIds.includes(String(userId).trim().toLowerCase());
}

/**
 * Cobrança e registro de verdade só com TUDO isto: VERTAL_DOMAIN_BUY_LIVE=true, parceiro vertal_app, chave do Stripe,
 * segredo da ligação com o vertal.app e o livro de pedidos (tabela) no banco. Faltou um → modo teste.
 */
export function isLiveMode(cfg: DomainBuyConfig, has: { stripeKey: boolean; serviceSecret: boolean; ledger: boolean }): boolean {
  return cfg.live && cfg.registrar === "vertal_app" && has.stripeKey && has.serviceSecret && has.ledger;
}

// ---------------------------------------------------------------------------
// Pedido do cliente
// ---------------------------------------------------------------------------

const DOMAIN_RE = /^(?=.{3,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function normalizeBuyDomain(v: unknown): string | null {
  let d = String(v ?? "").trim().toLowerCase();
  if (!d) return null;
  d = d.replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/\.$/, "").replace(/^www\./, "");
  return DOMAIN_RE.test(d) ? d : null;
}

export function tldOf(domain: string): string {
  return domain.endsWith(".com.br") || domain.endsWith(".net.br") || domain.endsWith(".org.br") || domain.endsWith(".app.br") || domain.endsWith(".dev.br")
    ? domain.split(".").slice(-2).join(".")
    : domain.split(".").pop() ?? "";
}

export function labelOf(domain: string): string {
  const tld = tldOf(domain);
  return domain.slice(0, domain.length - tld.length - 1).split(".").pop() ?? domain;
}

const NAME_STOP = new Set([
  "compra", "compre", "comprar", "comprem", "registra", "registre", "registrar", "dominio", "domínio", "dominios", "domínios",
  "pra", "para", "mim", "meu", "minha", "o", "a", "os", "as", "um", "uma", "do", "da", "de", "dos", "das", "no", "na", "app", "site",
  "projeto", "buy", "the", "domain", "for", "me", "my", "a", "an", "please", "por", "favor", "quero", "eu", "você", "voce", "agora",
  "cómprame", "dominio", "mi", "el", "la", "un", "una", "também", "tambem", "isso", "esse", "essa", "este", "esta", "novo", "nova",
]);

/** Rótulo de domínio a partir de um nome ("SunKAI" → "sunkai", "Loja da Maria" → "lojadamaria"). */
export function slugLabel(name: string): string | null {
  const s = String(name ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "");
  return s.length >= 2 && s.length <= 40 ? s : null;
}

/**
 * Nome do projeto no pedido ("compra o domínio da SunKAI" → "SunKAI"): palavra com maiúscula no meio/início que não é
 * comum. Sem isso, quem chama passa o nome do projeto aberto.
 */
export function projectNameFromText(text: string): string | null {
  const words = String(text ?? "").replace(/[“”"'`]/g, " ").split(/[^\p{L}\p{N}-]+/u).filter(Boolean);
  for (const w of words) {
    if (NAME_STOP.has(w.toLowerCase())) continue;
    if (/^\p{Lu}/u.test(w) && words.indexOf(w) > 0) return w;
    if (/\p{Ll}\p{Lu}/u.test(w)) return w;
  }
  return null;
}

/** Candidatos: o pedido primeiro, depois as variações usuais (no idioma do cliente). */
export function candidateDomains(input: { domain?: string | null; name?: string | null; lang: BuyLang }): string[] {
  const out: string[] = [];
  const push = (d: string | null) => { if (d && !out.includes(d) && out.length < 6) out.push(d); };
  const asked = normalizeBuyDomain(input.domain);
  const label = asked ? labelOf(asked) : slugLabel(input.name ?? "");
  if (asked) push(asked);
  if (!label) return out;
  const tlds = input.lang === "pt" ? ["com.br", "com", "app", "dev"] : ["com", "app", "dev", "io"];
  for (const t of tlds) push(normalizeBuyDomain(`${label}.${t}`));
  push(normalizeBuyDomain(`${input.lang === "pt" ? "use" : "get"}${label}.com`));
  return out;
}

// ---------------------------------------------------------------------------
// Preço
// ---------------------------------------------------------------------------

/** Moeda ISO 4217 (maiúsculas): a do país do cliente, ou USD (ver currency.ts). O idioma não decide a moeda. */
export type BuyCurrency = string;

/** Moeda escolhida + câmbio usado + locale do cliente (formatação). */
export interface Pricing {
  choice: CurrencyChoice;
  /** Unidades locais por US$ 1 (sem a folga). */
  rate: number;
  rateSource: string;
  bufferPercent: number;
  locale: string;
}

/** Sem país conhecido: US$. */
export function usdPricing(lang: BuyLang, browserLocale?: unknown): Pricing {
  return {
    choice: { currency: "USD", country: null, source: "default", native: "USD", fallback: null },
    rate: 1, rateSource: "usd", bufferPercent: 0, locale: clientLocale(lang, null, browserLocale),
  };
}

/** Monta o preço pela moeda do país. `rateOf` devolve a cotação (ao vivo ou override); null = sem cotação → US$. */
export async function pricingFor(input: {
  lang: BuyLang; hints: { cardCountry?: string | null; customerCountry?: string | null; requestCountry?: string | null; timeZoneCountry?: string | null };
  currencies: readonly string[]; bufferPercent: number; browserLocale?: unknown;
  rateOf: (currency: string) => Promise<{ rate: number; source: string } | null>;
}): Promise<Pricing> {
  let choice = chooseCurrency(input.hints, input.currencies);
  let fx: { rate: number; source: string } | null = { rate: 1, source: "usd" };
  if (choice.currency !== "USD") {
    fx = await input.rateOf(choice.currency).catch(() => null);
    if (!fx || !(fx.rate > 0)) {
      choice = fallbackToUsd(choice, "no_rate");
      fx = { rate: 1, source: "usd" };
    }
  }
  return {
    choice, rate: fx.rate, rateSource: fx.source,
    bufferPercent: choice.currency === "USD" ? 0 : input.bufferPercent,
    locale: clientLocale(input.lang, choice.country, input.browserLocale),
  };
}

/** Preço em US$ (centavos) → `amount` do Stripe na moeda escolhida. */
export function priceIn(p: Pricing, usdCents: number): number {
  return convertUsdCents(usdCents, p.choice.currency, p.rate, p.bufferPercent);
}

/** Abaixo do mínimo do Stripe na moeda local → recua para US$ (com aviso). */
export function ensureMinimum(p: Pricing, usdCents: number): Pricing {
  if (p.choice.currency === "USD" || meetsStripeMinimum(priceIn(p, usdCents), p.choice.currency, usdCents)) return p;
  return { ...p, choice: fallbackToUsd(p.choice, "below_minimum"), rate: 1, rateSource: "usd", bufferPercent: 0 };
}

export function pricingNote(lang: BuyLang, p: Pricing): string | null {
  return currencyNote(lang, p.choice);
}

export function pricingRate(p: Pricing): number {
  return effectiveRate(p.rate, p.bufferPercent);
}

/** Mesma conta do balcão (vertal: src/lib/domains/pricing.ts): atacado + margem, câmbio com folga, real inteiro para cima. */
export function sandboxSellPrice(wholesaleUsdCents: number, cfg: Pick<DomainBuyConfig, "marginPercent" | "marginMinUsd" | "usdBrl" | "fxBufferPercent">): { usdCents: number; brlCents: number } {
  const margin = Math.max(Math.ceil((wholesaleUsdCents * cfg.marginPercent) / 100), Math.round(cfg.marginMinUsd * 100));
  const usdCents = wholesaleUsdCents + margin;
  const fx = Math.round(cfg.usdBrl * (1 + cfg.fxBufferPercent / 100) * 10000) / 10000;
  return { usdCents, brlCents: Math.ceil((usdCents * fx) / 100) * 100 };
}


// ---------------------------------------------------------------------------
// Cotação (vinda do registrador)
// ---------------------------------------------------------------------------

export interface DomainQuote {
  domain: string;
  /** true livre; false ocupado/premium; null = não deu para conferir agora. */
  available: boolean | null;
  premium: boolean;
  /** 1º ano, já com a margem Vertal. */
  price: { brlCents: number; usdCents: number } | null;
  renewal: { brlCents: number; usdCents: number } | null;
  sandbox: boolean;
}

export interface OfferOption {
  domain: string;
  available: boolean | null;
  amountMinor: number | null;
  renewalMinor: number | null;
  currency: BuyCurrency;
}

export interface DomainBuyOffer {
  v: 1;
  asked: string | null;
  suggested: string | null;
  options: OfferOption[];
  currency: BuyCurrency;
  lang: BuyLang;
  sandbox: boolean;
  guideUrl: string | null;
  /** Projeto da conversa (para o próximo passo: apontar o DNS). */
  projectName: string | null;
  /** Locale do cliente para formatar os valores (Intl.NumberFormat). */
  locale: string;
  /** País que decidiu a moeda (null = desconhecido → US$). */
  country: string | null;
  /** Aviso quando a cobrança caiu em US$ (moeda do país não aceita, sem cotação, abaixo do mínimo). */
  currencyNote: string | null;
}

export function buildOffer(input: {
  quotes: DomainQuote[]; asked: string | null; lang: BuyLang; guideUrl: string | null; projectName: string | null; maxOrderUsdCents: number;
  /** Moeda do país do cliente + câmbio. Sem ela: US$. */
  pricing?: Pricing;
}): DomainBuyOffer {
  const pricing = input.pricing ?? usdPricing(input.lang);
  const currency = pricing.choice.currency;
  const minorOf = (p: { usdCents: number } | null) => (p ? priceIn(pricing, p.usdCents) : null);
  const options: OfferOption[] = input.quotes.map((q) => ({
    domain: q.domain,
    available: q.premium ? false : q.available,
    amountMinor: minorOf(q.price),
    renewalMinor: minorOf(q.renewal ?? q.price),
    currency,
  }));
  const buyable = (o: OfferOption, q: DomainQuote) => o.available === true && o.amountMinor != null && (q.price?.usdCents ?? Infinity) <= input.maxOrderUsdCents;
  const pick = options.find((o, i) => buyable(o, input.quotes[i]));
  return {
    v: 1,
    asked: input.asked,
    suggested: pick?.domain ?? null,
    options: options.slice(0, 4),
    currency,
    lang: input.lang,
    sandbox: input.quotes.some((q) => q.sandbox),
    guideUrl: input.guideUrl,
    projectName: input.projectName,
    locale: pricing.locale,
    country: pricing.choice.country,
    currencyNote: pricingNote(input.lang, pricing),
  };
}

// ---------------------------------------------------------------------------
// Textos (resposta curta, primeiro a resposta, uma opção sugerida)
// ---------------------------------------------------------------------------

export const BUY_FOR_ME_LABEL: Record<BuyLang, string> = { pt: "Comprar pra mim", en: "Buy it for me", es: "Cómpralo por mí" };
const GUIDE_LABEL: Record<BuyLang, string> = { pt: "Comprar domínio", en: "Buy domain", es: "Comprar dominio" };
/** Marca no texto da oferta (o próximo "compre" do cliente sabe que é sobre esta oferta). */
export const OFFER_MARK_RE = /\*\*(?:Comprar pra mim|Buy it for me|Cómpralo por mí)\*\*/;

const T = {
  pt: {
    free: (d: string, p: string, r: string) => `**${d}** está livre: ${p} no 1º ano (renova por ${r}/ano).`,
    taken: (d: string) => `**${d}** já tem dono.`,
    unknown: (d: string) => `Não consegui confirmar agora se **${d}** está livre.`,
    alts: (list: string) => `Livres agora: ${list}.`,
    suggest: (d: string) => `Sugiro **${d}**: eu compro pra você agora. Toque em **Comprar pra mim** e aprove no cartão do pedido; nada é cobrado antes disso.`,
    guide: (link: string) => `Se preferir comprar você mesmo: [${GUIDE_LABEL.pt} →](${link})`,
    none: "Não achei nenhuma variação livre desse nome. Me diga outro nome que eu confiro na hora.",
    noName: "Qual nome você quer? Por exemplo: o nome do projeto. Eu confiro se está livre e o preço, e compro pra você.",
    sandbox: "_Modo teste: nada é cobrado nem registrado._",
    opened: (d: string) => `Abri o pedido de **${d}**. Confira no cartão e toque em **Aprovar**; só cobro depois disso.`,
    tapToApprove: (d: string) => `Para eu comprar **${d}**, toque em **Aprovar** no cartão do pedido. Só cobro depois desse toque.`,
  },
  en: {
    free: (d: string, p: string, r: string) => `**${d}** is available: ${p} for the first year (renews at ${r}/year).`,
    taken: (d: string) => `**${d}** is already taken.`,
    unknown: (d: string) => `I couldn't confirm right now whether **${d}** is available.`,
    alts: (list: string) => `Available now: ${list}.`,
    suggest: (d: string) => `I suggest **${d}**, and I can buy it for you now. Tap **Buy it for me** and approve the order card; nothing is charged before that.`,
    guide: (link: string) => `If you'd rather buy it yourself: [${GUIDE_LABEL.en} →](${link})`,
    none: "I couldn't find a free variation of that name. Tell me another name and I'll check it right away.",
    noName: "Which name do you want? For example, the project's name. I'll check availability and price, and buy it for you.",
    sandbox: "_Test mode: nothing is charged or registered._",
    opened: (d: string) => `I opened the order for **${d}**. Check the card and tap **Approve**; I only charge after that.`,
    tapToApprove: (d: string) => `To buy **${d}**, tap **Approve** on the order card. I only charge after that tap.`,
  },
  es: {
    free: (d: string, p: string, r: string) => `**${d}** está libre: ${p} el primer año (se renueva por ${r}/año).`,
    taken: (d: string) => `**${d}** ya tiene dueño.`,
    unknown: (d: string) => `No pude confirmar ahora si **${d}** está libre.`,
    alts: (list: string) => `Libres ahora: ${list}.`,
    suggest: (d: string) => `Te sugiero **${d}**: lo compro por ti ahora. Toca **Cómpralo por mí** y aprueba la tarjeta del pedido; no se cobra nada antes.`,
    guide: (link: string) => `Si prefieres comprarlo tú: [${GUIDE_LABEL.es} →](${link})`,
    none: "No encontré ninguna variación libre de ese nombre. Dime otro nombre y lo reviso al momento.",
    noName: "¿Qué nombre quieres? Por ejemplo, el del proyecto. Reviso si está libre y el precio, y lo compro por ti.",
    sandbox: "_Modo de prueba: no se cobra ni se registra nada._",
    opened: (d: string) => `Abrí el pedido de **${d}**. Revisa la tarjeta y toca **Aprobar**; solo cobro después.`,
    tapToApprove: (d: string) => `Para comprar **${d}**, toca **Aprobar** en la tarjeta del pedido. Solo cobro después de ese toque.`,
  },
} as const;

export function buyText(lang: BuyLang) {
  return T[lang];
}

/** Link do guia (página de domínios, aba Comprar, nome preenchido). null = sem guia ("em breve"). */
export function guideLink(deskUrl: string | null, domain: string | null): string | null {
  if (!deskUrl) return null;
  try {
    const u = new URL(deskUrl);
    u.searchParams.set("tab", "buy");
    if (domain) u.searchParams.set("domain", domain);
    return u.toString();
  } catch {
    return null;
  }
}

/** Resposta da oferta (markdown curto). `buyForMeLink` = link do botão quando a superfície não tem o cartão (/builder). */
export function offerReply(offer: DomainBuyOffer, opts: { buyForMeLink?: string | null } = {}): string {
  const t = T[offer.lang];
  const lines: string[] = [];
  if (!offer.options.length) return [t.noName, offer.guideUrl ? t.guide(offer.guideUrl) : ""].filter(Boolean).join("\n\n");
  const first = offer.options[0];
  const money = (m: number | null) => (m == null ? "—" : formatMoney(m, offer.currency, offer.locale || offer.lang));
  if (first.available === true && first.amountMinor != null) lines.push(t.free(first.domain, money(first.amountMinor), money(first.renewalMinor)));
  else if (first.available === false) lines.push(t.taken(first.domain));
  else lines.push(t.unknown(first.domain));
  const alts = offer.options.slice(1).filter((o) => o.available === true && o.amountMinor != null);
  if (first.available !== true && alts.length) lines.push(t.alts(alts.map((o) => `**${o.domain}** (${money(o.amountMinor)})`).join(", ")));
  if (offer.suggested) {
    lines.push(t.suggest(offer.suggested));
    if (opts.buyForMeLink) lines.push(`[${BUY_FOR_ME_LABEL[offer.lang]} →](${opts.buyForMeLink})`);
  } else lines.push(t.none);
  if (offer.suggested && offer.currencyNote) lines.push(`_${offer.currencyNote}_`);
  if (offer.guideUrl) lines.push(t.guide(offer.guideUrl));
  if (offer.sandbox) lines.push(t.sandbox);
  return lines.join("\n\n");
}

/**
 * Texto da oferta sem marcação, para telas que mostram texto puro (Vibe Code: o balão da resposta não interpreta
 * markdown e mostrava ** e [rótulo](link) crus — smoke 05/12/2026). Links viram "rótulo: https://…" (o Vibe Code
 * deixa https clicável); negrito e itálico de linha inteira saem; o resto do texto fica igual.
 */
export function plainBuyText(md: string): string {
  return String(md ?? "")
    .replace(/\[([^\]\n]+?)\s*→?\]\((https?:\/\/[^\s)]+)\)/g, (_m, label: string, url: string) => `${label.trim()}: ${url}`)
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/^_([^_\n].*?)_$/gm, "$1");
}

// ---------------------------------------------------------------------------
// Intenção
// ---------------------------------------------------------------------------

/** "compre", "pode comprar", "compra pra mim", "eu quero que você compre" (resposta à oferta). */
const BUY_FOR_ME_RE = /^(?:sim[,!.]?\s*)?(?:pode\s+)?(?:compr[ae](?:\s+(?:pra|para)\s+mim)?|compre(?:\s+(?:pra|para)\s+mim)?|pode comprar|quero que (?:voc[êe] )?compre|compra(?:r)? pra mim|faz(?:\s+a\s+compra)?|buy it(?: for me)?|go ahead and buy|please buy|c[oó]mpralo(?: por m[ií])?|c[oó]mpramelo)(?:\s+(?:o|a|esse|este|ele|it))?(?:\s+\S+\.[a-z.]{2,10})?\s*[!.]?$/i;

export function isBuyForMeReply(text: string): boolean {
  const t = String(text ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  return t.length <= 80 && BUY_FOR_ME_RE.test(t);
}

// ---------------------------------------------------------------------------
// Selo do pedido pronto (AES-GCM): domínio + anos + preço + moeda + cartão + usuário + superfície, 10 min
// ---------------------------------------------------------------------------

export interface BuyPending {
  v: 1;
  userId: string;
  surface: DomainBuySurface;
  domain: string;
  years: number;
  /** Valor no `amount` do Stripe, na moeda abaixo — travado: é o que o cliente viu e o que é cobrado. */
  amountMinor: number;
  currency: BuyCurrency;
  /** Mesmo pedido em US$ (tetos de gasto e conferência de preço são sempre em dólar). */
  usdCents: number;
  renewalMinor: number | null;
  /** País que decidiu a moeda, câmbio efetivo (com a folga) e fonte da cotação — auditoria. */
  country?: string | null;
  fxRate?: number;
  fxSource?: string;
  /** Locale do cliente (formatação da linha de confirmação). */
  locale?: string;
  paymentMethodId: string;
  cardId: string;
  sandbox: boolean;
  /** Chave de idempotência do pedido (cobrança, registro e estorno usam derivados dela). */
  nonce: string;
  exp: number;
}

export const PENDING_TTL_MS = 10 * 60_000;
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
  const raw = await crypto.subtle.digest("SHA-256", enc.encode(`vertal-domain-buy:v1:${secret}`));
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export function domainBuySealSecretFrom(env: Env): string | null {
  const own = String(env?.VERTAL_DOMAIN_BUY_SEAL_SECRET ?? "").trim();
  if (own.length >= 32) return own;
  const sr = String(env?.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  return sr.length >= 20 ? `sr:${sr}` : null;
}

export async function sealBuyPending(secret: string, p: Omit<BuyPending, "v" | "exp">, nowMs: number): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body: BuyPending = { v: 1, ...p, exp: nowMs + PENDING_TTL_MS };
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await sealKey(secret), enc.encode(JSON.stringify(body))));
  return `vdb1.${b64url(iv)}.${b64url(ct)}`;
}

/** Abre o selo; null se adulterado, de outro usuário/superfície ou vencido. `allowExpired` só para retomar um pedido já pago. */
export async function openBuyPending(secret: string, sealed: unknown, userId: string, surface: DomainBuySurface, nowMs: number, allowExpired = false): Promise<BuyPending | null> {
  if (typeof sealed !== "string" || sealed.length > 4000) return null;
  const m = /^vdb1\.([A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{20,})$/.exec(sealed);
  if (!m) return null;
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64url(m[1]) }, await sealKey(secret), unb64url(m[2]));
    const p = JSON.parse(dec.decode(pt)) as BuyPending;
    if (p?.v !== 1 || p.userId !== userId || p.surface !== surface) return null;
    if (!allowExpired && !(p.exp > nowMs)) return null;
    if (!normalizeBuyDomain(p.domain) || !Number.isInteger(p.amountMinor) || p.amountMinor <= 0 || typeof p.nonce !== "string") return null;
    if (typeof p.currency !== "string" || !/^[A-Z]{3}$/.test(p.currency)) return null;
    return p;
  } catch {
    return null;
  }
}

export function newNonce(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(18)));
}

// ---------------------------------------------------------------------------
// Tetos de gasto
// ---------------------------------------------------------------------------

export function capCheck(input: { cfg: DomainBuyConfig; orderUsdCents: number; userSpent30dUsdCents: number; allSpent30dUsdCents: number }):
  { ok: true } | { ok: false; reason: "order_cap" | "user_cap" | "spend_cap" } {
  if (input.orderUsdCents > input.cfg.maxOrderUsdCents) return { ok: false, reason: "order_cap" };
  if (input.userSpent30dUsdCents + input.orderUsdCents > input.cfg.userCapUsdCents) return { ok: false, reason: "user_cap" };
  if (input.allSpent30dUsdCents + input.orderUsdCents > input.cfg.spendCapUsdCents) return { ok: false, reason: "spend_cap" };
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Mensagens para o cliente (no idioma dele; nunca nome de motor, registrador ou chave)
// ---------------------------------------------------------------------------

export type BuyErrorCode =
  | "off" | "invalid_input" | "unavailable" | "taken" | "premium" | "order_cap" | "user_cap" | "spend_cap" | "price_changed"
  | "card_changed" | "card_declined" | "card_expired" | "confirmation_expired" | "already_bought" | "in_progress"
  | "registration_failed" | "email_not_verified" | "ledger_unavailable" | "registrant_incomplete";

const ERR: Record<BuyLang, Record<BuyErrorCode, string>> = {
  pt: {
    off: "A compra de domínio pelo chat ainda não está liberada para a sua conta.",
    invalid_input: "Esse nome de domínio não é válido.",
    unavailable: "Não consegui falar com o registro de domínios agora. Tente em instantes.",
    taken: "Esse domínio acabou de ficar indisponível.",
    premium: "Esse domínio é premium (preço especial); não compro esse automaticamente.",
    order_cap: "Esse domínio passa do limite de preço por pedido.",
    user_cap: "Você chegou ao limite de compras de domínio deste mês.",
    spend_cap: "A compra de domínios atingiu o limite deste mês. Fale com o suporte da Vertal.",
    price_changed: "O preço mudou desde a cotação. Nada foi cobrado; preparei o pedido de novo com o valor novo.",
    card_changed: "O cartão mudou desde que preparei o pedido. Nada foi cobrado; confira o pedido de novo.",
    card_declined: "O cartão foi recusado. Nada foi cobrado. Tente outro cartão.",
    card_expired: "Esse cartão está vencido. Salve outro cartão para continuar.",
    confirmation_expired: "Esse pedido venceu (10 minutos). Nada foi cobrado; peça de novo que eu preparo.",
    already_bought: "Esse domínio já foi comprado por você.",
    in_progress: "Já tem uma compra desse domínio em andamento.",
    registration_failed: "O registro não deu certo, então estornei a cobrança no seu cartão.",
    email_not_verified: "Confirme seu e-mail na Vertal antes de comprar um domínio.",
    ledger_unavailable: "A compra de domínio está indisponível agora. Nada foi cobrado.",
    registrant_incomplete: "Faltam dados do titular do domínio (você).",
  },
  en: {
    off: "Buying domains in chat isn't enabled for your account yet.",
    invalid_input: "That domain name isn't valid.",
    unavailable: "I couldn't reach the domain registry right now. Try again in a moment.",
    taken: "That domain just became unavailable.",
    premium: "That's a premium domain (special price); I don't buy those automatically.",
    order_cap: "That domain is above the per-order price limit.",
    user_cap: "You've reached this month's domain purchase limit.",
    spend_cap: "Domain purchases hit this month's limit. Please contact Vertal support.",
    price_changed: "The price changed since the quote. Nothing was charged; I prepared the order again with the new price.",
    card_changed: "Your card changed since I prepared the order. Nothing was charged; please review the order again.",
    card_declined: "The card was declined. Nothing was charged. Try another card.",
    card_expired: "That card has expired. Save another card to continue.",
    confirmation_expired: "This order expired (10 minutes). Nothing was charged; ask again and I'll prepare it.",
    already_bought: "You already bought this domain.",
    in_progress: "A purchase of this domain is already in progress.",
    registration_failed: "The registration didn't go through, so I refunded the charge to your card.",
    email_not_verified: "Please confirm your email on Vertal before buying a domain.",
    ledger_unavailable: "Buying domains is unavailable right now. Nothing was charged.",
    registrant_incomplete: "The domain owner details (yours) are incomplete.",
  },
  es: {
    off: "La compra de dominios en el chat aún no está habilitada para tu cuenta.",
    invalid_input: "Ese nombre de dominio no es válido.",
    unavailable: "No pude conectar con el registro de dominios ahora. Inténtalo en un momento.",
    taken: "Ese dominio acaba de quedar no disponible.",
    premium: "Ese dominio es premium (precio especial); no lo compro automáticamente.",
    order_cap: "Ese dominio supera el límite de precio por pedido.",
    user_cap: "Llegaste al límite de compras de dominios de este mes.",
    spend_cap: "La compra de dominios llegó al límite de este mes. Contacta al soporte de Vertal.",
    price_changed: "El precio cambió desde la cotización. No se cobró nada; preparé el pedido de nuevo con el precio nuevo.",
    card_changed: "Tu tarjeta cambió desde que preparé el pedido. No se cobró nada; revisa el pedido de nuevo.",
    card_declined: "La tarjeta fue rechazada. No se cobró nada. Prueba otra tarjeta.",
    card_expired: "Esa tarjeta está vencida. Guarda otra tarjeta para continuar.",
    confirmation_expired: "Este pedido venció (10 minutos). No se cobró nada; pídelo de nuevo y lo preparo.",
    already_bought: "Ya compraste este dominio.",
    in_progress: "Ya hay una compra de este dominio en curso.",
    registration_failed: "El registro no se completó, así que reembolsé el cobro en tu tarjeta.",
    email_not_verified: "Confirma tu correo en Vertal antes de comprar un dominio.",
    ledger_unavailable: "La compra de dominios no está disponible ahora. No se cobró nada.",
    registrant_incomplete: "Faltan datos del titular del dominio (tú).",
  },
};

export function buyError(lang: BuyLang, code: BuyErrorCode): string {
  return ERR[lang]?.[code] ?? ERR.pt[code];
}

const DONE: Record<BuyLang, (d: string, amount: string, card: string, sandbox: boolean) => string> = {
  pt: (d, a, c, s) => s ? `Pronto (modo teste): **${d}** seria seu por ${a} no ${c}. Nada foi cobrado nem registrado.` : `Pronto: **${d}** é seu. Cobrei ${a} no ${c}.`,
  en: (d, a, c, s) => s ? `Done (test mode): **${d}** would be yours for ${a} on ${c}. Nothing was charged or registered.` : `Done: **${d}** is yours. I charged ${a} to ${c}.`,
  es: (d, a, c, s) => s ? `Listo (modo de prueba): **${d}** sería tuyo por ${a} en ${c}. No se cobró ni se registró nada.` : `Listo: **${d}** es tuyo. Cobré ${a} en ${c}.`,
};

export function doneLine(lang: BuyLang, input: { domain: string; amountMinor: number; currency: BuyCurrency; cardBrand: string; cardLast4: string; sandbox: boolean; locale?: string | null }): string {
  const card = `${brandName(input.cardBrand)} •••• ${input.cardLast4}`;
  return DONE[lang](input.domain, formatMoney(input.amountMinor, input.currency, input.locale || clientLocale(lang, null)), card, input.sandbox);
}

const NEXT: Record<BuyLang, (d: string, project: string | null) => string> = {
  pt: (d, p) => p ? `Quer que eu aponte **${d}** para o ${p}?` : `Quer que eu aponte **${d}** para o seu projeto?`,
  en: (d, p) => p ? `Want me to point **${d}** to ${p}?` : `Want me to point **${d}** to your project?`,
  es: (d, p) => p ? `¿Quieres que apunte **${d}** a ${p}?` : `¿Quieres que apunte **${d}** a tu proyecto?`,
};
export function nextStepLine(lang: BuyLang, domain: string, projectName: string | null): string {
  return NEXT[lang](domain, projectName);
}
/** Pedido que o botão "Apontar" manda ao chat (cai nas ferramentas de DNS quando elas estão ligadas). */
export function pointDnsPrompt(lang: BuyLang, domain: string, projectName: string | null): string {
  if (lang === "en") return `Point my domain ${domain} to ${projectName ? `my project ${projectName}` : "this project"}`;
  if (lang === "es") return `Apunta mi dominio ${domain} a ${projectName ? `mi proyecto ${projectName}` : "este proyecto"}`;
  return `Aponta meu domínio ${domain} para ${projectName ? `o meu projeto ${projectName}` : "este projeto"}`;
}

export function brandName(brand: string): string {
  const b = String(brand ?? "").toLowerCase();
  const map: Record<string, string> = { visa: "Visa", mastercard: "Mastercard", amex: "Amex", elo: "Elo", hipercard: "Hipercard", discover: "Discover", diners: "Diners", jcb: "JCB", unionpay: "UnionPay" };
  return map[b] ?? (b ? b.charAt(0).toUpperCase() + b.slice(1) : "Cartão");
}
