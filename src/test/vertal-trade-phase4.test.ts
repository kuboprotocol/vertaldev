// @vitest-environment node
// Vertal Trade AI · Fase 4: laboratório de robustez (walk-forward, Monte Carlo, Sharpe deflacionado, porta mais rígida),
// liquidações executadas (OKX/Hyperliquid), sentimento (Reddit/Telegram), fluxos on-chain + profundidade, Trade Chat
// (rascunho → mesmo pipeline; mainnet recusada), histórico verificável (cadeia de hashes) e preço de reserva da Base.
// Tudo com fetch falso — nenhuma rede real nos testes.
import { describe, expect, it } from 'vitest'
import { handleTradeAi, type TradeDeps } from '../../supabase/functions/_shared/vertalTrade/handler'
import { memoryTradeStore, type ProposalRow } from '../../supabase/functions/_shared/vertalTrade/store'
import { memoryPhase3Store } from '../../supabase/functions/_shared/vertalTrade/phase3Store'
import { phase4Flags } from '../../supabase/functions/_shared/vertalTrade/config'
import { marketSnapshot } from '../../supabase/functions/_shared/vertalTrade/market'
import {
  deflatedSharpe, monteCarloTrades, normCdf, normInv, runRobustness, seeded, summarizeMatrix, tradeReturns, wfBounds,
} from '../../supabase/functions/_shared/vertalTrade/robustness'
import { DEFAULT_COSTS } from '../../supabase/functions/_shared/vertalTrade/backtest'
import { bucketize, liquidationMap, parseHyperliquidCtx, parseOkxLiquidations } from '../../supabase/functions/_shared/vertalTrade/liquidations'
import { lexScore, parseRedditListing, parseTelegramPreview, sentimentFor } from '../../supabase/functions/_shared/vertalTrade/sentiment'
import { parseTransferLogs, TRANSFER_TOPIC, walletDeltas } from '../../supabase/functions/_shared/vertalTrade/onchainFlows'
import { chatToIntent, parseIntentRules, validateIntent } from '../../supabase/functions/_shared/vertalTrade/tradeChat'
import { buildAppend, canonical, GENESIS, memoryPhase4Store, verifyChain } from '../../supabase/functions/_shared/vertalTrade/trackRecord'
import { PHASE4_OPS } from '../../supabase/functions/_shared/vertalTrade/phase4'
import type { PaperFill } from '../../supabase/functions/_shared/vertalTrade/paper'
import type { Candle } from '../../supabase/functions/_shared/vertalTrade/quant'

const UID = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
const OTHER = '11111111-2222-3333-4444-555555555555'
const T0 = 1_796_800_000_000
const j = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } })
const ALL4 = {
  VERTAL_TRADE_ENABLED: 'true', VERTAL_TRADE_USER_IDS: UID,
  VERTAL_TRADE_ROBUSTNESS_LAB: 'true', VERTAL_TRADE_LIQUIDATIONS: 'true', VERTAL_TRADE_SENTIMENT: 'true', VERTAL_TRADE_ONCHAIN_FLOWS: 'true',
  VERTAL_TRADE_CHAT: 'true', VERTAL_TRADE_TRACK_RECORD: 'true', VERTAL_TRADE_PRICE_FALLBACK: 'true', VERTAL_TRADE_PAPER: 'true',
}

/** Série sintética com tendência + ruído determinístico. */
function series(n: number, drift: number, seed = 7): Candle[] {
  const r = seeded(seed)
  let p = 100
  return Array.from({ length: n }, (_, i) => {
    p *= 1 + drift + (r() - 0.5) * 0.04
    return { t: T0 + i * 86_400_000, o: p, h: p, l: p, c: p, v: 1 }
  })
}

