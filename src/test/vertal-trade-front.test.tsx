// Vertal Trade AI no front (flag VITE_VERTAL_TRADE, padrão desligado): flag, botão que não renderiza nada desligado,
// chat → intenção, idiomas (pt-BR/en/es com as mesmas chaves), abas e verificação geográfica do Polymarket (falha fechada).
import { describe, expect, it, vi } from 'vitest'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { getSession: vi.fn(async () => ({ data: { session: null } })) }, functions: { invoke: vi.fn() } } }))

import { isVertalTradeEnabled, newIdempotencyKey, parseTradePrompt, tabFromSearch, TRADE_TABS, VERTAL_TRADE_ROUTE } from '@/lib/vertalTrade/config'
import { TRADE_UI, tradeError, tradeLang } from '@/lib/vertalTrade/i18n'
import { kindOf } from '@/lib/vertalTrade/solanaWallets'
import { VertalTradeEntryButton } from '@/components/vertal-trade/VertalTradeEntryButton'
import VertalTradePage from '@/pages/VertalTradePage'
import { checkPolymarketGeo } from '../../supabase/functions/_shared/vertalTrade/polymarket'

const keysOf = (o: unknown, p = ''): string[] =>
  o && typeof o === 'object' ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => (v && typeof v === 'object' ? keysOf(v, `${p}${k}.`) : [`${p}${k}`])) : []

describe('flag e rota', () => {
  it('desligado por padrão; liga com true/1/on', () => {
    expect(isVertalTradeEnabled({})).toBe(false)
    expect(isVertalTradeEnabled({ VITE_VERTAL_TRADE: 'false' })).toBe(false)
    expect(isVertalTradeEnabled({ VITE_VERTAL_TRADE: 'true' })).toBe(true)
    expect(VERTAL_TRADE_ROUTE).toBe('/trade')
  })
  it('botão do Vertal Chat não renderiza nada desligado', () => {
    const { container } = render(<MemoryRouter><VertalTradeEntryButton enabledOverride={false} /></MemoryRouter>)
    expect(container.innerHTML).toBe('')
    if (!isVertalTradeEnabled()) {
      const r = render(<MemoryRouter><VertalTradeEntryButton /></MemoryRouter>)
      expect(r.container.innerHTML).toBe('')
    }
  })
  it('a página recusa quando o acesso não está liberado', () => {
    const { container } = render(<MemoryRouter><VertalTradePage enabledOverride={false} /></MemoryRouter>)
    expect(container.textContent).toMatch(/Trade AI/)
    expect(container.querySelector('[data-testid="vertal-trade"]')).toBeNull()
  })
  it('abas: Carteira é a casa do módulo', () => {
    expect(tabFromSearch('')).toBe('wallet')
    expect(tabFromSearch('?tab=agents')).toBe('agents')
    expect(tabFromSearch('?tab=xpto')).toBe('wallet')
    expect(TRADE_TABS[0]).toBe('wallet')
  })
})

describe('Chat Trader → intenção (a ordem ainda passa por cotação, risco, simulação e aprovação)', () => {
  it('pt-BR, en, es', () => {
    expect(parseTradePrompt('compre 0.1 SOL de USDC')).toEqual({ side: 'buy', amount: '0.1', asset: 'USDC', chain: 'solana-devnet' })
    expect(parseTradePrompt('vende 5 JUP na devnet')).toEqual({ side: 'sell', amount: '5', asset: 'JUP', chain: 'solana-devnet' })
    expect(parseTradePrompt('buy 0.01 ETH of USDC on base')).toEqual({ side: 'buy', amount: '0.01', asset: 'USDC', chain: 'base-sepolia' })
    expect(parseTradePrompt('compra 0,2 SOL de BONK')).toEqual({ side: 'buy', amount: '0.2', asset: 'BONK', chain: 'solana-devnet' })
  })
  it('pergunta solta, ativo fora da rede ou sem número não vira ordem', () => {
    expect(parseTradePrompt('quanto está o SOL?')).toBeNull()
    expect(parseTradePrompt('compre JUP na base')).toBeNull()
    expect(parseTradePrompt('buy 1 ETH of JUP on base')).toBeNull()
  })
  it('chave de idempotência nova a cada clique, no formato aceito pelo servidor', () => {
    const a = newIdempotencyKey(), b = newIdempotencyKey()
    expect(a).not.toBe(b)
    expect(a).toMatch(/^[A-Za-z0-9_-]{16,80}$/)
  })
})

