// @vitest-environment node
// Vertal Trade AI · Fase 3: paper trading (taxa 0,10% + gás + deslizamento), laboratório de backtest (fora da amostra,
// custos, porta do buy-and-hold), portfólio/histórico, alertas SÓ AVISO, monitoramento e prontidão de mainnet
// (continua bloqueada). Tudo com fetch falso — nenhuma rede real nos testes.
import { describe, expect, it } from 'vitest'
import { handleTradeAi, type TradeDeps } from '../../supabase/functions/_shared/vertalTrade/handler'
import { memoryTradeStore, type ProposalRow } from '../../supabase/functions/_shared/vertalTrade/store'
import { memoryPhase3Store } from '../../supabase/functions/_shared/vertalTrade/phase3Store'
import {
  agentPaperDecision, applyPaperOrder, newPaperAccount, PAPER_FALLBACK_SLIPPAGE_BPS, PAPER_FEE_BPS, PAPER_START_USD, paperEquity, paperFee, paperFillPrice, paperGasUsd,
} from '../../supabase/functions/_shared/vertalTrade/paper'
import { downsample, labSettings, runLab } from '../../supabase/functions/_shared/vertalTrade/backtestLab'
import { buyAndHold, costPerSide, DEFAULT_COSTS, STRATEGIES, type StrategyId } from '../../supabase/functions/_shared/vertalTrade/backtest'
import { ALERT_ACTION, ALERT_COOLDOWN_MS, alertMessage, evaluateAlerts, parseAlertRule, type AlertRow } from '../../supabase/functions/_shared/vertalTrade/alerts'
import { unifiedHistory } from '../../supabase/functions/_shared/vertalTrade/portfolio'
import { MAINNET_CHECKLIST, mainnetReadiness } from '../../supabase/functions/_shared/vertalTrade/mainnetReadiness'
import { mergeLivePrice } from '../../supabase/functions/_shared/vertalTrade/livePrices'
import { PHASE3_OPS } from '../../supabase/functions/_shared/vertalTrade/phase3'
import type { Candle } from '../../supabase/functions/_shared/vertalTrade/quant'

const UID = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
const T0 = 1_796_800_000_000 // 09/12/2026, fixo
const ISO = new Date(T0).toISOString()
const j = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } })
const near = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps)

const P3 = {
  VERTAL_TRADE_ENABLED: 'true', VERTAL_TRADE_USER_IDS: UID,
  VERTAL_TRADE_PAPER: 'true', VERTAL_TRADE_BACKTEST_LAB: 'true', VERTAL_TRADE_PORTFOLIO: 'true', VERTAL_TRADE_ALERTS: 'true', VERTAL_TRADE_SECURITY_MONITOR: 'true',
}

/** Preços públicos falsos: CoinGecko, DefiLlama, Jupiter (lite-api) e livro Kraken. Conta as chamadas por host. */
function market(o: { sol?: number; eth?: number; llamaSol?: number; jupOutSol?: bigint | null; noLlama?: boolean } = {}) {
  const calls: string[] = []
  const sol = o.sol ?? 100, eth = o.eth ?? 2000
  const f = (async (url: string) => {
    calls.push(url)
    if (url.includes('coins.llama.fi')) { // antes do CoinGecko: a URL da DefiLlama contém "coingecko:<id>"
      if (o.noLlama) return j({}, 500)
      return j({ coins: { 'coingecko:solana': { price: o.llamaSol ?? sol }, 'coingecko:ethereum': { price: eth }, 'coingecko:usd-coin': { price: 1 } } })
    }
    if (url.includes('api.coingecko.com')) return j({ solana: { usd: sol }, ethereum: { usd: eth }, 'usd-coin': { usd: 1 }, bitcoin: { usd: 60000 } })
    if (url.includes('jup.ag')) {
      if (o.jupOutSol === null) return j({}, 500)
      const amt = BigInt(new URL(url).searchParams.get('amount')!)
      // compra: USDC(6) → SOL(9). Preço executável 0,5% pior que 100 → 100,5
      const out = o.jupOutSol ?? (amt * 1_000_000_000n * 1000n) / (1_000_000n * 100_500n)
      return j({ inAmount: String(amt), outAmount: String(out), priceImpactPct: '0.001', routePlan: [{ swapInfo: { label: 'Orca' } }] })
    }
    if (url.includes('kraken.com') && url.includes('Depth')) return j({ error: [], result: { X: { bids: [[String(eth - 1), '50', 0]], asks: [[String(eth + 1), '50', 0]] } } })
    if (url.includes('kraken.com')) return j({ error: [], result: {} })
    if (url.includes('alternative.me')) return j({ data: [{ value: '12', value_classification: 'Extreme Fear', timestamp: String(T0 / 1000) }] })
    return j({}, 404)
  }) as unknown as typeof fetch
  return { f, calls }
}