function deps(env: Record<string, string> = ALL4, f?: typeof fetch, over: Partial<TradeDeps> = {}) {
  const store = memoryTradeStore()
  const p3 = memoryPhase3Store()
  const p4 = memoryPhase4Store()
  const d: TradeDeps = {
    env, userId: UID, store, phase3Store: p3, phase4Store: p4,
    evmWallet: { get: async () => null }, fetch: (f ?? (async () => j({}, 404))) as never,
    hmac: async (s) => `h_${s.length}`, verifyEd25519: async () => false, origin: 'https://vertal.dev',
    now: () => T0, random: () => 'r'.repeat(32), ...over,
  }
  return { d, store, p3, p4 }
}

describe('Fase 4 · flags', () => {
  it('tudo desligado por padrão; cada op responde 404 feature_disabled', async () => {
    const f = phase4Flags({})
    expect(Object.values(f).every((v) => v === false)).toBe(true)
    const { d } = deps({ VERTAL_TRADE_ENABLED: 'true', VERTAL_TRADE_USER_IDS: UID })
    for (const op of PHASE4_OPS) {
      const r = await handleTradeAi({ op, asset: 'SOL', text: 'compra USDC com 0,1 SOL' }, d)
      expect(r.status).toBe(404)
      expect(r.body.error).toBe('feature_disabled')
    }
  })
  it('outra conta continua 404 (módulo inteiro)', async () => {
    const { d } = deps(ALL4, undefined, { userId: OTHER })
    expect((await handleTradeAi({ op: 'robustness_lab' }, d)).status).toBe(404)
    expect((await handleTradeAi({ op: 'chat_intent', text: 'compra USDC com 0,1 SOL' }, d)).status).toBe(404)
  })
  it('status expõe phase4', async () => {
    const { d } = deps()
    const r = await handleTradeAi({ op: 'status' }, d)
    expect((r.body.phase4 as Record<string, boolean>).trackRecord).toBe(true)
    expect(r.body.mainnet).toBe(false)
  })
})

