import { describe, expect, it } from 'vitest'
import {
  PLAN_PRICES,
  TOPUP_PRICES,
  USD_CARD_NOTICE,
  buildCheckoutPlan,
  buildTopup,
  formatPlanPrice,
  looksBrazilian,
  passExpiry,
} from '../../supabase/functions/_shared/planCheckout'

const U = '00000000-0000-0000-0000-000000000001'

describe('checkout de planos em BRL e Pix (conta Stripe BR)', () => {
  it('cartão em USD continua igual (valores de sempre, assinatura)', () => {
    const co = buildCheckoutPlan({ plan: 'pro', period: 'monthly' }, U)
    if ('error' in co) throw new Error(co.error)
    expect(co.currency).toBe('usd')
    expect(co.amount).toBe(1999)
    expect(co.mode).toBe('subscription')
    expect(co.recurringInterval).toBe('month')
    expect(co.paymentMethodTypes).toEqual(['card'])
    expect(co.metadata.kind).toBeUndefined()
  })

  it('cartão brasileiro: assinatura em BRL', () => {
    const co = buildCheckoutPlan({ plan: 'starter', period: 'annual', currency: 'brl' }, U)
    if ('error' in co) throw new Error(co.error)
    expect(co.currency).toBe('brl')
    expect(co.amount).toBe(23900)
    expect(co.mode).toBe('subscription')
    expect(co.recurringInterval).toBe('year')
    expect(co.metadata).toMatchObject({ supabase_user_id: U, plan: 'starter', period: 'annual', currency: 'brl' })
  })

  it('Pix: pagamento único em BRL, passe de 30/365 dias ou vitalício', () => {
    const m = buildCheckoutPlan({ plan: 'pro', period: 'monthly', method: 'pix' }, U)
    const a = buildCheckoutPlan({ plan: 'pro', period: 'annual', method: 'pix', currency: 'brl' }, U)
    const l = buildCheckoutPlan({ plan: 'premium_1', period: 'lifetime', method: 'pix' }, U)
    for (const co of [m, a, l]) {
      if ('error' in co) throw new Error(co.error)
      expect(co.mode).toBe('payment')
      expect(co.currency).toBe('brl')
      expect(co.paymentMethodTypes).toEqual(['pix'])
      expect(co.recurringInterval).toBeNull()
      expect(co.metadata.kind).toBe('plan_pass_pix')
    }
    if ('error' in m || 'error' in a || 'error' in l) return
    expect([m.amount, m.metadata.pass_days]).toEqual([9900, '30'])
    expect([a.amount, a.metadata.pass_days]).toEqual([94900, '365'])
    expect([l.amount, l.metadata.pass_days]).toEqual([149900, 'lifetime'])
  })

  it('Pix com moeda USD explícita é recusado; plano fora da venda também', () => {
    expect(buildCheckoutPlan({ plan: 'pro', period: 'monthly', method: 'pix', currency: 'usd' }, U)).toEqual({ error: 'pix_requires_brl' })
    expect(buildCheckoutPlan({ plan: 'business_1', period: 'monthly' }, U)).toEqual({ error: 'unknown_plan' })
    expect(buildCheckoutPlan({ plan: 'pro', period: 'weekly' }, U)).toEqual({ error: 'bad_period' })
  })

  it('todo plano à venda tem preço em BRL e USD para os 3 períodos', () => {
    for (const cfg of Object.values(PLAN_PRICES)) {
      for (const p of ['monthly', 'annual', 'lifetime'] as const) {
        expect(cfg.usd[p]).toBeGreaterThan(0)
        expect(cfg.brl[p]).toBeGreaterThan(cfg.usd[p] * 4)
      }
    }
  })

  it('passe soma ao que resta e vitalício não tem prazo', () => {
    const now = new Date('2026-11-28T12:00:00Z')
    expect(passExpiry(30, null, now)).toBe('2026-12-28T12:00:00.000Z')
    expect(passExpiry(30, '2026-12-10T12:00:00Z', now)).toBe('2027-01-09T12:00:00.000Z')
    expect(passExpiry(30, '2026-11-01T12:00:00Z', now)).toBe('2026-12-28T12:00:00.000Z')
    expect(passExpiry(null, '2026-12-10T12:00:00Z', now)).toBeNull()
  })

  it('recargas: cartão USD/BRL e Pix em BRL', () => {
    expect(buildTopup({ plan: 'recharge_150' })).toMatchObject({ credits: 150, currency: 'usd', amount: 1299 })
    expect(buildTopup({ plan: 'recharge_150', currency: 'brl' })).toMatchObject({ amount: 6490, paymentMethodTypes: ['card'] })
    expect(buildTopup({ plan: 'recharge_50', method: 'pix' })).toMatchObject({ currency: 'brl', amount: 2490, paymentMethodTypes: ['pix'] })
    expect(buildTopup({ plan: 'pro' })).toBeNull()
    expect(Object.keys(TOPUP_PRICES)).toEqual(['recharge_50', 'recharge_150', 'recharge_350'])
  })

  it('formata preços e detecta Brasil', () => {
    expect(formatPlanPrice(2490, 'brl')).toBe('R$ 24,90')
    expect(formatPlanPrice(239000, 'brl')).toBe('R$ 2.390')
    expect(formatPlanPrice(499, 'usd')).toBe('$4.99')
    expect(looksBrazilian(['en-US'], 'America/Sao_Paulo')).toBe(true)
    expect(looksBrazilian(['pt-BR'], 'Europe/Lisbon')).toBe(true)
    expect(looksBrazilian(['pt-PT', 'en'], 'Europe/Lisbon')).toBe(false)
    expect(USD_CARD_NOTICE).toBe('Paying in US dollars accepts international cards only. Brazilian card? Pay in reais (BRL) or with Pix.')
  })
})

// Regressão (07/12/2026): a tabela "Compare plans" do /pricing ficava em dólar
// com os cartões em reais, e os rótulos do checkout em reais estavam em português
// numa página só em inglês.
import { BRL_COPY as BRL_COPY_EN, comparisonMonthlyPrices } from '../../supabase/functions/_shared/planCheckout'
describe('pricing: comparação na moeda dos cartões e rótulos em inglês', () => {
  it('usa a mesma moeda dos cartões', () => {
    expect(comparisonMonthlyPrices('usd')).toEqual(['$0', '$4.99', '$19.99', '$49.99'])
    const brl = comparisonMonthlyPrices('brl')
    expect(brl[0]).toBe('R$ 0')
    expect(brl.slice(1).every((v) => v.startsWith('R$ '))).toBe(true)
  })
  it('rótulos do checkout em reais estão em inglês', () => {
    const texts = Object.values(BRL_COPY_EN).map((v) => (typeof v === 'function' ? v(30) : v))
    for (const t of texts) expect(t).not.toMatch(/\b(Pagar|Assinar|Comprar|reais ou|por mês|por ano|Gerando|Não conseguimos)\b/)
    expect(BRL_COPY_EN.pixDays(30)).toBe('Pay with Pix · 30 days')
  })
})