function deps(env: Record<string, string> = P3, over: Partial<TradeDeps> = {}) {
  const store = memoryTradeStore()
  const p3 = memoryPhase3Store({ securityEvents: [{ user_id: UID, kind: 'secret_material_refused', severity: 'critical', detail: {}, created_at: new Date(T0 - 3600_000).toISOString() }] })
  let n = 0
  let t = T0
  const d: TradeDeps = {
    env, userId: UID, store, phase3Store: p3,
    evmWallet: { get: async () => null },
    fetch: market().f, hmac: async (s) => `h(${s})`, verifyEd25519: async () => true, origin: 'https://vertal.dev',
    now: () => t, random: () => `${String(++n).padStart(4, '0')}${'b'.repeat(28)}`,
    ...over,
  }
  return { d, store, p3, advance: (ms: number) => { t += ms } }
}

// ───────────────────────── paper: matemática da execução ─────────────────────────
describe('paper trading · taxa 0,10%, gás e deslizamento em TODA execução simulada', () => {
  it('taxa é exatamente 10 bps do valor negociado', () => {
    expect(PAPER_FEE_BPS).toBe(10)
    near(paperFee(1000), 1)
    near(paperFee(12345.67), 12.34567)
    expect(paperFee(0)).toBe(0)
  })
  it('preço de execução nunca melhor que o justo (rota, livro ou piso)', () => {
    const r = paperFillPrice({ side: 'buy', midUsd: 100, routePriceUsd: 99 }) // rota "melhor" que o justo → piso de 2 bps
    expect(r.price).toBeGreaterThan(100)
    expect(r.slippageBps).toBe(2)
    const s = paperFillPrice({ side: 'sell', midUsd: 100, routePriceUsd: 99.5 })
    near(s.slippageBps, 50, 1e-9)
    near(s.price, 99.5, 1e-9)
    const fb = paperFillPrice({ side: 'buy', midUsd: 100 })
    expect(fb.model).toBe('fallback')
    near(fb.price, 100 * (1 + PAPER_FALLBACK_SLIPPAGE_BPS / 10_000))
    const ob = paperFillPrice({ side: 'buy', midUsd: 100, bookSlippageBps: 7 })
    expect(ob.model).toBe('orderbook')
    near(ob.price, 100.07)
  })
  it('compra e venda: caixa, quantidade, custo médio, taxa, gás e PnL realizado batem', () => {
    const acc = newPaperAccount(UID, ISO)
    expect(acc.cash_usd).toBe(PAPER_START_USD)
    const gas = 0.0025
    const b = applyPaperOrder(acc, { asset: 'SOL', side: 'buy', usd: 1000, midUsd: 100, routePriceUsd: 100.5, gasUsd: gas, priceSources: ['coingecko'], source: 'manual' }, 'pf_1', ISO)
    expect(b.ok).toBe(true)
    if (!b.ok) return
    near(b.fill.fee_usd, 1)
    near(b.fill.slippage_bps, 50, 1e-6)
    near(b.fill.qty, 1000 / 100.5, 1e-9)
    near(b.account.cash_usd, 10_000 - 1000 - 1 - gas, 1e-6)
    expect(b.fill.label).toBe('simulado')
    expect(b.account.positions[0].byAgent).toBe(false)
    const ag = applyPaperOrder(acc, { asset: 'SOL', side: 'buy', usd: 100, midUsd: 100, gasUsd: 0, priceSources: ['coingecko'], source: 'agent' }, 'pf_a', ISO)
    expect(ag.ok && ag.account.positions[0].byAgent).toBe(true)
    // vende tudo a 110 sem rota/livro → piso de 30 bps
    const s = applyPaperOrder(b.account, { asset: 'SOL', side: 'sell', qty: 'all', midUsd: 110, gasUsd: gas, priceSources: ['coingecko'], source: 'manual' }, 'pf_2', ISO)
    expect(s.ok).toBe(true)
    if (!s.ok) return
    const px = 110 * (1 - 0.003)
    const notional = (1000 / 100.5) * px
    near(s.fill.notional_usd, notional, 1e-6)
    near(s.fill.fee_usd, notional * 0.001, 1e-6)
    near(s.fill.realized_pnl_usd!, notional - notional * 0.001 - gas - 1000, 1e-6)
    expect(s.account.positions).toHaveLength(0)
    near(s.account.fees_paid_usd, 1 + notional * 0.001, 1e-6)
    near(s.account.gas_paid_usd, 2 * gas, 1e-9)
    // caixa final = inicial + PnL realizado − taxa e gás da compra (que entraram no custo da compra só pelo caixa)
    near(s.account.cash_usd, 10_000 - 1000 - 1 - gas + (notional - notional * 0.001 - gas), 1e-6)
    const eq = paperEquity(s.account, {})
    expect(eq.label).toBe('simulado')
    near(eq.equityUsd, Math.round(s.account.cash_usd * 100) / 100, 1e-9)
  })
  it('recusa: sem caixa virtual, sem posição, poeira, ativo desconhecido, sem preço', () => {
    const acc = newPaperAccount(UID, ISO)
    const base = { midUsd: 100, gasUsd: 0, priceSources: ['coingecko'], source: 'manual' as const }
    expect(applyPaperOrder(acc, { ...base, asset: 'SOL', side: 'buy', usd: 20_000 }, 'pf_x', ISO)).toEqual({ ok: false, error: 'insufficient_virtual_cash' })
    expect(applyPaperOrder(acc, { ...base, asset: 'SOL', side: 'sell', qty: 'all' }, 'pf_x', ISO)).toEqual({ ok: false, error: 'no_position' })
    expect(applyPaperOrder(acc, { ...base, asset: 'SOL', side: 'buy', usd: 0.5 }, 'pf_x', ISO)).toEqual({ ok: false, error: 'order_too_small' })
    expect(applyPaperOrder(acc, { ...base, asset: 'PEPE', side: 'buy', usd: 10 }, 'pf_x', ISO)).toEqual({ ok: false, error: 'unknown_asset' })
    expect(applyPaperOrder(acc, { ...base, midUsd: 0, asset: 'SOL', side: 'buy', usd: 10 }, 'pf_x', ISO)).toEqual({ ok: false, error: 'price_unavailable' })
  })
  it('gás estimado em USD pela rede de referência', () => {
    near(paperGasUsd('solana', 100), 0.0025)
    near(paperGasUsd('base', 2000), 0.01)
    expect(paperGasUsd('base', null)).toBe(0)
  })
  it('agente: só opera com sinal aprovado no backtest; tamanho ≤ 2% do patrimônio; stop e saída', () => {
    const sig = { id: 's1', side: 'buy' as const, strategy: 'sma_cross', sizeFraction: 0.5, stopPct: 0.05, passed: true }
    expect(agentPaperDecision({ asset: 'SOL', signal: null, position: null, equityUsd: 10_000, midUsd: 100 }).action).toBe('hold')
    expect(agentPaperDecision({ asset: 'SOL', signal: { ...sig, passed: false }, position: null, equityUsd: 10_000, midUsd: 100 }).action).toBe('hold')
    const buy = agentPaperDecision({ asset: 'SOL', signal: sig, position: null, equityUsd: 10_000, midUsd: 100 })
    expect(buy).toEqual({ action: 'buy', usd: 200, reason: 'signal_buy' }) // teto de 2% mesmo com sizeFraction 0,5
    expect(agentPaperDecision({ asset: 'SOL', signal: { ...sig, side: 'flat' }, position: { asset: 'SOL', qty: 2, avgCostUsd: 100, openedAt: ISO }, equityUsd: 10_000, midUsd: 50 })).toEqual({ action: 'hold', reason: 'manual_position_untouched' })
    const pos = { asset: 'SOL', qty: 2, avgCostUsd: 100, openedAt: ISO, byAgent: true }
    expect(agentPaperDecision({ asset: 'SOL', signal: { ...sig, side: 'flat' }, position: pos, equityUsd: 10_000, midUsd: 100 }).action).toBe('sell_all')
    expect(agentPaperDecision({ asset: 'SOL', signal: sig, position: pos, equityUsd: 10_000, midUsd: 94 })).toEqual({ action: 'sell_all', reason: 'stop_loss' })
    expect(agentPaperDecision({ asset: 'SOL', signal: sig, position: pos, equityUsd: 10_000, midUsd: 101 }).action).toBe('hold')
  })
  it('preço justo: CoinGecko × DefiLlama com divergência medida', () => {
    const m = mergeLivePrice('SOL', 100, 101, T0)!
    near(m.priceUsd, 100.5)
    expect(m.divergenceBps).toBe(100)
    expect(mergeLivePrice('SOL', null, null, T0)).toBeNull()
    expect(mergeLivePrice('SOL', 100, null, T0)!.divergenceBps).toBeNull()
  })
})