describe('Fase 4 · robustez', () => {
  it('estatística: normal e inversa, Monte Carlo com semente reprodutível', () => {
    expect(normCdf(0)).toBeCloseTo(0.5, 6)
    expect(normCdf(1.96)).toBeCloseTo(0.975, 3)
    expect(normInv(0.975)).toBeCloseTo(1.96, 2)
    const a = monteCarloTrades([0.05, -0.03, 0.02, -0.01], 300, 1)
    const b = monteCarloTrades([0.05, -0.03, 0.02, -0.01], 300, 1)
    expect(a).toEqual(b)
    expect(a.returnP5).toBeLessThanOrEqual(a.returnP50)
    expect(a.returnP50).toBeLessThanOrEqual(a.returnP95)
    expect(monteCarloTrades([], 100).runs).toBe(0)
  })
  it('Sharpe deflacionado cai quando testamos mais variações', () => {
    const r = seeded(3)
    const rets = Array.from({ length: 300 }, () => 0.001 + (r() - 0.5) * 0.02)
    const few = deflatedSharpe(rets, [0.05, 0.06])
    const many = deflatedSharpe(rets, Array.from({ length: 40 }, (_, i) => (i % 7) * 0.02))
    expect(many.prob).toBeLessThan(few.prob)
    expect(many.trials).toBe(40)
  })
  it('janelas walk-forward ancoradas cobrem o fim sem olhar o futuro', () => {
    const b = wfBounds(700, 5)
    expect(b).toHaveLength(5)
    expect(b[0].trainEnd).toBe(280)
    expect(b[4].testEnd).toBe(700)
    for (let i = 1; i < b.length; i++) expect(b[i].trainEnd).toBe(b[i - 1].testEnd)
    expect(wfBounds(60, 5)).toEqual([])
  })
  it('custo por operação: entrada + saída', () => {
    const tr = tradeReturns([100, 100, 100, 100], [1, 1, 0, 0], DEFAULT_COSTS)
    const cps = (DEFAULT_COSTS.vertalFeeBps + DEFAULT_COSTS.venueFeeBps + DEFAULT_COSTS.slippageBps) / 10_000
    expect(tr[0]).toBeCloseTo((1 - cps) ** 2 - 1, 10)
  })
  it('mercado em alta forte: nada passa (não bate o buy-and-hold); porta nunca afrouxa', () => {
    const run = runRobustness(series(720, 0.004), { gate: { minWindowWinShare: 0.1, minDeflatedSharpeProb: 0.1, maxMcDrawdownP95: 0.99, minTotalTrades: 1 } })
    expect(run.windows).toBe(5)
    expect(run.gate.minWindowWinShare).toBe(0.6)
    expect(run.gate.minDeflatedSharpeProb).toBe(0.9)
    expect(run.gate.maxMcDrawdownP95).toBe(0.45)
    for (const r of run.reports) {
      expect(r.windows).toHaveLength(5)
      if (!(r.compounded > r.buyHoldCompounded)) expect(r.passed).toBe(false)
    }
    expect(run.trials).toBe(12)
  })
  it('resumo entre séries: robusta só com ≥ 2/3', () => {
    const m = summarizeMatrix([
      { asset: 'SOL', interval: 1440, source: 'k', bars: 700, passed: ['breakout'] },
      { asset: 'ETH', interval: 1440, source: 'k', bars: 700, passed: ['breakout', 'sma_cross'] },
      { asset: 'BTC', interval: 1440, source: 'k', bars: 700, passed: [] },
    ])
    expect(m.find((x) => x.strategy === 'breakout')).toMatchObject({ passedIn: 2, tested: 3, robust: true })
    expect(m.find((x) => x.strategy === 'sma_cross')?.robust).toBe(false)
  })
  it('op robustness_lab: limites e velas reais da Kraken (falsas no teste)', async () => {
    const cs = series(720, 0.0005, 11)
    const f = (async (url: string) => {
      if (url.includes('kraken.com') && url.includes('OHLC')) return j({ error: [], result: { X: cs.map((c) => [c.t / 1000, String(c.o), String(c.h), String(c.l), String(c.c), String(c.c), '1', 1]), last: 0 } })
      return j({}, 404)
    }) as unknown as typeof fetch
    const { d, store } = deps(ALL4, f)
    expect((await handleTradeAi({ op: 'robustness_lab', assets: ['SOL', 'ETH', 'BTC', 'JUP'], intervals: [1440, 240] }, d)).status).toBe(400)
    expect((await handleTradeAi({ op: 'robustness_lab', assets: ['XRP'] }, d)).status).toBe(400)
    const r = await handleTradeAi({ op: 'robustness_lab', assets: ['SOL'], intervals: [1440] }, d)
    expect(r.status).toBe(200)
    expect(r.body.executesRealFunds).toBe(false)
    const cells = r.body.cells as Array<{ bars: number; report: { reports: unknown[] } }>
    expect(cells[0].bars).toBe(720)
    expect(cells[0].report.reports).toHaveLength(4)
    const ev = await store.listEvents(UID, 10)
    expect(Array.isArray(ev) && ev.some((e) => e.step === 'robustness_lab_run')).toBe(true)
  })
})

