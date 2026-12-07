// @vitest-environment node
// Vertal Agent Pay (pedido do Laércio, 06/12/2026: "Que o chat e o Vibe Code do Vertal Dev funcione assim também, faça
// tudo o que você faz"). Fase 1 = pagamentos. Stripe, banco e câmbio são simulados aqui: nada fala com a rede.
// Regressões cobertas: "sim" digitado nunca cobra; clique duplo nunca cobra duas vezes; CVC recusado pede só o CVC e um
// novo toque; resultado incerto vira "verificando" e consulta o Stripe antes de qualquer nova tentativa.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'fs';
import path from 'path';
import {
  AGENT_PAY_OWNER_IDS, agentPayAllowed, attemptKey, convertLineUsdCents, loadAgentPayConfig, openPayPending, parseCreditPacks,
  payIntentFromText, sealPayPending, testKeyOnly,
} from '../../supabase/functions/_shared/vertalAgentPay/core';
import { runAgentPayRequest, type AgentPayDeps } from '../../supabase/functions/_shared/vertalAgentPay/server';
import { MemoryPayLedger } from '../../supabase/functions/_shared/vertalAgentPay/ledger';
import { SimulatedPayGateway, StripeTestGateway, type ChargeInput, type IntentInfo, type PayGateway, type PayOutcome } from '../../supabase/functions/_shared/vertalAgentPay/payments';
import { agentPayChatTurn, agentPayDeps, agentPayIntent, agentPayVibeTurn, probePayLedger } from '../../supabase/functions/_shared/vertalAgentPay/edge';
import { phase1TestCard, SIMULATED_TEST_CARD } from '../../supabase/functions/_shared/vertalAgentPay/payments';
import { agentPayChatVisible, testPublishableKey } from '../../src/lib/agentPay/visibility';
import { AGENT_PAY_FLAGGED, AGENT_PAY_LINE, agentPayAllow } from '../../scripts/vertal-code-ai/engine-guard.mjs';
import { payItemsOf, payLangOf } from '../../src/lib/agentPay/items';

const OWNER = AGENT_PAY_OWNER_IDS[0];
const OTHER = '11111111-2222-4333-8444-555555555555';
const SEAL = 'z'.repeat(40);
const ON = { VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_AGENT_PAY_ENABLED: 'true' }) };
const ROOT = path.resolve(__dirname, '../..');
const read = (p: string) => readFileSync(path.join(ROOT, p), 'utf8');

const CARD = { id: 'c1', paymentMethodId: 'pm_1', brand: 'visa', last4: '4242', expMonth: 12, expYear: 2099, country: 'BR' };

/** Gateway espião: conta cobranças e deixa cada teste decidir o resultado. */
function spyGateway(outcomes: Array<PayOutcome | 'throw'>, lookups: Record<string, IntentInfo | null | 'throw'> = {}): PayGateway & { charges: ChargeInput[] } {
  const charges: ChargeInput[] = [];
  return {
    kind: 'simulated',
    charges,
    async charge(input) {
      charges.push(input);
      const o = outcomes.shift() ?? { status: 'succeeded', reference: `sim_ok_${charges.length}` };
      if (o === 'throw') throw new Error('network');
      return o;
    },
    async retrieve(ref) {
      const v = lookups[ref];
      if (v === 'throw') throw new Error('down');
      return v ?? null;
    },
    async findByAttempt(key) {
      const v = lookups[key];
      if (v === 'throw') throw new Error('down');
      return v ?? null;
    },
  };
}

function deps(over: Partial<AgentPayDeps> = {}, env: Record<string, string> = ON): AgentPayDeps & { clock: { t: number } } {
  const clock = { t: 1_800_000_000_000 };
  return {
    cfg: loadAgentPayConfig(env),
    gateway: new SimulatedPayGateway(),
    ledger: new MemoryPayLedger({ now: () => clock.t }),
    sealSecret: SEAL,
    currencies: ['USD', 'BRL', 'EUR', 'JPY'],
    getCard: async () => CARD,
    getCustomerId: async () => 'cus_1',
    fxRate: async (c) => ({ BRL: { rate: 5.5, source: 't' }, EUR: { rate: 0.92, source: 't' }, JPY: { rate: 150, source: 't' } } as Record<string, { rate: number; source: string }>)[c] ?? null,
    now: () => clock.t,
    clock,
    ...over,
  } as AgentPayDeps & { clock: { t: number } };
}

async function propose(d: AgentPayDeps, sku = 'teste', surface: 'chat' | 'code' = 'chat', user = OWNER) {
  const r = await runAgentPayRequest(d, surface, user, { op: 'propose', merchant: 'vertal_test', items: [{ sku, qty: 1 }], lang: 'pt' });
  return r;
}

const pay = (d: AgentPayDeps, pending: unknown, extra: Record<string, unknown> = {}) =>
  runAgentPayRequest(d, 'chat', OWNER, { op: 'pay', pending, approved: true, lang: 'pt', ...extra });

