// Vertal Trade AI · agente Backtest. Nenhum sinal chega ao usuário sem passar aqui.
//
// Regras de honestidade (pedido do Laércio, 08/12/2026):
//   - custos SEMPRE incluídos: taxa Vertal (0,10%) + taxa da DEX + deslizamento, em cada entrada e saída;
//   - sem olhar o futuro: a decisão no fechamento t vale para o retorno t → t+1;
//   - parâmetros escolhidos SÓ no trecho in-sample; o resultado que conta é o out-of-sample;
//   - o sinal só passa se, fora da amostra e depois dos custos, bater o buy-and-hold (que também paga custos);
//   - relatório: retorno, drawdown máximo, taxa de acerto, Sharpe, nº de operações, custos pagos. Nunca promessa.

import { type Candle, fractionalKelly, maxDrawdown, rsi, sharpe, sma, std } from "./quant.ts";

export type StrategyId = "sma_cross" | "breakout" | "rsi_revert" | "zscore_revert";
export type StrategyFamily = "trend_following" | "mean_reversion";

export interface StrategyDef {
  id: StrategyId;
  family: StrategyFamily;
  /** Grade pequena de parâmetros (procurada só no in-sample). */
  grid: Array<Record<string, number>>;
  /** Posição desejada (0 ou 1) em cada índice, usando só dados até o índice. */
  positions(closes: number[], params: Record<string, number>): Array<0 | 1>;
  thesis(params: Record<string, number>): string;
}

const hold = (n: number): Array<0 | 1> => new Array(n).fill(0) as Array<0 | 1>;

export const STRATEGIES: Record<StrategyId, StrategyDef> = {
  sma_cross: {
    id: "sma_cross", family: "trend_following",
    grid: [{ fast: 10, slow: 30 }, { fast: 20, slow: 50 }, { fast: 5, slow: 20 }],
    positions(c, p) {
      const f = sma(c, p.fast), s = sma(c, p.slow);
      return c.map((_, i) => (f[i] !== null && s[i] !== null && (f[i] as number) > (s[i] as number) ? 1 : 0));
    },
    thesis: (p) => `Seguir tendência: comprado enquanto a média de ${p.fast} períodos está acima da de ${p.slow}; fora quando cruza para baixo.`,
  },
  breakout: {
    id: "breakout", family: "trend_following",
    grid: [{ n: 20 }, { n: 55 }, { n: 10 }],
    positions(c, p) {
      const out = hold(c.length);
      let pos: 0 | 1 = 0;
      for (let i = p.n; i < c.length; i++) {
        const w = c.slice(i - p.n, i);
        const hi = Math.max(...w), lo = Math.min(...w.slice(-Math.ceil(p.n / 2)));
        if (c[i] > hi) pos = 1;
        else if (c[i] < lo) pos = 0;
        out[i] = pos;
      }
      return out;
    },
    thesis: (p) => `Rompimento: entra quando o preço fecha acima da máxima de ${p.n} períodos; sai abaixo da mínima de ${Math.ceil(p.n / 2)}.`,
  },
  rsi_revert: {
    id: "rsi_revert", family: "mean_reversion",
    grid: [{ n: 14, lo: 30, hi: 55 }, { n: 7, lo: 25, hi: 50 }, { n: 14, lo: 35, hi: 60 }],
    positions(c, p) {
      const r = rsi(c, p.n);
      const out = hold(c.length);
      let pos: 0 | 1 = 0;
      for (let i = 0; i < c.length; i++) {
        const v = r[i];
        if (v !== null) {
          if (pos === 0 && v < p.lo) pos = 1;
          else if (pos === 1 && v > p.hi) pos = 0;
        }
        out[i] = pos;
      }
      return out;
    },
    thesis: (p) => `Reversão à média: compra quando o RSI(${p.n}) cai abaixo de ${p.lo}; vende quando volta acima de ${p.hi}.`,
  },
  zscore_revert: {
    id: "zscore_revert", family: "mean_reversion",
    grid: [{ n: 20, z: 2 }, { n: 20, z: 1.5 }, { n: 50, z: 2 }],
    positions(c, p) {
      const out = hold(c.length);
      let pos: 0 | 1 = 0;
      for (let i = p.n; i < c.length; i++) {
        const w = c.slice(i - p.n, i);
        const m = w.reduce((a, b) => a + b, 0) / w.length;
        const s = std(w);
        const z = s > 0 ? (c[i] - m) / s : 0;
        if (pos === 0 && z < -p.z) pos = 1;
        else if (pos === 1 && z >= 0) pos = 0;
        out[i] = pos;
      }
      return out;
    },
    thesis: (p) => `Reversão à média: compra quando o preço fica ${p.z} desvios abaixo da média de ${p.n}; sai ao voltar à média.`,
  },
};

