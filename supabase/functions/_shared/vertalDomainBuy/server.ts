/**
 * Porta de servidor da compra de domínio (Vertal Chat, Vibe Code / VERTAL Code AI, /builder). PURO: banco, Stripe,
 * parceiro e relógio chegam injetados (edge.ts liga as dependências; os testes usam versões em memória).
 *
 *   op "quote"            { domain?, name?, lang }   → oferta (livre? preço? alternativas) — não cobra nada
 *   op "prepare"          { domain, lang }           → "needs_card" | "needs_registrant" | "ready" (cartão do pedido + selo)
 *   op "save_registrant"  { fields }                 → grava os dados do titular (só quando o parceiro exige)
 *   op "confirm"          { pending, approved }      → cobra o cartão salvo (off_session) e DEPOIS registra; estorna se falhar
 *   op "resume"           { pending }                → depois da autenticação 3DS no navegador
 *   op "status"           { pending }                → pedido que ficou "registrando"
 *
 * Regras duras: nada é cobrado sem `approved === true` (toque em Aprovar). No Vibe Code, um "sim" digitado só vale com
 * VERTAL_DOMAIN_BUY_CODE_TYPED_YES. O selo (AES-GCM) prende usuário + superfície + domínio + anos + preço + moeda +
 * cartão, vence em 10 min, e o nonce dele é a chave de idempotência (cobrança, registro e estorno). Uma segunda
 * confirmação do mesmo pedido nunca cobra de novo.
 */
import { isExplicitYes } from "../vertalDns/core.ts";
import {
  buildOffer, buyError, candidateDomains, capCheck, doneLine, domainBuyAllowed, newNonce, nextStepLine, normalizeBuyDomain,
  openBuyPending, pointDnsPrompt, projectNameFromText, sealBuyPending, ensureMinimum, priceIn, pricingFor, pricingNote, pricingRate,
  type BuyErrorCode, type Pricing, type BuyLang, type BuyPending, type DomainBuyConfig, type DomainBuySurface,
} from "./core.ts";
import type { BuyLedger, BuyOrder } from "./ledger.ts";
import { cardExpired, type PaymentGateway, type SavedCard } from "./payments.ts";
import { PartnerError, type RegisterOutcome, type Registrant, type RegistrarPartner } from "./registrar.ts";
import { rateFor } from "./fx.ts";
import { countryFromTimeZone } from "./currency.ts";

export interface DomainBuyDeps {
  cfg: DomainBuyConfig;
  /** isLiveMode(...) já calculado: cobrança e registro reais. */
  live: boolean;
  partner: RegistrarPartner;
  payments: PaymentGateway;
  ledger: BuyLedger;
  sealSecret: string | null;
  getCard: (userId: string) => Promise<SavedCard | null>;
  getCustomerId: (userId: string) => Promise<string | null>;
  getRegistrant: (userId: string) => Promise<Partial<Registrant>>;
  saveRegistrant?: (userId: string, fields: Partial<Registrant>) => Promise<boolean>;
  guideUrl: (domain: string | null) => string | null;
  /** País do pedido (cabeçalho cf-ipcountry), 3º na ordem da moeda. */
  requestCountry?: string | null;
  /** Fuso IANA do navegador guardado pelo motor (Vibe Code, chat, /builder), 4º na ordem da moeda. O do corpo vence. */
  clientTimeZone?: string | null;
  /** País do cliente no Stripe / perfil / cobrança, 2º na ordem da moeda. */
  getCustomerCountry?: (userId: string) => Promise<string | null>;
  /** Cotação (unidades por US$ 1) ao vivo com override de reserva. Sem ela: só os overrides do config. */
  fxRate?: (currency: string) => Promise<{ rate: number; source: string } | null>;
  now?: () => number;
  log?: (e: { userId: string; op: string; outcome: string; domain?: string }) => void;
}

export interface DomainBuyResponse {
  status: number;
  body: Record<string, unknown>;
}

