import { describe, expect, it } from 'vitest'
import {
  CATALOG_MARKER,
  abacatePixRequest,
  checkPaymentKey,
  choosePaymentProvider,
  computeOrder,
  donaMariaPixAllowed,
  donaMariaPixBlock,
  extractCatalogFromAppPrompt,
  formatBRL,
  isTestKey,
  mapAbacateStatus,
  mapStripeSession,
  normalizeCatalog,
  parseAbacateWebhook,
  safeChargeDescription,
  safeEqual,
  sha256Hex,
  stripeCheckoutForm,
} from '../../supabase/functions/_shared/donaMariaPix'
import { buildAgentSystemPrompt } from '../../supabase/functions/_shared/chatAgent'
import { abacatePayConnector, donaMariaPixCatalog, isDonaMariaPixEnabled } from '@/lib/donaMariaPix/config'
import { localizeConnector } from '@/lib/connectorsCopyEn'
import { DM_UI, dmLang } from '@/lib/donaMariaPix/i18n'

const STORE = '6f1b2a3c-4d5e-4f60-8a7b-9c0d1e2f3a4b'
const catalog = normalizeCatalog([
  { id: 'bolo-de-cenoura', name: 'Bolo de cenoura', price_cents: 2500 },
  { id: 'brigadeiro', name: 'Brigadeiro', price_cents: 200 },
])

describe('flags (desligadas por padrão)', () => {
  it('cliente: VITE_DONA_MARIA_PIX', () => {
    expect(isDonaMariaPixEnabled({})).toBe(false)
    expect(isDonaMariaPixEnabled({ VITE_DONA_MARIA_PIX: 'false' })).toBe(false)
    expect(isDonaMariaPixEnabled({ VITE_DONA_MARIA_PIX: 'true' })).toBe(true)
    expect(isDonaMariaPixEnabled({ VITE_DONA_MARIA_PIX: 'ON' })).toBe(true)
  })
  it('servidor: DONA_MARIA_PIX_ENABLED + lista de contas (vazia = só o Laércio)', () => {
    expect(donaMariaPixAllowed({}, 'u1')).toBe(false)
    expect(donaMariaPixAllowed({ DONA_MARIA_PIX_ENABLED: 'true' }, 'u1')).toBe(false)
    expect(donaMariaPixAllowed({ DONA_MARIA_PIX_ENABLED: 'true', DONA_MARIA_PIX_USER_IDS: 'a, b' }, 'b')).toBe(true)
    expect(donaMariaPixAllowed({ DONA_MARIA_PIX_ENABLED: 'true', DONA_MARIA_PIX_USER_IDS: 'a,b' }, 'c')).toBe(false)
    expect(donaMariaPixAllowed({ DONA_MARIA_PIX_ENABLED: 'true', DONA_MARIA_PIX_USER_IDS: 'a' }, null)).toBe(false)
  })
  it('conector AbacatePay só entra no catálogo com a flag', () => {
    expect(donaMariaPixCatalog({})).toEqual([])
    expect(donaMariaPixCatalog({ VITE_DONA_MARIA_PIX: 'true' }).map((c) => c.slug)).toEqual(['abacatepay'])
    expect(abacatePayConnector.category).toBe('payments')
    expect(abacatePayConnector.authType).toBe('api_key')
  })
  it('conector tem texto em inglês com o mesmo número de passos', () => {
    const en = localizeConnector(abacatePayConnector)
    expect(en.description).toMatch(/Pix/)
    expect(en.setupSteps).toHaveLength(abacatePayConnector.setupSteps.length)
  })
})

describe('chaves e escolha do conector', () => {
  it('confere o formato sem nunca aceitar chave pública', () => {
    expect(checkPaymentKey('abacatepay', 'abc_dev_abcdef123456')).toBe('ok')
    expect(checkPaymentKey('abacatepay', 'pk_abcdef123456')).toBe('publishable')
    expect(checkPaymentKey('abacatepay', 'sk_test_abcdef123456')).toBe('wrong_provider')
    expect(checkPaymentKey('stripe', 'rk_live_abcdef123456')).toBe('ok')
    expect(checkPaymentKey('stripe', 'pk_live_abcdef123456')).toBe('publishable')
    expect(checkPaymentKey('stripe', 'abc_dev_abcdef123456')).toBe('wrong_provider')
    expect(checkPaymentKey('stripe', '')).toBe('empty')
    expect(checkPaymentKey('stripe', 'qualquer-coisa')).toBe('unknown_format')
  })
  it('modo teste', () => {
    expect(isTestKey('abacatepay', 'abc_dev_x')).toBe(true)
    expect(isTestKey('abacatepay', 'abc_prod_x')).toBe(false)
    expect(isTestKey('stripe', 'sk_test_x')).toBe(true)
    expect(isTestKey('stripe', 'sk_live_x')).toBe(false)
  })
  it('a pessoa escolhe; sem escolha usa o que estiver conectado', () => {
    expect(choosePaymentProvider([], 'stripe')).toBeNull()
    expect(choosePaymentProvider(['stripe'], null)).toBe('stripe')
    expect(choosePaymentProvider(['abacatepay', 'stripe'], 'stripe')).toBe('stripe')
    expect(choosePaymentProvider(['abacatepay', 'stripe'], null)).toBe('abacatepay')
    // Escolheu um que não está conectado: cai no conectado.
    expect(choosePaymentProvider(['abacatepay'], 'stripe')).toBe('abacatepay')
    expect(choosePaymentProvider(['cloudflare'], 'stripe')).toBeNull()
  })
})