export interface CostModel {
  vertalFeeBps: number; // 10
  venueFeeBps: number; // ex.: 30 (pool 0,3%)
  slippageBps: number; // por lado
}

export const DEFAULT_COSTS: CostModel = { vertalFeeBps: 10, venueFeeBps: 30, slippageBps: 20 };
export const costPerSide = (c: CostModel) => (c.vertalFeeBps + c.venueFeeBps + c.slippageBps) / 10_000;

export interface Metrics {
  totalReturn: number;
  maxDrawdown: number;
  winRate: number;
  sharpe: number;
  trades: number;
  costsPaid: number; // fração do capital inicial
  exposure: number; // fração do tempo comprado
  avgWin: number;
  avgLoss: number;
}

/** Simula posições já decididas sobre uma série (posição em i vale para o retorno i → i+1). */
export function simulate(closes: number[], pos: Array<0 | 1>, costs: CostModel, periodsPerYear: number): Metrics & { equity: number[] } {
  const cps = costPerSide(costs);
  let eq = 1, cur: 0 | 1 = 0, paid = 0, inBars = 0;
  const equity = [1], perRet: number[] = [];
  const tradeRets: number[] = [];
  let entryEq = 1;
  for (let i = 0; i < closes.length - 1; i++) {
    const want = pos[i];
    if (want !== cur) {
      const c = eq * cps;
      eq -= c;
      paid += c;
      if (want === 1) entryEq = eq;
      else tradeRets.push(eq / entryEq - 1);
      cur = want;
    }
    const r = closes[i] > 0 ? closes[i + 1] / closes[i] - 1 : 0;
    const before = eq;
    if (cur === 1) {
      eq *= 1 + r;
      inBars++;
    }
    perRet.push(before > 0 ? eq / before - 1 : 0);
    equity.push(eq);
  }
  if (cur === 1) { // fecha no fim (paga a saída) para não esconder custo
    const c = eq * cps;
    eq -= c;
    paid += c;
    tradeRets.push(eq / entryEq - 1);
    equity[equity.length - 1] = eq;
  }
  const wins = tradeRets.filter((x) => x > 0), losses = tradeRets.filter((x) => x <= 0);
  return {
    totalReturn: eq - 1,
    maxDrawdown: maxDrawdown(equity),
    winRate: tradeRets.length ? wins.length / tradeRets.length : 0,
    sharpe: sharpe(perRet, periodsPerYear),
    trades: tradeRets.length,
    costsPaid: paid,
    exposure: closes.length > 1 ? inBars / (closes.length - 1) : 0,
    avgWin: wins.length ? wins.reduce((a, b) => a + b, 0) / wins.length : 0,
    avgLoss: losses.length ? Math.abs(losses.reduce((a, b) => a + b, 0) / losses.length) : 0,
    equity,
  };
}

/** Buy-and-hold com os MESMOS custos (entra no início, sai no fim). */
export function buyAndHold(closes: number[], costs: CostModel, periodsPerYear: number): Metrics {
  const pos = closes.map(() => 1 as const);
  const { equity: _e, ...m } = simulate(closes, pos, costs, periodsPerYear);
  return m;
}

export interface BacktestReport {
  strategy: StrategyId;
  family: StrategyFamily;
  params: Record<string, number>;
  thesis: string;
  inSample: Metrics;
  outOfSample: Metrics;
  buyHoldOutOfSample: Metrics;
  /** Vantagem fora da amostra sobre o buy-and-hold, depois dos custos (fração). */
  edgeVsBuyHold: number;
  passed: boolean;
  rejectReasons: string[];
  /** Tamanho sugerido (fração da banca) por 1/4 de Kelly com teto de 2%, a partir do OOS. */
  kellyFraction: number;
  bars: { inSample: number; outOfSample: number };
  costs: CostModel;
}

export interface GateRules {
  minTradesOos: number;
  maxDrawdownOos: number;
  splitRatio: number;
}
export const DEFAULT_GATE: GateRules = { minTradesOos: 3, maxDrawdownOos: 0.35, splitRatio: 0.7 };

