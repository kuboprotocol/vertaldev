// @vitest-environment node
// "Compro o domínio pra você" (pedido do Laércio, 05/12/2026 13:59 + 14:02): Vertal Chat, Vibe Code e /builder agem
// como o Hark. Registro, Stripe e banco são simulados aqui: nada fala com a rede.
// Regressão do caso SunKAI: no Vibe Code, "compra o domínio da SunKAI" só devolvia o passo a passo.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import {
  buildOffer, candidateDomains, capCheck, domainBuyAllowed, isBuyForMeReply, isLiveMode, loadDomainBuyConfig, offerReply,
  openBuyPending, plainBuyText, projectNameFromText, sealBuyPending, DOMAIN_BUY_OWNER_IDS, type DomainQuote,
} from '../../supabase/functions/_shared/vertalDomainBuy/core';
import { runDomainBuyRequest, type DomainBuyDeps } from '../../supabase/functions/_shared/vertalDomainBuy/server';
import { MemoryLedger } from '../../supabase/functions/_shared/vertalDomainBuy/ledger';
import { SimulatedGateway, StripeGateway, type PaymentGateway } from '../../supabase/functions/_shared/vertalDomainBuy/payments';
import { PartnerError, SandboxRegistrar, VertalAppRegistrar, REGISTRO_BR_AVAIL_URL, isBrDomain, rdapAvailable, rdapUrl, type RegistrarPartner } from '../../supabase/functions/_shared/vertalDomainBuy/registrar';
import { domainBuyChatTurn, domainBuyIntent, domainBuyVibeTurn, domainBuyBuilderTurn, chatBuyLink } from '../../supabase/functions/_shared/vertalDomainBuy/edge';
import { builderDomainTurn } from '../../supabase/functions/_shared/vertalBuilderDomain';
import {
  chooseCurrency, clientCountryHint, clientLocale, convertUsdCents, countryFromHeaders, countryFromLocale, countryFromTimeZone, formatMoney, meetsStripeMinimum, minorExponent, STRIPE_BR_PRESENTMENT,
} from '../../supabase/functions/_shared/vertalDomainBuy/currency';
import { fxOverridesFrom, rateFor, resetFxCache, usdRates } from '../../supabase/functions/_shared/vertalDomainBuy/fx';
import { DOMAIN_BUY_FLAGGED, DOMAIN_BUY_LINE, domainBuyAllow } from '../../scripts/vertal-code-ai/engine-guard.mjs';
import { countryForTimeZone, timeZonesOf, TIMEZONE_COUNTRIES } from '../../supabase/functions/_shared/vertalDomainBuy/timezones';
import { domainBuyRememberTimeZone, domainBuyDeps } from '../../supabase/functions/_shared/vertalDomainBuy/edge';
import { COUNTRY_CURRENCY } from '../../supabase/functions/_shared/vertalDomainBuy/currency';
import { domainBuyAttachTimeZone } from '../../src/lib/domainBuy/timeZone';

const OWNER = DOMAIN_BUY_OWNER_IDS[0];
const OTHER = '11111111-2222-4333-8444-555555555555';
const SEAL = 'z'.repeat(40);
const ON = { VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_DOMAIN_BUY_ENABLED: 'true' }) };
const ROOT = path.resolve(__dirname, '../..');
const read = (p: string) => readFileSync(path.join(ROOT, p), 'utf8');

function quote(domain: string, available: boolean | null, usdCents = 1400, extra: Partial<DomainQuote> = {}): DomainQuote {
  return { domain, available, premium: false, price: { usdCents, brlCents: usdCents * 6 }, renewal: { usdCents, brlCents: usdCents * 6 }, sandbox: false, ...extra };
}

function partner(over: Partial<RegistrarPartner> = {}, avail: Record<string, boolean | null> = {}): RegistrarPartner & { register: ReturnType<typeof vi.fn> } {
  return {
    id: 'sandbox', sandbox: true,
    requiredRegistrantFields: () => ['name', 'email'],
    quote: async (ds: string[]) => ds.map((d) => quote(d, avail[d] ?? true)),
    register: vi.fn(async () => ({ status: 'registered' as const, orderId: 'ord_1', expiresAt: null })),
    orderStatus: async (id: string) => ({ status: 'registered' as const, orderId: id, expiresAt: null }),
    ...over,
  } as never;
}

function gateway(over: Partial<PaymentGateway> = {}) {
  const g = {
    simulated: true,
    charge: vi.fn(async (i: { idempotencyKey: string }) => ({ status: 'succeeded' as const, reference: `sim_${i.idempotencyKey}` })),
    retrieve: vi.fn(async () => ({ status: 'succeeded', amountMinor: 0, currency: '', metadata: {}, paymentMethodId: null })),
    refund: vi.fn(async () => ({ ok: true, reference: 're_1' })),
    ...over,
  };
  return g;
}

function deps(over: Partial<DomainBuyDeps> = {}): DomainBuyDeps & { payments: ReturnType<typeof gateway>; partner: ReturnType<typeof partner> } {
  return {
    cfg: loadDomainBuyConfig(ON),
    live: false,
    partner: partner(),
    payments: gateway(),
    ledger: new MemoryLedger(),
    sealSecret: SEAL,
    getCard: async () => ({ id: 'c1', paymentMethodId: 'pm_1', brand: 'visa', last4: '4242', expMonth: 12, expYear: 2099, country: 'BR' }),
    getCustomerId: async () => 'cus_1',
    getRegistrant: async () => ({ name: 'Laércio Borges', email: 'k@vertal.dev' }),
    guideUrl: (d) => `https://vertal.dev/domains?tab=buy&domain=${d}`,
    ...over,
  } as never;
}

async function ready(d: DomainBuyDeps, surface: 'chat' | 'code' = 'chat', domain = 'sunkai.com') {
  const r = await runDomainBuyRequest(d, surface, OWNER, { op: 'prepare', domain, lang: 'pt' });
  expect(r.body.status).toBe('ready');
  return r.body.pending as string;
}

describe('flags', () => {
  it('desligado por padrão; ligado só para a conta do Laércio com USER_IDS vazio; "*" = todos', () => {
    expect(domainBuyAllowed(loadDomainBuyConfig({}), OWNER, 'chat')).toBe(false);
    const on = loadDomainBuyConfig(ON);
    expect(domainBuyAllowed(on, OWNER, 'code')).toBe(true);
    expect(domainBuyAllowed(on, OTHER, 'code')).toBe(false);
    expect(domainBuyAllowed(loadDomainBuyConfig({ ...ON, VERTAL_DOMAIN_BUY_USER_IDS: '*' }), OTHER, 'chat')).toBe(true);
    expect(domainBuyAllowed(loadDomainBuyConfig({ ...ON, VERTAL_DOMAIN_BUY_SURFACES: 'code' }), OWNER, 'chat')).toBe(false);
  });
  it('secret próprio vence o VERTAL_GPU_CONFIG', () => {
    expect(loadDomainBuyConfig({ ...ON, VERTAL_DOMAIN_BUY_ENABLED: 'false' }).enabled).toBe(false);
  });
  it('cobrança real só com LIVE + parceiro vertal_app + Stripe + segredo de serviço + livro no banco', () => {
    const live = loadDomainBuyConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_DOMAIN_BUY_ENABLED: 'true', VERTAL_DOMAIN_BUY_LIVE: 'true', VERTAL_DOMAIN_BUY_REGISTRAR: 'vertal_app' }) });
    expect(isLiveMode(live, { stripeKey: true, serviceSecret: true, ledger: true })).toBe(true);
    expect(isLiveMode(live, { stripeKey: true, serviceSecret: true, ledger: false })).toBe(false);
    expect(isLiveMode(loadDomainBuyConfig(ON), { stripeKey: true, serviceSecret: true, ledger: true })).toBe(false);
    expect(loadDomainBuyConfig(ON).spendCapUsdCents).toBe(15000);
  });
});

