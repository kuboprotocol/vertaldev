import { beforeEach, describe, expect, it } from 'vitest'
import {
  brlCentsToCredits,
  commissionMinor,
  connectReady,
  handleStripeEvent,
  isPlatformRevenue,
  jwtAal,
  normalizeProduct,
  readConfig,
  resolveContext,
  runPayouts,
  signStripePayload,
  verifyStripeSignature,
  type AffConfig,
  type AffStore,
  type CommissionInput,
  type StripeApi,
  type StripeObj,
} from '../../supabase/functions/_shared/affiliates/core'
import { clearStoredReferralCode, getStoredReferral, storeReferralCode, REFERRAL_WINDOW_DAYS } from '@/lib/referral'

const AFF = '11111111-1111-4111-8111-111111111111'
const BUYER = '22222222-2222-4222-8222-222222222222'

function memStore(cfg: Partial<AffConfig> = {}, extra: Partial<{ mfa: boolean; country: string; available: number; account: { stripe_account_id: string; payouts_enabled: boolean } | null }> = {}) {
  const calls: Record<string, unknown[]> = {}
  const log = (k: string, v: unknown) => { (calls[k] ??= []).push(v) }
  const events = new Map<string, string>()
  let claimN = 0
  const store: AffStore = {
    config: async () => readConfig({ enabled: true, ...cfg }),
    beginEvent: async (id) => { if (events.has(id) && events.get(id) !== 'error') return false; events.set(id, 'processing'); return true },
    finishEvent: async (id, r) => { events.set(id, r); log('finish', r) },
    recordCommission: async (p: CommissionInput) => { log('commission', p); return { ok: true, ledger_id: 'L1', commission_minor: commissionMinor(p.settledGrossMinor ?? p.grossMinor) } },
    recordReversal: async (p) => { log('reversal', p); return { ok: true, ledger_id: 'L2', delta_minor: -250, payout_id: 'P1', payout_method: 'stripe_transfer', stripe_transfer_id: 'tr_1', payout_amount_minor: 6000, payout_reversed_minor: 0 } },
    markReversed: async (...a) => { log('markReversed', a) },
    affiliatesWithBalance: async () => [{ user_id: AFF, country: extra.country ?? 'BR', available_minor: extra.available ?? 6000 }],
    userAllowed: async () => true,
    mfaOk: async () => extra.mfa ?? true,
    payoutAccount: async () => (extra.account === undefined ? { stripe_account_id: 'acct_1', payouts_enabled: true } : extra.account),
    savePayoutAccount: async (...a) => { log('saveAccount', a) },
    claimPayout: async (u, env, method, min) => { log('claim', [u, env, method, min]); claimN++; return { ok: true, payout_id: `P${claimN}`, amount_minor: extra.available ?? 6000 } },
    finishPayout: async (...a) => { log('finishPayout', a) },
    creditTopup: async (...a) => { log('credit', a) },
  }
  return { store, calls }
}

function mockStripe(objects: Record<string, StripeObj> = {}) {
  const posts: Array<{ path: string; params: Record<string, string>; idem?: string }> = []
  const api: StripeApi = {
    async get(path) {
      const hit = Object.entries(objects).find(([k]) => path.startsWith(k))
      if (!hit) throw new Error(`404 ${path}`)
      return hit[1]
    },
    async post(path, params, idem) { posts.push({ path, params, idem }); return { id: path.includes('reversals') ? 'trr_1' : 'tr_new' } },
    async postV2() { return { id: 'acct_v2' } },
  }
  return { api, posts }
}

const readyAccount = { payouts_enabled: true, capabilities: { transfers: 'active' }, requirements: { currently_due: [] } }