describe('catálogo e pedido (preço sempre do catálogo)', () => {
  it('normaliza e descarta itens inválidos', () => {
    const out = normalizeCatalog([
      { id: 'ok', name: 'Ok', price_cents: 150 },
      { id: 'ok', name: 'Duplicado', price_cents: 150 },
      { id: 'Barato', name: 'Barato', price_cents: 50 },
      { id: 'quebrado', name: '', price_cents: 500 },
      { id: 'float', name: 'Float', price_cents: 10.5 },
      { id: 'img', name: 'Com foto', price_cents: 300, image_url: 'javascript:alert(1)' },
    ])
    expect(out.map((p) => p.id)).toEqual(['ok', 'img'])
    expect(out[1].image_url).toBeUndefined()
    expect(normalizeCatalog('x')).toEqual([])
  })
  it('soma pelo catálogo e junta itens repetidos', () => {
    const r = computeOrder(catalog, [{ id: 'bolo-de-cenoura', qty: 1, price_cents: 1 }, { id: 'brigadeiro', qty: 3 }, { id: 'brigadeiro', qty: 2 }])
    expect(r).toEqual({
      ok: true,
      amount_cents: 3500,
      lines: [
        { id: 'bolo-de-cenoura', name: 'Bolo de cenoura', qty: 1, unit_cents: 2500, total_cents: 2500 },
        { id: 'brigadeiro', name: 'Brigadeiro', qty: 5, unit_cents: 200, total_cents: 1000 },
      ],
    })
  })
  it('recusa carrinho vazio, produto desconhecido e quantidade ruim', () => {
    expect(computeOrder(catalog, [])).toEqual({ ok: false, error: 'empty_cart' })
    expect(computeOrder(catalog, [{ id: 'pudim', qty: 1 }])).toEqual({ ok: false, error: 'unknown_product' })
    expect(computeOrder(catalog, [{ id: 'brigadeiro', qty: 0 }])).toEqual({ ok: false, error: 'bad_quantity' })
    expect(computeOrder(catalog, [{ id: 'brigadeiro', qty: 1.5 }])).toEqual({ ok: false, error: 'bad_quantity' })
    expect(computeOrder(catalog, [{ id: 'brigadeiro', qty: 60 }, { id: 'brigadeiro', qty: 60 }])).toEqual({ ok: false, error: 'bad_quantity' })
  })
  it('formata em reais', () => {
    expect(formatBRL(250000)).toBe('R$ 2.500,00')
    expect(formatBRL(200)).toBe('R$ 2,00')
  })
})

describe('pedidos para AbacatePay (API v2) e Stripe', () => {
  it('AbacatePay: Pix transparente em centavos, com o pedido no metadata', () => {
    const body = abacatePixRequest({ orderId: 'o1', storeId: STORE, storeName: 'Doces da Maria 🍰', amount_cents: 3500 })
    expect(body.method).toBe('PIX')
    expect(body.data.amount).toBe(3500)
    expect(body.data.externalId).toBe('o1')
    expect(body.data.metadata).toMatchObject({ store_id: STORE, order_id: 'o1' })
    expect(body.data.description).toBe('Pedido Doces da Maria')
    expect(body.data.expiresIn).toBeGreaterThanOrEqual(300)
  })
  it('descrição sem emoji', () => {
    expect(safeChargeDescription('Bolo 🎂 da Vó')).toBe('Bolo da Vó')
  })
  it('Stripe: Checkout em BRL com os preços do catálogo', () => {
    const r = computeOrder(catalog, [{ id: 'brigadeiro', qty: 2 }])
    if (!r.ok) throw new Error('pedido')
    const form = new URLSearchParams(stripeCheckoutForm({ orderId: 'o2', storeId: STORE, lines: r.lines, successUrl: 'https://loja.example/?pago=1', cancelUrl: 'https://loja.example/' }))
    expect(form.get('mode')).toBe('payment')
    expect(form.get('line_items[0][price_data][currency]')).toBe('brl')
    expect(form.get('line_items[0][price_data][unit_amount]')).toBe('200')
    expect(form.get('line_items[0][quantity]')).toBe('2')
    expect(form.get('client_reference_id')).toBe('o2')
    expect(form.has('payment_method_types[0]')).toBe(false)
  })
  it('status', () => {
    expect(mapAbacateStatus('PAID')).toBe('PAID')
    expect(mapAbacateStatus('APPROVED')).toBe('PAID')
    expect(mapAbacateStatus('EXPIRED')).toBe('EXPIRED')
    expect(mapAbacateStatus('REFUNDED')).toBe('REFUNDED')
    expect(mapAbacateStatus('PENDING')).toBe('PENDING')
    expect(mapStripeSession({ status: 'complete', payment_status: 'paid' })).toBe('PAID')
    expect(mapStripeSession({ status: 'expired', payment_status: 'unpaid' })).toBe('EXPIRED')
    expect(mapStripeSession({ status: 'open', payment_status: 'unpaid' })).toBe('PENDING')
  })
  it('webhook transparent.completed (formato da documentação v2)', () => {
    const evt = parseAbacateWebhook({
      event: 'transparent.completed',
      devMode: true,
      data: { transparent: { id: 'pix_char_1', externalId: null, status: 'PAID', metadata: { order_id: 'o1' } } },
    })
    expect(evt).toEqual({ chargeId: 'pix_char_1', orderId: 'o1', status: 'PAID', devMode: true })
    expect(parseAbacateWebhook({ event: 'checkout.completed', data: {} })).toBeNull()
    expect(parseAbacateWebhook(null)).toBeNull()
  })
  it('segredo do webhook: hash e comparação', async () => {
    const h = await sha256Hex('segredo')
    expect(h).toMatch(/^[0-9a-f]{64}$/)
    expect(safeEqual(h, await sha256Hex('segredo'))).toBe(true)
    expect(safeEqual(h, await sha256Hex('outro'))).toBe(false)
  })
})