describe('pedido e oferta (resposta curta, uma opção sugerida, guia como alternativa)', () => {
  it('caso SunKAI: acha o nome do projeto e as variações', () => {
    expect(projectNameFromText('compra o domínio da SunKAI pra mim')).toBe('SunKAI');
    expect(candidateDomains({ name: 'SunKAI', lang: 'pt' }).slice(0, 2)).toEqual(['sunkai.com.br', 'sunkai.com']);
  });
  it('"compre" depois da oferta vira pedido; compra de domínio vira oferta; criar app de domínios não', () => {
    const prev = offerReply(buildOffer({ quotes: [quote('sunkai.com', true)], asked: 'sunkai.com', lang: 'pt', guideUrl: null, projectName: null, maxOrderUsdCents: 6000 }));
    expect(domainBuyIntent('compre', prev)).toEqual({ kind: 'prepare', domain: 'sunkai.com' });
    expect(domainBuyIntent('pode comprar', prev)).toEqual({ kind: 'prepare', domain: 'sunkai.com' });
    expect(domainBuyIntent('compra o domínio da SunKAI', '')).toEqual({ kind: 'offer' });
    expect(domainBuyIntent('cria um app de busca de domínios', '')).toBeNull();
    expect(isBuyForMeReply('não compre')).toBe(false);
  });
  it('ocupado → alternativas livres, sugere uma, guia no fim, modo teste avisado; sem nome de registrador/motor', () => {
    const offer = buildOffer({ quotes: [quote('sunkai.com.br', false), quote('sunkai.com', true, 1400), quote('sunkai.app', true, 1600)], asked: null, lang: 'pt', guideUrl: 'https://vertal.dev/domains?tab=buy&domain=sunkai.com', projectName: 'SunKAI', maxOrderUsdCents: 6000 });
    const text = offerReply({ ...offer, sandbox: true });
    expect(offer.suggested).toBe('sunkai.com');
    expect(text.split('\n\n')[0]).toBe('**sunkai.com.br** já tem dono.');
    expect(text).toContain('Sugiro **sunkai.com**');
    expect(text).toContain('**Comprar pra mim**');
    expect(text).toContain('[Comprar domínio →](https://vertal.dev/domains?tab=buy&domain=sunkai.com)');
    expect(text).toContain('Modo teste');
    expect(text).not.toMatch(/porkbun|resellerclub|godaddy|stripe|deepseek|openai|gemini|claude/i);
    expect(text).not.toMatch(/quer que eu siga|posso comprar\?/i);
  });
  it('inglês e espanhol no idioma do cliente', () => {
    const en = offerReply(buildOffer({ quotes: [quote('sunkai.com', true)], asked: 'sunkai.com', lang: 'en', guideUrl: null, projectName: null, maxOrderUsdCents: 6000 }));
    // Sem país conhecido → US$ (o idioma não decide a moeda), formatado no locale do cliente (en-US).
    expect(en).toMatch(/^\*\*sunkai\.com\*\* is available: \$14\.00/);
    const es = offerReply(buildOffer({ quotes: [quote('sunkai.com', true)], asked: 'sunkai.com', lang: 'es', guideUrl: null, projectName: null, maxOrderUsdCents: 6000 }));
    expect(es).toContain('Cómpralo por mí');
  });
  it('premium ou acima do teto por pedido nunca é sugerido', () => {
    const o = buildOffer({ quotes: [quote('x.com', true, 9000), quote('x.app', true, 1500, { premium: true })], asked: 'x.com', lang: 'pt', guideUrl: null, projectName: null, maxOrderUsdCents: 6000 });
    expect(o.suggested).toBeNull();
  });
});