describe('afiliados v2: regras', () => {
  it('5% do bruto, arredondado ao centavo', () => {
    expect(commissionMinor(10000)).toBe(500)
    expect(commissionMinor(2990)).toBe(150)
    expect(commissionMinor(0)).toBe(0)
  })
  it('créditos para afiliado fora do Brasil: R$ -> US$ -> créditos de US$0,03 (R$ 55 = US$ 10 = 333), para baixo', () => {
    expect(brlCentsToCredits(5500, { brl_per_usd: 5.5, credit_usd: 0.03 })).toBe(333)
    expect(brlCentsToCredits(0, { brl_per_usd: 5.5, credit_usd: 0.03 })).toBe(0)
  })
  it('config: 2FA ligado por padrão, repasse automático desligado', () => {
    const c = readConfig({})
    expect(c.require_mfa).toBe(true)
    expect(c.payouts_auto).toBe(false)
    expect(c.min_payout_brl_cents).toBe(5000)
    expect(c.hold_days).toBe(30)
    expect(c.cookie_days).toBe(90)
  })
  it('produto normalizado', () => {
    expect(normalizeProduct('GitMoon')).toBe('gitmoon')
    expect(normalizeProduct('vertal')).toBe('vertal_app')
    expect(normalizeProduct('vertalrun')).toBe('vertal_run')
    expect(normalizeProduct('')).toBe('unknown')
  })
  it('lê o aal do JWT', () => {
    const tok = (p: object) => `x.${btoa(JSON.stringify(p)).replace(/=+$/, '')}.y`
    expect(jwtAal(`Bearer ${tok({ aal: 'aal2' })}`)).toBe('aal2')
    expect(jwtAal(`Bearer ${tok({ aal: 'aal1' })}`)).toBe('aal1')
    expect(jwtAal(null)).toBeNull()
  })
  it('Connect pronto só com payouts + transfers ativos e nada pendente', () => {
    expect(connectReady(readyAccount).eligible).toBe(true)
    expect(connectReady({ ...readyAccount, requirements: { currently_due: ['x'] } })).toEqual({ eligible: false, due: 1 })
  })
})

describe('afiliados v2: assinatura do webhook', () => {
  it('aceita a assinatura certa e recusa a errada ou velha', async () => {
    const body = '{"id":"evt_1"}'
    const now = Math.floor(Date.now() / 1000)
    const header = await signStripePayload('whsec_a', body, now)
    expect(await verifyStripeSignature(body, header, ['whsec_b', 'whsec_a'], 300, now)).toBe(true)
    expect(await verifyStripeSignature(body, header, ['whsec_b'], 300, now)).toBe(false)
    expect(await verifyStripeSignature(body + ' ', header, ['whsec_a'], 300, now)).toBe(false)
    expect(await verifyStripeSignature(body, header, ['whsec_a'], 300, now + 1000)).toBe(false)
    expect(await verifyStripeSignature(body, null, ['whsec_a'])).toBe(false)
  })
})

describe('afiliados v2: de quem é o pagamento', () => {
  it('metadados da cobrança vencem; Vertal.dev antigo (supabase_user_id) vira vertal_dev', () => {
    const ctx = resolveContext({ charge: { metadata: { supabase_user_id: BUYER } }, customer: { email: 'X@Y.com' } })
    expect(ctx).toMatchObject({ product: 'vertal_dev', vertalUserId: BUYER, email: 'x@y.com' })
  })
  it('assinatura: produto e Vertal ID vêm da fatura; ?ref do checkout', () => {
    const ctx = resolveContext({
      charge: { metadata: {} },
      invoice: { parent: { subscription_details: { metadata: { product: 'gitmoon', vertal_user_id: BUYER } } } },
      session: { metadata: { vertal_ref: 'abcd1234', vertal_ref_at: '1764633600' } },
    })
    expect(ctx.product).toBe('gitmoon')
    expect(ctx.vertalUserId).toBe(BUYER)
    expect(ctx.refCode).toBe('abcd1234')
    expect(ctx.refAt).toBe(new Date(1764633600 * 1000).toISOString())
  })
  it('ignora user id inválido e ?ref malformado', () => {
    const ctx = resolveContext({ charge: { metadata: { vertal_user_id: 'nope', vertal_ref: '<x>' } } })
    expect(ctx.vertalUserId).toBeNull()
    expect(ctx.refCode).toBeNull()
  })
  it('vendas de terceiros via Connect não contam', () => {
    const base = { object: 'charge', status: 'succeeded', paid: true, amount: 1000 }
    expect(isPlatformRevenue(base)).toBe(true)
    expect(isPlatformRevenue({ ...base, transfer_data: { destination: 'acct_x' } })).toBe(false)
    expect(isPlatformRevenue({ ...base, application_fee_amount: 10 })).toBe(false)
    expect(isPlatformRevenue({ ...base, status: 'pending' })).toBe(false)
  })
})