// ───────────────────────── laboratório de backtest ─────────────────────────
function series(n: number, f: (i: number) => number): Candle[] {
  return Array.from({ length: n }, (_, i) => { const c = f(i); return { t: T0 - (n - i) * 86_400_000, o: c, h: c, l: c, c, v: 1 } })
}
function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32) }

describe('laboratório de backtest · honesto e com a porta do buy-and-hold', () => {
  it('as opções só deixam custos e porta MAIS rígidos (taxa Vertal fixa em 10 bps)', () => {
    const s = labSettings({ slippageBps: 0, venueFeeBps: -5, splitRatio: 0.99 })
    expect(s.costs).toEqual({ vertalFeeBps: 10, venueFeeBps: 0, slippageBps: 20 })
    expect(s.gate.splitRatio).toBe(0.8)
    expect(s.gate.minTradesOos).toBe(3)
    expect(s.gate.maxDrawdownOos).toBe(0.35)
    expect(labSettings({ slippageBps: 80 }).costs.slippageBps).toBe(80)
    expect(labSettings({}).costs).toEqual(DEFAULT_COSTS)
  })
  it('buy-and-hold paga entrada e saída: (fim/início)·(1−c)² − 1', () => {
    const cs = series(200, (i) => 100 + i)
    const c = costPerSide(DEFAULT_COSTS)
    const bh = buyAndHold(cs.map((x) => x.c), DEFAULT_COSTS, 365)
    near(bh.totalReturn, (299 / 100) * (1 - c) ** 2 - 1, 1e-9)
    expect(bh.trades).toBe(1)
  })
  it('sem olhar o futuro: mudar o futuro não muda nenhuma posição do passado', () => {
    const r = rng(7)
    const base = series(300, (i) => 100 * Math.exp(Math.sin(i / 9) * 0.2 + (r() - 0.5) * 0.02)).map((x) => x.c)
    const changed = [...base.slice(0, 200), ...base.slice(200).map((x) => x * 3)]
    for (const id of Object.keys(STRATEGIES) as StrategyId[]) {
      for (const p of STRATEGIES[id].grid) {
        expect(STRATEGIES[id].positions(changed, p).slice(0, 200)).toEqual(STRATEGIES[id].positions(base, p).slice(0, 200))
      }
    }
  })
  it('custo maior nunca melhora o resultado fora da amostra', () => {
    const r = rng(3)
    const cs = series(400, (i) => 100 * Math.exp(Math.sin(i / 15) * 0.3 + (r() - 0.5) * 0.03))
    const lo = runLab(cs, { strategies: ['sma_cross'], slippageBps: 20 })
    const hi = runLab(cs, { strategies: ['sma_cross'], slippageBps: 200 })
    // mesmos parâmetros escolhidos? não necessariamente; mas com os parâmetros do caso barato, o caro rende menos
    expect(hi.reports[0].outOfSample.totalReturn).toBeLessThanOrEqual(lo.reports[0].outOfSample.totalReturn + 1e-12)
    expect(hi.reports[0].buyHoldOutOfSample.totalReturn).toBeLessThan(lo.reports[0].buyHoldOutOfSample.totalReturn)
  })
  it('separa in-sample / fora da amostra e devolve as 4 métricas + curvas', () => {
    const r = rng(11)
    const cs = series(300, (i) => 100 * Math.exp((r() - 0.5) * 0.04 + i * 0.001))
    const run = runLab(cs, { splitRatio: 0.7 })
    expect(run.reports).toHaveLength(4)
    for (const rep of run.reports) {
      expect(rep.bars.inSample).toBe(210)
      expect(rep.bars.outOfSample).toBe(91)
      for (const k of ['totalReturn', 'maxDrawdown', 'winRate', 'sharpe'] as const) expect(Number.isFinite(rep.outOfSample[k])).toBe(true)
      expect(run.curves[rep.strategy].strategy.length).toBe(91)
      const bh = run.curves[rep.strategy].buyHold
      expect(bh[0]).toBe(1)
      near(bh[bh.length - 1], 1 + rep.buyHoldOutOfSample.totalReturn, 1e-5) // termina já pagando a saída
    }
    expect(downsample(Array.from({ length: 1000 }, (_, i) => i), 160)).toHaveLength(160)
  })
  it('porta: alta constante → nenhuma estratégia bate o buy-and-hold depois dos custos → sem sinal', () => {
    const cs = series(300, (i) => 100 * 1.004 ** i)
    const run = runLab(cs)
    expect(run.passedCount).toBe(0)
    expect(run.bestPassed).toBeNull()
    for (const rep of run.reports) {
      expect(rep.passed).toBe(false)
      expect(rep.edgeVsBuyHold <= 0 || rep.rejectReasons.length > 0).toBe(true)
    }
    expect(run.reports.some((r) => r.rejectReasons.includes('does_not_beat_buy_and_hold_after_costs'))).toBe(true)
  })
  it('histórico curto (< 120 barras) nunca passa', () => {
    const cs = series(100, (i) => 100 + Math.sin(i) * 10)
    expect(runLab(cs).reports.every((r) => !r.passed && r.rejectReasons.includes('insufficient_history'))).toBe(true)
  })
})