describe('servidor: cartão salvo, titular, pedido e Aprovar', () => {
  it('sem cartão salvo → needs_card (formulário seguro); cartão vencido idem', async () => {
    const r = await runDomainBuyRequest(deps({ getCard: async () => null }), 'chat', OWNER, { op: 'prepare', domain: 'sunkai.com' });
    expect(r.body.status).toBe('needs_card');
    const exp = await runDomainBuyRequest(deps({ getCard: async () => ({ id: 'c', paymentMethodId: 'pm', brand: 'visa', last4: '1', expMonth: 1, expYear: 2020 }) }), 'chat', OWNER, { op: 'prepare', domain: 'sunkai.com' });
    expect(exp.body).toMatchObject({ status: 'needs_card', reason: 'card_expired' });
  });
  it('parceiro que exige endereço/CPF → needs_registrant com os campos que faltam', async () => {
    const r = await runDomainBuyRequest(deps({ partner: partner({ requiredRegistrantFields: () => ['name', 'email', 'phone', 'taxId'] }) }), 'chat', OWNER, { op: 'prepare', domain: 'sunkai.com.br' });
    expect(r.body).toMatchObject({ status: 'needs_registrant', fields: ['phone', 'taxId'] });
  });
  it('cartão do pedido: domínio, 1 ano, total na moeda do cliente, renovação, titular e bandeira + final (sem pm_)', async () => {
    // Cartão emitido no Brasil → R$. US$ 14,00 × 5,60 (override padrão, sem cotação ao vivo no teste) × 1,03 = 80,75 → R$ 81,00.
    const r = await runDomainBuyRequest(deps(), 'chat', OWNER, { op: 'prepare', domain: 'sunkai.com', lang: 'pt' });
    expect(r.body.order).toEqual({
      domain: 'sunkai.com', years: 1, amountMinor: 8100, currency: 'BRL', renewalMinor: 8100, autoRenew: false,
      registrant: { name: 'Laércio Borges', email: 'k@vertal.dev' }, card: { brand: 'visa', last4: '4242' }, sandbox: true,
      locale: 'pt-BR', country: 'BR', currencyNote: null,
    });
    expect(JSON.stringify(r.body.order)).not.toContain('pm_');
  });
  it('nada é cobrado sem approved:true — "sim" digitado no Vibe Code não cobra (só o toque em Aprovar)', async () => {
    const d = deps();
    const pending = await ready(d, 'code');
    const r = await runDomainBuyRequest(d, 'code', OWNER, { op: 'confirm', pending, userText: 'sim' });
    expect(r.body.status).toBe('declined');
    expect(d.payments.charge).not.toHaveBeenCalled();
  });
  it('com VERTAL_DOMAIN_BUY_CODE_TYPED_YES, "sim" explícito no Vertal Code aprova (e "sim, mas…" não)', async () => {
    const d = deps({ cfg: loadDomainBuyConfig({ ...ON, VERTAL_DOMAIN_BUY_CODE_TYPED_YES: 'true' }) });
    const p1 = await ready(d, 'code');
    expect((await runDomainBuyRequest(d, 'code', OWNER, { op: 'confirm', pending: p1, userText: 'sim, mas espera' })).body.status).toBe('declined');
    expect((await runDomainBuyRequest(d, 'code', OWNER, { op: 'confirm', pending: p1, userText: 'sim' })).body.status).toBe('registered');
  });
  it('Aprovar: cobra o cartão salvo e DEPOIS registra; uma linha de confirmação + próximo passo (DNS)', async () => {
    const d = deps();
    const pending = await ready(d);
    const r = await runDomainBuyRequest(d, 'chat', OWNER, { op: 'confirm', pending, approved: true, lang: 'pt' });
    expect(r.body.status).toBe('registered');
    expect(r.body.message).toBe('Pronto (modo teste): **sunkai.com** seria seu por R$ 81,00 no Visa •••• 4242. Nada foi cobrado nem registrado.');
    expect(r.body.next).toContain('aponte **sunkai.com**');
    expect(d.payments.charge).toHaveBeenCalledTimes(1);
    const chargeOrder = d.payments.charge.mock.invocationCallOrder[0];
    const registerOrder = d.partner.register.mock.invocationCallOrder[0];
    expect(chargeOrder).toBeLessThan(registerOrder);
    expect(d.payments.charge.mock.calls[0][0]).toMatchObject({ paymentMethodId: 'pm_1', amountMinor: 8100, currency: 'BRL' });
    expect(d.partner.register.mock.calls[0][0].registrant).toMatchObject({ name: 'Laércio Borges', email: 'k@vertal.dev' });
  });
  it('idempotente: o mesmo pedido aprovado de novo (clique duplo) não cobra outra vez', async () => {
    const d = deps();
    const pending = await ready(d);
    await runDomainBuyRequest(d, 'chat', OWNER, { op: 'confirm', pending, approved: true });
    const again = await runDomainBuyRequest(d, 'chat', OWNER, { op: 'confirm', pending, approved: true });
    expect(again.body.status).toBe('registered');
    expect(d.payments.charge).toHaveBeenCalledTimes(1);
    // Outro pedido do mesmo domínio no mesmo dia também não cobra.
    const p2 = await ready(d);
    expect((await runDomainBuyRequest(d, 'chat', OWNER, { op: 'confirm', pending: p2, approved: true })).body.error).toBe('already_bought');
    expect(d.payments.charge).toHaveBeenCalledTimes(1);
  });
  it('selo de outra conta, de outra superfície, adulterado ou vencido é recusado', async () => {
    const d = deps({ cfg: loadDomainBuyConfig({ ...ON, VERTAL_DOMAIN_BUY_USER_IDS: '*' }) });
    const pending = await ready(d);
    expect((await runDomainBuyRequest(d, 'chat', OTHER, { op: 'confirm', pending, approved: true })).body.error).toBe('confirmation_expired');
    expect((await runDomainBuyRequest(d, 'code', OWNER, { op: 'confirm', pending, approved: true })).body.error).toBe('confirmation_expired');
    expect((await runDomainBuyRequest(d, 'chat', OWNER, { op: 'confirm', pending: pending.slice(0, -5) + (pending.at(-5) === 'A' ? 'B' : 'A') + pending.slice(-4), approved: true })).body.error).toBe('confirmation_expired');
    const later = deps({ now: () => Date.now() + 11 * 60_000 });
    expect((await runDomainBuyRequest(later, 'chat', OWNER, { op: 'confirm', pending, approved: true })).body.error).toBe('confirmation_expired');
    expect(d.payments.charge).not.toHaveBeenCalled();
  });
  it('o selo prende domínio + preço + cartão (não dá para trocar o domínio)', async () => {
    const sealed = await sealBuyPending(SEAL, { userId: OWNER, surface: 'chat', domain: 'a.com', years: 1, amountMinor: 100, currency: 'BRL', usdCents: 20, renewalMinor: null, paymentMethodId: 'pm', cardId: 'c', sandbox: true, nonce: 'n'.repeat(24) }, Date.now());
    const open = await openBuyPending(SEAL, sealed, OWNER, 'chat', Date.now());
    expect(open).toMatchObject({ domain: 'a.com', amountMinor: 100, paymentMethodId: 'pm' });
    expect(sealed).not.toContain('a.com');
  });
  it('cartão trocado ou preço que subiu desde o pedido → nada cobrado', async () => {
    const d = deps();
    const pending = await ready(d);
    d.getCard = async () => ({ id: 'c2', paymentMethodId: 'pm_2', brand: 'visa', last4: '1111', expMonth: 1, expYear: 2099 });
    expect((await runDomainBuyRequest(d, 'chat', OWNER, { op: 'confirm', pending, approved: true })).body.error).toBe('card_changed');
    const d2 = deps();
    const p2 = await ready(d2);
    d2.partner.quote = async (ds: string[]) => ds.map((x) => quote(x, true, 2400));
    expect((await runDomainBuyRequest(d2, 'chat', OWNER, { op: 'confirm', pending: p2, approved: true })).body.error).toBe('price_changed');
    expect(d.payments.charge).not.toHaveBeenCalled();
    expect(d2.payments.charge).not.toHaveBeenCalled();
  });
  it('respeita o teto por cliente e o teto geral (padrão US$ 150 em 30 dias)', async () => {
    expect(capCheck({ cfg: loadDomainBuyConfig(ON), orderUsdCents: 1400, userSpent30dUsdCents: 9000, allSpent30dUsdCents: 0 })).toEqual({ ok: false, reason: 'user_cap' });
    expect(capCheck({ cfg: loadDomainBuyConfig(ON), orderUsdCents: 1400, userSpent30dUsdCents: 0, allSpent30dUsdCents: 14000 })).toEqual({ ok: false, reason: 'spend_cap' });
    const ledger = new MemoryLedger();
    await ledger.insert({ userId: OWNER, idempotencyKey: 'old', domain: 'old.com', years: 1, amountMinor: 1, currency: 'BRL', usdCents: 9900, status: 'registered', paymentReference: null, partnerOrderId: null, sandbox: false, error: null });
    const d = deps({ ledger });
    const pending = await ready(d);
    expect((await runDomainBuyRequest(d, 'chat', OWNER, { op: 'confirm', pending, approved: true })).body.error).toBe('user_cap');
    expect(d.payments.charge).not.toHaveBeenCalled();
  });
  it('registro recusado → estorno automático (mesma chave de idempotência)', async () => {
    const d = deps({ partner: partner({ register: vi.fn(async () => ({ status: 'failed' as const, orderId: null, reason: 'needs_funds' })) }) });
    const pending = await ready(d);
    const r = await runDomainBuyRequest(d, 'chat', OWNER, { op: 'confirm', pending, approved: true });
    expect(r.body).toMatchObject({ ok: false, error: 'registration_failed', refunded: true });
    expect(d.payments.refund).toHaveBeenCalledTimes(1);
    expect(d.payments.refund.mock.calls[0][0].idempotencyKey).toMatch(/^vdb_.+_refund$/);
  });
  it('parceiro fora do ar (rede) → tenta 1x de novo com a mesma chave e NÃO estorna às cegas (fica "registrando")', async () => {
    const register = vi.fn(async () => { throw new PartnerError(502, 'network'); });
    const d = deps({ partner: partner({ register }) });
    const pending = await ready(d);
    const r = await runDomainBuyRequest(d, 'chat', OWNER, { op: 'confirm', pending, approved: true });
    expect(r.body.status).toBe('registering');
    expect(register).toHaveBeenCalledTimes(2);
    expect(register.mock.calls[0][0].idempotencyKey).toBe(register.mock.calls[1][0].idempotencyKey);
    expect(d.payments.refund).not.toHaveBeenCalled();
  });
  it('banco pede autenticação (3DS) → needs_authentication; depois de confirmar no navegador, resume registra', async () => {
    const d = deps({ payments: gateway({ charge: vi.fn(async () => ({ status: 'requires_action' as const, reference: 'sim_pi', clientSecret: 'pi_secret' })) }) });
    const pending = await ready(d);
    const r = await runDomainBuyRequest(d, 'chat', OWNER, { op: 'confirm', pending, approved: true });
    expect(r.body).toMatchObject({ status: 'needs_authentication', clientSecret: 'pi_secret' });
    expect(d.partner.register).not.toHaveBeenCalled();
    const resumed = await runDomainBuyRequest(d, 'chat', OWNER, { op: 'resume', pending });
    expect(resumed.body.status).toBe('registered');
  });
  it('cartão recusado → nada registrado', async () => {
    const d = deps({ payments: gateway({ charge: vi.fn(async () => ({ status: 'declined' as const, reference: null, code: 'card_declined' })) }) });
    const pending = await ready(d);
    expect((await runDomainBuyRequest(d, 'chat', OWNER, { op: 'confirm', pending, approved: true })).body.error).toBe('card_declined');
    expect(d.partner.register).not.toHaveBeenCalled();
  });
  it('pedido real sem livro durável no banco é recusado antes de cobrar', async () => {
    const d = deps({ live: true, payments: { ...gateway(), simulated: false } as never });
    const pending = await ready(d);
    const r = await runDomainBuyRequest(d, 'chat', OWNER, { op: 'confirm', pending, approved: true });
    expect(r.body.error).toBe('ledger_unavailable');
    expect(d.payments.charge).not.toHaveBeenCalled();
  });
  it('conta fora da lista → 404 (off)', async () => {
    expect((await runDomainBuyRequest(deps(), 'chat', OTHER, { op: 'quote', name: 'x' })).status).toBe(404);
  });
});