describe('flags (tudo desligado por padrão)', () => {
  it('sem flag: desligado para todos, rota 404, turnos do chat/Vibe Code devolvem null', async () => {
    const cfg = loadAgentPayConfig({});
    expect(cfg.enabled).toBe(false);
    expect(agentPayAllowed(cfg, OWNER, 'chat')).toBe(false);
    const r = await runAgentPayRequest(deps({}, {}), 'chat', OWNER, { op: 'propose', merchant: 'vertal_test', items: [{ sku: 'teste', qty: 1 }] });
    expect(r.status).toBe(404);
    expect(await agentPayChatTurn({ env: {}, userId: OWNER, messages: [{ role: 'user', content: 'faz uma compra de teste' }] })).toBeNull();
    const send = vi.fn();
    expect(await agentPayVibeTurn({ env: {}, userId: OWNER, origin: 'vibe', prompt: 'faz uma compra de teste', lastMessages: [], send })).toBeNull();
    expect(send).not.toHaveBeenCalled();
  });
  it('USER_IDS vazio = só a conta do Laércio; "*" = todos; superfícies configuráveis', () => {
    const cfg = loadAgentPayConfig(ON);
    expect(agentPayAllowed(cfg, OWNER, 'chat')).toBe(true);
    expect(agentPayAllowed(cfg, OTHER, 'chat')).toBe(false);
    expect(agentPayAllowed(loadAgentPayConfig({ VERTAL_AGENT_PAY_ENABLED: 'true', VERTAL_AGENT_PAY_USER_IDS: '*' }), OTHER, 'code')).toBe(true);
    expect(agentPayAllowed(loadAgentPayConfig({ VERTAL_AGENT_PAY_ENABLED: 'true', VERTAL_AGENT_PAY_SURFACES: 'chat' }), OWNER, 'code')).toBe(false);
  });
  it('modo stripe_test só com chave de TESTE; chave live nunca é aceita (cai no simulado)', () => {
    expect(loadAgentPayConfig({ VERTAL_AGENT_PAY_ENABLED: 'true', VERTAL_AGENT_PAY_MODE: 'stripe_test', VERTAL_AGENT_PAY_STRIPE_TEST_KEY: 'sk_live_abcdefghijklmnop' }).mode).toBe('simulated');
    expect(loadAgentPayConfig({ VERTAL_AGENT_PAY_ENABLED: 'true', VERTAL_AGENT_PAY_MODE: 'stripe_test', VERTAL_AGENT_PAY_STRIPE_TEST_KEY: 'sk_test_abcdefghijklmnop' }).mode).toBe('stripe_test');
    expect(testKeyOnly('rk_live_abcdefghijklmnop', 'secret')).toBeNull();
    expect(testKeyOnly('pk_live_abcdefghijklmnop', 'publishable')).toBeNull();
    expect(() => new StripeTestGateway('sk_live_abcdefghijklmnop', fetch)).toThrow();
  });
  it('pacotes de créditos: formato créditos:US$, inválidos saem', () => {
    expect(parseCreditPacks('1500:24.90, 500:9.90, x:1, 10:0.10')).toEqual([{ credits: 500, usdCents: 990 }, { credits: 1500, usdCents: 2490 }]);
  });
});

describe('cartão do pedido (propose)', () => {
  it('loja, itens, cada taxa, total na moeda do país do cartão, bandeira + final; não cobra', async () => {
    const gw = spyGateway([]);
    const r = await propose(deps({ gateway: gw }));
    expect(r.body.status).toBe('ready');
    const o = r.body.order as Record<string, unknown> & { lines: Array<{ amountMinor: number }>; fees: Array<{ amountMinor: number; label: string }> };
    expect(o.merchantName).toBe('Loja de teste Vertal');
    expect(o.currency).toBe('BRL');
    expect(o.fees[0].label).toBe('Taxa de serviço');
    expect(o.totalMinor).toBe(o.lines[0].amountMinor + o.fees[0].amountMinor);
    expect(o.card).toEqual({ brand: 'visa', last4: '4242' });
    expect(o.sandbox).toBe(true);
    expect(gw.charges).toHaveLength(0);
    expect(JSON.stringify(r.body)).not.toMatch(/pm_1|cus_1/); // referência do cartão não vai para o navegador
  });
  it('sem cartão → needs_card SEM formulário de cartão (fase 1: cardSetup=false, nunca abre o Stripe de produção); cartão vencido também', async () => {
    const none = await propose(deps({ getCard: async () => null }));
    expect(none.body.status).toBe('needs_card');
    expect(none.body.cardSetup).toBe(false);
    expect(String(none.body.message)).toMatch(/Nada foi cobrado/);
    expect((await propose(deps({ getCard: async () => ({ ...CARD, expYear: 2001 }) }))).body.status).toBe('needs_card');
  });
  it('moeda pelo país (cartão → cliente → geolocalização → fuso → US$), nunca pelo idioma', async () => {
    const noCard = { getCard: async () => ({ ...CARD, country: null }) };
    expect(((await propose(deps({ ...noCard, getCustomerCountry: async () => 'JP' }))).body.order as { currency: string }).currency).toBe('JPY');
    const tz = await runAgentPayRequest(deps(noCard), 'chat', OWNER, { op: 'propose', merchant: 'vertal_test', items: [{ sku: 'teste', qty: 1 }], lang: 'en', timeZone: 'America/Sao_Paulo' });
    expect((tz.body.order as { currency: string }).currency).toBe('BRL');
    const none = await runAgentPayRequest(deps(noCard), 'chat', OWNER, { op: 'propose', merchant: 'vertal_test', items: [{ sku: 'teste', qty: 1 }], lang: 'pt' });
    expect((none.body.order as { currency: string }).currency).toBe('USD');
  });
  it('conversão por linha: centavos para cima; JPY sem casas; KWD múltiplo de 10; US$ igual', () => {
    expect(convertLineUsdCents(30, 'BRL', 5.5, 3)).toBe(170);
    expect(convertLineUsdCents(130, 'JPY', 150, 0)).toBe(195);
    expect(convertLineUsdCents(100, 'KWD', 0.307, 0) % 10).toBe(0);
    expect(convertLineUsdCents(130, 'USD', 1, 0)).toBe(130);
  });
  it('loja desconhecida, itens inválidos e teto por pedido', async () => {
    expect((await runAgentPayRequest(deps(), 'chat', OWNER, { op: 'propose', merchant: 'lalamove', items: [{ sku: 'x', qty: 1 }] })).body.error).toBe('unknown_merchant');
    expect((await runAgentPayRequest(deps(), 'chat', OWNER, { op: 'propose', merchant: 'vertal_test', items: [{ sku: 'nada', qty: 1 }] })).body.error).toBe('invalid_input');
    const d = deps({}, { VERTAL_AGENT_PAY_ENABLED: 'true', VERTAL_AGENT_PAY_MAX_ORDER_USD: '1' });
    expect((await propose(d)).body.error).toBe('order_cap');
  });
});

