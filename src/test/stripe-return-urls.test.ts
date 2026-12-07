import { describe, expect, it } from 'vitest'
import { DEFAULT_SITE_URL, publicSiteUrl, safeReturnUrl } from '../../supabase/functions/_shared/siteUrl'
import { PLAN_PRICES, buildCheckoutPlan, buildTopup, failedTopupOrder } from '../../supabase/functions/_shared/planCheckout'

// Regressão (2026-12-07): sem o segredo SITE_URL as funções de pagamento
// mandavam o cliente de volta para https://kubovibe.dev, domínio fora do ar.
describe('voltas do Stripe ficam em vertal.dev', () => {
  it('sem SITE_URL usa vertal.dev', () => {
    expect(publicSiteUrl(undefined)).toBe('https://vertal.dev')
    expect(publicSiteUrl('')).toBe(DEFAULT_SITE_URL)
  })
  it('kubovibe.dev (aposentado) vira vertal.dev', () => {
    expect(publicSiteUrl('https://kubovibe.dev')).toBe('https://vertal.dev')
    expect(publicSiteUrl('https://www.kubovibe.dev/')).toBe('https://vertal.dev')
  })
  it('SITE_URL válido é respeitado, sem barra no fim', () => {
    expect(publicSiteUrl('https://www.vertal.dev/')).toBe('https://www.vertal.dev')
    expect(publicSiteUrl('http://evil.example')).toBe('https://vertal.dev')
    expect(publicSiteUrl('lixo')).toBe('https://vertal.dev')
  })
  it('return_url do navegador só em vertal.dev/localhost', () => {
    expect(safeReturnUrl('https://vertal.dev/connect?accountId=acct_1', '/connect')).toBe('https://vertal.dev/connect?accountId=acct_1')
    expect(safeReturnUrl('https://kubovibe.dev/connect', '/connect')).toBe('https://vertal.dev/connect')
    expect(safeReturnUrl('https://evil.example/x', '/connect')).toBe('https://vertal.dev/connect')
    expect(safeReturnUrl(undefined, '/connect?accountId=acct_2')).toBe('https://vertal.dev/connect?accountId=acct_2')
    expect(safeReturnUrl('http://localhost:8080/connect', '/connect')).toBe('http://localhost:8080/connect')
  })
})

describe('nome do produto no Checkout é Vertal Dev', () => {
  it('planos e recargas não mostram mais "KUBO"', () => {
    for (const p of Object.values(PLAN_PRICES)) expect(p.name.startsWith('Vertal Dev — ')).toBe(true)
    const co = buildCheckoutPlan({ plan: 'starter', period: 'monthly', currency: 'brl' }, 'u1')
    if ('error' in co) throw new Error(co.error)
    expect(co.productName).toBe('Vertal Dev — Starter')
    expect(buildTopup({ plan: 'recharge_50' })?.label).toBe('Vertal Dev — 50 credits')
  })
})

describe('Pix de recarga não pago fecha o pedido', () => {
  it('marca o pedido como failed', () => {
    expect(failedTopupOrder({ id: 'cs_1', metadata: { kind: 'credit_topup', order_id: 'o1' } }))
      .toEqual({ orderId: 'o1', patch: { status: 'failed', metadata: { reason: 'async_payment_failed', stripe_session_id: 'cs_1' } } })
  })
  it('ignora sessões que não são recarga', () => {
    expect(failedTopupOrder({ id: 'cs_2', metadata: { kind: 'plan_pass_pix', plan: 'pro' } })).toBeNull()
    expect(failedTopupOrder({ id: 'cs_3', metadata: {} })).toBeNull()
    expect(failedTopupOrder(null)).toBeNull()
  })
})