describe('Stripe e parceiro (chamadas simuladas)', () => {
  it('cobrança off_session com chave de idempotência; autenticação exigida vira requires_action', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init: init! });
      return new Response(JSON.stringify({ error: { code: 'authentication_required', payment_intent: { id: 'pi_1', client_secret: 'cs_1' } } }), { status: 402 });
    });
    const g = new StripeGateway('sk_test_x', fetchFn as never);
    const out = await g.charge({ customerId: 'cus_1', paymentMethodId: 'pm_1', amountMinor: 8400, currency: 'BRL', idempotencyKey: 'vdb_n_charge', description: 'Domínio', metadata: { domain: 'a.com' } });
    expect(out).toEqual({ status: 'requires_action', reference: 'pi_1', clientSecret: 'cs_1' });
    const body = String(calls[0].init.body);
    expect(body).toContain('off_session=true');
    expect(body).toContain('confirm=true');
    expect(body).toContain('currency=brl');
    expect((calls[0].init.headers as Record<string, string>)['idempotency-key']).toBe('vdb_n_charge');
  });
  it('modo teste não chama o Stripe', async () => {
    const g = new SimulatedGateway();
    expect((await g.charge({ idempotencyKey: 'abc' } as never)).status).toBe('succeeded');
  });
  it('balcão do vertal.app: chamada assinada (sem o segredo no corpo/cabeçalho), holdPolicy "fail"', async () => {
    const secret = 's'.repeat(48);
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchFn = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, init: init! });
      return new Response(JSON.stringify({ success: true, data: { order: { id: 'o1', status: 'registered' } } }), { status: 200 });
    });
    const r = new VertalAppRegistrar({ fetch: fetchFn as never, baseUrl: 'https://vertal.app', serviceSecret: secret, identity: { userId: OWNER, email: 'k@vertal.dev' } });
    const out = await r.register({ domain: 'a.com', years: 1, registrant: { name: 'L', email: 'k@vertal.dev' }, idempotencyKey: 'vdb_n', payment: { reference: 'pi_1', amountMinor: 1, currency: 'BRL' } });
    expect(out).toEqual({ status: 'registered', orderId: 'o1', expiresAt: null });
    expect(calls[0].url).toBe('https://vertal.app/api/public/v1/domains/vertal-dev/register');
    const h = calls[0].init.headers as Record<string, string>;
    expect(h['x-vertal-dev-signature']).toMatch(/^v1=[0-9a-f]{64}$/);
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({ holdPolicy: 'fail', idempotencyKey: 'vdb_n' });
    expect(JSON.stringify(calls[0])).not.toContain(secret);
    expect(r.requiredRegistrantFields('a.com.br')).toContain('taxId');
  });
  it('sandbox: disponibilidade pelo RDAP (404 = livre) e .br pelo Registro.br', async () => {
    expect(rdapUrl('loja.com.br')).toBe('https://rdap.registro.br/domain/loja.com.br');
    const s = new SandboxRegistrar((async (u: string) => new Response('{}', { status: u.includes('livre') ? 404 : 200 })) as never, loadDomainBuyConfig(ON));
    const [a, b] = await s.quote(['livre.com', 'ocupado.com']);
    expect(a.available).toBe(true);
    expect(b.available).toBe(false);
    expect(a.price!.brlCents % 100).toBe(0);
  });
});

describe('superfícies (flag desligada = nada muda)', () => {
  const throwingAdmin = new Proxy({}, { get() { throw new Error('banco não deveria ser tocado'); } });
  it('chat, Vibe Code e builder devolvem null sem tocar no banco com a flag desligada', async () => {
    expect(await domainBuyChatTurn({ env: {}, admin: throwingAdmin, userId: OWNER, messages: [{ role: 'user', content: 'compra o domínio sunkai.com pra mim' }] })).toBeNull();
    const send = vi.fn();
    expect(await domainBuyVibeTurn({ env: {}, admin: throwingAdmin, userId: OWNER, origin: 'vibe', prompt: 'compra o domínio da SunKAI', projectId: null, lastMessages: [], send })).toBeNull();
    expect(send).not.toHaveBeenCalled();
    expect(await domainBuyBuilderTurn({}, throwingAdmin, OWNER, 'compra o domínio sunkai.com')).toBeNull();
  });
  it('pedido delegado pelo Vertal Chat ao Vibe Code não entra (o chat cuida do domínio)', async () => {
    expect(await domainBuyVibeTurn({ env: ON, admin: throwingAdmin, userId: OWNER, origin: 'vertal_chat', prompt: 'compra o domínio da SunKAI', projectId: null, lastMessages: [], send: vi.fn() })).toBeNull();
  });
  it('regressão: o atalho de domínio do /builder (PR #380) continua igual com a flag desligada', () => {
    const reply = builderDomainTurn({}, 'quero comprar vertalteste.com.br');
    expect(reply).toContain('Comprar domínio');
    expect(reply).not.toContain('Comprar pra mim');
  });
  it('link do builder abre o cartão no Vertal Chat', () => {
    expect(chatBuyLink('sunkai.com')).toBe('https://vertal.dev/creative/chat?buy_domain=sunkai.com');
  });
});

describe('segurança e guarda do motor', () => {
  it('o cartão nunca passa pelo chat: os componentes não leem número/CVC e só mandam domínio/selo/aprovação', () => {
    const card = read('src/components/domain-buy/DomainBuyCard.tsx');
    expect(card).not.toMatch(/cardNumber|card_number|\bcvc\b|\bcvv\b/i);
    expect(card).toContain("elements.create('payment'");
    const sends = card.match(/callDomainBuy\(surface, \{[^}]*\}/g) ?? [];
    for (const s of sends) expect(s).not.toMatch(/number|cvc|exp/i);
  });
  it('cada ponto do motor recebe só linhas marcadas DOMAIN_BUY', () => {
    for (const f of DOMAIN_BUY_FLAGGED) {
      const lines = read(f).split('\n').filter((l) => /vertalDomainBuy|domainBuy|DomainBuy|domain_buy/.test(l));
      expect(lines.length, f).toBeGreaterThan(0);
      for (const l of lines) expect(DOMAIN_BUY_LINE.test(l), `${f}: ${l.trim().slice(0, 80)}`).toBe(true);
    }
  });
  it('a guarda só perdoa linhas novas da compra de domínio nos arquivos da lista', () => {
    const v = [
      'supabase/functions/vibe-code-agent/index.ts: linha nova fora do conector Vertal AI: const domainBuyReply = await x // DOMAIN_BUY',
      'supabase/functions/vibe-code-agent/index.ts: linha nova fora do conector Vertal AI: const other = 1',
      'supabase/functions/agent-chat/index.ts: linha nova fora do X: // DOMAIN_BUY',
    ];
    expect(domainBuyAllow([...v], null)).toEqual(v.slice(1));
  });
});

