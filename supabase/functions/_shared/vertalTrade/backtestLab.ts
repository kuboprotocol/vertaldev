// Vertal Trade AI · Fase 3 · LABORATÓRIO DE BACKTEST. Usa o MESMO motor honesto da Fase 1 (backtest.ts):
// parâmetros escolhidos só no in-sample, resultado medido fora da amostra, custos dos dois lados, comparação com o
// buy-and-hold que também paga custos. A porta "bate o buy-and-hold depois dos custos" continua valendo e o
// laboratório só deixa a porta MAIS rígida, nunca mais frouxa.
//
// OHLCV histórico REAL de fonte pública grátis: Kraken (OHLC, até 720 velas) e, para velas diárias sem histórico
// suficiente na Kraken, CoinGecko market_chart (365 dias, fechamento diário). Sem dado = sem backtest.

import { backtestStrategy, buyAndHold, type BacktestReport, type CostModel, DEFAULT_COSTS, DEFAULT_GATE, type GateRules, simulate, STRATEGIES, type StrategyId } from "./backtest.ts";
import { assetDef, coingeckoGet, krakenCandles, type FetchLike } from "./market.ts";
import type { Candle } from "./quant.ts";

export const LAB_INTERVALS: Record<number, number> = { 60: 8_760, 240: 2_190, 1440: 365 };
export const LAB_MIN_BARS = 120;

export interface LabOptions {
  strategies?: StrategyId[];
  /** Fração in-sample (0,5–0,8). O resto é o teste fora da amostra. */
  splitRatio?: number;
  /** Deslizamento por lado (bps). Nunca abaixo do padrão honesto (20 bps). */
  slippageBps?: number;
  /** Taxa do pool/corretora (bps). Nunca abaixo de 0; padrão 30. */
  venueFeeBps?: number;
  periodsPerYear?: number;
}

export interface LabRun {
  costs: CostModel;
  gate: GateRules;
  bars: number;
  reports: BacktestReport[];
  /** Curvas de capital fora da amostra (estratégia × buy-and-hold), reduzidas a ≤ 160 pontos para o gráfico. */
  curves: Record<string, { strategy: number[]; buyHold: number[] }>;
  passedCount: number;
  bestPassed: StrategyId | null;
}

const clamp = (n: number, lo: number, hi: number) => Math.min(Math.max(n, lo), hi);

/** Normaliza as opções: a taxa Vertal é fixa (10 bps) e os custos/porta só podem ficar mais rígidos. */
export function labSettings(o: LabOptions = {}): { costs: CostModel; gate: GateRules } {
  const slippage = Number.isFinite(Number(o.slippageBps)) ? clamp(Math.round(Number(o.slippageBps)), DEFAULT_COSTS.slippageBps, 300) : DEFAULT_COSTS.slippageBps;
  const venue = Number.isFinite(Number(o.venueFeeBps)) ? clamp(Math.round(Number(o.venueFeeBps)), 0, 100) : DEFAULT_COSTS.venueFeeBps;
  const split = Number.isFinite(Number(o.splitRatio)) ? clamp(Number(o.splitRatio), 0.5, 0.8) : DEFAULT_GATE.splitRatio;
  return {
    costs: { vertalFeeBps: DEFAULT_COSTS.vertalFeeBps, venueFeeBps: venue, slippageBps: slippage },
    gate: { minTradesOos: DEFAULT_GATE.minTradesOos, maxDrawdownOos: DEFAULT_GATE.maxDrawdownOos, splitRatio: split },
  };
}

export function downsample(x: number[], max = 160): number[] {
  if (x.length <= max) return x.map((v) => Math.round(v * 1e6) / 1e6);
  const out: number[] = [];
  for (let i = 0; i < max; i++) out.push(Math.round(x[Math.round((i * (x.length - 1)) / (max - 1))] * 1e6) / 1e6);
  return out;
}

/** Roda o laboratório numa série já carregada (puro). */
export function runLab(candles: Candle[], o: LabOptions = {}): LabRun {
  const { costs, gate } = labSettings(o);
  const ppy = o.periodsPerYear ?? 365;
  const ids = (o.strategies?.length ? o.strategies : (Object.keys(STRATEGIES) as StrategyId[])).filter((s) => STRATEGIES[s]);
  const closes = candles.map((c) => c.c);
  const reports: BacktestReport[] = [];
  const curves: LabRun["curves"] = {};
  for (const id of ids) {
    const rep = backtestStrategy(candles, id, { costs, periodsPerYear: ppy, gate });
    reports.push(rep);
    const split = Math.floor(closes.length * gate.splitRatio);
    const oosCloses = closes.slice(split - 1);
    const pos = STRATEGIES[id].positions(closes, rep.params).slice(split - 1);
    const s = simulate(oosCloses, pos, costs, ppy);
    const bh = simulate(oosCloses, oosCloses.map(() => 1 as const), costs, ppy);
    curves[id] = { strategy: downsample(s.equity), buyHold: downsample(bh.equity) };
  }
  const passed = reports.filter((r) => r.passed).sort((a, b) => b.edgeVsBuyHold - a.edgeVsBuyHold);
  return { costs, gate, bars: candles.length, reports, curves, passedCount: passed.length, bestPassed: passed[0]?.strategy ?? null };
}

/** OHLCV real: Kraken; para o diário com pouco histórico, CoinGecko (fechamento diário de 365 dias). */
export async function labCandles(asset: string, interval: number, f: FetchLike, cgKey: string | null): Promise<{ candles: Candle[]; source: string }> {
  const kr = await krakenCandles(asset, interval, f).catch(() => [] as Candle[]);
  if (kr.length >= LAB_MIN_BARS || interval !== 1440) return { candles: kr, source: "kraken:ohlc" };
  const def = assetDef(asset);
  if (!def) return { candles: kr, source: "kraken:ohlc" };
  try {
    const r = await coingeckoGet(`/coins/${def.coingeckoId}/market_chart?vs_currency=usd&days=365&interval=daily`, cgKey, f);
    if (!r.ok) return { candles: kr, source: "kraken:ohlc" };
    const d = (await r.json().catch(() => ({}))) as { prices?: Array<[number, number]>; total_volumes?: Array<[number, number]> };
    const vol = new Map((d.total_volumes ?? []).map(([t, v]) => [t, v]));
    const cg = (d.prices ?? []).filter(([, p]) => p > 0).map(([t, p]) => ({ t, o: p, h: p, l: p, c: p, v: vol.get(t) ?? 0 }));
    return cg.length > kr.length ? { candles: cg, source: "coingecko:market_chart(daily_close)" } : { candles: kr, source: "kraken:ohlc" };
  } catch {
    return { candles: kr, source: "kraken:ohlc" };
  }
}

export { buyAndHold };