describe('só o toque em "Pagar" cobra', () => {
  it('sem approved:true (ex.: "sim" digitado) → nada é cobrado', async () => {
    const gw = spyGateway([]);
    const d = deps({ gateway: gw });
    const { pending } = (await propose(d)).body;
    for (const approved of [undefined, 'true', 1, 'sim']) {
      const r = await runAgentPayRequest(d, 'chat', OWNER, { op: 'pay', pending, approved, userText: 'sim', lang: 'pt' });
      expect(r.body.status).toBe('declined');
    }
    expect(gw.charges).toHaveLength(0);
  });
  it('Vertal Chat: "sim" digitado depois do cartão responde pedindo o toque, sem ação nem cobrança', async () => {
    const out = await agentPayChatTurn({ env: ON, userId: OWNER, messages: [
      { role: 'user', content: 'faz uma compra de teste' },
      { role: 'assistant', content: 'Preparei o pedido em Loja de teste Vertal. Confira os itens e as taxas no cartão abaixo e toque em **Pagar**; nada é cobrado antes disso.' },
      { role: 'user', content: 'sim' },
    ] });
    expect(out?.actions).toEqual([]);
    expect(out?.reply).toMatch(/toque em \*\*Pagar\*\*/);
  });
  it('Vibe Code: "sim" digitado reabre o mesmo pedido na mensagem nova e pede o toque (texto puro)', async () => {
    const send = vi.fn();
    const reply = await agentPayVibeTurn({ env: ON, userId: OWNER, origin: 'vibe', prompt: 'sim', send, lastMessages: [
      { role: 'assistant', content: 'Preparei o pedido…', steps: [{ kind: 'agent_pay', agentPay: { merchant: 'vertal_test', items: [{ sku: 'teste', qty: 1 }] } }] },
    ] });
    expect(reply).toMatch(/toque em Pagar/);
    expect(reply).not.toContain('**');
    expect(send.mock.calls[0][0]).toMatchObject({ kind: 'agent_pay', agentPay: { merchant: 'vertal_test', items: [{ sku: 'teste', qty: 1 }] } });
  });
  it('Vertal Chat e Vibe Code abrem o cartão sem modelo; pedido delegado pelo chat não entra no Vibe Code', async () => {
    const chat = await agentPayChatTurn({ env: ON, userId: OWNER, messages: [{ role: 'user', content: 'faz uma compra de teste' }] });
    expect(chat?.actions[0]).toMatchObject({ tool: 'agent_pay', op: 'propose', merchant: 'vertal_test' });
    expect(await agentPayChatTurn({ env: ON, userId: OTHER, messages: [{ role: 'user', content: 'faz uma compra de teste' }] })).toBeNull();
    expect(await agentPayChatTurn({ env: ON, userId: OWNER, messages: [{ role: 'user', content: 'cria um app de loja' }] })).toBeNull();
    expect(await agentPayVibeTurn({ env: ON, userId: OWNER, origin: 'vertal_chat', prompt: 'faz uma compra de teste', lastMessages: [], send: vi.fn() })).toBeNull();
  });
  it('intenção: teste / CVC / incerto / créditos (só com pacotes configurados)', () => {
    const cfg = loadAgentPayConfig({ VERTAL_AGENT_PAY_ENABLED: 'true', VERTAL_AGENT_PAY_MERCHANTS: 'vertal_test,vertal_credits', VERTAL_AGENT_PAY_CREDIT_PACKS: '500:9.90,1500:24.90' });
    expect(payIntentFromText('faz uma compra de teste com cvc errado', cfg)?.items[0].sku).toBe('teste-cvc');
    expect(payIntentFromText('make a test purchase, uncertain result', cfg)?.items[0].sku).toBe('teste-incerto');
    expect(payIntentFromText('recarrega 1.500 créditos', cfg)).toMatchObject({ merchant: 'vertal_credits', items: [{ sku: 'pack-1500' }] });
    expect(payIntentFromText('recarrega créditos', loadAgentPayConfig(ON))).toBeNull();
    expect(agentPayIntent(cfg, 'sim', 'nada a ver')).toBeNull();
  });
});