const PRICE_TOLERANCE_USD_CENTS = 50;
const DAY_MS = 24 * 60 * 60_000;
const MONTH_MS = 30 * DAY_MS;
const LANGS: BuyLang[] = ["pt", "en", "es"];

const ok = (body: Record<string, unknown>): DomainBuyResponse => ({ status: 200, body: { ok: true, ...body } });
function fail(status: number, lang: BuyLang, code: BuyErrorCode, extra: Record<string, unknown> = {}): DomainBuyResponse {
  return { status, body: { ok: false, error: code, message: buyError(lang, code), ...extra } };
}

function langOf(v: unknown): BuyLang {
  return LANGS.includes(v as BuyLang) ? (v as BuyLang) : "pt";
}

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

export function missingRegistrantFields(r: Partial<Registrant>, required: Array<keyof Registrant>): Array<keyof Registrant> {
  return required.filter((k) => !String(r[k] ?? "").trim());
}

/** Só dígitos no CPF/CNPJ e telefone; país em 2 letras. Campos desconhecidos saem. */
export function cleanRegistrant(raw: unknown): Partial<Registrant> {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: Partial<Registrant> = {};
  const name = str(r.name, 120);
  if (name.length >= 2) out.name = name;
  const phone = str(r.phone, 24).replace(/\D/g, "");
  if (phone.length >= 8 && phone.length <= 15) out.phone = phone;
  const cc = str(r.phoneCountryCode, 4).replace(/\D/g, "");
  if (cc) out.phoneCountryCode = cc;
  for (const k of ["address1", "address2", "city"] as const) {
    const v = str(r[k], 160);
    if (v) out[k] = v;
  }
  const state = str(r.state, 40);
  if (state) out.state = state.toUpperCase();
  const pc = str(r.postalCode, 16);
  if (pc) out.postalCode = pc;
  const country = str(r.country, 2).toUpperCase();
  if (/^[A-Z]{2}$/.test(country)) out.country = country;
  const tax = str(r.taxId, 20).replace(/\D/g, "");
  if (tax.length === 11 || tax.length === 14) out.taxId = tax;
  return out;
}

function publicCard(c: SavedCard) {
  return { brand: c.brand, last4: c.last4 };
}

/**
 * Moeda pelo PAÍS do cliente (regra do Laércio, 05/12/2026 14:36): país do cartão salvo → país do cliente no Stripe /
 * perfil / cobrança → país do pedido (cabeçalhos de geolocalização) → fuso IANA do navegador → US$.
 * O idioma não decide a moeda: o locale do navegador só formata o valor.
 */
async function pricingOf(deps: DomainBuyDeps, userId: string, lang: BuyLang, card: SavedCard | null, browserLocale: unknown, timeZone?: unknown): Promise<Pricing> {
  const cardCountry = card?.country ?? null;
  const customerCountry = !cardCountry && deps.getCustomerCountry ? await deps.getCustomerCountry(userId).catch(() => null) : null;
  // Sem país do IP (o Supabase pode não repassar cf-ipcountry): o fuso do navegador (mandado pelo cliente). Idioma, nunca.
  const requestCountry = deps.requestCountry ?? null;
  const timeZoneCountry = countryFromTimeZone(timeZoneOf(timeZone) ?? deps.clientTimeZone);
  return await pricingFor({
    lang, browserLocale, currencies: deps.cfg.currencies, bufferPercent: deps.cfg.fxBufferPercent,
    hints: { cardCountry, customerCountry, requestCountry, timeZoneCountry },
    rateOf: deps.fxRate ?? (async (c) => rateFor(c, null, deps.cfg.fxOverrides)),
  });
}

/** Fuso IANA mandado pelo cliente (string curta) ou null. */
function timeZoneOf(v: unknown): string | null {
  const t = typeof v === "string" ? v.trim() : "";
  return t && t.length <= 64 ? t : null;
}

