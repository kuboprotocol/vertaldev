// Vertal Trade AI · Fase 6 · LABORATÓRIO v2 (flag VERTAL_TRADE_LAB_V2, desligado por padrão). Só pesquisa: nada opera.
//
// Estratégias novas (mesmo motor honesto de backtest.ts: custos nos dois lados, decisão em t vale para t → t+1):
//   bollinger_revert   reversão à média: compra abaixo da banda inferior, sai na média
//   trend_vol          tendência + filtro de volatilidade: comprado acima da média longa SÓ se a volatilidade recente estiver
//                      abaixo da mediana da própria história (evita entrar em pânico)
//   mtf_trend          multi-período: sinal no período menor, filtro de tendência num período MAIOR montado só com velas
//                      maiores já FECHADAS (sem olhar o futuro)
//   dca                compra fracionada (DCA): aportes iguais a cada k velas, comparada ao aporte único com os mesmos custos.
//                      Só COMPARAÇÃO: nunca vira "sinal" (ganhar do aporte único numa queda não é vantagem).
// Validação: walk-forward em janelas (parâmetro escolhido só no treino) + um trecho FINAL fora da amostra que nenhuma
// escolha viu. Porta honesta: só passa se, depois de taxas + deslizamento, ganhar do buy-and-hold no walk-forward E no
// trecho final, com operações suficientes e drawdown aceitável. Senão a resposta é "sem sinal".

import { buyAndHold, type CostModel, costPerSide, DEFAULT_COSTS, simulate } from "./backtest.ts";
import { type Candle, sma, std } from "./quant.ts";
import { wfBounds } from "./robustness.ts";

export type V2StrategyId = "bollinger_revert" | "trend_vol" | "mtf_trend" | "dca";
export const V2_ASSETS = ["BTC", "ETH", "SOL", "XLM", "CKB"] as const;
export const V2_INTERVALS: Record<number, number> = { 60: 8_760, 240: 2_190, 1440: 365 };

interface PosStrategy { id: Exclude<V2StrategyId, "dca">; family: "mean_reversion" | "trend_following"; grid: Array<Record<string, number>>; positions(c: number[], p: Record<string, number>): Array<0 | 1> }

const zeros = (n: number) => new Array(n).fill(0) as Array<0 | 1>;

/** Agrega fechamentos em blocos de `factor` e devolve, para cada índice, a SMA(n) das velas maiores já fechadas. */
export function higherTfSma(closes: number[], factor: number, n: number): Array<number | null> {
  const out: Array<number | null> = new Array(closes.length).fill(null);
  const htf: number[] = [];
  for (let i = 0; i < closes.length; i++) {
    if ((i + 1) % factor === 0) htf.push(closes[i]); // vela maior fecha no último fechamento do bloco
    if (htf.length >= n) out[i] = htf.slice(-n).reduce((a, b) => a + b, 0) / n;
  }
  return out;
}

/** Volatilidade realizada (desvio dos retornos) numa janela, só com dados até i. */
export function rollingVol(closes: number[], n: number): Array<number | null> {
  const r = closes.map((c, i) => (i === 0 || closes[i - 1] <= 0 ? 0 : c / closes[i - 1] - 1));
  return closes.map((_, i) => (i < n ? null : std(r.slice(i - n + 1, i + 1))));
}