describe('Fase 4 · liquidações', () => {
  const okx = { code: '0', data: [{ details: [
    { bkPx: '60', sz: '100', posSide: 'long', side: 'sell', ts: String(T0 - 1000) },
    { bkPx: '62', sz: '50', posSide: 'short', side: 'buy', ts: String(T0 - 500) },
    { bkPx: '61', sz: '10', posSide: '', side: 'sell', ts: String(T0 - 200) },
    { bkPx: 'x', sz: '1', posSide: 'long', ts: '1' },
  ] }] }
  it('converte contratos em USD (ctVal) e separa longs/shorts; modo net pelo side', () => {
    const ev = parseOkxLiquidations(okx, 1)
    expect(ev).toHaveLength(3)
    expect(ev[0]).toMatchObject({ side: 'long', usd: 6000 })
    expect(ev[2].side).toBe('long')
    const b = bucketize(ev, 4)
    expect(b).toHaveLength(4)
    expect(b.reduce((a, x) => a + x.longUsd + x.shortUsd, 0)).toBeCloseTo(6000 + 3100 + 610, 6)
  })
  it('Hyperliquid: OI em USD = OI × marcação', () => {
    const c = parseHyperliquidCtx([{ universe: [{ name: 'BTC' }, { name: 'SOL' }] }, [{}, { markPx: '60', openInterest: '1000', funding: '0.00001', dayNtlVlm: '5' }]], 'SOL', T0)
    expect(c).toMatchObject({ openInterestUsd: 60_000, fundingRate: 0.00001 })
    expect(parseHyperliquidCtx(null, 'SOL', T0)).toBeNull()
  })
  it('OKX fora do ar → indisponível (nunca inventa)', async () => {
    const m = await liquidationMap('SOL', (async () => j({}, 451)) as never, T0)
    expect(m.available).toBe(false)
    expect(m.reason).toBe('okx_unreachable')
    expect(m.buckets).toEqual([])
  })
  it('mapa completo com fetch falso', async () => {
    const f = (async (url: string) => {
      if (url.includes('instruments')) return j({ code: '0', data: [{ ctVal: '1' }] })
      if (url.includes('liquidation-orders')) return j(okx)
      return j({}, 500)
    }) as never
    const m = await liquidationMap('SOL', f, T0)
    expect(m.available).toBe(true)
    expect(m.kind).toBe('executed_liquidations')
    expect(m.totals.longUsd).toBeCloseTo(6610, 6)
    expect(m.perp).toBeNull()
  })
})

describe('Fase 4 · sentimento', () => {
  it('léxico pt/en/es', () => {
    expect(lexScore('Bitcoin surges to record as ETF inflows rally')).toBe(1)
    expect(lexScore('Solana despenca após hack')).toBe(-1)
    expect(lexScore('nada a ver')).toBeNull()
  })
  it('Reddit e Telegram: só mensagens que citam o ativo, com link e horário', () => {
    const red = parseRedditListing({ data: { children: [{ data: { title: 'SOL rally continues', permalink: '/r/solana/1', created_utc: T0 / 1000 } }, { data: { title: 'dog pics', permalink: '/r/x/2', created_utc: 1 } }] } }, /\bsol\b/i)
    expect(red).toEqual([{ text: 'SOL rally continues', url: 'https://www.reddit.com/r/solana/1', ts: T0, score: 1 }])
    const html = '<div class="tgme_widget_message_wrap"><div data-post="cointelegraph/1"><div class="tgme_widget_message_text js-message_text">Bitcoin &amp; ETH drop after hack</div><time datetime="2026-12-09T10:00:00+00:00"></time></div></div>'
    const tg = parseTelegramPreview(html, /\b(btc|bitcoin)\b/i)
    expect(tg[0]).toMatchObject({ url: 'https://t.me/cointelegraph/1', text: 'Bitcoin & ETH drop after hack', score: -1 })
  })
  it('Reddit 403 → indisponível; X e CryptoPanic sempre indisponíveis', async () => {
    const f = (async (url: string) => (url.includes('reddit') ? j({}, 403) : new Response('<div class="tgme_widget_message_wrap"><div data-post="c/9"><div class="tgme_widget_message_text">BTC gains</div><time datetime="2026-12-09T10:00:00Z"></time></div></div>', { status: 200 }))) as never
    const s = await sentimentFor('BTC', f, T0)
    const by = Object.fromEntries(s.sources.map((x) => [x.source, x]))
    expect(by.reddit).toMatchObject({ status: 'unavailable', reason: 'http_403' })
    expect(by.telegram.status).toBe('ok')
    expect(by.x.reason).toBe('requires_paid_api')
    expect(by.cryptopanic.reason).toBe('requires_api_key')
    expect(s.overall).toBe(1)
  })
})