export async function runDomainBuyRequest(deps: DomainBuyDeps, surface: DomainBuySurface, userId: string, raw: unknown): Promise<DomainBuyResponse> {
  const body = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const lang = langOf(body.lang);
  if (!domainBuyAllowed(deps.cfg, userId, surface)) return fail(404, lang, "off");
  const now = deps.now ?? (() => Date.now());
  const op = String(body.op ?? "");
  const log = (o: string, domain?: string) => deps.log?.({ userId, op, outcome: o, ...(domain ? { domain } : {}) });

  if (op === "quote") {
    const domain = normalizeBuyDomain(body.domain);
    const name = str(body.name, 80) || (body.text ? projectNameFromText(String(body.text)) : null);
    const list = candidateDomains({ domain, name, lang });
    if (!list.length) return ok({ status: "ok", offer: buildOffer({ quotes: [], asked: null, lang, guideUrl: deps.guideUrl(null), projectName: str(body.projectName, 80) || null, maxOrderUsdCents: deps.cfg.maxOrderUsdCents }) });
    const quotes = await deps.partner.quote(list).catch(() => null);
    if (!quotes) return fail(502, lang, "unavailable");
    const card = await deps.getCard(userId).catch(() => null);
    const pricing = await pricingOf(deps, userId, lang, card, body.locale, body.timeZone ?? body.timezone);
    const draft = buildOffer({ quotes, asked: domain, lang, guideUrl: null, projectName: str(body.projectName, 80) || null, maxOrderUsdCents: deps.cfg.maxOrderUsdCents, pricing });
    const offer = { ...draft, guideUrl: deps.guideUrl(draft.suggested ?? domain ?? list[0]) };
    log(offer.suggested ? "offered" : "none_free", offer.suggested ?? list[0]);
    return ok({ status: "ok", offer: { ...offer, sandbox: offer.sandbox || !deps.live } });
  }

  if (op === "prepare") {
    const domain = normalizeBuyDomain(body.domain);
    if (!domain) return fail(400, lang, "invalid_input");
    const years = 1; // v1: 1 ano (renovação desligada; o cartão do pedido mostra o valor de renovação)
    const [q] = await deps.partner.quote([domain]).catch(() => [null]);
    if (!q) return fail(502, lang, "unavailable");
    if (q.premium) return fail(409, lang, "premium");
    if (q.available !== true || !q.price) return fail(409, lang, q.available === false ? "taken" : "unavailable");
    if (q.price.usdCents > deps.cfg.maxOrderUsdCents) return fail(409, lang, "order_cap");
    const card = await deps.getCard(userId).catch(() => null);
    if (!card || cardExpired(card, new Date(now()))) {
      log(card ? "card_expired" : "needs_card", domain);
      return ok({ status: "needs_card", domain, ...(card ? { reason: "card_expired", message: buyError(lang, "card_expired") } : {}) });
    }
    const registrant = await deps.getRegistrant(userId).catch(() => ({} as Partial<Registrant>));
    const missing = missingRegistrantFields(registrant, deps.partner.requiredRegistrantFields(domain));
    if (missing.length) {
      log("needs_registrant", domain);
      return ok({
        status: "needs_registrant", domain, fields: missing,
        current: { name: registrant.name ?? "", email: registrant.email ?? "", country: registrant.country ?? (lang === "pt" ? "BR" : "") },
        message: buyError(lang, "registrant_incomplete"),
      });
    }
    if (!deps.sealSecret) return fail(503, lang, "unavailable");
    // Preço na moeda do país do cliente, convertido aqui (câmbio real) e TRAVADO no selo: o cobrado é o mostrado.
    const pricing = ensureMinimum(await pricingOf(deps, userId, lang, card, body.locale, body.timeZone ?? body.timezone), q.price.usdCents);
    const currency = pricing.choice.currency;
    const amountMinor = priceIn(pricing, q.price.usdCents);
    const renewalMinor = q.renewal ? priceIn(pricing, q.renewal.usdCents) : null;
    const sandbox = !deps.live || q.sandbox;
    const pending = await sealBuyPending(deps.sealSecret, {
      userId, surface, domain, years, amountMinor, currency, usdCents: q.price.usdCents, renewalMinor,
      country: pricing.choice.country, fxRate: pricingRate(pricing), fxSource: pricing.rateSource, locale: pricing.locale,
      paymentMethodId: card.paymentMethodId, cardId: card.id, sandbox, nonce: newNonce(),
    }, now());
    log("ready", domain);
    return ok({
      status: "ready",
      pending,
      order: {
        domain, years, amountMinor, currency, renewalMinor, autoRenew: false,
        registrant: { name: registrant.name ?? "", email: registrant.email ?? "" },
        card: publicCard(card), sandbox,
        locale: pricing.locale, country: pricing.choice.country, currencyNote: pricingNote(lang, pricing),
      },
    });
  }

  if (op === "save_registrant") {
    if (!deps.saveRegistrant) return fail(400, lang, "invalid_input");
    const fields = cleanRegistrant(body.fields);
    if (!Object.keys(fields).length) return fail(400, lang, "invalid_input");
    const saved = await deps.saveRegistrant(userId, fields).catch(() => false);
    return saved ? ok({ status: "ok" }) : fail(502, lang, "unavailable");
  }

  if (op === "confirm" || op === "resume" || op === "status") {
    if (!deps.sealSecret) return fail(503, lang, "unavailable");
    const p = await openBuyPending(deps.sealSecret, body.pending, userId, surface, now(), op !== "confirm");
    if (!p) return fail(400, lang, "confirmation_expired");
    if (!p.sandbox && !deps.ledger.durable) return fail(503, lang, "ledger_unavailable");
    if (!p.sandbox && deps.payments.simulated) return fail(503, lang, "ledger_unavailable");
    const existing = await deps.ledger.findByKey(userId, p.nonce).catch(() => null);
    if (op !== "confirm") return await continueOrder(deps, p, existing, lang, op, log);

    const approved = body.approved === true || (surface === "code" && deps.cfg.codeTypedYes && isExplicitYes(body.userText));
    if (!approved) {
      log("declined", p.domain);
      return ok({ status: "declined", domain: p.domain });
    }
    if (existing) return replay(deps, p, existing, lang);
    const active = await deps.ledger.findActiveForDomain(userId, p.domain, now() - DAY_MS).catch(() => null);
    if (active) return fail(409, lang, active.status === "registered" ? "already_bought" : "in_progress");

    const card = await deps.getCard(userId).catch(() => null);
    if (!card || card.paymentMethodId !== p.paymentMethodId) return fail(409, lang, "card_changed");
    const [q] = await deps.partner.quote([p.domain]).catch(() => [null]);
    if (!q) return fail(502, lang, "unavailable");
    if (q.premium || q.available !== true || !q.price) return fail(409, lang, q.available === false || q.premium ? "taken" : "unavailable");
    if (q.price.usdCents > p.usdCents + PRICE_TOLERANCE_USD_CENTS) return fail(409, lang, "price_changed", { reprepare: true });

    const [userSpent, allSpent] = await Promise.all([
      deps.ledger.spentUsdCents(now() - MONTH_MS, userId).catch(() => Infinity),
      deps.ledger.spentUsdCents(now() - MONTH_MS).catch(() => Infinity),
    ]);
    const cap = capCheck({ cfg: deps.cfg, orderUsdCents: p.usdCents, userSpent30dUsdCents: userSpent, allSpent30dUsdCents: allSpent });
    if (!cap.ok) {
      log(cap.reason, p.domain);
      return fail(409, lang, cap.reason);
    }
    const registrant = await deps.getRegistrant(userId).catch(() => ({} as Partial<Registrant>));
    if (missingRegistrantFields(registrant, deps.partner.requiredRegistrantFields(p.domain)).length) return fail(409, lang, "registrant_incomplete");
    const customerId = p.sandbox ? "sim_customer" : await deps.getCustomerId(userId).catch(() => null);
    if (!customerId) return fail(409, lang, "card_changed");

    const order = await deps.ledger.insert({
      userId, idempotencyKey: p.nonce, domain: p.domain, years: p.years, amountMinor: p.amountMinor, currency: p.currency,
      usdCents: p.usdCents, status: "charging", paymentReference: null, partnerOrderId: null, sandbox: p.sandbox, error: null,
    }).catch(() => null);
    if (!order) {
      const again = await deps.ledger.findByKey(userId, p.nonce).catch(() => null);
      return again ? replay(deps, p, again, lang) : fail(503, lang, "ledger_unavailable");
    }
    const charge = await deps.payments.charge({
      customerId, paymentMethodId: p.paymentMethodId, amountMinor: p.amountMinor, currency: p.currency,
      idempotencyKey: `vdb_${p.nonce}_charge`,
      description: `Domínio ${p.domain} (1 ano)`,
      metadata: {
        product: "vertal_domain_buy", vertal_user_id: userId, domain: p.domain, vdb_nonce: p.nonce, surface,
        usd_cents: String(p.usdCents), fx_rate: String(p.fxRate ?? 1), fx_source: p.fxSource ?? "", country: p.country ?? "",
      },
    }).catch(() => ({ status: "declined" as const, reference: null, code: "network" }));
    if (charge.status === "declined") {
      await deps.ledger.update(order.id, { status: "failed", paymentReference: charge.reference, error: `charge:${charge.code}` });
      log("card_declined", p.domain);
      return fail(402, lang, "card_declined");
    }
    if (charge.status === "requires_action") {
      await deps.ledger.update(order.id, { status: "needs_authentication", paymentReference: charge.reference });
      log("needs_authentication", p.domain);
      return ok({ status: "needs_authentication", clientSecret: charge.clientSecret, paymentMethodId: p.paymentMethodId, pending: body.pending });
    }
    await deps.ledger.update(order.id, { status: "charged", paymentReference: charge.reference });
    return await registerAndFinish(deps, p, { ...order, status: "charged", paymentReference: charge.reference }, card, lang, log);
  }

  return fail(400, lang, "invalid_input");
}