export const V2_STRATEGIES: Record<Exclude<V2StrategyId, "dca">, PosStrategy> = {
  bollinger_revert: {
    id: "bollinger_revert", family: "mean_reversion",
    grid: [{ n: 20, k: 2 }, { n: 20, k: 2.5 }, { n: 40, k: 2 }],
    positions(c, p) {
      const out = zeros(c.length);
      let pos: 0 | 1 = 0;
      for (let i = p.n; i < c.length; i++) {
        const w = c.slice(i - p.n + 1, i + 1);
        const m = w.reduce((a, b) => a + b, 0) / w.length, s = std(w);
        if (pos === 0 && s > 0 && c[i] < m - p.k * s) pos = 1;
        else if (pos === 1 && c[i] >= m) pos = 0;
        out[i] = pos;
      }
      return out;
    },
  },
  trend_vol: {
    id: "trend_vol", family: "trend_following",
    grid: [{ n: 50, v: 20 }, { n: 100, v: 20 }, { n: 30, v: 10 }],
    positions(c, p) {
      const m = sma(c, p.n), vol = rollingVol(c, p.v);
      const out = zeros(c.length);
      const seen: number[] = []; // sempre ordenado (inserção binária): mesma mediana, sem reordenar a cada vela
      for (let i = 0; i < c.length; i++) {
        const v = vol[i];
        if (v !== null) {
          let lo = 0, hi = seen.length;
          while (lo < hi) { const mid = (lo + hi) >> 1; if (seen[mid] <= v) lo = mid + 1; else hi = mid; }
          seen.splice(lo, 0, v);
        }
        const med = seen.length >= 10 ? seen[Math.floor(seen.length / 2)] : null;
        out[i] = m[i] !== null && v !== null && med !== null && c[i] > (m[i] as number) && v <= med ? 1 : 0;
      }
      return out;
    },
  },
  mtf_trend: {
    id: "mtf_trend", family: "trend_following",
    grid: [{ fast: 10, factor: 6, htf: 20 }, { fast: 20, factor: 6, htf: 10 }, { fast: 10, factor: 4, htf: 30 }],
    positions(c, p) {
      const f = sma(c, p.fast), h = higherTfSma(c, p.factor, p.htf);
      return c.map((x, i) => (f[i] !== null && h[i] !== null && x > (f[i] as number) && x > (h[i] as number) ? 1 : 0));
    },
  },
};

/** DCA: aportes iguais a cada `every` velas no trecho; cada compra paga custo de um lado; vende tudo no fim (paga a saída). */
export function simulateDca(closes: number[], every: number, costs: CostModel): { totalReturn: number; buys: number; costsPaid: number; equity: number[] } {
  const cps = costPerSide(costs);
  const slots = Math.max(1, Math.floor((closes.length - 1) / every));
  const per = 1 / slots;
  let cash = 1, units = 0, paid = 0, buys = 0;
  const equity: number[] = [];
  for (let i = 0; i < closes.length; i++) {
    if (i % every === 0 && buys < slots && cash > 1e-12) {
      const spend = Math.min(per, cash);
      const fee = spend * cps;
      units += (spend - fee) / closes[i];
      cash -= spend; paid += fee; buys++;
    }
    equity.push(cash + units * closes[i]);
  }
  const exitFee = units * closes[closes.length - 1] * cps;
  paid += exitFee;
  const final = cash + units * closes[closes.length - 1] - exitFee;
  equity[equity.length - 1] = final;
  return { totalReturn: final - 1, buys, costsPaid: paid, equity };
}

export interface V2Window { index: number; params: Record<string, number>; oosReturn: number; buyHoldReturn: number; edge: number; trades: number; maxDrawdown: number; beat: boolean }
export interface V2Report {
  strategy: V2StrategyId; family: string; windows: V2Window[];
  walkForward: { compounded: number; buyHoldCompounded: number; windowsBeat: number; windows: number; trades: number };
  holdout: { params: Record<string, number>; return: number; buyHold: number; edge: number; trades: number; maxDrawdown: number; bars: number };
  excess: { bars: number; tStat: number };
  passed: boolean; rejectReasons: string[];
}
export interface V2Gate { minWindowWinShare: number; minTrades: number; maxDrawdown: number; holdoutFrac: number; windows: number; minExcessT: number }
/**
 * minExcessT: estatística t do retorno EXCEDENTE por vela (estratégia − buy-and-hold, depois dos custos) somando as janelas
 * do walk-forward e o trecho final. 2,0 ≈ 2,3% de chance (unilateral) de sorte passar por estratégia; somado às outras exigências, passeios aleatórios não passam.
 */
export const DEFAULT_V2_GATE: V2Gate = { minWindowWinShare: 0.75, minTrades: 6, maxDrawdown: 0.4, holdoutFrac: 0.2, windows: 4, minExcessT: 2.0 };

/** Retornos por vela de uma curva de capital. */
const perBar = (eq: number[]) => eq.slice(1).map((v, i) => (eq[i] > 0 ? v / eq[i] - 1 : 0));
export function tStat(x: number[]): number {
  if (x.length < 20) return 0;
  const m = x.reduce((a, b) => a + b, 0) / x.length, s = std(x);
  return s > 0 ? (m / s) * Math.sqrt(x.length) : 0;
}