describe('Fase 4 · fluxos on-chain', () => {
  it('Transfer ERC-20 na Base acima do limite, em USD', () => {
    const pad = (a: string) => `0x${'0'.repeat(24)}${a}`
    const logs = [
      { address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', topics: [TRANSFER_TOPIC, pad('a'.repeat(40)), pad('b'.repeat(40))], data: `0x${(250_000n * 10n ** 6n).toString(16)}`, transactionHash: '0x1', blockNumber: '0x10' },
      { address: '0x4200000000000000000000000000000000000006', topics: [TRANSFER_TOPIC, pad('c'.repeat(40)), pad('d'.repeat(40))], data: `0x${(10n ** 18n).toString(16)}`, transactionHash: '0x2', blockNumber: '0x11' },
    ]
    const out = parseTransferLogs(logs, { ETH: 2000, USDC: 1 }, 100_000)
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ token: 'USDC', usd: 250_000, from: `0x${'a'.repeat(40)}` })
  })
  it('variação de SOL e USDC de uma carteira numa transação', () => {
    const w = 'W1'
    const d = walletDeltas({
      meta: { preBalances: [5e12, 0], postBalances: [3e12, 0], preTokenBalances: [{ owner: w, mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', uiTokenAmount: { uiAmount: 10 } }], postTokenBalances: [{ owner: w, mint: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', uiTokenAmount: { uiAmount: 500_010 } }] },
      transaction: { message: { accountKeys: [w, 'X'] } },
    }, w)
    expect(d.sol).toBe(-2000)
    expect(d.usdc).toBe(500_000)
  })
  it('op onchain_flows: fontes fora do ar → indisponível, sem inventar', async () => {
    const { d } = deps(ALL4, (async () => j({}, 500)) as never)
    const r = await handleTradeAi({ op: 'onchain_flows', asset: 'SOL' }, d)
    expect(r.status).toBe(200)
    const fl = r.body.flows as Record<string, Record<string, unknown>>
    expect(fl.base.status).toBe('unavailable')
    expect(fl.solana.status).toBe('unavailable')
    expect(fl.depth).toBeNull()
  })
})

describe('Fase 4 · Trade Chat', () => {
  it('regras pt/en/es cobrem as 6 testnets e validam ativo/lado', () => {
    expect(parseIntentRules('compra USDC com 0,1 SOL na devnet')).toMatchObject({ chain: 'solana-devnet', side: 'buy', asset: 'USDC', amount: '0.1' })
    expect(parseIntentRules('buy BOBA with 0.01 ETH on boba')).toMatchObject({ chain: 'boba-sepolia', asset: 'BOBA' })
    expect(parseIntentRules('vende 5 USDC en stellar')).toMatchObject({ chain: 'stellar-testnet', side: 'sell' })
    expect(parseIntentRules('sell 1 CKB on nervos')).toBeNull() // Nervos só aceita "buy" (transferência de teste)
    expect(parseIntentRules('compra DOGE com 1 SOL')).toBeNull()
    expect(validateIntent({ chain: 'solana-mainnet', side: 'buy', asset: 'USDC', amount: '1' })).toBeNull()
    expect(validateIntent({ chain: 'solana-devnet', side: 'buy', asset: 'USDC', amount: '1', slippageBps: 9999 })?.slippageBps).toBe(100)
  })
  it('mainnet / dinheiro real → 403; alavancagem e automático → recusados, mesmo se a IA disser outra coisa', async () => {
    const model = async () => ({ content: '{"intent":"trade","chain":"solana-devnet","side":"buy","asset":"USDC","amount":"1"}', label: 'm' })
    expect(await chatToIntent('compra BTC na mainnet', model)).toMatchObject({ ok: false, error: 'mainnet_blocked' })
    expect(await chatToIntent('abre short alavancado de 10x', model)).toMatchObject({ ok: false, error: 'forbidden_request' })
    expect(await chatToIntent('compra USDC automaticamente toda hora', model)).toMatchObject({ ok: false, error: 'forbidden_request' })
    const { d } = deps(ALL4, undefined, { callModel: model })
    const r = await handleTradeAi({ op: 'chat_intent', text: 'buy BTC with real money on mainnet' }, d)
    expect(r.status).toBe(403)
  })
  it('IA → rascunho validado; NÃO cria proposta (o usuário confirma depois)', async () => {
    const model = async () => ({ content: '<think>x</think>{"intent":"trade","chain":"base-sepolia","side":"buy","asset":"USDC","amount":"0.001","slippageBps":50}', label: 'Vertal Livre' })
    const { d, store } = deps(ALL4, undefined, { callModel: model })
    const r = await handleTradeAi({ op: 'chat_intent', text: 'quero comprar um pouco de USDC na base pagando 0.001 ETH', lang: 'pt' }, d)
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ source: 'ai', model: 'Vertal Livre', proposalCreated: false, next: 'confirm_then_propose' })
    expect(r.body.intent).toMatchObject({ chain: 'base-sepolia', asset: 'USDC', amount: '0.001' })
    const props = await store.listProposals(UID, 10)
    expect(Array.isArray(props) && props.length).toBe(0)
  })
  it('IA devolve lixo ou ativo fora da lista → regras ou recusa', async () => {
    const bad = async () => ({ content: '{"intent":"trade","chain":"solana-devnet","side":"buy","asset":"PEPE","amount":"1"}' })
    expect(await chatToIntent('compra USDC com 0.2 SOL', bad)).toMatchObject({ ok: true, source: 'rules' })
    expect(await chatToIntent('qual o clima hoje?', bad)).toMatchObject({ ok: false, error: 'not_a_trade' })
    const boom = async () => { throw new Error('down') }
    expect(await chatToIntent('buy USDC with 0.1 SOL', boom)).toMatchObject({ ok: true, source: 'rules' })
  })
})