describe('moeda do país do cliente (regra 05/12/2026 14:36: o idioma não decide a moeda)', () => {
  const card = (country: string | null) => async () => ({ id: 'c1', paymentMethodId: 'pm_1', brand: 'visa', last4: '4242', expMonth: 12, expYear: 2099, country });
  const RATES: Record<string, number> = { BRL: 5.5, JPY: 150, EUR: 0.92, MXN: 19.8, KWD: 0.307 };
  const fx = (rates: Record<string, number> = RATES) => vi.fn(async (c: string) => (rates[c] ? { rate: rates[c], source: 'open.er-api.com' } : null));
  async function prep(d: DomainBuyDeps, lang: 'pt' | 'en' | 'es' = 'pt', extra: Record<string, unknown> = {}) {
    const r = await runDomainBuyRequest(d, 'chat', OWNER, { op: 'prepare', domain: 'sunkai.com', lang, ...extra });
    expect(r.body.status).toBe('ready');
    return r.body as { pending: string; order: { amountMinor: number; currency: string; locale: string; country: string | null; currencyNote: string | null; renewalMinor: number } };
  }

  it('BR → BRL: cartão brasileiro, câmbio ao vivo com folga, valor inteiro; formatado em pt-BR', async () => {
    const b = await prep(deps({ getCard: card('BR'), fxRate: fx() }));
    // 14 × 5,5 × 1,03 = 79,31 → R$ 80,00
    expect(b.order).toMatchObject({ currency: 'BRL', amountMinor: 8000, locale: 'pt-BR', country: 'BR', currencyNote: null });
    expect(formatMoney(b.order.amountMinor, b.order.currency, b.order.locale)).toBe('R$ 80,00');
  });

  it('JP → JPY (zero casas): amount em ienes inteiros na cobrança do Stripe', async () => {
    const d = deps({ getCard: card('JP'), fxRate: fx() });
    const b = await prep(d, 'en');
    // 14 × 150 × 1,03 = 2163 → ¥2.163 (amount 2163, sem ×100)
    expect(b.order).toMatchObject({ currency: 'JPY', amountMinor: 2163, country: 'JP', locale: 'en-JP' });
    expect(minorExponent('JPY')).toBe(0);
    expect(formatMoney(2163, 'JPY', 'ja-JP')).toMatch(/2,163$/);
    expect(formatMoney(2163, 'JPY', 'ja-JP')).not.toMatch(/\.\d/);
    const r = await runDomainBuyRequest(d, 'chat', OWNER, { op: 'confirm', pending: b.pending, approved: true, lang: 'en' });
    expect(r.body.status).toBe('registered');
    expect(d.payments.charge.mock.calls[0][0]).toMatchObject({ amountMinor: 2163, currency: 'JPY' });
    expect(d.payments.charge.mock.calls[0][0].metadata).toMatchObject({ usd_cents: '1400', country: 'JP', fx_source: 'open.er-api.com' });
    const calls: string[] = [];
    const g = new StripeGateway('sk_test_x', (async (_u: string, init?: RequestInit) => { calls.push(String(init?.body)); return new Response(JSON.stringify({ id: 'pi_1', status: 'succeeded' }), { status: 200 }); }) as never);
    await g.charge({ customerId: 'cus_1', paymentMethodId: 'pm_1', amountMinor: 2163, currency: 'JPY', idempotencyKey: 'k', description: 'd', metadata: {} });
    expect(calls[0]).toContain('amount=2163');
    expect(calls[0]).toContain('currency=jpy');
  });

  it('moeda que o Stripe da Vertal (BR) não aceita → US$, com aviso no cartão do pedido (ex.: Kuwait, KWD de 3 casas)', async () => {
    const b = await prep(deps({ getCard: card('KW'), fxRate: fx() }));
    expect(b.order).toMatchObject({ currency: 'USD', amountMinor: 1400, country: 'KW' });
    expect(b.order.currencyNote).toBe('Cobrança em dólar (US$): o pagamento da Vertal ainda não aceita KWD.');
    expect(STRIPE_BR_PRESENTMENT).not.toContain('KWD');
    expect(chooseCurrency({ requestCountry: 'VE' })).toMatchObject({ currency: 'USD', native: 'VES', fallback: 'unsupported' });
  });

  it('idioma pt mas país PT → EUR (não BRL), formatado em pt-PT', async () => {
    const b = await prep(deps({ getCard: card(null), requestCountry: 'PT', fxRate: fx() }), 'pt');
    // 14 × 0,92 × 1,03 = 13,27 → 14,00 €
    expect(b.order).toMatchObject({ currency: 'EUR', amountMinor: 1400, country: 'PT', locale: 'pt-PT', currencyNote: null });
    expect(formatMoney(1400, 'EUR', 'pt-PT')).toBe('14,00 €');
  });

  it('o idioma não decide: inglês com cartão brasileiro paga em R$; português sem país nenhum paga em US$', async () => {
    expect((await prep(deps({ getCard: card('BR'), fxRate: fx() }), 'en')).order.currency).toBe('BRL');
    const noCountry = await prep(deps({ getCard: card(null), fxRate: fx() }), 'pt');
    expect(noCountry.order).toMatchObject({ currency: 'USD', amountMinor: 1400, country: null, currencyNote: null });
    expect(formatMoney(1400, 'USD', noCountry.order.locale)).toBe('US$ 14,00');
  });

  it('ordem do país: cartão → cliente no Stripe/perfil/cobrança → pedido (cf-ipcountry) → US$', async () => {
    expect(chooseCurrency({ cardCountry: 'JP', customerCountry: 'MX', requestCountry: 'PT' })).toMatchObject({ currency: 'JPY', source: 'card' });
    expect(chooseCurrency({ customerCountry: 'MX', requestCountry: 'PT' })).toMatchObject({ currency: 'MXN', source: 'customer' });
    expect(chooseCurrency({ requestCountry: 'pt' })).toMatchObject({ currency: 'EUR', source: 'request' });
    expect(chooseCurrency({ requestCountry: 'XX' })).toMatchObject({ currency: 'USD', source: 'default' });
    expect(chooseCurrency({ requestCountry: 'T1' })).toMatchObject({ currency: 'USD', source: 'default' });
    // Stripe: cartão emitido no Brasil só pode ser cobrado em BRL, mesmo com pedido vindo de fora.
    expect(chooseCurrency({ cardCountry: 'BR', requestCountry: 'US' })).toMatchObject({ currency: 'BRL' });
    const getCustomerCountry = vi.fn(async () => 'MX');
    const b = await prep(deps({ getCard: card(null), getCustomerCountry, requestCountry: 'PT', fxRate: fx() }));
    expect(b.order).toMatchObject({ currency: 'MXN', country: 'MX' });
    // Cartão com país: nem consulta o cliente.
    const g2 = vi.fn(async () => 'MX');
    await prep(deps({ getCard: card('JP'), getCustomerCountry: g2, fxRate: fx() }));
    expect(g2).not.toHaveBeenCalled();
  });

  it('sem cotação (ao vivo nem override) → US$ com aviso; override VERTAL_DOMAIN_BUY_USD_<MOEDA> cobre a falta', async () => {
    const b = await prep(deps({ getCard: card('MX'), fxRate: fx({}) }), 'es');
    expect(b.order).toMatchObject({ currency: 'USD', amountMinor: 1400, country: 'MX' });
    expect(b.order.currencyNote).toBe('Cobro en dólares (US$): no pude obtener la cotización de MXN ahora.');
    const cfg = loadDomainBuyConfig({ ...ON, VERTAL_DOMAIN_BUY_USD_MXN: '20' });
    const o = await prep(deps({ cfg, getCard: card('MX') }), 'es');
    // 14 × 20 × 1,03 = 288,4 → MX$ 289,00
    expect(o.order).toMatchObject({ currency: 'MXN', amountMinor: 28900, locale: 'es-MX' });
  });

  it('o preço fica travado no selo: o câmbio mudar depois não muda o valor cobrado', async () => {
    const rates = { ...RATES };
    const d = deps({ getCard: card('JP'), fxRate: vi.fn(async (c: string) => ({ rate: rates[c], source: 'live' })) });
    const b = await prep(d, 'en');
    rates.JPY = 200;
    await runDomainBuyRequest(d, 'chat', OWNER, { op: 'confirm', pending: b.pending, approved: true });
    expect(d.payments.charge.mock.calls[0][0]).toMatchObject({ amountMinor: b.order.amountMinor, currency: 'JPY' });
    expect(b.order.amountMinor).toBe(2163);
  });

  it('estorno na mesma moeda: devolve o PaymentIntent da cobrança (JPY) e o livro guarda JPY + valor em US$', async () => {
    const ledger = new MemoryLedger();
    const d = deps({ ledger, getCard: card('JP'), fxRate: fx(), partner: partner({ register: vi.fn(async () => ({ status: 'failed' as const, orderId: null, reason: 'needs_funds' })) }) });
    const b = await prep(d, 'en');
    const r = await runDomainBuyRequest(d, 'chat', OWNER, { op: 'confirm', pending: b.pending, approved: true });
    expect(r.body).toMatchObject({ error: 'registration_failed', refunded: true });
    const chargeRef = `sim_${d.payments.charge.mock.calls[0][0].idempotencyKey}`;
    expect(d.payments.refund.mock.calls[0][0].reference).toBe(chargeRef);
    expect(ledger.rows[0]).toMatchObject({ currency: 'JPY', amountMinor: 2163, usdCents: 1400, status: 'refunded' });
  });

  it('tetos continuam em US$, qualquer que seja a moeda', async () => {
    const ledger = new MemoryLedger();
    await ledger.insert({ userId: OWNER, idempotencyKey: 'old', domain: 'old.com', years: 1, amountMinor: 1_000_000, currency: 'JPY', usdCents: 9900, status: 'registered', paymentReference: null, partnerOrderId: null, sandbox: false, error: null });
    const d = deps({ ledger, getCard: card('JP'), fxRate: fx() });
    const b = await prep(d, 'en');
    expect((await runDomainBuyRequest(d, 'chat', OWNER, { op: 'confirm', pending: b.pending, approved: true })).body.error).toBe('user_cap');
    expect(d.payments.charge).not.toHaveBeenCalled();
  });

  it('casas do Stripe: zero (JPY/KRW/CLP), três (KWD, final 0), ISK/UGX com 2 casas só em inteiros; mínimos', () => {
    expect(convertUsdCents(1400, 'KRW', 1319.85, 3)).toBe(19033);
    expect(convertUsdCents(1400, 'CLP', 950, 0)).toBe(13300);
    expect(convertUsdCents(1400, 'KWD', 0.307, 0)).toBe(5000);
    expect(minorExponent('KWD')).toBe(3);
    expect(convertUsdCents(1400, 'ISK', 126.84, 0)).toBe(177600);
    expect(convertUsdCents(1400, 'UGX', 3700, 0) % 100).toBe(0);
    expect(convertUsdCents(1399, 'USD', 1, 3)).toBe(1399);
    expect(meetsStripeMinimum(40, 'JPY', 30)).toBe(false);
    expect(meetsStripeMinimum(2163, 'JPY', 1400)).toBe(true);
    expect(meetsStripeMinimum(900, 'MXN', 1400)).toBe(false);
  });

  it('locale do cliente: navegador quando bate com o idioma; senão idioma + país', () => {
    expect(clientLocale('pt', 'PT')).toBe('pt-PT');
    expect(clientLocale('es', 'MX')).toBe('es-MX');
    expect(clientLocale('pt', 'BR', 'pt-PT')).toBe('pt-PT');
    expect(clientLocale('pt', 'BR', 'en-US')).toBe('pt-BR');
    expect(clientLocale('en', null)).toBe('en-US');
    expect(formatMoney(28900, 'MXN', 'es-MX')).toBe('$289.00');
  });

  it('câmbio: open.er-api.com primeiro, cache de 1 h, frankfurter de reserva; overrides por moeda', async () => {
    resetFxCache();
    const hits: string[] = [];
    const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    const fetchFn = vi.fn(async (u: string) => { hits.push(u); return u.includes('er-api') ? ok({ result: 'success', base_code: 'USD', rates: { BRL: 5.7, JPY: 155 } }) : ok({ base: 'USD', rates: { BRL: 5.6 } }); });
    const t0 = 1_000_000;
    expect((await usdRates(fetchFn as never, t0))?.rates.JPY).toBe(155);
    await usdRates(fetchFn as never, t0 + 30 * 60_000);
    expect(hits.length).toBe(1);
    resetFxCache();
    const down = vi.fn(async (u: string) => (u.includes('er-api') ? new Response('x', { status: 503 }) : ok({ base: 'USD', rates: { BRL: 5.6, EUR: 0.93 } })));
    const r = await usdRates(down as never, t0);
    expect(r).toMatchObject({ source: 'api.frankfurter.dev', rates: { EUR: 0.93 } });
    expect(rateFor('EUR', r, { EUR: 0.5 })).toEqual({ rate: 0.93, source: 'api.frankfurter.dev' });
    expect(rateFor('JPY', r, { JPY: 150 })).toEqual({ rate: 150, source: 'override' });
    expect(rateFor('JPY', r, {})).toBeNull();
    expect(fxOverridesFrom({ VERTAL_DOMAIN_BUY_USD_EUR: '0,93', VERTAL_DOMAIN_BUY_USD_brl: '9', OTHER: '1' })).toEqual({ EUR: 0.93 });
    expect(loadDomainBuyConfig(ON).fxOverrides.BRL).toBe(5.6);
    resetFxCache();
  });

  it('selo com moeda inválida é recusado', async () => {
    const sealed = await sealBuyPending(SEAL, { userId: OWNER, surface: 'chat', domain: 'a.com', years: 1, amountMinor: 100, currency: 'brl', usdCents: 20, renewalMinor: null, paymentMethodId: 'pm', cardId: 'c', sandbox: true, nonce: 'n'.repeat(24) }, Date.now());
    expect(await openBuyPending(SEAL, sealed, OWNER, 'chat', Date.now())).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Smoke de 05/12/2026 depois do PR #421 (PR fix/domain-buy-smoke): uma regressão por achado.
// ---------------------------------------------------------------------------
describe('smoke 05/12/2026: correções do Vibe Code, .com.br e moeda', () => {
  const admin = new Proxy({}, { get() { throw new Error('sem banco no teste'); } });
  const offerFor = () => buildOffer({
    quotes: [quote('sunkai.com.br', false, 1400, { sandbox: true }), quote('sunkai.com', true, 1400, { sandbox: true })], asked: null, lang: 'pt',
    guideUrl: 'https://vertal.dev/domains?tab=buy&domain=sunkai.com', projectName: 'SunKAI', maxOrderUsdCents: 6000,
  });

  it('1. Vibe Code recebe a oferta em texto puro (sem ** nem [rótulo](link)); o Vertal Chat segue com markdown', () => {
    const md = offerReply(offerFor());
    expect(md).toContain('**sunkai.com**');
    expect(md).toContain('](https://vertal.dev/domains');
    const plain = plainBuyText(md);
    expect(plain).not.toContain('**');
    expect(plain).not.toMatch(/\]\(https?:/);
    expect(plain).toContain('Sugiro sunkai.com:');
    expect(plain).toContain('Comprar domínio: https://vertal.dev/domains?tab=buy&domain=sunkai.com');
    expect(plain).toContain('Modo teste: nada é cobrado nem registrado.');
    expect(plain).not.toMatch(/^_|_$/m);
  });

  it('1. "compre" depois da oferta em texto puro ainda abre o pedido (o passo domain_buy marca a oferta aberta)', async () => {
    const send = vi.fn();
    const prevText = plainBuyText(offerReply(offerFor()));
    const reply = await domainBuyVibeTurn({
      env: ON, admin, userId: OWNER, origin: 'vibe', prompt: 'compre', projectId: null, send,
      lastMessages: [{ role: 'assistant', content: prevText, steps: [{ kind: 'domain_buy', domainBuy: { op: 'offer', domain: 'sunkai.com', lang: 'pt' } }] }],
    });
    expect(reply).toBeTruthy();
    expect(reply).not.toContain('**');
    const step = send.mock.calls.map((c) => c[0]).find((e) => e.kind === 'domain_buy');
    expect(step?.domainBuy).toMatchObject({ op: 'prepare', domain: 'sunkai.com' });
    expect(String(step?.detail)).not.toContain('**');
  });

  it('2. cartão do Vibe Code tem "Fechar" (onDismiss) que só esconde o cartão, como no Vertal Chat', () => {
    const slots = read('src/components/domain-buy/DomainBuySlots.tsx');
    const vibe = slots.slice(slots.indexOf('function DismissableStepCard'));
    expect(vibe).toContain('surface="code"');
    expect(vibe).toContain('onDismiss={close}');
    expect(vibe).not.toMatch(/callDomainBuy|op:\s*'cancel'/); // fechar não chama o servidor
    expect(slots).toContain('export function DomainBuyStepCard');
    const card = read('src/components/domain-buy/DomainBuyCard.tsx');
    expect(card).toContain("close: 'Fechar'");
    expect(card).toMatch(/aria-label=\{t\.close\} onClick=\{onDismiss\}/);
  });

  it('2. o cartão fechado continua fechado ao recarregar a conversa (localStorage por passo)', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    vi.doMock('@/lib/domainBuy/client', () => ({ guessLang: () => 'pt', callDomainBuy: vi.fn() }));
    vi.doMock('@/components/domain-buy/DomainBuyCard', () => ({ DomainBuyCard: () => null }));
    vi.doMock('@/lib/domainBuy/store', () => ({ closeDomainBuy: vi.fn(), openDomainBuy: vi.fn(), useDomainBuy: () => null }));
    const m = await import('@/components/domain-buy/DomainBuySlots');
    expect(m.isDomainBuyStepDismissed('step-1')).toBe(false);
    m.dismissDomainBuyStep('step-1');
    expect(m.isDomainBuyStepDismissed('step-1')).toBe(true);
    expect(m.isDomainBuyStepDismissed('step-2')).toBe(false);
    vi.unstubAllGlobals();
  });

  it('3. pedidos do Vibe Code saem com o projeto da conversa (preview instantâneo ligado); desligado = projeto do navegador', async () => {
    const { vibeInstantPreviewRequestProject } = await import('@/lib/vibePreview/flags');
    const STRAY = 'a9a60966-0000-4000-8000-000000000000';
    const CONV = '6c8b09cb-0000-4000-8000-000000000000';
    expect(vibeInstantPreviewRequestProject(STRAY, { enabled: true, projectId: CONV })).toBe(CONV);
    expect(vibeInstantPreviewRequestProject(STRAY, { enabled: false, projectId: CONV })).toBe(STRAY);
    expect(vibeInstantPreviewRequestProject(STRAY, { enabled: true, projectId: null })).toBe(STRAY);
    expect(vibeInstantPreviewRequestProject(STRAY, null)).toBe(STRAY);
    const layout = read('src/components/vibe-code/VibeCodeLayout.tsx');
    for (const fn of ['function DesktopView(', 'function MobileView(']) {
      const body = layout.slice(layout.indexOf(fn), layout.indexOf(fn) + 1200);
      expect(body).toContain('projectId = vibeInstantPreviewRequestProject(projectId, vibeInstantPreviewState);');
    }
    // A conferência do servidor continua (conversa de outro projeto → usa o da conversa, se o usuário for dono).
    expect(read('supabase/functions/vibe-code-agent/index.ts')).toContain('adoptConversationProject(projectBind');
  });

  it('4. .com.br: RDAP 404 = livre, 200 com registro = ocupado; RDAP fora → consulta do Registro.br; tudo fora → null', async () => {
    const res = (status: number, body?: unknown) => new Response(body === undefined ? null : typeof body === 'string' ? body : JSON.stringify(body), { status });
    const route = (rdap: () => Response, avail: () => Response) => vi.fn(async (u: string) => (u.startsWith(REGISTRO_BR_AVAIL_URL) ? avail() : rdap()));
    let f = route(() => res(404), () => res(500));
    expect(await rdapAvailable(f as never, 'sunkai.com.br')).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
    f = route(() => res(200, { objectClassName: 'domain', ldhName: 'sunkai.com.br' }), () => res(500));
    expect(await rdapAvailable(f as never, 'sunkai.com.br')).toBe(false);
    f = route(() => res(429), () => res(200, { status: 0, fqdn: 'livre123.com.br' }));
    expect(await rdapAvailable(f as never, 'livre123.com.br')).toBe(true);
    f = route(() => new Response('<html>erro</html>', { status: 200, headers: { 'content-type': 'text/html' } }), () => res(200, { status: 2, fqdn: 'vertal.com.br' }));
    expect(await rdapAvailable(f as never, 'vertal.com.br')).toBe(false);
    f = route(() => res(200, { objectClassName: 'domain', ldhName: 'outro.com.br' }), () => res(200, { status: 2, fqdn: 'vertal.com.br' }));
    expect(await rdapAvailable(f as never, 'vertal.com.br')).toBe(false);
    f = route(() => { throw new Error('rede'); }, () => res(503));
    expect(await rdapAvailable(f as never, 'x.com.br')).toBeNull();
    f = route(() => res(429), () => res(200, { status: 1, fqdn: 'disputa.com.br' }));
    expect(await rdapAvailable(f as never, 'disputa.com.br')).toBeNull();
    f = route(() => res(429), () => res(200, { status: 0 }));
    expect(await rdapAvailable(f as never, 'sunkai.com')).toBeNull(); // fora do .br não usa o Registro.br
    expect(f).toHaveBeenCalledTimes(1);
    expect(isBrDomain('loja.com.br')).toBe(true);
    // Sandbox: .com.br livre pelo Registro.br aparece com preço (não mais "sem confirmação").
    f = route(() => res(429), () => res(200, { status: 0, fqdn: 'sunkai.com.br' }));
    const [q] = await new SandboxRegistrar(f as never, loadDomainBuyConfig(ON)).quote(['sunkai.com.br']);
    expect(q).toMatchObject({ domain: 'sunkai.com.br', available: true });
    expect(q.price).not.toBeNull();
    const card = read('src/components/domain-buy/DomainBuyCard.tsx');
    expect(card).not.toContain("'sem confirmação'");
    expect(card).toContain('data-testid="domain-buy-unknown-note"');
  });

  it('5. país sem cf-ipcountry: só geolocalização no servidor (Accept-Language não conta); fuso do navegador no cartão → R$ para o Brasil', async () => {
    // Regra 05/12/2026 14:36: idioma não decide moeda — Accept-Language deixou de virar país (fix/domain-buy-currency-timezone).
    expect(countryFromHeaders(new Headers({ 'accept-language': 'pt-BR,pt;q=0.9,en-US;q=0.8' }))).toBeNull();
    expect(countryFromHeaders(new Headers({ 'cf-ipcountry': 'XX', 'accept-language': 'pt-BR' }))).toBeNull();
    expect(countryFromHeaders(new Headers({ 'cf-ipcountry': 'JP', 'accept-language': 'pt-BR' }))).toBe('JP');
    expect(countryFromHeaders(new Headers({ 'x-vercel-ip-country': 'mx' }))).toBe('MX');
    expect(countryFromHeaders(new Headers({ 'accept-language': 'pt' }))).toBeNull();
    expect(countryFromHeaders(null)).toBeNull();
    expect(countryFromLocale('es-419')).toBeNull();
    expect(countryFromTimeZone('America/Sao_Paulo')).toBe('BR');
    expect(clientCountryHint('America/Recife', 'en-US')).toBe('BR');
    expect(clientCountryHint(undefined, 'pt-BR')).toBeNull();
    const fx = vi.fn(async (c: string) => (c === 'BRL' ? { rate: 5.5, source: 'open.er-api.com' } : null));
    const noCountry = { getCard: async () => ({ id: 'c1', paymentMethodId: 'pm_1', brand: 'visa', last4: '4242', expMonth: 12, expYear: 2099, country: null }), getCustomerCountry: async () => null, requestCountry: null, fxRate: fx };
    // Antes: sem cartão com país e sem cf-ipcountry → US$. Agora o fuso do navegador (mandado pelo cartão) resolve.
    const r = await runDomainBuyRequest(deps(noCountry as never), 'chat', OWNER, { op: 'prepare', domain: 'sunkai.com', lang: 'pt', locale: 'pt-BR', timeZone: 'America/Sao_Paulo' });
    expect(r.body.order).toMatchObject({ currency: 'BRL', country: 'BR' });
    const usd = await runDomainBuyRequest(deps(noCountry as never), 'chat', OWNER, { op: 'prepare', domain: 'sunkai.com', lang: 'pt' });
    expect((usd.body.order as { currency: string }).currency).toBe('USD');
    // O país guardado pelos cabeçalhos (motor) entra no lugar do cf-ipcountry.
    expect(read('supabase/functions/creative-router/index.ts')).toContain('domainBuyRememberCountry(user.id, domainBuyCountryFromHeaders(req.headers));');
    expect(read('supabase/functions/vibe-code-agent/index.ts')).toContain('domainBuyRememberCountry(userId, domainBuyCountryFromHeaders(req.headers));');
    expect(read('src/lib/domainBuy/client.ts')).toContain('timeZone: browserTimeZone()');
  });
});

// fix/domain-buy-currency-timezone (05/12/2026): brasileiro com navegador en-US e fuso de São Paulo via US$.
// Ordem nova: cartão → endereço do cliente no Stripe → cabeçalhos de geolocalização → fuso IANA do navegador → US$.
// O idioma do navegador (navigator.language / Accept-Language) NÃO decide mais a moeda; só a língua da tela.
describe('moeda pelo fuso do navegador, nunca pelo idioma (fix/domain-buy-currency-timezone)', () => {
  const RATES: Record<string, number> = { BRL: 5.5, EUR: 0.92, JPY: 150 };
  const fx = () => vi.fn(async (c: string) => (RATES[c] ? { rate: RATES[c], source: 'open.er-api.com' } : null));
  const noCard = async () => ({ id: 'c1', paymentMethodId: 'pm_1', brand: 'visa', last4: '4242', expMonth: 12, expYear: 2099, country: null });
  const blank = (over: Partial<DomainBuyDeps> = {}) => deps({ getCard: noCard, getCustomerCountry: async () => null, requestCountry: null, fxRate: fx(), ...over } as never);
  async function order(d: DomainBuyDeps, extra: Record<string, unknown>) {
    const r = await runDomainBuyRequest(d, 'chat', OWNER, { op: 'prepare', domain: 'sunkai.com', lang: 'en', ...extra });
    expect(r.body.status).toBe('ready');
    return r.body.order as { currency: string; country: string | null; locale: string };
  }

  it('en-US + America/Sao_Paulo → BRL (o caso do bug)', async () => {
    expect(await order(blank(), { locale: 'en-US', timeZone: 'America/Sao_Paulo' })).toMatchObject({ currency: 'BRL', country: 'BR' });
    expect(chooseCurrency({ timeZoneCountry: countryForTimeZone('America/Sao_Paulo') })).toMatchObject({ currency: 'BRL', source: 'timezone' });
  });

  it('pt-BR + America/New_York → USD', async () => {
    expect(await order(blank(), { lang: 'pt', locale: 'pt-BR', timeZone: 'America/New_York' })).toMatchObject({ currency: 'USD', country: 'US' });
  });

  it('pt-PT + Europe/Lisbon → EUR (EUR está na lista do Stripe BR)', async () => {
    expect(STRIPE_BR_PRESENTMENT).toContain('EUR');
    expect(await order(blank(), { lang: 'pt', locale: 'pt-PT', timeZone: 'Europe/Lisbon' })).toMatchObject({ currency: 'EUR', country: 'PT', locale: 'pt-PT' });
  });

  it('sem fuso e sem cabeçalhos → USD (mesmo com navegador pt-BR)', async () => {
    expect(await order(blank(), { lang: 'pt', locale: 'pt-BR' })).toMatchObject({ currency: 'USD', country: null });
    expect(await order(blank(), {})).toMatchObject({ currency: 'USD', country: null });
    expect(await order(blank(), { timeZone: 'UTC' })).toMatchObject({ currency: 'USD', country: null });
    expect(await order(blank(), { timeZone: 'Etc/GMT+3' })).toMatchObject({ currency: 'USD', country: null });
  });

  it('país do cartão continua vencendo o fuso (e o endereço do cliente e a geolocalização também)', async () => {
    const jp = async () => ({ id: 'c1', paymentMethodId: 'pm_1', brand: 'visa', last4: '4242', expMonth: 12, expYear: 2099, country: 'JP' });
    expect(await order(blank({ getCard: jp }), { timeZone: 'America/Sao_Paulo' })).toMatchObject({ currency: 'JPY', country: 'JP' });
    expect(await order(blank({ getCustomerCountry: async () => 'PT' }), { timeZone: 'America/Sao_Paulo' })).toMatchObject({ currency: 'EUR', country: 'PT' });
    expect(await order(blank({ requestCountry: 'US' }), { timeZone: 'America/Sao_Paulo' })).toMatchObject({ currency: 'USD', country: 'US' });
    expect(chooseCurrency({ requestCountry: 'BR', timeZoneCountry: 'PT' })).toMatchObject({ currency: 'BRL', source: 'request' });
  });

  it('fuso guardado pelo motor (chat/Vibe Code/builder) entra quando o corpo não traz; o do corpo vence', async () => {
    expect(await order(blank({ clientTimeZone: 'America/Manaus' } as never), { locale: 'en-US' })).toMatchObject({ currency: 'BRL', country: 'BR' });
    expect(await order(blank({ clientTimeZone: 'America/Manaus' } as never), { timeZone: 'Europe/Lisbon' })).toMatchObject({ currency: 'EUR', country: 'PT' });
    // "timezone" (minúsculo) também vale, para clientes da API do VERTAL Code AI.
    expect(await order(blank(), { timezone: 'America/Recife' })).toMatchObject({ currency: 'BRL' });
  });

  it('domainBuyDeps lê o fuso guardado por domainBuyRememberTimeZone (e ignora lixo)', async () => {
    const admin = { from: () => { throw new Error('sem banco no teste'); } };
    domainBuyRememberTimeZone(OWNER, 'America/Sao_Paulo');
    expect((await domainBuyDeps({ ...ON }, admin, OWNER, 'chat'))?.clientTimeZone).toBe('America/Sao_Paulo');
    domainBuyRememberTimeZone(OWNER, 'x'.repeat(80));
    domainBuyRememberTimeZone(OWNER, '<script>');
    domainBuyRememberTimeZone(OWNER, 42);
    expect((await domainBuyDeps({ ...ON }, admin, OWNER, 'chat'))?.clientTimeZone).toBe('America/Sao_Paulo');
    expect(await domainBuyDeps({}, admin, OWNER, 'chat')).toBeNull(); // flag desligada: nada é lido
  });

  it('mapa de fusos: todos os fusos do Brasil e todo país com moeda aceita pelo Stripe BR têm fuso', () => {
    for (const z of ['America/Sao_Paulo', 'America/Fortaleza', 'America/Recife', 'America/Bahia', 'America/Belem', 'America/Maceio', 'America/Araguaina',
      'America/Santarem', 'America/Manaus', 'America/Cuiaba', 'America/Campo_Grande', 'America/Porto_Velho', 'America/Boa_Vista', 'America/Rio_Branco',
      'America/Eirunepe', 'America/Noronha', 'Brazil/East', 'Brazil/West', 'Brazil/Acre', 'Brazil/DeNoronha']) expect(countryForTimeZone(z)).toBe('BR');
    const supported = new Set(STRIPE_BR_PRESENTMENT);
    // XK (Kosovo) é o único sem fuso próprio na base IANA (usa Europe/Belgrade, que é da Sérvia): sem fuso → segue a ordem.
    const missing = Object.entries(COUNTRY_CURRENCY).filter(([c, cur]) => c !== 'XK' && supported.has(cur) && !timeZonesOf(c).length).map(([c]) => c);
    expect(missing).toEqual([]);
    expect(TIMEZONE_COUNTRIES.length).toBeGreaterThan(230);
    // Nomes antigos que navegadores ainda devolvem.
    expect(countryForTimeZone('Asia/Calcutta')).toBe('IN');
    expect(countryForTimeZone('Europe/Kiev')).toBe('UA');
    expect(countryForTimeZone('America/Buenos_Aires')).toBe('AR');
    expect(countryForTimeZone('US/Eastern')).toBe('US');
    expect(countryForTimeZone('Europe/Lisbon')).toBe('PT');
    expect(countryForTimeZone('America/Mexico_City')).toBe('MX');
    // Genéricos não viram país.
    for (const z of ['UTC', 'Etc/UTC', 'GMT', 'CET', 'EST5EDT', '', null, undefined]) expect(countryForTimeZone(z)).toBeNull();
  });

  it('idioma fora da moeda: Accept-Language e navigator.language não viram país', () => {
    expect(countryFromHeaders(new Headers({ 'accept-language': 'en-US,en;q=0.9' }))).toBeNull();
    expect(clientCountryHint(undefined, 'en-US')).toBeNull();
    expect(clientCountryHint('America/Sao_Paulo', 'en-US')).toBe('BR');
    const src = read('supabase/functions/_shared/vertalDomainBuy/currency.ts');
    expect(src).not.toMatch(/countryFromLocale\(String\(headers\.get\("accept-language"\)/);
    expect(read('supabase/functions/_shared/vertalDomainBuy/server.ts')).not.toContain('clientCountryHint(');
  });

  it('clientes mandam o fuso IANA: cartão (todas as superfícies), Vertal Chat, Vibe Code, /builder e VERTAL Code AI', async () => {
    expect(read('src/lib/domainBuy/timeZone.ts')).toContain('Intl.DateTimeFormat().resolvedOptions().timeZone');
    expect(read('src/lib/domainBuy/client.ts')).toContain('timeZone: browserTimeZone()');
    expect(read('src/hooks/useVertalChat.ts')).toContain('timezone: Intl.DateTimeFormat().resolvedOptions().timeZone');
    expect(read('src/components/vibe-code/VibeCodeAgentChat.tsx')).toContain('domainBuyAttachTimeZone(payload);');
    expect(read('src/lib/streamChat.ts')).toContain('domainBuyTimeZone: browserTimeZone()');
    expect(read('src/lib/vertalCodeAi/client.ts')).toContain("body.action === 'domain_buy' && body.timeZone === undefined");
    // Servidor: o motor guarda o fuso numa linha DOMAIN_BUY.
    expect(read('supabase/functions/creative-router/index.ts')).toContain('domainBuyRememberTimeZone(user.id, (agent as { context?: { timezone?: unknown } } | undefined)?.context?.timezone);');
    expect(read('supabase/functions/vibe-code-agent/index.ts')).toContain('domainBuyRememberTimeZone(userId, (body as { domainBuyTimeZone?: unknown }).domainBuyTimeZone);');
    expect(read('supabase/functions/generate-code/index.ts')).toContain('domainBuyRememberTimeZone(data.user.id, body?.domainBuyTimeZone);');
    const p: Record<string, unknown> = { prompt: 'x' };
    expect(domainBuyAttachTimeZone(p, 'America/Sao_Paulo')).toMatchObject({ domainBuyTimeZone: 'America/Sao_Paulo' });
    expect(domainBuyAttachTimeZone({ domainBuyTimeZone: 'Europe/Lisbon' }, 'America/Sao_Paulo')).toMatchObject({ domainBuyTimeZone: 'Europe/Lisbon' });
    expect(domainBuyAttachTimeZone({}, '')).toEqual({});
    const { postAction } = await import('../../src/lib/vertalCodeAi/client');
    const seen: unknown[] = [];
    const f = (async (_u: string, i?: RequestInit) => { seen.push(JSON.parse(String(i?.body))); return new Response('{}', { status: 200 }); }) as never;
    await postAction('t', { action: 'domain_buy', op: 'quote' }, f);
    expect(typeof (seen[0] as { timeZone?: unknown }).timeZone).toBe('string');
    await postAction('t', { action: 'run' }, f);
    expect((seen[1] as { timeZone?: unknown }).timeZone).toBeUndefined();
  });
});
