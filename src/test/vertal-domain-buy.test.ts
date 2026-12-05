// @vitest-environment node
// "Compro o domínio pra você" (pedido do Laércio, 05/12/2026 13:59 + 14:02): Vertal Chat, Vibe Code e /builder agem
// como o Hark. Registro, Stripe e banco são simulados aqui: nada fala com a rede.
// Regressão do caso SunKAI: no Vibe Code, "compra o domínio da SunKAI" só devolvia o passo a passo.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import {
  buildOffer, candidateDomains, capCheck, domainBuyAllowed, isBuyForMeReply, isLiveMode, loadDomainBuyConfig, offerReply,
  openBuyPending, projectNameFromText, sealBuyPending, DOMAIN_BUY_OWNER_IDS, type DomainQuote,
} from '../../supabase/functions/_shared/vertalDomainBuy/core';
import { runDomainBuyRequest, type DomainBuyDeps } from '../../supabase/functions/_shared/vertalDomainBuy/server';
import { MemoryLedger } from '../../supabase/functions/_shared/vertalDomainBuy/ledger';
import { SimulatedGateway, StripeGateway, type PaymentGateway } from '../../supabase/functions/_shared/vertalDomainBuy/payments';
import { PartnerError, SandboxRegistrar, VertalAppRegistrar, rdapUrl, type RegistrarPartner } from '../../supabase/functions/_shared/vertalDomainBuy/registrar';
import { domainBuyChatTurn, domainBuyIntent, domainBuyVibeTurn, domainBuyBuilderTurn, chatBuyLink } from '../../supabase/functions/_shared/vertalDomainBuy/edge';
import { builderDomainTurn } from '../../supabase/functions/_shared/vertalBuilderDomain';
import { DOMAIN_BUY_FLAGGED, DOMAIN_BUY_LINE, domainBuyAllow } from '../../scripts/vertal-code-ai/engine-guard.mjs';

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
    getCard: async () => ({ id: 'c1', paymentMethodId: 'pm_1', brand: 'visa', last4: '4242', expMonth: 12, expYear: 2099 }),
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
    expect(en).toMatch(/^\*\*sunkai\.com\*\* is available: US\$ 14\.00/);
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
    const r = await runDomainBuyRequest(deps(), 'chat', OWNER, { op: 'prepare', domain: 'sunkai.com', lang: 'pt' });
    expect(r.body.order).toEqual({
      domain: 'sunkai.com', years: 1, amountMinor: 8400, currency: 'BRL', renewalMinor: 8400, autoRenew: false,
      registrant: { name: 'Laércio Borges', email: 'k@vertal.dev' }, card: { brand: 'visa', last4: '4242' }, sandbox: true,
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
    expect(r.body.message).toBe('Pronto (modo teste): **sunkai.com** seria seu por R$ 84,00 no Visa •••• 4242. Nada foi cobrado nem registrado.');
    expect(r.body.next).toContain('aponte **sunkai.com**');
    expect(d.payments.charge).toHaveBeenCalledTimes(1);
    const chargeOrder = d.payments.charge.mock.invocationCallOrder[0];
    const registerOrder = d.partner.register.mock.invocationCallOrder[0];
    expect(chargeOrder).toBeLessThan(registerOrder);
    expect(d.payments.charge.mock.calls[0][0]).toMatchObject({ paymentMethodId: 'pm_1', amountMinor: 8400, currency: 'BRL' });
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
    expect((await runDomainBuyRequest(d, 'chat', OWNER, { op: 'confirm', pending: pending.slice(0, -2) + 'AA', approved: true })).body.error).toBe('confirmation_expired');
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
