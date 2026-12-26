// @vitest-environment node
// Vertal Trade AI · Fase 6 (tudo desligado por padrão; só testnet/paper): analista com fontes citadas, laboratório v2
// (walk-forward + trecho final, porta honesta), risco do portfólio, ranking dos agentes pela cadeia de hashes, troca real
// na devnet (transação sem assinatura) e mais fontes de velas. Fetch falso — nenhuma rede real nos testes.
import { describe, expect, it } from 'vitest'
import { handleTradeAi, type TradeDeps } from '../../supabase/functions/_shared/vertalTrade/handler'
import { memoryTradeStore } from '../../supabase/functions/_shared/vertalTrade/store'
import { memoryPhase3Store } from '../../supabase/functions/_shared/vertalTrade/phase3Store'
import { phase6Flags } from '../../supabase/functions/_shared/vertalTrade/config'
import { PHASE6_OPS } from '../../supabase/functions/_shared/vertalTrade/phase6'
import { candlesWithFallback, fallbackOrder, parseBinance, parseCoinbase, supports } from '../../supabase/functions/_shared/vertalTrade/dataSources'
import { higherTfSma, runV2Strategy, simulateDca, v2Cell } from '../../supabase/functions/_shared/vertalTrade/labV2'
import { historicalVar, pearson, portfolioRisk } from '../../supabase/functions/_shared/vertalTrade/riskAnalytics'
import { buildLeaderboard, MIN_CLOSED_FOR_RANK } from '../../supabase/functions/_shared/vertalTrade/leaderboard'
import { analystV2, checkCitations, collectSources, FALLBACK_LABEL } from '../../supabase/functions/_shared/vertalTrade/analystV2'
import { buildAppend, memoryPhase4Store } from '../../supabase/functions/_shared/vertalTrade/trackRecord'
import {
  ata, buildSwapTx, compileLegacyMessage, decodeWhirlpool, findProgramAddress, isOnCurve, quoteAtoB, SWAP_DISCRIMINATOR, tickArrayStarts, WSOL_MINT,
} from '../../supabase/functions/_shared/vertalTrade/adapters/solanaDevnetSwap'
import { b58decode, b58encode, fromBase64 } from '../../supabase/functions/_shared/vertalTrade/b58'
import { DEFAULT_COSTS } from '../../supabase/functions/_shared/vertalTrade/backtest'
import { seeded } from '../../supabase/functions/_shared/vertalTrade/robustness'
import type { PaperFill } from '../../supabase/functions/_shared/vertalTrade/paper'
import type { OrchestratorResult } from '../../supabase/functions/_shared/vertalTrade/agents'
import type { Candle } from '../../supabase/functions/_shared/vertalTrade/quant'

const UID = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
const T0 = 1_796_800_000_000
const j = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } })
const BASE = { VERTAL_TRADE_ENABLED: 'true', VERTAL_TRADE_USER_IDS: UID }
const ALL6 = {
  ...BASE, VERTAL_TRADE_AI_ANALYST_V2: 'true', VERTAL_TRADE_LAB_V2: 'true', VERTAL_TRADE_RISK_ANALYTICS: 'true', VERTAL_TRADE_LEADERBOARD: 'true',
  VERTAL_TRADE_SOLANA_DEVNET_SWAP: 'true', VERTAL_TRADE_DATA_SOURCES_V2: 'true', VERTAL_TRADE_PAPER: 'true', VERTAL_TRADE_TRACK_RECORD: 'true',
}