describe('afiliados v2: webhook', () => {
  const charge = {
    id: 'ch_1', object: 'charge', status: 'succeeded', paid: true, amount: 2900, amount_captured: 2900, currency: 'usd',
    payment_intent: 'pi_1', customer: 'cus_1', balance_transaction: 'txn_1',
    payment_method_details: { card: { fingerprint: 'fp_1' } }, metadata: {},
  }
  it('charge.succeeded registra 5% sobre o valor liquidado em BRL, com produto e Vertal ID', async () => {
    const { store, calls } = memStore()
    const { api } = mockStripe({
      '/v1/payment_intents/pi_1': { id: 'pi_1', metadata: { product: 'vertal_run', vertal_user_id: BUYER } },
      '/v1/invoice_payments': { data: [] },
      '/v1/checkout/sessions': { data: [] },
      '/v1/customers/cus_1': { email: 'buyer@x.com', metadata: {} },
      '/v1/balance_transactions/txn_1': { amount: 16000, currency: 'brl' },
    })
    const out = await handleStripeEvent({ id: 'evt_1', type: 'charge.succeeded', livemode: false, data: { object: charge } }, { store, stripe: api })
    expect(out.status).toBe(200)
    const c = calls.commission[0] as CommissionInput
    expect(c).toMatchObject({ env: 'test', product: 'vertal_run', referredUserId: BUYER, grossMinor: 2900, currency: 'usd', settledGrossMinor: 16000, settledCurrency: 'brl', cardFingerprint: 'fp_1' })
    // mesmo evento de novo: não processa
    const again = await handleStripeEvent({ id: 'evt_1', type: 'charge.succeeded', livemode: false, data: { object: charge } }, { store, stripe: api })
    expect(again.body.duplicate).toBe(true)
    expect(calls.commission.length).toBe(1)
  })
  it('desligado: só registra o evento', async () => {
    const { store, calls } = memStore({ enabled: false })
    const { api } = mockStripe()
    const out = await handleStripeEvent({ id: 'evt_2', type: 'charge.succeeded', livemode: true, data: { object: charge } }, { store, stripe: api })
    expect(out.body.disabled).toBe(true)
    expect(calls.commission).toBeUndefined()
  })
  it('reembolso depois do repasse reverte o transfer e marca o negativo', async () => {
    const { store, calls } = memStore()
    const { api, posts } = mockStripe()
    await handleStripeEvent({ id: 'evt_3', type: 'charge.refunded', livemode: true, data: { object: { ...charge, amount_refunded: 1450 } } }, { store, stripe: api })
    expect((calls.reversal[0] as { sourceKey: string }).sourceKey).toBe('ch_1:refund:1450')
    expect(posts[0].path).toBe('/v1/transfers/tr_1/reversals')
    expect(posts[0].params.amount).toBe('250')
    expect(calls.markReversed[0]).toEqual(['L2', 'P1', 250])
  })
  it('chargeback aberto e ganho', async () => {
    const { store, calls } = memStore()
    const { api } = mockStripe()
    await handleStripeEvent({ id: 'evt_4', type: 'charge.dispute.created', livemode: true, data: { object: { id: 'dp_1', charge: 'ch_1', amount: 2900 } } }, { store, stripe: api })
    await handleStripeEvent({ id: 'evt_5', type: 'charge.dispute.closed', livemode: true, data: { object: { id: 'dp_1', charge: 'ch_1', amount: 2900, status: 'won' } } }, { store, stripe: api })
    expect((calls.reversal as Array<{ kind: string }>).map((r) => r.kind)).toEqual(['dispute', 'dispute_won'])
  })
  it('erro deixa o Stripe reenviar (500) e reprocessa', async () => {
    const { store } = memStore()
    store.recordCommission = async () => { throw new Error('db down') }
    const { api } = mockStripe({ '/v1/': {} })
    const out = await handleStripeEvent({ id: 'evt_6', type: 'charge.succeeded', livemode: true, data: { object: charge } }, { store, stripe: api })
    expect(out.status).toBe(500)
    expect(await store.beginEvent('evt_6', 'charge.succeeded', true)).toBe(true)
  })
})