describe('cobrança e idempotência', () => {
  it('um toque = uma cobrança; clique duplo devolve o estado e nunca cobra de novo', async () => {
    const gw = spyGateway([]);
    const d = deps({ gateway: gw });
    const { pending } = (await propose(d)).body;
    const a = await pay(d, pending);
    const b = await pay(d, pending);
    expect(a.body.status).toBe('paid');
    expect(b.body.status).toBe('paid');
    expect(gw.charges).toHaveLength(1);
    expect(gw.charges[0].idempotencyKey).toMatch(/^vap_.+_a1$/);
    expect(gw.charges[0].metadata.vap_attempt).toBe(gw.charges[0].idempotencyKey);
    expect(String(a.body.message)).toMatch(/^Pronto \(modo teste\): Loja de teste Vertal, R\$\s?\d+,\d{2} no Visa •••• 4242\. Nada foi cobrado\.$/);
  });
  it('selo: outro usuário, outra superfície, adulterado ou vencido → recusa sem cobrar', async () => {
    const gw = spyGateway([]);
    const d = deps({ gateway: gw });
    const { pending } = (await propose(d)).body;
    expect((await runAgentPayRequest({ ...d, cfg: loadAgentPayConfig({ VERTAL_AGENT_PAY_ENABLED: 'true', VERTAL_AGENT_PAY_USER_IDS: '*' }) }, 'chat', OTHER, { op: 'pay', pending, approved: true })).body.error).toBe('confirmation_expired');
    expect((await runAgentPayRequest(d, 'code', OWNER, { op: 'pay', pending, approved: true })).body.error).toBe('confirmation_expired');
    expect((await pay(d, String(pending).slice(0, -3) + 'AAA')).body.error).toBe('confirmation_expired');
    d.clock.t += 11 * 60_000;
    expect((await pay(d, pending)).body.error).toBe('confirmation_expired');
    expect(gw.charges).toHaveLength(0);
  });
  it('cartão trocado entre o cartão do pedido e o toque → nada cobrado', async () => {
    const gw = spyGateway([]);
    let card = CARD;
    const d = deps({ gateway: gw, getCard: async () => card });
    const { pending } = (await propose(d)).body;
    card = { ...CARD, paymentMethodId: 'pm_2' };
    expect((await pay(d, pending)).body.error).toBe('card_changed');
    expect(gw.charges).toHaveLength(0);
  });
  it('teto mensal por cliente', async () => {
    const d = deps({}, { VERTAL_AGENT_PAY_ENABLED: 'true', VERTAL_AGENT_PAY_USER_CAP_USD: '2' });
    expect((await pay(d, (await propose(d)).body.pending)).body.status).toBe('paid');
    expect((await pay(d, (await propose(d)).body.pending)).body.error).toBe('user_cap');
  });
  it('histórico: o pedido pago aparece com loja, valor e status (sem referência do pagamento)', async () => {
    const d = deps();
    await pay(d, (await propose(d)).body.pending);
    const h = await runAgentPayRequest(d, 'chat', OWNER, { op: 'history', lang: 'pt' });
    const rows = h.body.orders as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ merchantName: 'Loja de teste Vertal', status: 'paid', card: { brand: 'visa', last4: '4242' } });
    expect(JSON.stringify(rows)).not.toMatch(/sim_ok_|pi_/);
  });
});