// ───────────────────────── alertas: só aviso ─────────────────────────
describe('alertas · notificação apenas', () => {
  const al = (rule: AlertRow['rule'], extra: Partial<AlertRow> = {}): AlertRow => ({ id: 'al_aaaaaaaaaaaa', user_id: UID, asset: 'SOL', rule, active: true, last_triggered_at: null, last_value: null, created_at: ISO, ...extra })
  it('valida regras', () => {
    expect(parseAlertRule({ kind: 'price', direction: 'above', threshold: 150 })).toEqual({ kind: 'price', direction: 'above', threshold: 150 })
    expect(parseAlertRule({ kind: 'price', direction: 'up', threshold: 150 })).toBeNull()
    expect(parseAlertRule({ kind: 'price', direction: 'above', threshold: -1 })).toBeNull()
    expect(parseAlertRule({ kind: 'regime', to: 'trend' })).toEqual({ kind: 'regime', to: 'trend' })
    expect(parseAlertRule({ kind: 'risk', metric: 'fear_greed', direction: 'below', threshold: 101 })).toBeNull()
    expect(parseAlertRule({ kind: 'execute', side: 'buy' })).toBeNull()
  })
  it('dispara, respeita o intervalo, e a ação é sempre notify_only', () => {
    const rd = { SOL: { priceUsd: 160, regime: 'trend' as const, sourceDivergenceBps: 10, spreadBps: 3, fearGreed: 12 } }
    const a = [al({ kind: 'price', direction: 'above', threshold: 150 }), al({ kind: 'risk', metric: 'fear_greed', direction: 'below', threshold: 20 }, { id: 'al_bbbbbbbbbbbb' })]
    const r = evaluateAlerts(a, rd, T0)
    expect(r.notifications).toHaveLength(2)
    expect(r.notifications.every((n) => n.action === ALERT_ACTION && n.action === 'notify_only')).toBe(true)
    expect(r.notifications[0].message).toMatch(/nada foi executado/)
    expect(r.notifications[0].message).not.toMatch(/compre|venda agora|buy now/i)
    const cooled = evaluateAlerts(a.map((x) => ({ ...x, last_triggered_at: new Date(T0 - ALERT_COOLDOWN_MS / 2).toISOString() })), rd, T0)
    expect(cooled.notifications).toHaveLength(0)
  })
  it('regime avisa só na mudança', () => {
    const rd = { SOL: { priceUsd: 1, regime: 'trend' as const, sourceDivergenceBps: null, spreadBps: null, fearGreed: null } }
    expect(evaluateAlerts([al({ kind: 'regime', to: 'trend' }, { last_value: 'trend' })], rd, T0).notifications).toHaveLength(0)
    const r = evaluateAlerts([al({ kind: 'regime', to: 'trend' }, { last_value: 'random' })], rd, T0)
    expect(r.notifications).toHaveLength(1)
    expect(r.observed).toEqual([{ id: 'al_aaaaaaaaaaaa', value: 'trend' }])
    expect(alertMessage(al({ kind: 'regime', to: 'trend' }), 'trend', 'en')).toMatch(/nothing was executed/)
  })
})

