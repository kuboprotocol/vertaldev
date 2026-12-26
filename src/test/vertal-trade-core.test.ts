// Vertal Trade AI (aditivo, desligado: VERTAL_TRADE_* / VITE_VERTAL_TRADE). Núcleo puro: taxa 0,10%, flags,
// recusa de segredo, risco/veto, regime (Hurst + HMM), Kelly 1/4 com teto de 2%, backtest com custos, Polymarket geo.
import { describe, expect, it } from 'vitest'
import { costBreakdown, feeBaseUnits, feeForSettlement, feeUsdCents } from '../../supabase/functions/_shared/vertalTrade/fee'
import { expandTradeEnv, isKillSwitchOn, isMainnetFlagOn, isPolymarketDataEnabled, isTradeEnabled, tradeLimits } from '../../supabase/functions/_shared/vertalTrade/config'
import { looksLikeTradeSecret, tradeBodyHasSecret } from '../../supabase/functions/_shared/vertalTrade/security'
import { arbitrageCheck, assessRisk, bookStats, complementaryPairCheck, simulateFill, type OrderBook } from '../../supabase/functions/_shared/vertalTrade/risk'
import { detectRegime, fitHmm2, fractionalKelly, hurst, logReturns, maxDrawdown, sharpe } from '../../supabase/functions/_shared/vertalTrade/quant'
import { backtestStrategy, buyAndHold, DEFAULT_COSTS, directionalEstimate, scoreLadder, simulate } from '../../supabase/functions/_shared/vertalTrade/backtest'
import { CHAINS, DisabledAdapter, isChainUsable, PHASE1_CHAINS } from '../../supabase/functions/_shared/vertalTrade/chains'
import { buildPmOrderTypedData, decideGeo, PM_HARD_BLOCK } from '../../supabase/functions/_shared/vertalTrade/polymarket'
import { b58decode, b58encode, isSolanaAddress } from '../../supabase/functions/_shared/vertalTrade/b58'
import { buildMemoMessage, MEMO_PROGRAM, toBase, unsignedTxBytes } from '../../supabase/functions/_shared/vertalTrade/adapters/solana'
import { analystText, auditScore, runAgents } from '../../supabase/functions/_shared/vertalTrade/agents'
import { mergeQuotes } from '../../supabase/functions/_shared/vertalTrade/market'

const UID = '5441b397-7be8-44fc-87e8-8057fdb79a0e'

// gerador determinístico (LCG) para séries reprodutíveis
function rng(seed: number) {
  let s = seed >>> 0
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32)
}
function gaussian(r: () => number) {
  const u = Math.max(r(), 1e-12), v = r()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}
const candlesOf = (closes: number[]) => closes.map((c, i) => ({ t: i * 86_400_000, o: c, h: c, l: c, c, v: 1 }))

describe('Fee Engine — 0,10% do valor efetivamente negociado', () => {
  it('10 bps, arredonda para baixo, inteiros (bigint)', () => {
    expect(feeBaseUnits(1_000_000n)).toBe(1_000n)
    expect(feeBaseUnits(9_999n)).toBe(9n)
    expect(feeBaseUnits(1_000_000_000_000_000_000n)).toBe(1_000_000_000_000_000n) // 1 ETH → 0,001 ETH
    expect(feeBaseUnits(0n)).toBe(0n)
    expect(feeUsdCents(10_000)).toBe(10) // US$ 100 → US$ 0,10
  })
  it('nunca cobra em cancelada, recusada, expirada, pendente ou que falhou', () => {
    for (const s of ['failed', 'cancelled', 'rejected', 'expired', 'pending'] as const) expect(feeForSettlement(s, 1_000_000n)).toBe(0n)
    expect(feeForSettlement('confirmed', 1_000_000n)).toBe(1_000n)
  })
  it('bps fora da faixa é recusado', () => {
    expect(() => feeBaseUnits(100n, 101)).toThrow()
  })
  it('quadro antes da aprovação traz valor, taxa Vertal, gás, deslizamento, custos externos e estimativa', () => {
    const c = costBreakdown({ tradeValueUsd: 100, gasUsd: 0.02, slippageBps: 50, externalFeeBps: 30, estimatedReceived: '0.5 SOL' })
    expect(c.vertalFeeUsd).toBe(0.1)
    expect(c.slippageUsd).toBe(0.5)
    expect(c.externalCostsUsd).toBe(0.3)
    expect(c.gasUsd).toBe(0.02)
    expect(c.totalCostUsd).toBe(0.92)
    expect(c.estimatedReceived).toBe('0.5 SOL')
    expect(c.vertalFeeCollected).toBe(false)
  })
})