function deps(env: Record<string, string> = ALL6, f?: (u: string, i?: RequestInit) => Promise<Response>, over: Partial<TradeDeps> = {}) {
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

function series(n: number, drift: number, seed = 7, vol = 0.04): Candle[] {
  const r = seeded(seed)
  let p = 100
  return Array.from({ length: n }, (_, i) => {
    p *= 1 + drift + (r() - 0.5) * vol
    return { t: T0 - (n - i) * 86_400_000, o: p, h: p * 1.01, l: p * 0.99, c: p, v: 1000 }
  })
}

describe('Fase 6 · flags', () => {
  it('tudo desligado por padrão; cada op responde 404 feature_disabled', async () => {
    expect(Object.values(phase6Flags({})).every((v) => v === false)).toBe(true)
    const { d } = deps(BASE)
    for (const op of PHASE6_OPS) {
      const r = await handleTradeAi({ op, asset: 'SOL' }, d)
      expect(r.status).toBe(404)
      expect(r.body.error).toBe('feature_disabled')
    }
  })
  it('status mostra os flags da Fase 6; outro usuário continua 404; mainnet continua 403', async () => {
    const { d } = deps()
    const s = await handleTradeAi({ op: 'status' }, d)
    expect((s.body.phase6 as Record<string, boolean>).labV2).toBe(true)
    const other = await handleTradeAi({ op: 'lab_v2' }, { ...d, userId: '11111111-2222-3333-4444-555555555555' })
    expect(other.status).toBe(404)
    const m = await handleTradeAi({ op: 'propose', chain: 'solana-mainnet', side: 'buy', asset: 'USDC', amount: '1', idempotencyKey: 'k'.repeat(20) }, d)
    expect(m.status).toBe(403)
  })
  it('semente/chave no corpo é recusada também nas ops novas', async () => {
    const { d } = deps()
    const r = await handleTradeAi({ op: 'devnet_swap_build', lamports: '1000', note: 'abandon ability able about above absent absorb abstract absurd abuse access accident' }, d)
    expect(r.status).toBe(400)
    expect(r.body.error).toBe('secret_material_refused')
  })
})

describe('Fase 6 · fontes de velas', () => {
  it('lê Coinbase (mais novo primeiro) e Binance (tira a vela ainda aberta)', () => {
    const cb = parseCoinbase([[2000, 9, 11, 10, 10.5, 5], [1000, 8, 10, 9, 9.5, 4]])
    expect(cb.map((c) => c.t)).toEqual([1_000_000, 2_000_000])
    expect(cb[1].c).toBe(10.5)
    const bn = parseBinance([[1000, '1', '2', '0.5', '1.5', '10'], [2000, '1.5', '2', '1', '1.8', '12']])
    expect(bn[1].c).toBe(1.8)
  })
  it('ordem de reserva respeita o que cada fonte lista (CKB só Binance; Coinbase sem 4 h)', () => {
    expect(fallbackOrder('CKB', 1440)).toEqual(['binance'])
    expect(supports('BTC', 240, 'coinbase')).toBe(false)
    expect(fallbackOrder('BTC', 240)).toEqual(['binance', 'kraken'])
  })
  it('Binance fora (451) → cai para a Kraken e registra a saúde das duas', async () => {
    const kr = Array.from({ length: 300 }, (_, i) => [1_700_000_000 + i * 86400, '1', '1', '1', String(100 + i), '0', '10', 1])
    const f = async (u: string) => (u.includes('binance') ? j({ msg: 'restricted' }, 451) : u.includes('kraken') ? j({ error: [], result: { XXBTZUSD: kr, last: 0 } }) : j([], 404))
    const r = await candlesWithFallback('BTC', 1440, f as never, { minBars: 200 })
    expect(r.source).toBe('kraken')
    expect(r.candles.length).toBe(300)
    expect(r.health.map((h) => [h.source, h.ok])).toEqual([['binance', false], ['kraken', true]])
    expect(r.health[0].error).toBe('http_451')
  })
})

describe('Fase 6 · vela aberta e conferência entre fontes', () => {
  it('descarta a vela ainda aberta e compara fontes na mesma vela', async () => {
    const day = 86_400_000
    const mk = (n: number, bump = 0) => Array.from({ length: n }, (_, i) => [Math.floor((T0 - (n - 1 - i) * day) / 1000), '1', '1', '1', String(100 + i + bump), '0', '10', 1])
    const f = async (u: string) => (u.includes('kraken') ? j({ error: [], result: { XXBTZUSD: mk(250), last: 0 } }) : u.includes('coinbase') ? j(mk(250, 0.1).map((r) => [r[0], 1, 1, 1, Number(r[4]), 1])) : j({}, 451))
    const r = await candlesWithFallback('BTC', 1440, f as never, { minBars: 200, now: () => T0 + 1000, crossCheck: true })
    expect(r.source).toBe('kraken')
    expect(r.candles.length).toBe(249) // a última (aberta em T0) ficou de fora
    expect(r.crossCheck[0]).toMatchObject({ source: 'coinbase', at: r.candles[r.candles.length - 1].t })
    expect(r.crossCheck[0].diffBps).toBeLessThan(5)
  })
})

describe('Fase 6 · laboratório v2', () => {
  it('filtro de período maior não olha o futuro', () => {
    const c = series(300, 0.001).map((x) => x.c)
    const a = higherTfSma(c, 6, 10)
    const b = higherTfSma([...c.slice(0, 200), ...c.slice(200).map((x) => x * 3)], 6, 10)
    expect(a.slice(0, 200)).toEqual(b.slice(0, 200))
  })
  it('DCA paga custo em cada compra e na saída', () => {
    const flat = new Array(53).fill(100)
    const d = simulateDca(flat, 1, DEFAULT_COSTS)
    expect(d.totalReturn).toBeLessThan(0)
    expect(d.buys).toBe(52)
  })
  it('passeio aleatório sem tendência → "sem sinal" (porta honesta)', () => {
    for (const seed of [11, 12, 13]) {
      const cell = v2Cell('BTC', 1440, 'binance', series(700, 0, seed))
      expect(cell.verdict).toBe('no_signal')
      for (const r of cell.reports) expect(r.rejectReasons.length).toBeGreaterThan(0)
    }
    const cell = v2Cell('BTC', 1440, 'binance', series(700, 0, 11))
    for (const r of cell.reports) expect(r.rejectReasons.length).toBeGreaterThan(0)
  })
  it('série que realmente reverte à média → a porta deixa passar (não é impossível)', () => {
    const r = seeded(21)
    const c: Candle[] = Array.from({ length: 2000 }, (_, i) => { const p = 100 + 15 * Math.sin((2 * Math.PI * i) / 60) + (r() - 0.5) * 2; return { t: i, o: p, h: p, l: p, c: p, v: 1 } })
    const rep = runV2Strategy(c, 'bollinger_revert')
    expect(rep.excess.tStat).toBeGreaterThan(2)
    expect(rep.passed).toBe(true)
  })
  it('DCA é só comparação: nunca vira sinal', () => {
    const d = runV2Strategy(series(900, -0.002, 4), 'dca')
    expect(d.passed).toBe(false)
    expect(d.rejectReasons).toContain('comparison_only_not_a_signal')
  })
  it('pouco histórico → sem dado, sem backtest', () => {
    expect(v2Cell('CKB', 1440, null, series(50, 0)).verdict).toBe('no_data')
  })
  it('relatório traz walk-forward e trecho final separados', () => {
    const r = runV2Strategy(series(800, 0.002, 3), 'trend_vol')
    expect(r.windows.length).toBe(4)
    expect(r.holdout.bars).toBeGreaterThan(100)
    expect(typeof r.walkForward.buyHoldCompounded).toBe('number')
  })
  it('op lab_v2 com Binance falsa: limite de séries e veredito', async () => {
    const rows = series(900, 0, 5).map((c) => [c.t, c.o, c.h, c.l, c.c, c.v])
    const { d } = deps(ALL6, async (u) => (u.includes('binance') ? j(rows) : j({}, 404)))
    const big = await handleTradeAi({ op: 'lab_v2', assets: ['BTC', 'ETH', 'SOL'], intervals: [60, 1440] }, d)
    expect(big.status).toBe(400)
    const r = await handleTradeAi({ op: 'lab_v2', assets: ['BTC'], intervals: [1440] }, d)
    expect(r.status).toBe(200)
    expect(['no_signal', 'signal']).toContain(r.body.verdict)
    expect((r.body.cells as Array<{ source: string }>)[0].source).toBe('binance')
  })
})

describe('Fase 6 · risco do portfólio', () => {
  it('VaR histórico e correlação', () => {
    const rets = Array.from({ length: 100 }, (_, i) => (i % 10 === 0 ? -0.05 : 0.001))
    const v = historicalVar(rets, 0.95)!
    expect(v.var).toBeCloseTo(0.05, 5)
    expect(pearson([1, 2, 3, 4], [2, 4, 6, 8])).toBeCloseTo(1, 6)
  })
  it('avisa concentração e par muito correlacionado; testnet rotulado', () => {
    const a = series(200, 0.001, 1).map((c) => c.c)
    const r = portfolioRisk({ holdings: [{ asset: 'SOL', usd: 600, origin: 'paper' }, { asset: 'ETH', usd: 300, origin: 'testnet' }], cashUsd: 100, dailyCloses: { SOL: a, ETH: a.map((x) => x * 2) } })
    expect(r.weights[0]).toMatchObject({ asset: 'SOL', weight: 0.6 })
    expect(r.warnings.map((w) => w.kind)).toEqual(expect.arrayContaining(['single_asset', 'correlated_pair']))
    expect(r.var95).not.toBeNull()
    expect(r.disclaimer).toBe('past_data_not_a_forecast')
  })
  it('sem histórico → aviso, sem número inventado', () => {
    const r = portfolioRisk({ holdings: [{ asset: 'CKB', usd: 10, origin: 'testnet' }], cashUsd: 0, dailyCloses: {} })
    expect(r.var95).toBeNull()
    expect(r.warnings[0].kind).toBe('no_history')
  })
})

describe('Fase 6 · ranking dos agentes', () => {
  const fill = (i: number, strategy: string | null, pnl: number | null): PaperFill => ({
    id: `pf_${i}`, user_id: UID, epoch: 1, asset: 'SOL', side: pnl === null ? 'buy' : 'sell', qty: 1, mid_price_usd: 100, fill_price_usd: 100, notional_usd: 100,
    fee_usd: 0.1, gas_usd: 0.001, slippage_bps: 2, slippage_model: 'jupiter', price_sources: ['kraken'], realized_pnl_usd: pnl,
    source: strategy ? 'agent' : 'manual', strategy, signal_id: null, reason: null, label: 'simulado', created_at: new Date(T0 + i * 1000).toISOString(),
  })
  it('só ranqueia com cadeia válida e amostra mínima; manual fica separado', async () => {
    const fills = [
      ...Array.from({ length: MIN_CLOSED_FOR_RANK }, (_, i) => fill(i, 'sma_cross', 1)),
      ...Array.from({ length: 3 }, (_, i) => fill(100 + i, 'breakout', 5)),
      fill(200, null, 2),
    ]
    const rows = await buildAppend(UID, [], fills, [], new Date(T0).toISOString())
    const lb = await buildLeaderboard(rows)
    expect(lb.verified).toBe(true)
    expect(lb.agents.find((a) => a.agent === 'sma_cross')!.rank).toBe(1)
    expect(lb.agents.find((a) => a.agent === 'breakout')!).toMatchObject({ rank: null, smallSample: true })
    expect(lb.manual?.fills).toBe(1)
    const tampered = rows.map((r, i) => (i === 2 ? { ...r, payload: { ...r.payload, realizedPnlUsd: 999 } } : r))
    const lb2 = await buildLeaderboard(tampered)
    expect(lb2.verified).toBe(false)
    expect(lb2.agents.every((a) => a.rank === null)).toBe(true)
  })
})

describe('Fase 6 · analista com fontes citadas', () => {
  const r = {
    asset: 'SOL', market: { quote: { priceUsd: 100, sources: [{ source: 'kraken' }, { source: 'coingecko' }], divergenceBps: 3 }, book: null, status: 'partial' },
    sentiment: { status: 'ok', sources: ['reddit'], polymarket: null }, onchain: { status: 'unavailable', dexPools: [] },
    regime: { regime: 'random', hurst: 0.5, pTrend: 0.4 }, backtests: [], ladder: [], signals: [], estimate: { label: 'estimate', direction: 'flat', backtestedHitRate: null, samples: 0 },
    exitSimulation: null, log: [], disclaimer: 'not_investment_advice',
  } as unknown as OrchestratorResult
  it('IA cita fontes válidas → texto da IA', async () => {
    const a = await analystV2(r, 'pt', async () => ({ content: 'O preço está em US$ 100 [1], com diferença pequena entre fontes [2]. O regime parece aleatório. Não é recomendação de investimento.', label: 'm' }))
    expect(a.source).toBe('ai')
    expect(a.cited).toEqual([1, 2])
    expect(a.sources[0]).toMatchObject({ id: 1, name: 'kraken', url: 'https://www.kraken.com' })
  })
  it('sem citação, citação inexistente ou promessa → tenta 2× e cai no texto automático ROTULADO', async () => {
    for (const content of ['O preço está em US$ 100 e o regime é aleatório, sem fonte nenhuma citada aqui no texto.', 'O preço está em US$ 100 [9] e o regime é aleatório no momento atual.', 'Retorno garantido de 10% [1], pode comprar sem risco nenhum agora mesmo.']) {
      let calls = 0
      const a = await analystV2(r, 'en', async () => { calls++; return { content } })
      expect(calls).toBe(2)
      expect(a).toMatchObject({ source: 'fallback', fallback: true, fallbackLabel: FALLBACK_LABEL.en })
    }
    const down = await analystV2(r, 'es', async () => { throw new Error('gateway_down') })
    expect(down.fallbackLabel).toBe(FALLBACK_LABEL.es)
  })
  it('checkCitations e lista de fontes', () => {
    const s = collectSources(r)
    expect(checkCitations('a [1] b [3]', s)).toMatchObject({ ok: true })
    expect(checkCitations('a [7]', s).ok).toBe(false)
  })
})

describe('Fase 6 · troca real na devnet (transação sem assinatura)', () => {
  const owner = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM'
  it('curva ed25519 e PDA (endereço de token associado conhecido)', async () => {
    expect(isOnCurve(b58decode(owner)!)).toBe(true)
    const pda = await findProgramAddress([new TextEncoder().encode('x')], 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc')
    expect(isOnCurve(b58decode(pda.address)!)).toBe(false)
    // ATA conhecido: carteira 9WzD… + USDC (mainnet) — derivação padrão do SPL
    expect(await ata(owner, 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v')).toMatch(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/)
  })
  it('tick arrays A→B descem a partir do array do tick atual', () => {
    expect(tickArrayStarts(-37966, 64)).toEqual([-39424, -45056, -50688])
    expect(tickArrayStarts(100, 64)).toEqual([0, -5632, -11264])
  })
  const poolBytes = () => {
    const b = new Uint8Array(653)
    const dv = new DataView(b.buffer)
    dv.setUint16(41, 64, true); dv.setUint16(45, 2000, true)
    const w128 = (o: number, v: bigint) => { for (let i = 0; i < 16; i++) b[o + i] = Number((v >> BigInt(8 * i)) & 0xffn) }
    w128(49, 856038417426n); w128(65, 2764000000000000000n); dv.setInt32(81, -37966, true)
    b.set(b58decode(WSOL_MINT)!, 101); b.set(b58decode('C9zLV5zWF66j3rZj3uuhDqvfuA8esJyWnruGzDW9qEj2')!, 133)
    b.set(b58decode('BRjpCHtyQLNCo8gqRUr8jtdAj5AjPYQaoqbvcZiHok1k')!, 181); b.set(b58decode('7DM3RMz2yzUB8yPRQM3FMZgdFrwZGMsabsfsKopWktoX')!, 213)
    return b
  }
  it('cota dentro do tick e monta a troca com piso de saída', async () => {
    const pool = decodeWhirlpool('3KBZiL2g8C7tiJ32hTv5v3KM7aK9htpqTw4cTXz1HvPt', poolBytes())
    const q = quoteAtoB(pool, 10_000_000n, 100)
    expect(q.withinTick).toBe(true)
    expect(q.minOut).toBeLessThan(q.estimatedOut)
    const built = await buildSwapTx(owner, pool, 10_000_000n, 100, b58encode(new Uint8Array(32).fill(7)))
    const tx = fromBase64(built.txBase64)
    expect(tx[0]).toBe(1) // 1 assinatura (o dono)
    expect([...tx.slice(1, 65)].every((x) => x === 0)).toBe(true) // sem assinatura: a carteira assina
    const hex = Buffer.from(tx).toString('hex')
    expect(hex).toContain(Buffer.from(SWAP_DISCRIMINATOR).toString('hex'))
    await expect(buildSwapTx(owner, pool, 10_000_000_000n, 100, b58encode(new Uint8Array(32).fill(7)))).rejects.toThrow('amount_out_of_range')
  })
  it('mensagem legada: pagador primeiro, programas só-leitura no fim', () => {
    const m = compileLegacyMessage(owner, [{ program: 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr', keys: [], data: [1] }], b58encode(new Uint8Array(32).fill(1)))
    expect([m[0], m[1], m[2], m[3]]).toEqual([1, 0, 1, 2])
  })
  it('op devnet_swap_build exige carteira vinculada; quote lê o pool', async () => {
    const f = async (_u: string, i?: RequestInit) => {
      const body = JSON.parse(String(i?.body ?? '{}'))
      if (body.method === 'getAccountInfo') return j({ result: { value: { owner: 'whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc', data: [Buffer.from(poolBytes()).toString('base64'), 'base64'] } } })
      if (body.method === 'getLatestBlockhash') return j({ result: { value: { blockhash: b58encode(new Uint8Array(32).fill(9)) } } })
      if (body.method === 'simulateTransaction') return j({ result: { value: { err: null, logs: ['Program whirL… success'], unitsConsumed: 47000 } } })
      return j({}, 404)
    }
    const { d, store } = deps(ALL6, f)
    const q = await handleTradeAi({ op: 'devnet_swap_quote', lamports: '10000000' }, d)
    expect(q.status).toBe(200)
    expect(q.body.tokensHaveNoValue).toBe(true)
    const noWallet = await handleTradeAi({ op: 'devnet_swap_build', lamports: '10000000' }, d)
    expect(noWallet.body.error).toBe('wallet_not_linked')
    await store.upsertSolanaWallet(UID, { address: owner, wallet: 'phantom', connected_at: new Date(T0).toISOString() })
    const b = await handleTradeAi({ op: 'devnet_swap_build', lamports: '10000000' }, d)
    expect(b.status).toBe(200)
    expect(b.body).toMatchObject({ signWith: 'user_wallet', testnet: true, simulation: { ok: true } })
    const killed = await handleTradeAi({ op: 'devnet_swap_build', lamports: '10000000' }, { ...d, env: { ...ALL6, VERTAL_TRADE_KILL_SWITCH: 'true' } })
    expect(killed.status).toBe(423)
  })
})

// Regressão (produção 09/12): lab_v2 com 2 × 999 velas estourou o limite de CPU da função (546 WORKER_RESOURCE_LIMIT).
describe('Fase 6 · laboratório v2 cabe no limite de CPU', () => {
  it('999 velas × 4 estratégias em bem menos de 1 s', () => {
    const t0 = performance.now()
    const cell = v2Cell('BTC', 1440, 'binance', series(999, 0.0005, 7))
    expect(cell.reports).toHaveLength(4)
    expect(performance.now() - t0).toBeLessThan(400)
  })
})