// ───────────────────────── handler: integração ─────────────────────────
describe('handler · Fase 3', () => {
  it('cada recurso com o próprio flag (desligado = 404) e o status informa', async () => {
    const { d } = deps({ VERTAL_TRADE_ENABLED: 'true', VERTAL_TRADE_USER_IDS: UID })
    for (const op of PHASE3_OPS.filter((o) => o !== 'mainnet_readiness')) {
      const r = await handleTradeAi({ op }, d)
      expect([op, r.status, r.body.error]).toEqual([op, 404, 'feature_disabled'])
    }
    const st = await handleTradeAi({ op: 'status' }, d)
    expect(st.body.phase3).toEqual({ paper: false, backtestLab: false, portfolio: false, alerts: false, securityMonitor: false })
  })
  it('outro usuário continua 404 em tudo', async () => {
    const { d } = deps(P3, { userId: 'outro-usuario' })
    for (const op of PHASE3_OPS) expect((await handleTradeAi({ op }, d)).status).toBe(404)
  })
  it('paper_order: preço real da Jupiter, taxa 0,10%, gás e rótulo "simulado"; grava conta e execução', async () => {
    const { d, p3, store } = deps()
    const r = await handleTradeAi({ op: 'paper_order', asset: 'SOL', side: 'buy', usd: 50 }, d)
    expect(r.status).toBe(200)
    const fill = r.body.fill as Record<string, number | string>
    expect(fill.label).toBe('simulado')
    expect(fill.slippage_model).toBe('jupiter')
    near(Number(fill.fee_usd), 0.05)
    near(Number(fill.gas_usd), 0.0025)
    near(Number(fill.fill_price_usd), 100.5, 1e-3)
    expect((p3._.fills as unknown[]).length).toBe(1)
    expect((store._.proposals as unknown[]).length).toBe(0) // nunca vira proposta real
    expect((store._.events as Array<{ step: string }>).some((e) => e.step === 'paper_fill')).toBe(true)
    // acima do teto por operação
    expect((await handleTradeAi({ op: 'paper_order', asset: 'SOL', side: 'buy', usd: 5000 }, d)).body.error).toBe('above_max_trade')
    // vende tudo: sem rota da Jupiter cai no piso; taxa de novo
    const s = await handleTradeAi({ op: 'paper_order', asset: 'SOL', side: 'sell', qty: 'all' }, { ...d, fetch: market({ jupOutSol: null }).f })
    expect(s.status).toBe(200)
    const st = await handleTradeAi({ op: 'paper_status' }, d)
    expect((st.body.fills as unknown[]).length).toBe(2)
    expect((st.body.account as { label: string }).label).toBe('simulado')
  })
  it('paper: fontes de preço divergentes → recusa; sem preço → recusa', async () => {
    const { d } = deps()
    expect((await handleTradeAi({ op: 'paper_order', asset: 'SOL', side: 'buy', usd: 10 }, { ...d, fetch: market({ llamaSol: 120 }).f })).body.error).toBe('price_sources_diverge')
    const none = (async () => j({}, 500)) as unknown as typeof fetch
    expect((await handleTradeAi({ op: 'paper_order', asset: 'SOL', side: 'buy', usd: 10 }, { ...d, fetch: none })).body.error).toBe('price_unavailable')
  })
  it('kill switch bloqueia execuções simuladas também; leitura continua', async () => {
    const { d } = deps({ ...P3, VERTAL_TRADE_KILL_SWITCH: 'true' })
    expect((await handleTradeAi({ op: 'paper_order', asset: 'SOL', side: 'buy', usd: 10 }, d)).status).toBe(423)
    expect((await handleTradeAi({ op: 'paper_tick' }, d)).status).toBe(423)
    expect((await handleTradeAi({ op: 'paper_status' }, d)).status).toBe(200)
  })
  it('paper_tick: sem sinal aprovado (sem histórico) não opera; e respeita o intervalo mínimo', async () => {
    const { d, p3, store, advance } = deps()
    const r = await handleTradeAi({ op: 'paper_tick', assets: ['SOL'] }, d)
    expect(r.status).toBe(200)
    expect(r.body.executesRealFunds).toBe(false)
    expect((r.body.decisions as Array<{ action: string }>).every((x) => x.action === 'hold')).toBe(true)
    expect((p3._.fills as unknown[]).length).toBe(0)
    expect((store._.proposals as unknown[]).length).toBe(0)
    expect((await handleTradeAi({ op: 'paper_tick' }, d)).status).toBe(429)
    advance(61_000)
    expect((await handleTradeAi({ op: 'paper_tick' }, d)).status).toBe(200)
  })
  it('paper_reset: conta nova, histórico antigo preservado', async () => {
    const { d, p3 } = deps()
    await handleTradeAi({ op: 'paper_order', asset: 'SOL', side: 'buy', usd: 20 }, d)
    const r = await handleTradeAi({ op: 'paper_reset' }, d)
    expect(r.body.epoch).toBe(2)
    expect((r.body.account as { cashUsd: number }).cashUsd).toBe(PAPER_START_USD)
    expect((p3._.fills as unknown[]).length).toBe(1)
    expect(((await handleTradeAi({ op: 'paper_status' }, d)).body.fills as unknown[]).length).toBe(0)
  })
  it('sem as tabelas da Fase 3 → migration_pending (nada quebra)', async () => {
    const { d } = deps(P3, { phase3Store: undefined })
    expect((await handleTradeAi({ op: 'paper_status' }, d)).body.error).toBe('migration_pending')
    expect((await handleTradeAi({ op: 'alerts_list' }, d)).body.error).toBe('migration_pending')
  })
  it('alerts_check: lê dados reais e só AVISA — nunca cria proposta nem execução', async () => {
    const { d, p3, store } = deps()
    expect((await handleTradeAi({ op: 'alerts_save', asset: 'SOL', rule: { kind: 'price', direction: 'above', threshold: 90 } }, d)).status).toBe(200)
    expect((await handleTradeAi({ op: 'alerts_save', asset: 'SOL', rule: { kind: 'risk', metric: 'fear_greed', direction: 'below', threshold: 20 } }, d)).status).toBe(200)
    expect((await handleTradeAi({ op: 'alerts_save', asset: 'SOL', rule: { kind: 'execute' } }, d)).body.error).toBe('invalid_rule')
    const r = await handleTradeAi({ op: 'alerts_check' }, d)
    expect(r.body.action).toBe('notify_only')
    const notes = r.body.notifications as Array<{ action: string }>
    expect(notes).toHaveLength(2)
    expect(notes.every((n) => n.action === 'notify_only')).toBe(true)
    expect((store._.proposals as unknown[]).length).toBe(0)
    expect((p3._.fills as unknown[]).length).toBe(0)
    expect(((await handleTradeAi({ op: 'alerts_check' }, d)).body.notifications as unknown[]).length).toBe(0) // intervalo de 1 h
    const list = await handleTradeAi({ op: 'alerts_list' }, d)
    expect((list.body.notifications as unknown[]).length).toBe(2)
    const id = (list.body.alerts as Array<{ id: string }>)[0].id
    expect((await handleTradeAi({ op: 'alerts_delete', id }, d)).status).toBe(200)
  })
  it('backtest_lab: OHLCV real (Kraken), sem histórico suficiente → 422 honesto', async () => {
    const { d } = deps()
    const r = await handleTradeAi({ op: 'backtest_lab', asset: 'SOL', interval: 1440 }, d)
    expect(r.status).toBe(422)
    expect(r.body.error).toBe('insufficient_history')
  })
  it('backtest_lab com 300 velas da Kraken: 4 relatórios, porta mantida, execução registrada', async () => {
    const r0 = rng(5)
    const rows = Array.from({ length: 300 }, (_, i) => { const c = 100 * Math.exp(Math.sin(i / 12) * 0.25 + (r0() - 0.5) * 0.02); return [(T0 / 1000) - (300 - i) * 86400, String(c), String(c), String(c), String(c), '0', '10', 1] })
    const kr = (async (url: string) => (url.includes('kraken.com/0/public/OHLC') ? j({ error: [], result: { SOLUSD: rows, last: 0 } }) : market().f(url))) as unknown as typeof fetch
    const { d, p3 } = deps(P3, { fetch: kr })
    const r = await handleTradeAi({ op: 'backtest_lab', asset: 'SOL', interval: 1440, slippageBps: 0 }, d)
    expect(r.status).toBe(200)
    expect(r.body.source).toBe('kraken:ohlc')
    expect((r.body.reports as unknown[]).length).toBe(4)
    expect((r.body.costs as { slippageBps: number }).slippageBps).toBe(20) // não dá para baratear
    expect((p3._.runs as unknown[]).length).toBe(1)
  })
  it('portfolio e tx_history: testnet e simulado nunca somados; histórico único e em ordem', async () => {
    const { d } = deps()
    await handleTradeAi({ op: 'paper_order', asset: 'SOL', side: 'buy', usd: 30 }, d)
    const p = await handleTradeAi({ op: 'portfolio' }, d)
    expect(p.status).toBe(200)
    expect(p.body.neverSummed).toBe(true)
    expect((p.body.testnet as { label: string }).label).toBe('testnet_no_real_value')
    expect((p.body.paper as { label: string }).label).toBe('simulado')
    const h = await handleTradeAi({ op: 'tx_history' }, d)
    expect((h.body.rows as Array<{ label: string }>)[0].label).toBe('simulado')
  })
  it('unifiedHistory: ids únicos, mais recente primeiro, rótulos certos', () => {
    const prop = { id: 'tp_1', created_at: '2026-12-09T05:00:00.000Z', chain: 'stellar-testnet', side: 'buy', asset: 'USDC', amount_in: '10', trade_value_usd: 1.2, costs: { gasUsd: 0 }, state: 'confirmed', tx_hash: 'ab', source: 'manual' } as unknown as ProposalRow
    const fill = { id: 'pf_1', created_at: '2026-12-09T06:00:00.000Z', side: 'buy', asset: 'SOL', qty: 1, notional_usd: 100, fee_usd: 0.1, gas_usd: 0.002, source: 'agent', strategy: 'sma_cross' } as never
    const rows = unifiedHistory([prop, prop], [fill], [{ proposal_id: 'tp_1', fee_usd: 0.0012 } as never])
    expect(rows.map((r) => r.id)).toEqual(['pf_1', 'tp_1'])
    expect(rows[0].label).toBe('simulado')
    expect(rows[0].source).toBe('agent:sma_cross')
    expect(rows[1].label).toBe('testnet')
    expect(rows[1].feeUsd).toBe(0.0012)
  })
  it('security_overview: eventos, contagens, limites, kill switch e auditoria dos agentes', async () => {
    const { d } = deps()
    await handleTradeAi({ op: 'paper_order', asset: 'SOL', side: 'buy', usd: 10 }, d)
    const r = await handleTradeAi({ op: 'security_overview' }, d)
    expect(r.status).toBe(200)
    expect(r.body.killSwitch).toBe(false)
    expect((r.body.counts as { critical24h: number }).critical24h).toBe(1)
    expect((r.body.agentAudit as Array<{ step: string }>).some((e) => e.step === 'paper_fill')).toBe(true)
    expect((r.body.mainnet as { executionAllowed: boolean }).executionAllowed).toBe(false)
  })
})