/** Walk-forward simples: escolhe parâmetros no in-sample (maior Sharpe), mede no out-of-sample. */
export function backtestStrategy(
  candles: Candle[], id: StrategyId, opts: { costs?: CostModel; periodsPerYear?: number; gate?: GateRules } = {},
): BacktestReport {
  const def = STRATEGIES[id];
  const costs = opts.costs ?? DEFAULT_COSTS;
  const ppy = opts.periodsPerYear ?? 365;
  const gate = opts.gate ?? DEFAULT_GATE;
  const closes = candles.map((c) => c.c);
  const split = Math.floor(closes.length * gate.splitRatio);
  const ins = closes.slice(0, split);
  let best: { params: Record<string, number>; m: Metrics } | null = null;
  for (const params of def.grid) {
    const { equity: _e, ...m } = simulate(ins, def.positions(ins, params), costs, ppy);
    if (!best || m.sharpe > best.m.sharpe) best = { params, m };
  }
  const params = best!.params;
  // posições no OOS calculadas com o histórico completo até cada ponto (aquecimento sem olhar o futuro)
  const fullPos = def.positions(closes, params);
  const oosCloses = closes.slice(split - 1);
  const oosPos = fullPos.slice(split - 1);
  const { equity: _e2, ...oos } = simulate(oosCloses, oosPos, costs, ppy);
  const bh = buyAndHold(oosCloses, costs, ppy);
  const edge = oos.totalReturn - bh.totalReturn;
  const reasons: string[] = [];
  if (closes.length < 120) reasons.push("insufficient_history");
  if (oos.trades < gate.minTradesOos) reasons.push("too_few_trades_oos");
  if (!(edge > 0)) reasons.push("does_not_beat_buy_and_hold_after_costs");
  if (!(oos.totalReturn > 0)) reasons.push("negative_oos_return_after_costs");
  if (oos.maxDrawdown > gate.maxDrawdownOos) reasons.push("drawdown_too_large");
  const passed = reasons.length === 0;
  return {
    strategy: id,
    family: def.family,
    params,
    thesis: def.thesis(params),
    inSample: best!.m,
    outOfSample: oos,
    buyHoldOutOfSample: bh,
    edgeVsBuyHold: edge,
    passed,
    rejectReasons: reasons,
    kellyFraction: passed ? fractionalKelly({ winRate: oos.winRate, avgWin: oos.avgWin, avgLoss: oos.avgLoss }) : 0,
    bars: { inSample: split, outOfSample: oosCloses.length },
    costs,
  };
}

export interface LadderRow {
  rank: number;
  strategy: StrategyId;
  family: StrategyFamily;
  edgeVsBuyHold: number;
  oosReturn: number;
  oosSharpe: number;
  passed: boolean;
}

/** Escada de pontuação: ordena candidatos pela vantagem fora da amostra depois dos custos. Reprovados vão para o fim. */
export function scoreLadder(reports: BacktestReport[]): LadderRow[] {
  return [...reports]
    .sort((a, b) => (a.passed === b.passed ? b.edgeVsBuyHold - a.edgeVsBuyHold : a.passed ? -1 : 1))
    .map((r, i) => ({
      rank: i + 1, strategy: r.strategy, family: r.family, edgeVsBuyHold: r.edgeVsBuyHold,
      oosReturn: r.outOfSample.totalReturn, oosSharpe: r.outOfSample.sharpe, passed: r.passed,
    }));
}

/**
 * "Previsão" de preço: só existe rotulada como ESTIMATIVA e com a precisão medida no histórico.
 * Modelo ingênuo e transparente: direção do próximo período = sinal da média móvel curta da diferença;
 * a precisão é a taxa de acerto desse mesmo modelo no out-of-sample (honesto, sem otimizar no teste).
 */
export function directionalEstimate(closes: number[], lookback = 5, splitRatio = 0.7): {
  label: "estimate";
  direction: "up" | "down" | "flat";
  backtestedHitRate: number | null;
  samples: number;
} {
  const pred = (i: number) => {
    if (i < lookback) return 0;
    const d = closes[i] - closes[i - lookback];
    return d > 0 ? 1 : d < 0 ? -1 : 0;
  };
  const split = Math.floor(closes.length * splitRatio);
  let hits = 0, n = 0;
  for (let i = Math.max(split, lookback); i < closes.length - 1; i++) {
    const p = pred(i);
    if (p === 0) continue;
    const real = Math.sign(closes[i + 1] - closes[i]);
    if (real === 0) continue;
    n++;
    if (real === p) hits++;
  }
  const last = pred(closes.length - 1);
  return { label: "estimate", direction: last > 0 ? "up" : last < 0 ? "down" : "flat", backtestedHitRate: n >= 20 ? hits / n : null, samples: n };
}