const compound = (xs: number[]) => xs.reduce((a, x) => a * (1 + x), 1) - 1;

/**
 * As posições das estratégias são causais (a vela i só usa dados até i), então calcular uma vez na série inteira e
 * cortar dá o mesmo resultado que recalcular em cada prefixo — e cabe no limite de CPU da função (antes: 546).
 */
type PosCache = (p: Record<string, number>) => Array<0 | 1>;
function posCache(def: PosStrategy, closes: number[]): PosCache {
  const m = new Map<string, Array<0 | 1>>();
  return (p) => { const k = JSON.stringify(p); let v = m.get(k); if (!v) { v = def.positions(closes, p); m.set(k, v); } return v; };
}

function pick(def: PosStrategy, closes: number[], end: number, costs: CostModel, ppy: number, pos: PosCache = posCache(def, closes)) {
  const ins = closes.slice(0, end);
  let best: { p: Record<string, number>; s: number } | null = null;
  for (const p of def.grid) {
    const s = simulate(ins, pos(p).slice(0, end), costs, ppy).sharpe;
    if (!best || s > best.s) best = { p, s };
  }
  return best!.p;
}

function evalSlice(def: PosStrategy, closes: number[], params: Record<string, number>, from: number, to: number, costs: CostModel, ppy: number, cache: PosCache = posCache(def, closes)) {
  const pos = cache(params).slice(from - 1, to);
  const c = closes.slice(from - 1, to);
  const m = simulate(c, pos, costs, ppy), bh = buyAndHold(c, costs, ppy);
  const bhEq = simulate(c, c.map(() => 1 as const), costs, ppy).equity;
  const sr = perBar(m.equity), br = perBar(bhEq);
  return { m, bh, bars: c.length, excess: sr.map((x, i) => x - br[i]) };
}