describe('mainnet · continua bloqueada mesmo com flag e checklist inteiro marcado', () => {
  const all = Object.fromEntries(MAINNET_CHECKLIST.map((i) => [`VERTAL_TRADE_LEGAL_OK_${i.id}`, 'true']))
  it('prontidão nunca libera execução nesta fase', () => {
    const r = mainnetReadiness({ VERTAL_TRADE_MAINNET: 'true', ...all })
    expect(r.approvedCount).toBe(r.total)
    expect(r.executionAllowed).toBe(false)
    expect(r.executionImplemented).toBe(false)
    expect(MAINNET_CHECKLIST.map((i) => i.id)).toEqual(expect.arrayContaining(['VASP_CLASSIFICATION', 'BCB_AUTHORIZATION', 'CVM_SIGNALS']))
    expect(MAINNET_CHECKLIST.find((i) => i.id === 'VASP_CLASSIFICATION')!.basis).toMatch(/14\.478\/2022/)
    expect(MAINNET_CHECKLIST.find((i) => i.id === 'BCB_AUTHORIZATION')!.basis).toMatch(/519.*520.*521/)
  })
  it('propose em mainnet → 403 com flag e checklist ligados', async () => {
    const { d } = deps({ ...P3, VERTAL_TRADE_MAINNET: 'true', ...all })
    for (const chain of ['solana-mainnet', 'base', 'stellar', 'mainnet']) {
      const r = await handleTradeAi({ op: 'propose', chain, side: 'buy', asset: 'USDC', amount: '1', idempotencyKey: `key-mainnet-p3-${chain}-000` }, d)
      expect(r.status).toBe(403)
    }
    expect(((await handleTradeAi({ op: 'mainnet_readiness' }, d)).body.readiness as { executionAllowed: boolean }).executionAllowed).toBe(false)
  })
})