describe('flags (desligado por padrão, só a conta dele)', () => {
  it('desligado sem flag; lista vazia = ninguém; "*" é ignorado', () => {
    expect(isTradeEnabled({}, UID)).toBe(false)
    expect(isTradeEnabled({ VERTAL_TRADE_ENABLED: 'true' }, UID)).toBe(false)
    expect(isTradeEnabled({ VERTAL_TRADE_ENABLED: 'true', VERTAL_TRADE_USER_IDS: '*' }, UID)).toBe(false)
    expect(isTradeEnabled({ VERTAL_TRADE_ENABLED: 'true', VERTAL_TRADE_USER_IDS: UID }, UID)).toBe(true)
    expect(isTradeEnabled({ VERTAL_TRADE_ENABLED: 'true', VERTAL_TRADE_USER_IDS: UID }, 'outro')).toBe(false)
  })
  it('lê VERTAL_TRADE_* de dentro do VERTAL_GPU_CONFIG; segredo avulso vence; outras chaves não vazam', () => {
    const env = expandTradeEnv({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_TRADE_ENABLED: true, VERTAL_TRADE_USER_IDS: UID, OTHER: 'x', VERTAL_TRADE_MAX_TRADE_USD: 50 }), VERTAL_TRADE_MAX_TRADE_USD: '25' })
    expect(isTradeEnabled(env, UID)).toBe(true)
    expect(env.OTHER).toBeUndefined()
    expect(tradeLimits(env).maxTradeUsd).toBe(25)
  })
  it('kill switch, mainnet e Polymarket-dados desligados por padrão', () => {
    expect(isKillSwitchOn({})).toBe(false)
    expect(isKillSwitchOn({ VERTAL_TRADE_KILL_SWITCH: 'true' })).toBe(true)
    expect(isMainnetFlagOn({})).toBe(false)
    expect(isPolymarketDataEnabled({})).toBe(false)
  })
  it('teto por operação nunca passa de 2% da banca, mesmo configurado acima', () => {
    expect(tradeLimits({ VERTAL_TRADE_MAX_BANKROLL_FRACTION: '0.5' }).maxBankrollFraction).toBe(0.02)
    expect(tradeLimits({}).feeBps).toBe(10)
  })
})