describe('código de segurança (CVC) recusado', () => {
  it('pede só o CVC; sem token um novo toque não cobra; com token abre UMA nova tentativa (chave nova)', async () => {
    const gw = spyGateway([{ status: 'declined', reference: 'pi_a1', code: 'incorrect_cvc', cvc: true }]);
    const d = deps({ gateway: gw });
    const { pending } = (await propose(d)).body;
    const first = await pay(d, pending);
    expect(first.body).toMatchObject({ status: 'needs_cvc', attemptsLeft: 2, card: { brand: 'visa', last4: '4242' } });
    expect((await pay(d, pending)).body.status).toBe('needs_cvc');
    expect(gw.charges).toHaveLength(1);
    const second = await pay(d, pending, { cvcToken: 'cvctok_123' });
    expect(second.body.status).toBe('paid');
    expect(gw.charges).toHaveLength(2);
    expect(gw.charges[1].cvcToken).toBe('cvctok_123');
    expect(gw.charges[1].idempotencyKey).toBe(gw.charges[0].idempotencyKey.replace(/_a1$/, '_a2'));
  });
  it('antes da nova tentativa confere a anterior: se ela pagou, não cobra de novo', async () => {
    const gw = spyGateway([{ status: 'declined', reference: 'pi_a1', code: 'incorrect_cvc', cvc: true }], {
      pi_a1: { reference: 'pi_a1', status: 'succeeded', amountMinor: 0, currency: '', metadata: {}, lastErrorCode: null },
    });
    const d = deps({ gateway: gw });
    const { pending } = (await propose(d)).body;
    await pay(d, pending);
    expect((await pay(d, pending, { cvcToken: 'cvctok_1' })).body.status).toBe('paid');
    expect(gw.charges).toHaveLength(1);
  });
  it('no máximo 3 tentativas', async () => {
    const cvc = (): PayOutcome => ({ status: 'declined', reference: null, code: 'incorrect_cvc', cvc: true });
    const gw = spyGateway([cvc(), cvc(), cvc()]);
    const d = deps({ gateway: gw });
    const { pending } = (await propose(d)).body;
    await pay(d, pending);
    await pay(d, pending, { cvcToken: 'cvctok_1' });
    const third = await pay(d, pending, { cvcToken: 'cvctok_2' });
    expect(third.body.attemptsLeft).toBe(0);
    expect((await pay(d, pending, { cvcToken: 'cvctok_3' })).body.error).toBe('too_many_attempts');
    expect(gw.charges).toHaveLength(3);
  });
  it('gateway simulado: cenário teste-cvc recusa a 1ª e passa com o CVC', async () => {
    const d = deps();
    const { pending } = (await propose(d, 'teste-cvc')).body;
    expect((await pay(d, pending)).body).toMatchObject({ status: 'needs_cvc', simulated: true });
    expect((await pay(d, pending, { cvcToken: 'sim_cvc' })).body.status).toBe('paid');
  });
});

describe('resultado incerto ("verificando")', () => {
  it('rede caiu: fica verificando; novo toque NÃO cobra, consulta; achou paga → pago, uma cobrança só', async () => {
    const gw = spyGateway(['throw']);
    const d = deps({ gateway: gw });
    const { pending } = (await propose(d)).body;
    expect((await pay(d, pending)).body.status).toBe('verifying');
    const key = gw.charges[0].idempotencyKey;
    (gw as unknown as { findByAttempt: PayGateway['findByAttempt'] }).findByAttempt = async (k) => (k === key ? { reference: 'pi_x', status: 'succeeded', amountMinor: 0, currency: '', metadata: {}, lastErrorCode: null } : null);
    d.clock.t += 3 * 60_000;
    expect((await pay(d, pending)).body.status).toBe('paid');
    expect(gw.charges).toHaveLength(1);
  });
  it('não achou a tentativa dentro da janela → continua verificando (nunca cobra)', async () => {
    const gw = spyGateway([{ status: 'uncertain', reference: null, reason: 'http_500' }]);
    const d = deps({ gateway: gw });
    const { pending } = (await propose(d)).body;
    await pay(d, pending);
    d.clock.t += 30_000;
    expect((await runAgentPayRequest(d, 'chat', OWNER, { op: 'verify', pending, lang: 'pt' })).body.status).toBe('verifying');
    expect((await pay(d, pending)).body.status).toBe('verifying');
    expect(gw.charges).toHaveLength(1);
  });
  it('não achou depois da janela → "nada foi cobrado"; a nova tentativa usa a MESMA chave (Stripe devolve o original)', async () => {
    const gw = spyGateway([{ status: 'uncertain', reference: null, reason: 'timeout' }]);
    const d = deps({ gateway: gw });
    const { pending } = (await propose(d)).body;
    await pay(d, pending);
    d.clock.t += 3 * 60_000;
    const v = await runAgentPayRequest(d, 'chat', OWNER, { op: 'verify', pending, lang: 'pt' });
    expect(v.body).toMatchObject({ ok: false, error: 'card_declined', canRetry: true, notCharged: true });
    expect((await pay(d, pending)).body.status).toBe('paid');
    expect(gw.charges).toHaveLength(2);
    expect(gw.charges[1].idempotencyKey).toBe(gw.charges[0].idempotencyKey);
  });
  it('consulta ao Stripe fora do ar → continua verificando, nada cobrado', async () => {
    const gw = spyGateway([{ status: 'uncertain', reference: 'pi_u', reason: 'processing' }], { pi_u: 'throw' });
    const d = deps({ gateway: gw });
    const { pending } = (await propose(d)).body;
    await pay(d, pending);
    d.clock.t += 10 * 60_000;
    expect((await pay(d, pending)).body.status).toBe('verifying');
    expect(gw.charges).toHaveLength(1);
  });
  it('gateway simulado: cenário teste-incerto → verificando → a consulta acha a cobrança → pago sem nova cobrança', async () => {
    const d = deps();
    const { pending } = (await propose(d, 'teste-incerto')).body;
    expect((await pay(d, pending)).body.status).toBe('verifying');
    expect((await runAgentPayRequest(d, 'chat', OWNER, { op: 'verify', pending, lang: 'pt' })).body.status).toBe('paid');
  });
});