describe('afiliados v2: repasses', () => {
  it('com payouts_auto desligado só relata (record only), sem transfer', async () => {
    const { store, calls } = memStore({ payouts_auto: false })
    const { api, posts } = mockStripe({ '/v1/accounts/acct_1': readyAccount })
    const r = await runPayouts({ store, stripe: api }, { env: 'live' })
    expect(r.mode).toBe('record_only')
    expect(r.skipped[0].reason).toBe('record_only')
    expect(posts.length).toBe(0)
    expect(calls.claim).toBeUndefined()
  })
  it('sem 2FA verificado não paga, mesmo ligado', async () => {
    const { store } = memStore({ payouts_auto: true }, { mfa: false })
    const { api, posts } = mockStripe({ '/v1/accounts/acct_1': readyAccount })
    const r = await runPayouts({ store, stripe: api }, { env: 'live' })
    expect(r.skipped[0].reason).toBe('mfa_required')
    expect(posts.length).toBe(0)
  })
  it('abaixo de R$ 50 espera', async () => {
    const { store } = memStore({ payouts_auto: true }, { available: 4999 })
    const { api, posts } = mockStripe({ '/v1/accounts/acct_1': readyAccount })
    const r = await runPayouts({ store, stripe: api }, { env: 'live' })
    expect(r.skipped[0].reason).toBe('below_minimum')
    expect(posts.length).toBe(0)
  })
  it('conta Connect não pronta: não paga', async () => {
    const { store } = memStore({ payouts_auto: true })
    const { api, posts } = mockStripe({ '/v1/accounts/acct_1': { ...readyAccount, payouts_enabled: false } })
    const r = await runPayouts({ store, stripe: api }, { env: 'live' })
    expect(r.skipped[0].reason).toBe('connect_account_not_ready')
    expect(posts.length).toBe(0)
  })
  it('tudo certo: um transfer em BRL com chave de idempotência do repasse', async () => {
    const { store, calls } = memStore({ payouts_auto: true })
    const { api, posts } = mockStripe({ '/v1/accounts/acct_1': readyAccount })
    const r = await runPayouts({ store, stripe: api }, { env: 'live' })
    expect(r.paid).toEqual([{ user: AFF, amount_minor: 6000, transfer: 'tr_new' }])
    expect(posts[0]).toMatchObject({ path: '/v1/transfers', idem: 'vertal-aff-payout-live-P1' })
    expect(posts[0].params).toMatchObject({ amount: '6000', currency: 'brl', destination: 'acct_1' })
    expect(calls.finishPayout[0]).toEqual(['P1', 'paid', 'tr_new', 'acct_1', null, null])
  })
  it('fora do Brasil vira crédito (só com credits_auto)', async () => {
    const off = memStore({ payouts_auto: true }, { country: 'XX', available: 5500 })
    const r1 = await runPayouts({ store: off.store, stripe: mockStripe().api }, { env: 'live' })
    expect(r1.skipped[0].reason).toBe('credits_auto_off')
    const on = memStore({ payouts_auto: true, credits_auto: true }, { country: 'XX', available: 5500 })
    const r2 = await runPayouts({ store: on.store, stripe: mockStripe().api }, { env: 'live' })
    expect(r2.credited).toEqual([{ user: AFF, credits: 333 }])
  })
})

describe('afiliados v2: ?ref no navegador (primeiro toque, 90 dias)', () => {
  beforeEach(() => { localStorage.clear(); clearStoredReferralCode() })
  it('não troca um código já guardado', () => {
    storeReferralCode('first111')
    storeReferralCode('second22')
    expect(getStoredReferral().code).toBe('first111')
  })
  it('vence depois de 90 dias', () => {
    const t0 = Date.parse('2026-01-01T00:00:00Z')
    storeReferralCode('first111', t0)
    expect(getStoredReferral(t0 + (REFERRAL_WINDOW_DAYS - 1) * 86_400_000).code).toBe('first111')
    expect(getStoredReferral(t0 + (REFERRAL_WINDOW_DAYS + 1) * 86_400_000).code).toBe('')
  })
  it('guarda também em cookie (sobrevive ao redirecionamento do Google)', () => {
    storeReferralCode('cookie11')
    localStorage.clear()
    expect(getStoredReferral().code).toBe('cookie11')
  })
})