describe('idiomas', () => {
  it('mesmas chaves em pt-BR, en e es', () => {
    const pt = keysOf(TRADE_UI.pt).sort()
    expect(keysOf(TRADE_UI.en).sort()).toEqual(pt)
    expect(keysOf(TRADE_UI.es).sort()).toEqual(pt)
    expect(tradeLang('es-AR')).toBe('es')
    expect(tradeLang('en-US')).toBe('en')
    expect(tradeLang('pt-BR')).toBe('pt')
    expect(tradeError('en', 'nope')).toBe(TRADE_UI.en.errors.generic)
  })
  it('nenhum texto promete retorno', () => {
    const all = JSON.stringify(TRADE_UI)
    expect(all).not.toMatch(/lucro garantido|retorno garantido|guaranteed (profit|return)|ganancia garantizada|sem risco|risk-free/i)
  })
  it('carteiras Solana reconhecidas', () => {
    expect(kindOf('Phantom')).toBe('phantom')
    expect(kindOf('Solflare')).toBe('solflare')
    expect(kindOf('Backpack')).toBeNull()
  })
})

describe('Polymarket — verificação geográfica feita no navegador, falha fechada', () => {
  it('erro de rede ou resposta ruim = bloqueado', async () => {
    expect((await checkPolymarketGeo((async () => { throw new Error('x') }) as unknown as typeof fetch)).allowed).toBe(false)
    expect((await checkPolymarketGeo((async () => new Response('{}', { status: 500 })) as unknown as typeof fetch)).allowed).toBe(false)
    expect((await checkPolymarketGeo((async () => new Response(JSON.stringify({ blocked: false, country: 'BR' }))) as unknown as typeof fetch)).allowed).toBe(false)
  })
})

describe('venue Polymarket (desligada; geo obrigatório; ordem só do navegador e só aprovada)', async () => {
  const { isPolymarketVenueBuildOn, placeApprovedPolymarketOrder, polymarketVenueGate } = await import('@/lib/vertalTrade/polymarketVenue')
  const okGeo = (async () => new Response(JSON.stringify({ blocked: false, country: 'ES' }))) as unknown as typeof fetch
  const brGeo = (async () => new Response(JSON.stringify({ blocked: false, country: 'BR' }))) as unknown as typeof fetch
  it('desligada por padrão nos dois lados', async () => {
    expect(isPolymarketVenueBuildOn({})).toBe(false)
    expect(await polymarketVenueGate({ buildOn: false, serverOn: true, fetchImpl: okGeo })).toEqual({ ok: false, reason: 'venue_disabled' })
    expect(await polymarketVenueGate({ buildOn: true, serverOn: false, fetchImpl: okGeo })).toEqual({ ok: false, reason: 'venue_disabled' })
  })
  it('Brasil bloqueado mesmo com flags ligadas; país permitido passa no gate', async () => {
    expect((await polymarketVenueGate({ buildOn: true, serverOn: true, fetchImpl: brGeo })).ok).toBe(false)
    expect((await polymarketVenueGate({ buildOn: true, serverOn: true, fetchImpl: okGeo })).ok).toBe(true)
  })
  it('sem gate ou sem aprovação, nada é assinado nem enviado', async () => {
    const wallet = { request: vi.fn(async () => '0xsig') }
    const f = vi.fn(async () => new Response('{}')) as unknown as typeof fetch
    const order = { maker: '0x05629f8826A5A8db48B7E28C4D047925b2EA9AFf', tokenId: '1', side: 'BUY' as const, price: 0.5, size: 1, tickSize: 0.01, feeRateBps: 0, salt: '1' }
    const creds = { apiKey: 'k', secret: 'c2VjcmV0', passphrase: 'p' }
    await expect(placeApprovedPolymarketOrder({ gate: { ok: false, reason: 'restricted_jurisdiction' }, approvalNonce: 'n', wallet, address: order.maker, order, creds, fetchImpl: f })).rejects.toThrow('restricted_jurisdiction')
    await expect(placeApprovedPolymarketOrder({ gate: { ok: true, geo: { allowed: true, reason: 'ok', country: 'ES', region: null } }, approvalNonce: null, wallet, address: order.maker, order, creds, fetchImpl: f })).rejects.toThrow('approval_required')
    expect(wallet.request).not.toHaveBeenCalled()
    expect(f).not.toHaveBeenCalled()
  })
})
