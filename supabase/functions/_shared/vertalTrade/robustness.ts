// Vertal Trade AI · Fase 4 · LABORATÓRIO DE ROBUSTEZ (flag VERTAL_TRADE_ROBUSTNESS_LAB, desligado por padrão). Puro.
//
// A porta da Fase 1/3 olhava UM corte (70% treino / 30% teste). Aqui a estratégia só passa se continuar boa em VÁRIAS
// janelas walk-forward (ancoradas: treina em tudo até o início da janela, testa na janela seguinte, nunca olha o futuro),
// depois dos custos dos dois lados, contra o buy-and-hold que também paga custos. Além disso:
//   - sensibilidade de parâmetros: todos os parâmetros da grade medidos nas mesmas janelas (resultado que só existe com
//     UM parâmetro é sinal de sobreajuste);
//   - Monte Carlo das operações (bootstrap com semente fixa): distribuição do retorno e da queda máxima;
//   - Sharpe deflacionado (Bailey & López de Prado, 2014): probabilidade de o Sharpe ser real depois de descontar
//     quantas variações testamos (estratégias × parâmetros), a assimetria e a curtose dos retornos.
// Nada aqui promete retorno: são medidas do passado, com custos, para REPROVAR o que não se sustenta.

import { buyAndHold, type CostModel, DEFAULT_COSTS, simulate, STRATEGIES, type StrategyId } from "./backtest.ts";
import { mean, std, type Candle } from "./quant.ts";

export interface RobustGate {
  /** Fração mínima de janelas walk-forward em que a estratégia bate o buy-and-hold depois dos custos. */
  minWindowWinShare: number;
  /** Retorno composto das janelas OOS precisa ser > buy-and-hold composto das mesmas janelas. */
  requireCompoundedEdge: true;
  /** Probabilidade mínima do Sharpe deflacionado. */
  minDeflatedSharpeProb: number;
  /** Queda máxima no percentil 95 do Monte Carlo (pior caso razoável). */
  maxMcDrawdownP95: number;
  /** Mínimo de operações somando todas as janelas. */
  minTotalTrades: number;
}
export const DEFAULT_ROBUST_GATE: RobustGate = { minWindowWinShare: 0.6, requireCompoundedEdge: true, minDeflatedSharpeProb: 0.9, maxMcDrawdownP95: 0.45, minTotalTrades: 6 };

export interface WfWindow {
  index: number;
  trainBars: number;
  testBars: number;
  from: number;
  to: number;
  params: Record<string, number>;
  oosReturn: number;
  buyHoldReturn: number;
  edge: number;
  sharpe: number;
  maxDrawdown: number;
  trades: number;
  beat: boolean;
}

export interface SensitivityRow { params: Record<string, number>; compounded: number; buyHoldCompounded: number; windowsBeat: number; windows: number }

export interface MonteCarlo { runs: number; trades: number; returnP5: number; returnP50: number; returnP95: number; drawdownP50: number; drawdownP95: number; probLoss: number }

export interface RobustReport {
  strategy: StrategyId;
  windows: WfWindow[];
  compounded: number;
  buyHoldCompounded: number;
  windowWinShare: number;
  totalTrades: number;
  sharpe: number;
  deflatedSharpe: { sr: number; srBenchmark: number; prob: number; trials: number; observations: number };
  sensitivity: SensitivityRow[];
  /** Fração dos parâmetros da grade que também bateram o buy-and-hold composto (1 = robusto ao parâmetro). */
  paramStability: number;
  monteCarlo: MonteCarlo;
  passed: boolean;
  rejectReasons: string[];
}

export interface RobustRun {
  bars: number;
  windows: number;
  costs: CostModel;
  gate: RobustGate;
  reports: RobustReport[];
  passedCount: number;
  bestPassed: StrategyId | null;
  /** Variações testadas nesta série (estratégias × parâmetros) — entra no Sharpe deflacionado. */
  trials: number;
}

// ───────────────────────── estatística ─────────────────────────

/** CDF da normal padrão (Abramowitz–Stegun 7.1.26, erro < 1,5e-7). */
export function normCdf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