describe('Stripe (modo teste) — mapeamento sem rede', () => {
  const res = (status: number, json: unknown) => new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } });
  const input: ChargeInput = { customerId: 'cus_1', paymentMethodId: 'pm_1', amountMinor: 737, currency: 'BRL', idempotencyKey: 'vap_n_a1', description: 'x', metadata: { vap_attempt: 'vap_n_a1' }, attempt: 1 };
  it('1ª tentativa: off_session + chave de idempotência; CVC: token on-session, sem off_session', async () => {
    const f = vi.fn(async () => res(200, { id: 'pi_1', status: 'succeeded' }));
    const gw = new StripeTestGateway('sk_test_abcdefghijklmnop', f);
    await gw.charge(input);
    await gw.charge({ ...input, cvcToken: 'cvctok_9', idempotencyKey: 'vap_n_a2' });
    const [u1, i1] = f.mock.calls[0] as unknown as [string, RequestInit];
    const [, i2] = f.mock.calls[1] as unknown as [string, RequestInit];
    expect(u1).toBe('https://api.stripe.com/v1/payment_intents');
    expect((i1.headers as Record<string, string>)['idempotency-key']).toBe('vap_n_a1');
    expect(String(i1.body)).toContain('off_session=true');
    expect(String(i2.body)).toContain('payment_method_options%5Bcard%5D%5Bcvc_token%5D=cvctok_9');
    expect(String(i2.body)).not.toContain('off_session');
  });
  it('402 incorrect_cvc → declined cvc; 500/429/rede → uncertain; processing → uncertain', async () => {
    const mk = (r: () => Promise<Response>) => new StripeTestGateway('sk_test_abcdefghijklmnop', vi.fn(r));
    expect(await mk(async () => res(402, { error: { code: 'card_declined', decline_code: 'incorrect_cvc', payment_intent: { id: 'pi_2' } } })).charge(input)).toMatchObject({ status: 'declined', cvc: true, reference: 'pi_2' });
    expect(await mk(async () => res(402, { error: { code: 'card_declined', decline_code: 'insufficient_funds' } })).charge(input)).toMatchObject({ status: 'declined', cvc: false });
    expect((await mk(async () => res(500, {})).charge(input)).status).toBe('uncertain');
    expect((await mk(async () => res(429, {})).charge(input)).status).toBe('uncertain');
    expect((await mk(async () => { throw new Error('reset'); }).charge(input)).status).toBe('uncertain');
    expect((await mk(async () => res(200, { id: 'pi_3', status: 'processing' })).charge(input)).status).toBe('uncertain');
  });
  it('busca da tentativa pela metadata; erro do Stripe na consulta lança (não vira "não existe")', async () => {
    const f = vi.fn(async () => res(200, { data: [{ id: 'pi_9', status: 'succeeded', amount: 737, currency: 'brl', metadata: { vap_nonce: 'n' } }] }));
    const info = await new StripeTestGateway('sk_test_abcdefghijklmnop', f).findByAttempt('vap_n_a1');
    expect(info).toMatchObject({ reference: 'pi_9', status: 'succeeded', currency: 'BRL' });
    expect(decodeURIComponent(String((f.mock.calls[0] as unknown as [string])[0]))).toContain("metadata['vap_attempt']:'vap_n_a1'");
    await expect(new StripeTestGateway('sk_test_abcdefghijklmnop', vi.fn(async () => res(500, {}))).retrieve('pi_1')).rejects.toThrow();
  });
});

describe('selo', () => {
  it('prende usuário e superfície; graça só quando pedida', async () => {
    const now = 1_800_000_000_000;
    const s = await sealPayPending(SEAL, { userId: OWNER, surface: 'chat', merchant: 'vertal_test', merchantName: 'x', items: [], lines: [], fees: [], totalMinor: 100, currency: 'USD', usdCents: 100, paymentMethodId: 'pm', cardId: 'c', cardBrand: 'visa', cardLast4: '4242', sandbox: true, mode: 'simulated', nonce: 'n'.repeat(24) }, now);
    expect(await openPayPending(SEAL, s, OWNER, 'chat', now)).not.toBeNull();
    expect(await openPayPending(SEAL, s, OWNER, 'chat', now + 11 * 60_000)).toBeNull();
    expect(await openPayPending(SEAL, s, OWNER, 'chat', now + 11 * 60_000, 30 * 60_000)).not.toBeNull();
    expect(await openPayPending('y'.repeat(40), s, OWNER, 'chat', now)).toBeNull();
    expect(attemptKey('abc', 2)).toBe('vap_abc_a2');
  });
});