describe('Fase 4 · histórico verificável', () => {
  const fill = (id: string, at: string, pnl: number | null = null): PaperFill => ({
    id, user_id: UID, epoch: 1, asset: 'SOL', side: pnl === null ? 'buy' : 'sell', qty: 1, mid_price_usd: 60, fill_price_usd: 60.1, notional_usd: 60.1, fee_usd: 0.06, gas_usd: 0.001,
    slippage_bps: 2, slippage_model: 'jupiter', price_sources: ['defillama'], realized_pnl_usd: pnl, source: 'manual', strategy: null, signal_id: null, reason: null, label: 'simulado', created_at: at,
  })
  it('JSON canônico ignora a ordem das chaves', () => {
    expect(canonical({ b: 1, a: [1, { d: 2, c: 'x' }] })).toBe(canonical({ a: [1, { c: 'x', d: 2 }], b: 1 }))
  })
  it('cadeia: gênese, ordem no tempo, verificação e detecção de adulteração', async () => {
    const rows = await buildAppend(UID, [], [fill('pf_2', '2026-12-09T12:00:01Z', 1.5), fill('pf_1', '2026-12-09T12:00:00Z')], [], '2026-12-09T13:00:00Z')
    expect(rows.map((r) => r.ref_id)).toEqual(['pf_1', 'pf_2'])
    expect(rows[0].prev_hash).toBe(GENESIS)
    expect(rows[1].prev_hash).toBe(rows[0].hash)
    expect((await verifyChain(rows)).ok).toBe(true)
    const tampered = rows.map((r) => ({ ...r, payload: { ...r.payload } }))
    tampered[0].payload.realizedPnlUsd = 999
    expect(await verifyChain(tampered)).toMatchObject({ ok: false, brokenAt: 1 })
    expect((await verifyChain([rows[1]])).ok).toBe(false) // apagar a primeira quebra a cadeia
    const more = await buildAppend(UID, rows, [fill('pf_1', '2026-12-09T12:00:00Z'), fill('pf_3', '2026-12-09T12:05:00Z')], [], '2026-12-09T13:01:00Z')
    expect(more.map((r) => [r.seq, r.ref_id])).toEqual([[3, 'pf_3']]) // não duplica
  })
  it('op track_record_sync: paper + testnet (só confirmada/falha), audita a ponta; outra conta 404', async () => {
    const { d, p3, store, p4 } = deps()
    await p3.addPaperFill(fill('pf_a', '2026-12-09T12:00:00Z'))
    const prop = { id: 'tp_1', user_id: UID, chain: 'stellar-testnet', venue: 'sdex', side: 'buy', asset: 'USDC', amount_in: '10', state: 'confirmed', trade_value_usd: 1.2, costs: { vertalFeeUsd: 0.0012 }, tx_hash: 'abc', source: 'manual', created_at: '2026-12-09T12:01:00Z', updated_at: '2026-12-09T12:02:00Z' } as unknown as ProposalRow
    const rej = { ...prop, id: 'tp_2', state: 'rejected' } as unknown as ProposalRow
    await store.insertProposal(prop)
    await store.insertProposal(rej)
    const r = await handleTradeAi({ op: 'track_record_sync' }, d)
    expect(r.status).toBe(200)
    expect(r.body.appended).toBe(2)
    expect((r.body.verify as { ok: boolean }).ok).toBe(true)
    expect(p4._.rows.map((x) => x.kind)).toEqual(['paper_fill', 'testnet_trade'])
    expect(p4._.rows[1].payload).toMatchObject({ label: 'testnet', feeCollected: false, txHash: 'abc' })
    const ev = await store.listEvents(UID, 20)
    expect(Array.isArray(ev) && ev.find((e) => e.step === 'track_record_append')?.data.head).toBe(p4._.rows[1].hash)
    const again = await handleTradeAi({ op: 'track_record_sync' }, d)
    expect(again.body.appended).toBe(0)
    const list = await handleTradeAi({ op: 'track_record' }, d)
    expect((list.body.stats as Record<string, Record<string, number>>).testnet.confirmed).toBe(1)
    expect((list.body.stats as Record<string, string>).disclaimer).toBe('past_records_not_a_promise')
    const other = deps(ALL4, undefined, { userId: OTHER })
    expect((await handleTradeAi({ op: 'track_record' }, other.d)).status).toBe(404)
  })
  it('sem tabela → migration_pending', async () => {
    const { d } = deps(ALL4, undefined, { phase4Store: undefined })
    expect((await handleTradeAi({ op: 'track_record' }, d)).status).toBe(503)
  })
})