/** Inversa da normal padrão (Acklam). */
export function normInv(p: number): number {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const lo = 0.02425, hi = 1 - lo;
  if (p < lo) { const q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > hi) { const q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  const q = p - 0.5, r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

export function skewKurt(x: number[]): { skew: number; kurt: number } {
  const m = mean(x), s = std(x);
  if (x.length < 3 || !(s > 0)) return { skew: 0, kurt: 3 };
  const n = x.length;
  const skew = x.reduce((a, v) => a + ((v - m) / s) ** 3, 0) / n;
  const kurt = x.reduce((a, v) => a + ((v - m) / s) ** 4, 0) / n;
  return { skew, kurt };
}

/**
 * Sharpe deflacionado (por período, não anualizado). srTrials = variância dos Sharpes das variações testadas.
 * SR0 = sqrt(V) · ((1−γ)·Z⁻¹(1−1/N) + γ·Z⁻¹(1−1/(N·e))), γ = 0,5772 (Euler–Mascheroni).
 * PSR = Φ( (SR − SR0)·sqrt(T−1) / sqrt(1 − skew·SR + (kurt−1)/4·SR²) ).
 */
export function deflatedSharpe(periodReturns: number[], trialSharpes: number[]): { sr: number; srBenchmark: number; prob: number; trials: number; observations: number } {
  const T = periodReturns.length;
  const s = std(periodReturns);
  const sr = s > 0 ? mean(periodReturns) / s : 0;
  const N = Math.max(1, trialSharpes.length);
  const v = trialSharpes.length > 1 ? std(trialSharpes) ** 2 : 0;
  const g = 0.5772156649;
  const sr0 = N > 1 ? Math.sqrt(v) * ((1 - g) * normInv(1 - 1 / N) + g * normInv(1 - 1 / (N * Math.E))) : 0;
  const { skew, kurt } = skewKurt(periodReturns);
  const den = 1 - skew * sr + ((kurt - 1) / 4) * sr * sr;
  const prob = T > 2 && den > 0 ? normCdf(((sr - sr0) * Math.sqrt(T - 1)) / Math.sqrt(den)) : 0;
  return { sr, srBenchmark: sr0, prob: Number.isFinite(prob) ? prob : 0, trials: N, observations: T };
}

/** Gerador com semente (mulberry32): o mesmo pedido dá o mesmo Monte Carlo (auditável). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pct = (sorted: number[], p: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))))] : 0);

/** Bootstrap das operações (com reposição): retorno final e queda máxima de cada caminho. */
export function monteCarloTrades(tradeRets: number[], runs = 1000, seed = 20261209): MonteCarlo {
  const n = tradeRets.length;
  if (!n) return { runs: 0, trades: 0, returnP5: 0, returnP50: 0, returnP95: 0, drawdownP50: 0, drawdownP95: 0, probLoss: 0 };
  const rnd = seeded(seed);
  const finals: number[] = [], dds: number[] = [];
  for (let r = 0; r < runs; r++) {
    let eq = 1, peak = 1, dd = 0;
    for (let i = 0; i < n; i++) {
      eq *= 1 + tradeRets[Math.floor(rnd() * n)];
      if (eq > peak) peak = eq;
      dd = Math.max(dd, 1 - eq / peak);
    }
    finals.push(eq - 1);
    dds.push(dd);
  }
  finals.sort((a, b) => a - b);
  dds.sort((a, b) => a - b);
  return { runs, trades: n, returnP5: pct(finals, 0.05), returnP50: pct(finals, 0.5), returnP95: pct(finals, 0.95), drawdownP50: pct(dds, 0.5), drawdownP95: pct(dds, 0.95), probLoss: finals.filter((x) => x < 0).length / runs };
}

// ───────────────────────── walk-forward ─────────────────────────

/** Retornos de cada operação, já com o custo de entrada E o de saída (mais rígido que o simulate, que mede a saída). */
export function tradeReturns(closes: number[], pos: Array<0 | 1>, costs: CostModel): number[] {
  const cps = (costs.vertalFeeBps + costs.venueFeeBps + costs.slippageBps) / 10_000;
  const out: number[] = [];
  let cur: 0 | 1 = 0, eq = 1, entry = 1;
  for (let i = 0; i < closes.length - 1; i++) {
    if (pos[i] !== cur) {
      if (pos[i] === 1) entry = eq; // antes do custo de entrada: o retorno da operação paga entrada E saída
      eq *= 1 - cps;
      if (pos[i] === 0) out.push(eq / entry - 1);
      cur = pos[i];
    }
    if (cur === 1 && closes[i] > 0) eq *= closes[i + 1] / closes[i];
  }
  if (cur === 1) { eq *= 1 - cps; out.push(eq / entry - 1); }
  return out;
}

function perPeriod(equity: number[]): number[] {
  const r: number[] = [];
  for (let i = 1; i < equity.length; i++) r.push(equity[i - 1] > 0 ? equity[i] / equity[i - 1] - 1 : 0);
  return r;
}

/** Fronteiras das janelas: treino inicial = minTrain barras; o resto dividido em k janelas de teste iguais. */
export function wfBounds(n: number, k: number, minTrainFrac = 0.4): Array<{ trainEnd: number; testEnd: number }> {
  const start = Math.floor(n * minTrainFrac);
  const size = Math.floor((n - start) / k);
  if (size < 20) return [];
  const out: Array<{ trainEnd: number; testEnd: number }> = [];
  for (let i = 0; i < k; i++) out.push({ trainEnd: start + i * size, testEnd: i === k - 1 ? n : start + (i + 1) * size });
  return out;
}

interface WfPiece { window: WfWindow; periodRets: number[]; tradeRets: number[] }

function runWindow(closes: number[], id: StrategyId, params: Record<string, number>, b: { trainEnd: number; testEnd: number }, costs: CostModel, ppy: number, index: number, t: number[]): WfPiece {
  const fullPos = STRATEGIES[id].positions(closes.slice(0, b.testEnd), params);
  const oosC = closes.slice(b.trainEnd - 1, b.testEnd);
  const oosP = fullPos.slice(b.trainEnd - 1, b.testEnd);
  const m = simulate(oosC, oosP, costs, ppy);
  const bh = buyAndHold(oosC, costs, ppy);
  return {
    window: {
      index, trainBars: b.trainEnd, testBars: oosC.length, from: t[b.trainEnd - 1] ?? 0, to: t[b.testEnd - 1] ?? 0, params,
      oosReturn: m.totalReturn, buyHoldReturn: bh.totalReturn, edge: m.totalReturn - bh.totalReturn, sharpe: m.sharpe, maxDrawdown: m.maxDrawdown,
      trades: m.trades, beat: m.totalReturn - bh.totalReturn > 0,
    },
    periodRets: perPeriod(m.equity),
    tradeRets: tradeReturns(oosC, oosP, costs),
  };
}

/** Escolhe o parâmetro SÓ no treino da janela (maior Sharpe), como na Fase 1. */
function pickParams(closes: number[], id: StrategyId, trainEnd: number, costs: CostModel, ppy: number): Record<string, number> {
  const ins = closes.slice(0, trainEnd);
  let best: { p: Record<string, number>; s: number } | null = null;
  for (const p of STRATEGIES[id].grid) {
    const s = simulate(ins, STRATEGIES[id].positions(ins, p), costs, ppy).sharpe;
    if (!best || s > best.s) best = { p, s };
  }
  return best!.p;
}

export interface RobustOptions { windows?: number; costs?: CostModel; periodsPerYear?: number; strategies?: StrategyId[]; gate?: Partial<RobustGate>; mcRuns?: number; seed?: number }

export function runRobustness(candles: Candle[], o: RobustOptions = {}): RobustRun {
  const costs = o.costs ?? DEFAULT_COSTS;
  const ppy = o.periodsPerYear ?? 365;
  const k = Math.min(8, Math.max(3, Math.floor(Number(o.windows) || 5)));
  const gate: RobustGate = { ...DEFAULT_ROBUST_GATE, ...(o.gate ?? {}) };
  // a porta só pode ficar MAIS rígida que o padrão
  gate.minWindowWinShare = Math.max(DEFAULT_ROBUST_GATE.minWindowWinShare, gate.minWindowWinShare);
  gate.minDeflatedSharpeProb = Math.max(DEFAULT_ROBUST_GATE.minDeflatedSharpeProb, gate.minDeflatedSharpeProb);
  gate.maxMcDrawdownP95 = Math.min(DEFAULT_ROBUST_GATE.maxMcDrawdownP95, gate.maxMcDrawdownP95);
  gate.minTotalTrades = Math.max(DEFAULT_ROBUST_GATE.minTotalTrades, gate.minTotalTrades);
  const ids = (o.strategies?.length ? o.strategies : (Object.keys(STRATEGIES) as StrategyId[])).filter((s) => STRATEGIES[s]);
  const closes = candles.map((c) => c.c);
  const t = candles.map((c) => c.t);
  const bounds = wfBounds(closes.length, k);
  const trials = ids.reduce((a, id) => a + STRATEGIES[id].grid.length, 0);
  if (!bounds.length) return { bars: closes.length, windows: 0, costs, gate, reports: [], passedCount: 0, bestPassed: null, trials };

  // Sharpe (por período) de TODAS as variações testadas, no período walk-forward inteiro — base do Sharpe deflacionado.
  const allTrialSharpes: number[] = [];
  const sensByStrategy = new Map<StrategyId, SensitivityRow[]>();
  for (const id of ids) {
    const rows: SensitivityRow[] = [];
    for (const p of STRATEGIES[id].grid) {
      const pieces = bounds.map((b, i) => runWindow(closes, id, p, b, costs, ppy, i, t));
      const rets = pieces.flatMap((x) => x.periodRets);
      const s = std(rets);
      allTrialSharpes.push(s > 0 ? mean(rets) / s : 0);
      rows.push({
        params: p,
        compounded: pieces.reduce((a, x) => a * (1 + x.window.oosReturn), 1) - 1,
        buyHoldCompounded: pieces.reduce((a, x) => a * (1 + x.window.buyHoldReturn), 1) - 1,
        windowsBeat: pieces.filter((x) => x.window.beat).length,
        windows: pieces.length,
      });
    }
    sensByStrategy.set(id, rows);
  }

  const reports: RobustReport[] = ids.map((id, si) => {
    const pieces = bounds.map((b, i) => runWindow(closes, id, pickParams(closes, id, b.trainEnd, costs, ppy), b, costs, ppy, i, t));
    const windows = pieces.map((x) => x.window);
    const periodRets = pieces.flatMap((x) => x.periodRets);
    const trades = pieces.flatMap((x) => x.tradeRets);
    const compounded = windows.reduce((a, w) => a * (1 + w.oosReturn), 1) - 1;
    const bhC = windows.reduce((a, w) => a * (1 + w.buyHoldReturn), 1) - 1;
    const share = windows.filter((w) => w.beat).length / windows.length;
    const totalTrades = windows.reduce((a, w) => a + w.trades, 0);
    const s = std(periodRets);
    const sharpe = s > 0 ? (mean(periodRets) / s) * Math.sqrt(ppy) : 0;
    const dsr = deflatedSharpe(periodRets, allTrialSharpes);
    const sens = sensByStrategy.get(id) ?? [];
    const stability = sens.length ? sens.filter((r) => r.compounded > r.buyHoldCompounded).length / sens.length : 0;
    const mc = monteCarloTrades(trades, o.mcRuns ?? 1000, (o.seed ?? 20261209) + si);
    const reasons: string[] = [];
    if (totalTrades < gate.minTotalTrades) reasons.push("too_few_trades_walk_forward");
    if (share < gate.minWindowWinShare) reasons.push("does_not_beat_buy_and_hold_in_enough_windows");
    if (!(compounded > bhC)) reasons.push("compounded_walk_forward_below_buy_and_hold");
    if (!(compounded > 0)) reasons.push("negative_walk_forward_return_after_costs");
    if (dsr.prob < gate.minDeflatedSharpeProb) reasons.push("deflated_sharpe_not_significant");
    if (mc.drawdownP95 > gate.maxMcDrawdownP95) reasons.push("monte_carlo_drawdown_too_large");
    if (stability < 0.5) reasons.push("parameter_sensitive");
    return {
      strategy: id, windows, compounded, buyHoldCompounded: bhC, windowWinShare: share, totalTrades, sharpe, deflatedSharpe: dsr,
      sensitivity: sens, paramStability: stability, monteCarlo: mc, passed: reasons.length === 0, rejectReasons: reasons,
    };
  });
  const passed = reports.filter((r) => r.passed).sort((a, b) => (b.compounded - b.buyHoldCompounded) - (a.compounded - a.buyHoldCompounded));
  return { bars: closes.length, windows: bounds.length, costs, gate, reports, passedCount: passed.length, bestPassed: passed[0]?.strategy ?? null, trials };
}

/** Resumo de vários ativos × períodos: estratégia "robusta" = passou em pelo menos 2/3 das séries testadas. */
export interface MatrixCell { asset: string; interval: number; source: string; bars: number; passed: StrategyId[]; error?: string }
export function summarizeMatrix(cells: MatrixCell[]): Array<{ strategy: StrategyId; passedIn: number; tested: number; robust: boolean }> {
  const tested = cells.filter((c) => !c.error && c.bars > 0).length;
  return (Object.keys(STRATEGIES) as StrategyId[]).map((s) => {
    const passedIn = cells.filter((c) => c.passed.includes(s)).length;
    return { strategy: s, passedIn, tested, robust: tested >= 2 && passedIn / tested >= 2 / 3 };
  });
}