/** Mesma confirmação de novo (clique duplo, reenvio): devolve o estado, nunca cobra outra vez. */
async function replay(deps: DomainBuyDeps, p: BuyPending, o: BuyOrder, lang: BuyLang): Promise<DomainBuyResponse> {
  if (o.status === "registered") {
    const card = await deps.getCard(o.userId).catch(() => null);
    return ok(doneBody(p, card, lang, o));
  }
  if (o.status === "refunded") return fail(409, lang, "registration_failed");
  if (o.status === "failed") return fail(409, lang, "card_declined");
  return fail(409, lang, "in_progress");
}

async function continueOrder(deps: DomainBuyDeps, p: BuyPending, o: BuyOrder | null, lang: BuyLang, op: string, log: (o: string, d?: string) => void): Promise<DomainBuyResponse> {
  if (!o) return fail(400, lang, "confirmation_expired");
  const card = await deps.getCard(o.userId).catch(() => null);
  if (op === "resume") {
    if (o.status !== "needs_authentication" || !o.paymentReference) return replay(deps, p, o, lang);
    const pi = await deps.payments.retrieve(o.paymentReference).catch(() => null);
    const matches = !!pi && pi.status === "succeeded" && (deps.payments.simulated || (pi.metadata?.vdb_nonce === p.nonce && pi.amountMinor === p.amountMinor && pi.currency === p.currency));
    if (!matches) {
      if (pi && pi.status === "succeeded") {
        // Pago, mas não bate com o pedido: devolve o dinheiro.
        await deps.payments.refund({ reference: o.paymentReference, idempotencyKey: `vdb_${p.nonce}_refund` }).catch(() => null);
        await deps.ledger.update(o.id, { status: "refunded", error: "resume_mismatch" });
        return fail(409, lang, "registration_failed");
      }
      await deps.ledger.update(o.id, { status: "failed", error: `auth:${pi?.status ?? "unknown"}` });
      return fail(402, lang, "card_declined");
    }
    await deps.ledger.update(o.id, { status: "charged" });
    return await registerAndFinish(deps, p, { ...o, status: "charged" }, card, lang, log);
  }
  // status
  if (o.status === "registering" && o.partnerOrderId) {
    const out = await deps.partner.orderStatus(o.partnerOrderId).catch(() => null);
    if (out) return await finish(deps, p, o, out, card, lang, log);
  }
  if (o.status === "registering") return ok({ status: "registering", domain: p.domain });
  return replay(deps, p, o, lang);
}