describe('navegador e guarda do motor', () => {
  it('o número e o CVC nunca passam pelo chat: só campos do Stripe; payloads levam só op/selo/aprovação/token', () => {
    const card = read('src/components/agent-pay/AgentPayCard.tsx');
    expect(card).toContain("create('cardCvc'");
    expect(card).toContain("createToken('cvc_update'");
    // Fase 1: sem formulário de cartão (Payment Element / setup) — ver o bloco "fase 1" abaixo.
    expect(card).not.toContain("elements.create('payment'");
    expect(card).not.toMatch(/<input[^>]*(cvc|cvv|card)/i);
    const sends = card.match(/callAgentPay\(surface, \{[^}]*\}/g) ?? [];
    expect(sends.length).toBeGreaterThan(0);
    for (const s of sends) expect(s).not.toMatch(/number|exp_|cvc:/i);
    // approved:true só sai da função pay (toque em Pagar / Pagar de novo / Tentar de novo)
    expect(card.match(/approved: true/g)).toHaveLength(1);
  });
  it('textos para o cliente sem emoji e sem nome de provedor de pagamento', () => {
    const files = ['src/components/agent-pay/AgentPayCard.tsx', 'supabase/functions/_shared/vertalAgentPay/core.ts', 'supabase/functions/_shared/vertalAgentPay/merchants.ts'];
    for (const f of files) expect(read(f), f).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
    const ui = read('src/components/agent-pay/AgentPayCard.tsx').split('\n').filter((l) => /^\s+(pt|en|es|[a-zA-Z]+):\s*['`(]/.test(l)).join('\n');
    expect(ui).not.toMatch(/Stripe|OpenAI|DeepSeek/);
  });
  it('cada ponto do motor recebe só linhas marcadas AGENT_PAY', () => {
    for (const f of AGENT_PAY_FLAGGED) {
      const lines = read(f).split('\n').filter((l) => /vertalAgentPay|agentPay|AgentPay|agent_pay/.test(l));
      expect(lines.length, f).toBeGreaterThan(0);
      for (const l of lines) expect(AGENT_PAY_LINE.test(l), `${f}: ${l.trim().slice(0, 80)}`).toBe(true);
    }
  });
  it('a guarda só perdoa linhas novas do Agent Pay nos arquivos da lista', () => {
    const v = [
      'supabase/functions/vibe-code-agent/index.ts: linha nova fora do conector Vertal AI: const agentPayReply = await x // AGENT_PAY',
      'supabase/functions/vibe-code-agent/index.ts: linha nova fora do conector Vertal AI: const other = 1',
      'supabase/functions/agent-chat/index.ts: linha nova fora do X: // AGENT_PAY',
    ];
    expect(agentPayAllow([...v], null)).toEqual(v.slice(1));
  });
  it('itens e idioma vindos do servidor são validados no navegador', () => {
    expect(payItemsOf([{ sku: 'teste', qty: 1 }, { sku: 'BAD SKU', qty: 1 }, { sku: 'x', qty: 99 }])).toEqual([{ sku: 'teste', qty: 1 }]);
    expect(payLangOf('xx')).toBe('pt');
  });
});

// Regressão (07/12/2026): "faz uma compra de teste" no Vertal Chat mostrava só "Cartão para a compra" com um link de
// Checkout do Stripe de PRODUÇÃO (cs_live_… em modo setup) em vez do cartão do pedido com "Pagar", porque o propose exigia
// um cartão salvo na Carteira mesmo no modo simulado; e o cartão ficava pendurado depois de respostas sem relação.
describe('fase 1: modo simulado usa cartão de teste simulado (sem Carteira, sem Stripe de produção)', () => {
  /** admin falso: registra cada tabela lida; a tabela de pedidos "não existe" (livro em memória). */
  function fakeAdmin() {
    const tables: string[] = [];
    const chain: Record<string, unknown> = {};
    const res = { data: null, error: { message: 'relation does not exist' } };
    for (const m of ['select', 'eq', 'in', 'gte', 'order', 'limit', 'maybeSingle', 'single', 'insert', 'update']) chain[m] = () => chain;
    (chain as { then: unknown }).then = (ok: (v: unknown) => unknown) => Promise.resolve(res).then(ok);
    return { tables, from: (t: string) => { tables.push(t); return chain; } };
  }
  const ENV = { ...ON, VERTAL_AGENT_PAY_SEAL_SECRET: 's'.repeat(40), STRIPE_SECRET_KEY: 'sk_live_should_never_be_used' };

  it('cartão de teste da fase 1: simulado → visa 4242 simulado; stripe_test → cartão de teste do Stripe', () => {
    expect(phase1TestCard('simulated', 'pm_card_visa')).toEqual({ ...SIMULATED_TEST_CARD });
    expect(SIMULATED_TEST_CARD.paymentMethodId).toBe('pm_simulated_visa');
    expect(phase1TestCard('stripe_test', 'pm_card_mastercard')).toMatchObject({ paymentMethodId: 'pm_card_mastercard', brand: 'mastercard', last4: '4444' });
  });

  it('"faz uma compra de teste" → cartão do pedido com Pagar → pago (simulado) → histórico; nada chama Stripe nem lê a Carteira', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => { throw new Error('rede proibida neste teste'); });
    try {
      const admin = fakeAdmin();
      const turn = await agentPayChatTurn({ env: ENV, userId: OWNER, messages: [{ role: 'user', content: 'faz uma compra de teste' }] });
      expect(turn?.actions[0]).toMatchObject({ tool: 'agent_pay', op: 'propose', merchant: 'vertal_test' });
      const d = await agentPayDeps(ENV, admin, OWNER, 'chat', { requestCountry: 'BR' });
      expect(d).not.toBeNull();
      expect(d!.gateway.kind).toBe('simulated');
      expect(await d!.getCustomerCountry?.(OWNER)).toBeNull();
      expect(await d!.getCustomerId(OWNER)).toBeNull();
      const r = await runAgentPayRequest(d!, 'chat', OWNER, { op: 'propose', merchant: 'vertal_test', items: [{ sku: 'teste', qty: 1 }], lang: 'pt' });
      expect(r.body.status).toBe('ready');
      const order = r.body.order as { card: unknown; sandbox: boolean };
      expect(order.card).toEqual({ brand: 'visa', last4: '4242' });
      expect(order.sandbox).toBe(true);
      const paid = await runAgentPayRequest(d!, 'chat', OWNER, { op: 'pay', pending: r.body.pending, approved: true, lang: 'pt' });
      expect(paid.body.status).toBe('paid');
      const hist = await runAgentPayRequest(d!, 'chat', OWNER, { op: 'history', lang: 'pt' });
      expect((hist.body.orders as unknown[]).length).toBeGreaterThan(0);
      expect(admin.tables).not.toContain('wallet_payment_methods');
      expect(admin.tables).not.toContain('profiles');
      const stripeCalls = fetchSpy.mock.calls.filter(([u]) => String(u).includes('stripe.com'));
      expect(stripeCalls).toHaveLength(0);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('código: o cartão do pedido nunca cria sessão de cartão (walletApi.cardSetup / Checkout setup) nem usa a chave de produção', () => {
    const card = read('src/components/agent-pay/AgentPayCard.tsx');
    expect(card).not.toMatch(/walletApi|cardSetup|confirmSetup|checkoutUrl/);
    const edge = read('supabase/functions/_shared/vertalAgentPay/edge.ts');
    expect(edge).not.toMatch(/wallet_payment_methods|STRIPE_SECRET_KEY/);
    expect(testPublishableKey('pk_live_abc')).toBeNull();
    expect(testPublishableKey('pk_test_abc')).toBe('pk_test_abc');
    expect(testPublishableKey(undefined)).toBeNull();
  });

  it('Vertal Chat: o cartão some quando o cliente manda outra mensagem (ex.: rascunho do Instagram)', () => {
    const anchors = new Map<string, number>();
    const open = { key: 'ap1' };
    expect(agentPayChatVisible(null, 3, anchors)).toBe(false);
    expect(agentPayChatVisible(open, 3, anchors)).toBe(true); // turno do pedido
    expect(agentPayChatVisible(open, 3, anchors)).toBe(true); // re-render no mesmo turno
    expect(agentPayChatVisible(open, 4, anchors)).toBe(false); // "faz um post para o Instagram…"
    expect(agentPayChatVisible({ key: 'ap2' }, 5, anchors)).toBe(true); // novo pedido no turno novo
    const chat = read('src/components/vertal-chat/VertalChat.tsx');
    expect(chat).toMatch(/<AgentPayChatSlot userTurns=\{/);
  });

  it('pedidos sem relação com compra não abrem o cartão', async () => {
    for (const text of ['faz um rascunho de post para o Instagram', 'escreve uma legenda para o Instagram sobre a Vertal', 'sim']) {
      expect(await agentPayChatTurn({ env: ENV, userId: OWNER, messages: [{ role: 'user', content: text }] })).toBeNull();
    }
  });
});

// Regressão (07/12/2026, teste ao vivo depois do #483): "Pagar" na compra de teste respondia "Você chegou ao limite de
// compras deste mês". O teste da tabela usava HEAD; o supabase-js devolve 404 de HEAD (corpo vazio) como 204 sem erro,
// então o livro do Supabase era usado sem a tabela, a soma do mês falhava e a falha virava "limite".
describe('livro de pedidos: tabela ausente → livro em memória; falha do livro ≠ limite do mês', () => {
  const adminWith = (res: unknown) => ({ from: () => ({ select: (_c: string, opts?: { head?: boolean }) => ({ limit: async () => (opts?.head ? { data: null, error: null, status: 204 } : res) }) }) });
  it('tabela inexistente (GET com erro PGRST205/404) → false; mesmo que um HEAD dissesse "204 sem erro"', async () => {
    expect(await probePayLedger(adminWith({ data: null, error: { code: 'PGRST205', message: 'not found' }, status: 404 }))).toBe(false);
    expect(await probePayLedger(adminWith({ data: null, error: null, status: 204 }))).toBe(false);
    expect(await probePayLedger({ from: () => { throw new Error('down'); } })).toBe(false);
  });
  it('tabela existente → true', async () => {
    expect(await probePayLedger(adminWith({ data: [], error: null, status: 200 }))).toBe(true);
  });
  it('soma do mês falha → ledger_unavailable (503), nunca "limite do mês"; nada cobrado', async () => {
    const gw = spyGateway([]);
    const ledger = new MemoryPayLedger();
    ledger.spentUsdCents = async () => { throw new Error('relation does not exist'); };
    const d = deps({ gateway: gw, ledger });
    const r = await propose(d);
    const out = await pay(d, r.body.pending);
    expect(out.status).toBe(503);
    expect(out.body.error).toBe('ledger_unavailable');
    expect(String(out.body.message)).not.toMatch(/limite/);
    expect(gw.charges).toHaveLength(0);
  });
});