export function runV2Strategy(candles: Candle[], id: V2StrategyId, o: { costs?: CostModel; periodsPerYear?: number; gate?: Partial<V2Gate> } = {}): V2Report {
  const costs = o.costs ?? DEFAULT_COSTS, ppy = o.periodsPerYear ?? 365, gate = { ...DEFAULT_V2_GATE, ...(o.gate ?? {}) };
  const closes = candles.map((c) => c.c);
  const n = closes.length;
  const holdStart = Math.floor(n * (1 - gate.holdoutFrac));
  const reasons: string[] = [];
  if (n < 200) reasons.push("insufficient_history");
  const windows: V2Window[] = [];
  const excess: number[] = [];
  let holdout: V2Report["holdout"];
  if (id === "dca") {
    // DCA não tem parâmetro escolhido no passado além do intervalo fixo; comparamos com aporte único (buy-and-hold)
    const every = Math.max(1, Math.round(ppy / 52)); // ~semanal
    for (const [i, b] of wfBounds(holdStart, gate.windows).entries()) {
      const c = closes.slice(b.trainEnd - 1, b.testEnd);
      const d = simulateDca(c, every, costs), bh = buyAndHold(c, costs, ppy);
      excess.push(...dcaExcess(c, d.equity, costs, ppy));
      windows.push({ index: i, params: { every }, oosReturn: d.totalReturn, buyHoldReturn: bh.totalReturn, edge: d.totalReturn - bh.totalReturn, trades: d.buys, maxDrawdown: mdd(d.equity), beat: d.totalReturn > bh.totalReturn });
    }
    const hc = closes.slice(holdStart - 1);
    const d = simulateDca(hc, every, costs), bh = buyAndHold(hc, costs, ppy);
    excess.push(...dcaExcess(hc, d.equity, costs, ppy));
    holdout = { params: { every }, return: d.totalReturn, buyHold: bh.totalReturn, edge: d.totalReturn - bh.totalReturn, trades: d.buys, maxDrawdown: mdd(d.equity), bars: hc.length };
  } else {
    const def = V2_STRATEGIES[id];
    const cache = posCache(def, closes);
    for (const [i, b] of wfBounds(holdStart, gate.windows).entries()) {
      const params = pick(def, closes, b.trainEnd, costs, ppy, cache);
      const { m, bh, excess: ex } = evalSlice(def, closes, params, b.trainEnd, b.testEnd, costs, ppy, cache);
      excess.push(...ex);
      windows.push({ index: i, params, oosReturn: m.totalReturn, buyHoldReturn: bh.totalReturn, edge: m.totalReturn - bh.totalReturn, trades: m.trades, maxDrawdown: m.maxDrawdown, beat: m.totalReturn > bh.totalReturn });
    }
    const params = pick(def, closes, holdStart, costs, ppy, cache); // escolhido sem ver o trecho final
    const { m, bh, bars, excess: ex } = evalSlice(def, closes, params, holdStart, n, costs, ppy, cache);
    excess.push(...ex);
    holdout = { params, return: m.totalReturn, buyHold: bh.totalReturn, edge: m.totalReturn - bh.totalReturn, trades: m.trades, maxDrawdown: m.maxDrawdown, bars };
  }
  const wf = {
    compounded: compound(windows.map((w) => w.oosReturn)), buyHoldCompounded: compound(windows.map((w) => w.buyHoldReturn)),
    windowsBeat: windows.filter((w) => w.beat).length, windows: windows.length, trades: windows.reduce((a, w) => a + w.trades, 0),
  };
  if (!windows.length) reasons.push("too_few_windows");
  if (windows.length && wf.windowsBeat / windows.length < gate.minWindowWinShare) reasons.push("loses_to_buy_and_hold_in_most_windows");
  if (!(wf.compounded > wf.buyHoldCompounded)) reasons.push("walk_forward_does_not_beat_buy_and_hold_after_costs");
  if (!(holdout.edge > 0)) reasons.push("final_out_of_sample_does_not_beat_buy_and_hold");
  if (!(holdout.return > 0)) reasons.push("final_out_of_sample_negative");
  if (wf.trades + holdout.trades < gate.minTrades) reasons.push("too_few_trades");
  if (Math.max(holdout.maxDrawdown, ...windows.map((w) => w.maxDrawdown), 0) > gate.maxDrawdown) reasons.push("drawdown_too_large");
  const t = tStat(excess);
  if (t < gate.minExcessT) reasons.push("edge_not_statistically_significant");
  // DCA não é sinal de entrada: ganha do aporte único quando o preço cai (em passeios aleatórios sintéticos "passava" 2 em 80).
  // Fica só como COMPARAÇÃO (números completos), nunca como "sinal".
  if (id === "dca") reasons.push("comparison_only_not_a_signal");
  return { excess: { bars: excess.length, tStat: Math.round(t * 100) / 100 }, strategy: id, family: id === "dca" ? "accumulation" : V2_STRATEGIES[id].family, windows, walkForward: wf, holdout, passed: reasons.length === 0, rejectReasons: reasons };
}

function dcaExcess(c: number[], dcaEq: number[], costs: CostModel, ppy: number): number[] {
  const bhEq = simulate(c, c.map(() => 1 as const), costs, ppy).equity;
  const a = perBar(dcaEq), b = perBar(bhEq);
  return a.map((x, i) => x - (b[i] ?? 0));
}

function mdd(eq: number[]): number {
  let peak = -Infinity, dd = 0;
  for (const v of eq) { peak = Math.max(peak, v); if (peak > 0) dd = Math.max(dd, (peak - v) / peak); }
  return dd;
}

export interface V2Cell { asset: string; interval: number; source: string | null; bars: number; reports: V2Report[]; verdict: "signal" | "no_signal" | "no_data"; best: V2StrategyId | null }

export function v2Cell(asset: string, interval: number, source: string | null, candles: Candle[], strategies?: V2StrategyId[], costs?: CostModel): V2Cell {
  if (candles.length < 200) return { asset, interval, source, bars: candles.length, reports: [], verdict: "no_data", best: null };
  const ids = (strategies?.length ? strategies : (["bollinger_revert", "trend_vol", "mtf_trend", "dca"] as V2StrategyId[]));
  const reports = ids.map((id) => runV2Strategy(candles, id, { costs, periodsPerYear: V2_INTERVALS[interval] ?? 365 }));
  const passed = reports.filter((r) => r.passed).sort((a, b) => b.holdout.edge - a.holdout.edge);
  return { asset, interval, source, bars: candles.length, reports, verdict: passed.length ? "signal" : "no_signal", best: passed[0]?.strategy ?? null };
}