describe('Fase 4 · preço de reserva (Base sem chave da CoinGecko)', () => {
  const f = (async (url: string) => {
    if (url.includes('api.coingecko.com')) return j({ status: { error_code: 429 } }, 429)
    if (url.includes('coins.llama.fi')) return j({ coins: { 'coingecko:ethereum': { price: 2000 }, 'coingecko:usd-coin': { price: 1 } } })
    if (url.includes('kraken.com') && url.includes('Ticker')) return j({ error: [], result: { X: { c: [url.includes('ETH') ? '2010' : '1.0001', '1'], v: ['1', '100'] } } })
    return j({}, 404)
  }) as never
  it('desligado: CoinGecko em 429 = sem preço (comportamento antigo)', async () => {
    const q = await marketSnapshot(['ETH'], { coingecko: null, cmc: null }, f, 150)
    expect(q[0].priceUsd).toBeNull()
  })
  it('ligado: DefiLlama + Kraken rotuladas, divergência medida', async () => {
    const q = await marketSnapshot(['ETH', 'USDC'], { coingecko: null, cmc: null }, f, 150, { fallback: true })
    expect(q[0].sources.map((s) => s.source).sort()).toEqual(['defillama', 'kraken'])
    expect(q[0].priceUsd).toBeCloseTo(2005, 6)
    expect(q[0].divergenceBps).toBeCloseTo((10 / 2005) * 10_000, 4)
    expect(q[1].priceUsd).toBeCloseTo(1.00005, 6)
  })
  it('ligado mas CoinGecko respondeu: não chama a reserva', async () => {
    const calls: string[] = []
    const ok = (async (url: string) => { calls.push(url); return j({ ethereum: { usd: 2000 } }) }) as never
    await marketSnapshot(['ETH'], { coingecko: null, cmc: null }, ok, 150, { fallback: true })
    expect(calls.some((u) => u.includes('llama') || u.includes('Ticker'))).toBe(false)
  })
})