async function registerAndFinish(deps: DomainBuyDeps, p: BuyPending, o: BuyOrder, card: SavedCard | null, lang: BuyLang, log: (o: string, d?: string) => void): Promise<DomainBuyResponse> {
  await deps.ledger.update(o.id, { status: "registering" });
  const registrant = await deps.getRegistrant(o.userId).catch(() => ({} as Partial<Registrant>));
  const input = {
    domain: p.domain, years: p.years, registrant: registrant as Registrant, idempotencyKey: `vdb_${p.nonce}`,
    payment: { reference: o.paymentReference ?? "", amountMinor: p.amountMinor, currency: p.currency },
  };
  let out: RegisterOutcome | null = null;
  for (let attempt = 0; attempt < 2 && !out; attempt++) {
    try {
      out = await deps.partner.register(input);
    } catch (e) {
      // 4xx = recusa clara do parceiro (nada registrado) → estorna. Rede/5xx = não sabemos: mesma chave, uma nova tentativa.
      if (e instanceof PartnerError && e.status >= 400 && e.status < 500) out = { status: "failed", orderId: null, reason: e.message };
    }
  }
  if (!out) {
    log("registering_unknown", p.domain);
    return ok({ status: "registering", domain: p.domain });
  }
  return await finish(deps, p, o, out, card, lang, log);
}