describe('Security Monitoring — recusa frase-semente e chave privada', () => {
  const seed = 'abandon ability able about above absent absorb abstract absurd abuse access accident'
  it('detecta semente BIP-39, chave hex, chave Solana base58, array de 64 bytes e seed Stellar', () => {
    expect(looksLikeTradeSecret(seed)).toBe(true)
    expect(looksLikeTradeSecret('0x' + 'ab'.repeat(32))).toBe(true)
    expect(looksLikeTradeSecret(b58encode(new Uint8Array(64).fill(7)))).toBe(true)
    expect(looksLikeTradeSecret(JSON.stringify(Array.from({ length: 64 }, (_, i) => i)))).toBe(true)
    expect(looksLikeTradeSecret(Array.from({ length: 64 }, (_, i) => i))).toBe(true)
    expect(looksLikeTradeSecret('S' + 'A'.repeat(55))).toBe(true)
  })
  it('varre o corpo inteiro e campos com nome suspeito', () => {
    expect(tradeBodyHasSecret({ op: 'propose', note: seed })).toBe(true)
    expect(tradeBodyHasSecret({ op: 'x', nested: { privateKey: 'qualquer' } })).toBe(true)
    expect(tradeBodyHasSecret({ op: 'propose', chain: 'solana-devnet', asset: 'USDC', amount: '0.1' })).toBe(false)
    expect(tradeBodyHasSecret({ address: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU' })).toBe(false)
  })
})

describe('Risk Engine (veto)', () => {
  const lim = tradeLimits({})
  const book: OrderBook = {
    bids: [{ price: 99.9, size: 1000 }, { price: 99.5, size: 2000 }],
    asks: [{ price: 100.1, size: 1000 }, { price: 100.5, size: 2000 }], source: 't', ts: 0,
  }
  const base = { tradeUsd: 50, slippageBps: 50, usedTodayUsd: 0, usedTodayCount: 0, bankrollUsd: null, sourceDivergenceBps: 10, book: bookStats(book), exitSlippageBps: 5, backtestPassed: null, regime: null, kellyFraction: null, testnet: true }
  it('aprova dentro dos limites', () => {
    const v = assessRisk(base, lim)
    expect(v.allowed).toBe(true)
    expect(v.vetoes).toEqual([])
  })
  it('limites por operação, diário e nº de operações', () => {
    expect(assessRisk({ ...base, tradeUsd: 101 }, lim).vetoes).toContain('over_max_trade')
    expect(assessRisk({ ...base, usedTodayUsd: 280 }, lim).vetoes).toContain('over_daily_limit')
    expect(assessRisk({ ...base, usedTodayCount: 20 }, lim).vetoes).toContain('over_daily_count')
  })
  it('guarda: spread, profundidade, divergência de fontes, saída simulada e deslizamento', () => {
    expect(assessRisk({ ...base, sourceDivergenceBps: 500 }, lim).vetoes).toContain('price_sources_diverge')
    expect(assessRisk({ ...base, book: { ...bookStats(book)!, spreadBps: 200 } }, lim).vetoes).toContain('spread_too_wide')
    expect(assessRisk({ ...base, book: { ...bookStats(book)!, depthUsd1pct: 1000 } }, lim).vetoes).toContain('order_book_too_thin')
    expect(assessRisk({ ...base, exitSlippageBps: 300 }, lim).vetoes).toContain('exit_would_slip_too_much')
    expect(assessRisk({ ...base, slippageBps: 300 }, lim).vetoes).toContain('slippage_too_high')
  })
  it('sinal de agente: backtest reprovado ou regime indefinido = veto; mainnet = veto', () => {
    expect(assessRisk({ ...base, backtestPassed: false }, lim).vetoes).toContain('backtest_failed')
    expect(assessRisk({ ...base, backtestPassed: true, regime: 'random' }, lim).vetoes).toContain('no_clear_regime')
    expect(assessRisk({ ...base, testnet: false }, lim).vetoes).toContain('mainnet_blocked_phase1')
  })
  it('tamanho: 1/4 de Kelly com teto de 2% da banca', () => {
    const v = assessRisk({ ...base, tradeUsd: 50, bankrollUsd: 1000, kellyFraction: 0.5 }, lim)
    expect(v.vetoes).toContain('over_position_size_cap')
    expect(v.maxAllowedUsd).toBe(20)
  })
  it('simulador de saída caminha pelo livro', () => {
    const f = simulateFill(book, 'sell', 1500)
    expect(f.complete).toBe(true)
    expect(f.avgPrice).toBeCloseTo((99.9 * 1000 + 99.5 * 500) / 1500, 6)
    expect(f.slippageBps).toBeGreaterThan(0)
    expect(simulateFill(book, 'buy', 99999).complete).toBe(false)
  })
  it('arbitragem só quando o ganho supera TODOS os custos (taxas, Vertal, deslizamento, gás)', () => {
    expect(arbitrageCheck({ buyPrice: 100, sellPrice: 100.3, qty: 10, buyFeeBps: 30, sellFeeBps: 30, vertalFeeBps: 10, slippageBps: 5, gasUsdTotal: 0.5 }).profitable).toBe(false)
    expect(arbitrageCheck({ buyPrice: 100, sellPrice: 102, qty: 10, buyFeeBps: 5, sellFeeBps: 5, vertalFeeBps: 10, slippageBps: 5, gasUsdTotal: 0.5 }).profitable).toBe(true)
    expect(complementaryPairCheck({ priceYes: 0.48, priceNo: 0.49, payout: 1, feeBps: 200, gasUsd: 0, qty: 100 }).profitable).toBe(true)
    expect(complementaryPairCheck({ priceYes: 0.5, priceNo: 0.49, payout: 1, feeBps: 200, gasUsd: 0, qty: 100 }).profitable).toBe(false)
  })
})

describe('regime (Hurst + HMM) e Kelly', () => {
  const r = rng(42)
  const walk = [100]
  for (let i = 0; i < 400; i++) walk.push(walk[i] * Math.exp(0.01 * gaussian(r)))
  const trend = [100]
  for (let i = 0; i < 400; i++) trend.push(trend[i] * Math.exp(0.004 + 0.003 * gaussian(r) + (i > 0 ? 0.6 * Math.log(trend[i] / trend[i - 1]) : 0)))
  const revert = [100]
  for (let i = 0; i < 400; i++) revert.push(100 + (revert[i] - 100) * -0.5 + gaussian(r))
  it('Hurst: persistente > aleatório > reversão', () => {
    const ht = hurst(trend)!, hw = hurst(walk)!, hr = hurst(revert)!
    expect(ht).toBeGreaterThan(hw)
    expect(hw).toBeGreaterThan(hr)
    expect(hr).toBeLessThan(0.45)
    expect(hurst([1, 2, 3])).toBeNull()
  })
  it('HMM converge e devolve probabilidades válidas', () => {
    const fit = fitHmm2(logReturns(walk))!
    expect(fit.pTrendLast).toBeGreaterThanOrEqual(0)
    expect(fit.pTrendLast).toBeLessThanOrEqual(1)
    expect(fit.states.length).toBe(400)
    expect(fit.trans[0][0] + fit.trans[0][1]).toBeCloseTo(1, 6)
  })
  it('detectRegime fica de fora quando os sinais não concordam ou faltam dados', () => {
    expect(detectRegime([1, 2, 3]).prefer).toBe('stand_aside')
    expect(['trend_following', 'mean_reversion', 'stand_aside']).toContain(detectRegime(walk).prefer)
  })
  it('Kelly fracionado: edge ≤ 0 → 0; teto rígido 2%', () => {
    expect(fractionalKelly({ winRate: 0.4, avgWin: 0.01, avgLoss: 0.01 })).toBe(0)
    expect(fractionalKelly({ winRate: 0.6, avgWin: 0.05, avgLoss: 0.02 })).toBe(0.02)
    const small = fractionalKelly({ winRate: 0.51, avgWin: 0.1, avgLoss: 0.1, cap: 0.02 })
    expect(small).toBeGreaterThan(0)
    expect(small).toBeLessThanOrEqual(0.02)
  })
  it('drawdown e Sharpe', () => {
    expect(maxDrawdown([1, 1.2, 0.9, 1.3])).toBeCloseTo(0.25, 6)
    expect(sharpe([0, 0, 0], 365)).toBe(0)
  })
})

describe('Backtest — custos sempre, fora da amostra, só passa se bater o buy-and-hold', () => {
  it('sempre comprado = buy-and-hold, ambos pagando custo de entrada e saída', () => {
    const closes = [100, 110, 121]
    const m = simulate(closes, [1, 1, 1], DEFAULT_COSTS, 365)
    const bh = buyAndHold(closes, DEFAULT_COSTS, 365)
    expect(m.totalReturn).toBeCloseTo(bh.totalReturn, 10)
    expect(m.totalReturn).toBeLessThan(0.21) // custos comem parte do ganho
    expect(m.costsPaid).toBeGreaterThan(0)
  })
  it('alta contínua: nenhuma estratégia passa (não bate o buy-and-hold depois dos custos)', () => {
    const up = Array.from({ length: 300 }, (_, i) => 100 * 1.003 ** i)
    for (const id of ['sma_cross', 'breakout', 'rsi_revert', 'zscore_revert'] as const) {
      const rep = backtestStrategy(candlesOf(up), id)
      expect(rep.passed).toBe(false)
      expect(rep.kellyFraction).toBe(0)
    }
  })
  it('mercado lateral oscilante: reversão à média pode passar e reporta todas as métricas', () => {
    const r = rng(7)
    const side = Array.from({ length: 400 }, (_, i) => 100 + 8 * Math.sin(i / 6) + gaussian(r) * 0.5)
    const rep = backtestStrategy(candlesOf(side), 'zscore_revert')
    for (const k of ['totalReturn', 'maxDrawdown', 'winRate', 'sharpe', 'trades', 'costsPaid'] as const) expect(typeof rep.outOfSample[k]).toBe('number')
    expect(rep.bars.inSample).toBeGreaterThan(rep.bars.outOfSample)
    if (rep.passed) {
      expect(rep.edgeVsBuyHold).toBeGreaterThan(0)
      expect(rep.kellyFraction).toBeLessThanOrEqual(0.02)
    } else {
      expect(rep.rejectReasons.length).toBeGreaterThan(0)
    }
  })
  it('histórico curto é reprovado', () => {
    expect(backtestStrategy(candlesOf([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), 'sma_cross').rejectReasons).toContain('insufficient_history')
  })
  it('escada ordena aprovados primeiro, por vantagem depois dos custos', () => {
    const mk = (strategy: 'sma_cross' | 'breakout', passed: boolean, edge: number) => ({ strategy, family: 'trend_following', passed, edgeVsBuyHold: edge, outOfSample: { totalReturn: edge, sharpe: 1 } }) as never
    const l = scoreLadder([mk('sma_cross', false, 0.9), mk('breakout', true, 0.1)])
    expect(l[0].strategy).toBe('breakout')
    expect(l[0].rank).toBe(1)
  })
  it('estimativa direcional é rotulada como estimativa e traz a precisão medida', () => {
    const e = directionalEstimate(Array.from({ length: 200 }, (_, i) => 100 + Math.sin(i)))
    expect(e.label).toBe('estimate')
    expect(e.backtestedHitRate === null || (e.backtestedHitRate >= 0 && e.backtestedHitRate <= 1)).toBe(true)
  })
})

describe('agentes', () => {
  const r = rng(3)
  const closes = [100]
  for (let i = 0; i < 300; i++) closes.push(closes[i] * Math.exp(0.01 * gaussian(r)))
  const res = runAgents({
    asset: 'SOL', quote: mergeQuotes('SOL', [{ source: 'coingecko', priceUsd: 100, change24hPct: 1, volume24hUsd: 1, marketCapUsd: 1 }], 150), candles: candlesOf(closes), book: null,
    sentimentSources: { x: false, reddit: false, telegram: false }, polymarket: null, onchain: { whaleFlows: null, dexPools: null }, periodsPerYear: 365, now: 1,
  })
  it('sentimento e on-chain sem fonte real = indisponível (nunca inventado)', () => {
    expect(res.sentiment.status).toBe('unavailable')
    expect(res.onchain.status).toBe('unavailable')
  })
  it('todo sinal passou no backtest; log cobre os agentes; texto sem promessa', () => {
    for (const s of res.signals) expect(s.backtest.passed).toBe(true)
    const agents = new Set(res.log.map((l) => l.agent))
    for (const a of ['mercado', 'sentimento', 'onchain', 'estrategia', 'backtest', 'auditoria']) expect(agents.has(a as never)).toBe(true)
    for (const lang of ['pt', 'en', 'es'] as const) expect(analystText(res, lang)).not.toMatch(/garantid|guarantee|sem risco|risk-free/i)
    // regressão (Fase 6): o texto automático não pode virar só o aviso por causa do filtro de promessas
    for (const lang of ['pt', 'en', 'es'] as const) { const t = analystText(res, lang); expect(t.split('\n').length).toBeGreaterThan(2); expect(t).toMatch(/Regime|Régimen/) }
    expect(res.disclaimer).toBe('not_investment_advice')
  })
  it('auditoria: acertos e erros com custos', () => {
    const a = auditScore([{ side: 'buy', entry: 100, exit: 110, costPerSide: 0.006 }, { side: 'buy', entry: 100, exit: 99, costPerSide: 0.006 }])
    expect(a.hits).toBe(1)
    expect(a.misses).toBe(1)
    expect(a.hitRate).toBe(0.5)
  })
  it('divergência entre CoinGecko e CoinMarketCap é marcada', () => {
    const q = mergeQuotes('BTC', [{ source: 'coingecko', priceUsd: 100, change24hPct: null, volume24hUsd: null, marketCapUsd: null }, { source: 'coinmarketcap', priceUsd: 103, change24hPct: null, volume24hUsd: null, marketCapUsd: null }], 150)
    expect(q.divergenceBps).toBeGreaterThan(290)
    expect(q.diverged).toBe(true)
  })
})

describe('redes: adaptadores independentes; Fase 1 = Solana devnet + Base Sepolia', () => {
  it('só as duas da Fase 1 estão ligadas; as quatro da Fase 2 ficam desligadas sem o flag próprio', () => {
    expect(PHASE1_CHAINS).toEqual(['solana-devnet', 'base-sepolia'])
    for (const k of ['stellar-testnet', 'boba-sepolia', 'nervos-testnet', 'shibarium-puppynet']) {
      expect(isChainUsable(k)).toBe(false)
      expect(isChainUsable(k, {})).toBe(false)
      const flag = CHAINS[k as keyof typeof CHAINS].flag as string
      expect(flag).toMatch(/^VERTAL_TRADE_CHAIN_/)
      expect(isChainUsable(k, { [flag]: 'true' })).toBe(true)
    }
    expect(Object.values(CHAINS).every((c) => c.testnet)).toBe(true)
  })
  it('adaptador desligado recusa tudo', async () => {
    const a = new DisabledAdapter('stellar-testnet')
    expect(a.validateAddress('x')).toBe(false)
    await expect(a.quote()).rejects.toThrow(/chain_not_implemented/)
  })
  it('base58, unidades e transação Memo da Solana', () => {
    const k = new Uint8Array(32).fill(1)
    expect(b58decode(b58encode(k))).toEqual(k)
    expect(isSolanaAddress(MEMO_PROGRAM)).toBe(true)
    expect(isSolanaAddress('0x05629f8826A5A8db48B7E28C4D047925b2EA9AFf')).toBe(false)
    expect(toBase('1.5', 9)).toBe(1_500_000_000n)
    expect(toBase('1.0000000001', 9)).toBeNull()
    const owner = b58encode(new Uint8Array(32).fill(9))
    const msg = buildMemoMessage(owner, b58encode(new Uint8Array(32).fill(3)), 'vertal-trade:tp_abc')
    expect(Array.from(msg.slice(0, 3))).toEqual([1, 0, 1])
    const tx = unsignedTxBytes(msg)
    expect(tx[0]).toBe(1)
    expect(tx.length).toBe(1 + 64 + msg.length)
  })
})

describe('Polymarket — geo obrigatório, falha fechada, BR e US bloqueados; só leitura por padrão', () => {
  it('bloqueia o que o endpoint oficial bloqueia e toda jurisdição restrita, mesmo com blocked=false', () => {
    expect(decideGeo({ blocked: true, country: 'ES' }).allowed).toBe(false)
    expect(decideGeo({ blocked: false, country: 'BR' }).allowed).toBe(false)
    expect(decideGeo({ blocked: false, country: 'US', region: 'NY' }).allowed).toBe(false)
    expect(decideGeo({ blocked: false, country: 'CA', region: 'ON' }).reason).toBe('restricted_jurisdiction')
    expect(decideGeo({ blocked: false, country: 'JP' }).allowed).toBe(false) // close-only no front: bloqueamos também
    expect(decideGeo({ blocked: false, country: 'ES' }).allowed).toBe(true)
  })
  it('resposta inválida, sem país ou erro = bloqueado', () => {
    expect(decideGeo(null).allowed).toBe(false)
    expect(decideGeo({}).allowed).toBe(false)
    expect(decideGeo({ blocked: false }).allowed).toBe(false)
    expect(PM_HARD_BLOCK.has('BR')).toBe(true)
    expect(PM_HARD_BLOCK.has('US')).toBe(true)
  })
  it('typed data da ordem: valores em 6 casas, sem assinar', () => {
    const t = buildPmOrderTypedData({ maker: '0x05629f8826A5A8db48B7E28C4D047925b2EA9AFf', tokenId: '123', side: 'BUY', price: 0.42, size: 10, tickSize: 0.01, feeRateBps: 0, salt: '1' })
    expect(t.message.makerAmount).toBe('4200000')
    expect(t.message.takerAmount).toBe('10000000')
    expect(t.domain.chainId).toBe(137)
    expect(() => buildPmOrderTypedData({ maker: '0x05629f8826A5A8db48B7E28C4D047925b2EA9AFf', tokenId: '1', side: 'BUY', price: 0.425, size: 1, tickSize: 0.01, feeRateBps: 0, salt: '1' })).toThrow('price_not_on_tick')
  })
})