describe('catálogo vindo do prompt do app', () => {
  it('lê a linha CATALOGO_JSON mesmo com texto depois e chaves dentro de strings', () => {
    const prompt = `Loja de bolos, celular primeiro.\n${CATALOG_MARKER} {"loja":"Doces {da} Maria","produtos":[{"id":"bolo-de-cenoura","nome":"Bolo de cenoura","preco_centavos":2500},{"id":"x","nome":"Inválido","preco_centavos":10}]} obrigado`
    expect(extractCatalogFromAppPrompt(prompt)).toEqual({
      storeName: 'Doces {da} Maria',
      products: [{ id: 'bolo-de-cenoura', name: 'Bolo de cenoura', price_cents: 2500 }],
    })
  })
  it('sem linha ou JSON quebrado: null', () => {
    expect(extractCatalogFromAppPrompt('crie uma loja')).toBeNull()
    expect(extractCatalogFromAppPrompt(`${CATALOG_MARKER} {"loja":`)).toBeNull()
    expect(extractCatalogFromAppPrompt(`${CATALOG_MARKER} {"loja":"x","produtos":[]}`)).toBeNull()
  })
})

describe('prompt do agente (persona Dona Maria Pix)', () => {
  it('lista só NOMES de conectores e o conector escolhido', () => {
    const block = donaMariaPixBlock({ connected: ['abacatepay', 'stripe', 'cloudflare'], preferred: 'stripe', storeId: STORE, checkoutUrl: 'https://x.supabase.co/functions/v1/dona-maria-pix' })
    expect(block).toContain('Dona Maria Pix')
    expect(block).toContain('AbacatePay (Pix): conectado')
    expect(block).toContain('Use Stripe para cobrar.')
    expect(block).toContain(STORE)
    expect(block).toContain('https://x.supabase.co/functions/v1/dona-maria-pix/checkout')
    expect(block).toContain(CATALOG_MARKER)
    expect(block).toMatch(/Nunca peça chave/)
  })
  it('sem conector de pagamento, orienta a conectar e não inventa loja', () => {
    const block = donaMariaPixBlock({ connected: [], storeId: 'nao-e-uuid' })
    expect(block).toContain('Ainda não há conector de pagamento')
    expect(block).toContain('STORE_ID')
  })
  it('entra no prompt do chat só quando enviado', () => {
    const base = { secretNames: [], connections: [] }
    expect(buildAgentSystemPrompt(base)).not.toContain('MODO DONA MARIA PIX')
    expect(buildAgentSystemPrompt({ ...base, donaMariaPix: donaMariaPixBlock({ connected: [] }) })).toContain('MODO DONA MARIA PIX')
  })
})

describe('textos pt/en/es', () => {
  it('idioma pelo navegador e mesmas chaves nos três', () => {
    expect(dmLang('es-AR')).toBe('es')
    expect(dmLang('en-US')).toBe('en')
    expect(dmLang('pt-BR')).toBe('pt')
    expect(dmLang(undefined)).toBe('pt')
    const keys = Object.keys(DM_UI.pt).sort()
    expect(Object.keys(DM_UI.en).sort()).toEqual(keys)
    expect(Object.keys(DM_UI.es).sort()).toEqual(keys)
    expect(DM_UI.pt.greeting('Maria')).toContain('Maria')
  })
})