function doneBody(p: BuyPending, card: SavedCard | null, lang: BuyLang, o: Pick<BuyOrder, "sandbox">) {
  return {
    status: "registered",
    domain: p.domain,
    amountMinor: p.amountMinor,
    currency: p.currency,
    sandbox: o.sandbox,
    message: doneLine(lang, { domain: p.domain, amountMinor: p.amountMinor, currency: p.currency, cardBrand: card?.brand ?? "", cardLast4: card?.last4 ?? "····", sandbox: o.sandbox, locale: p.locale }),
  };
}

async function finish(deps: DomainBuyDeps, p: BuyPending, o: BuyOrder, out: RegisterOutcome, card: SavedCard | null, lang: BuyLang, log: (o: string, d?: string) => void): Promise<DomainBuyResponse> {
  if (out.status === "registered") {
    await deps.ledger.update(o.id, { status: "registered", partnerOrderId: out.orderId });
    log("registered", p.domain);
    return ok({ ...doneBody(p, card, lang, o), next: nextStepLine(lang, p.domain, null), pointPrompt: pointDnsPrompt(lang, p.domain, null) });
  }
  if (out.status === "pending") {
    await deps.ledger.update(o.id, { status: "registering", partnerOrderId: out.orderId });
    return ok({ status: "registering", domain: p.domain });
  }
  const refund = o.paymentReference
    ? await deps.payments.refund({ reference: o.paymentReference, idempotencyKey: `vdb_${p.nonce}_refund` }).catch(() => ({ ok: false, reference: null }))
    : { ok: true, reference: null };
  await deps.ledger.update(o.id, { status: refund.ok ? "refunded" : "failed", partnerOrderId: out.orderId, error: `register:${out.reason}${refund.ok ? "" : ";refund_failed"}` });
  log(refund.ok ? "refunded" : "refund_failed", p.domain);
  return fail(409, lang, "registration_failed", { refunded: refund.ok });
}
