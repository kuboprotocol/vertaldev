// Vertal Trade AI · ferramentas quantitativas puras (sem rede): indicadores, regime (HMM de 2 estados + Hurst),
// Kelly fracionado e métricas verificáveis. Tudo determinístico e testado. Nada aqui promete retorno.

export interface Candle { t: number; o: number; h: number; l: number; c: number; v: number }

export function returns(closes: number[]): number[] {
  const r: number[] = [];
  for (let i = 1; i < closes.length; i++) r.push(closes[i - 1] > 0 ? closes[i] / closes[i - 1] - 1 : 0);
  return r;
}

export function logReturns(closes: number[]): number[] {
  const r: number[] = [];
  for (let i = 1; i < closes.length; i++) r.push(closes[i - 1] > 0 && closes[i] > 0 ? Math.log(closes[i] / closes[i - 1]) : 0);
  return r;
}

export const mean = (x: number[]) => (x.length ? x.reduce((a, b) => a + b, 0) / x.length : 0);
export function std(x: number[]): number {
  if (x.length < 2) return 0;
  const m = mean(x);
  return Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1));
}

export function sma(x: number[], n: number): Array<number | null> {
  const out: Array<number | null> = [];
  let s = 0;
  for (let i = 0; i < x.length; i++) {
    s += x[i];
    if (i >= n) s -= x[i - n];
    out.push(i >= n - 1 ? s / n : null);
  }
  return out;
}

/** RSI de Wilder. */
export function rsi(closes: number[], n = 14): Array<number | null> {
  const out: Array<number | null> = closes.map(() => null);
  if (closes.length <= n) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gain += d; else loss -= d;
  }
  gain /= n; loss /= n;
  out[n] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = n + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

// ───────────────────────────── Hurst (R/S) ─────────────────────────────

/**
 * Expoente de Hurst por análise R/S em janelas de tamanhos crescentes.
 * H > 0,55 ≈ tendência persistente (seguir tendência); H < 0,45 ≈ reversão à média; perto de 0,5 ≈ passeio aleatório.
 */
export function hurst(series: number[]): number | null {
  const r = logReturns(series);
  if (r.length < 32) return null;
  const sizes: number[] = [];
  for (let n = 8; n <= Math.floor(r.length / 2); n = Math.floor(n * 1.6)) sizes.push(n);
  const xs: number[] = [], ys: number[] = [];
  for (const n of sizes) {
    const rs: number[] = [];
    for (let start = 0; start + n <= r.length; start += n) {
      const w = r.slice(start, start + n);
      const m = mean(w);
      let cum = 0, mx = -Infinity, mn = Infinity;
      for (const v of w) {
        cum += v - m;
        mx = Math.max(mx, cum);
        mn = Math.min(mn, cum);
      }
      const s = std(w);
      if (s > 0) rs.push((mx - mn) / s);
    }
    if (rs.length) {
      xs.push(Math.log(n));
      ys.push(Math.log(mean(rs)));
    }
  }
  if (xs.length < 2) return null;
  const mx = mean(xs), my = mean(ys);
  let num = 0, den = 0;
  for (let i = 0; i < xs.length; i++) {
    num += (xs[i] - mx) * (ys[i] - my);
    den += (xs[i] - mx) ** 2;
  }
  return den > 0 ? num / den : null;
}

// ───────────────────────────── HMM gaussiano de 2 estados ─────────────────────────────

export interface HmmFit {
  /** Estado 0 = "chop" (volatilidade/|média| menor razão), estado 1 = "trend" (|média|/vol maior). */
  means: [number, number];
  stds: [number, number];
  trans: [[number, number], [number, number]];
  /** Probabilidade filtrada do último ponto estar em "trend". */
  pTrendLast: number;
  states: Array<0 | 1>;
  iterations: number;
}

const gauss = (x: number, m: number, s: number) => Math.exp(-0.5 * ((x - m) / s) ** 2) / (s * Math.sqrt(2 * Math.PI));

/**
 * Baum-Welch (EM) num HMM gaussiano de 2 estados sobre retornos, seguido de Viterbi.
 * Inicialização determinística (por quantis de |retorno|) para o resultado ser reprodutível nos testes.
 */
export function fitHmm2(obs: number[], maxIter = 50): HmmFit | null {
  const T = obs.length;
  if (T < 30) return null;
  const sorted = [...obs].sort((a, b) => Math.abs(a) - Math.abs(b));
  const lo = sorted.slice(0, Math.floor(T / 2)), hi = sorted.slice(Math.floor(T / 2));
  let mu: [number, number] = [mean(lo), mean(hi)];
  let sd: [number, number] = [Math.max(std(lo), 1e-6), Math.max(std(hi), 1e-6)];
  let A: [[number, number], [number, number]] = [[0.9, 0.1], [0.1, 0.9]];
  let pi: [number, number] = [0.5, 0.5];
  let it = 0;
  let gamma: number[][] = [];
  for (; it < maxIter; it++) {
    // forward (escalado)
    const alpha: number[][] = [], c: number[] = [];
    for (let t = 0; t < T; t++) {
      const b = [gauss(obs[t], mu[0], sd[0]) + 1e-300, gauss(obs[t], mu[1], sd[1]) + 1e-300];
      const a = t === 0 ? [pi[0] * b[0], pi[1] * b[1]]
        : [(alpha[t - 1][0] * A[0][0] + alpha[t - 1][1] * A[1][0]) * b[0], (alpha[t - 1][0] * A[0][1] + alpha[t - 1][1] * A[1][1]) * b[1]];
      const s = a[0] + a[1];
      c.push(s);
      alpha.push([a[0] / s, a[1] / s]);
    }
    const beta: number[][] = new Array(T);
    beta[T - 1] = [1, 1];
    for (let t = T - 2; t >= 0; t--) {
      const b = [gauss(obs[t + 1], mu[0], sd[0]) + 1e-300, gauss(obs[t + 1], mu[1], sd[1]) + 1e-300];
      beta[t] = [
        (A[0][0] * b[0] * beta[t + 1][0] + A[0][1] * b[1] * beta[t + 1][1]) / c[t + 1],
        (A[1][0] * b[0] * beta[t + 1][0] + A[1][1] * b[1] * beta[t + 1][1]) / c[t + 1],
      ];
    }
    gamma = alpha.map((a, t) => {
      const g = [a[0] * beta[t][0], a[1] * beta[t][1]];
      const s = g[0] + g[1] || 1;
      return [g[0] / s, g[1] / s];
    });
    const xi = [[0, 0], [0, 0]];
    for (let t = 0; t < T - 1; t++) {
      const b = [gauss(obs[t + 1], mu[0], sd[0]) + 1e-300, gauss(obs[t + 1], mu[1], sd[1]) + 1e-300];
      let s = 0;
      const m = [[0, 0], [0, 0]];
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
        m[i][j] = alpha[t][i] * A[i][j] * b[j] * beta[t + 1][j];
        s += m[i][j];
      }
      for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) xi[i][j] += m[i][j] / (s || 1);
    }
    const newA: [[number, number], [number, number]] = [[0, 0], [0, 0]];
    for (let i = 0; i < 2; i++) {
      const row = xi[i][0] + xi[i][1] || 1;
      newA[i] = [xi[i][0] / row, xi[i][1] / row];
    }
    const newMu: [number, number] = [0, 0], newSd: [number, number] = [0, 0];
    for (let k = 0; k < 2; k++) {
      const w = gamma.reduce((a, g) => a + g[k], 0) || 1;
      newMu[k] = gamma.reduce((a, g, t) => a + g[k] * obs[t], 0) / w;
      newSd[k] = Math.max(Math.sqrt(gamma.reduce((a, g, t) => a + g[k] * (obs[t] - newMu[k]) ** 2, 0) / w), 1e-6);
    }
    const delta = Math.abs(newMu[0] - mu[0]) + Math.abs(newMu[1] - mu[1]) + Math.abs(newSd[0] - sd[0]) + Math.abs(newSd[1] - sd[1]);
    A = newA; mu = newMu; sd = newSd; pi = [gamma[0][0], gamma[0][1]];
    if (delta < 1e-9) break;
  }
  // "trend" = estado com maior |média|/desvio (deriva relevante em relação ao ruído)
  const score = (k: 0 | 1) => Math.abs(mu[k]) / sd[k];
  const trendIdx: 0 | 1 = score(1) >= score(0) ? 1 : 0;
  const map = (k: number): 0 | 1 => (k === trendIdx ? 1 : 0);
  // Viterbi
  const lg = (x: number) => Math.log(x + 1e-300);
  let dp = [lg(pi[0]) + lg(gauss(obs[0], mu[0], sd[0])), lg(pi[1]) + lg(gauss(obs[0], mu[1], sd[1]))];
  const back: number[][] = [];
  for (let t = 1; t < T; t++) {
    const nd = [0, 0], bk = [0, 0];
    for (let j = 0; j < 2; j++) {
      const a = dp[0] + lg(A[0][j]), b = dp[1] + lg(A[1][j]);
      bk[j] = a >= b ? 0 : 1;
      nd[j] = Math.max(a, b) + lg(gauss(obs[t], mu[j], sd[j]));
    }
    back.push(bk);
    dp = nd;
  }
  const path: number[] = new Array(T);
  path[T - 1] = dp[0] >= dp[1] ? 0 : 1;
  for (let t = T - 2; t >= 0; t--) path[t] = back[t][path[t + 1]];
  const o = (k: 0 | 1): 0 | 1 => (trendIdx === 1 ? k : (1 - k) as 0 | 1);
  return {
    means: [mu[o(0)], mu[o(1)]],
    stds: [sd[o(0)], sd[o(1)]],
    trans: [[A[o(0)][o(0)], A[o(0)][o(1)]], [A[o(1)][o(0)], A[o(1)][o(1)]]],
    pTrendLast: gamma[T - 1][trendIdx],
    states: path.map(map),
    iterations: it + 1,
  };
}

export type Regime = "trend" | "mean_reversion" | "random";

export interface RegimeReading {
  regime: Regime;
  hurst: number | null;
  pTrend: number | null;
  /** Família de estratégia preferida para este regime. */
  prefer: "trend_following" | "mean_reversion" | "stand_aside";
  reason: string;
}

/** Combina Hurst e HMM: os dois precisam concordar para sair de "random" (falha para o lado de ficar de fora). */
export function detectRegime(closes: number[]): RegimeReading {
  const h = hurst(closes);
  const fit = fitHmm2(logReturns(closes));
  const p = fit ? fit.pTrendLast : null;
  if (h !== null && p !== null) {
    if (h > 0.55 && p >= 0.6) return { regime: "trend", hurst: h, pTrend: p, prefer: "trend_following", reason: "hurst>0.55 & hmm_trend" };
    if (h < 0.45 && p <= 0.4) return { regime: "mean_reversion", hurst: h, pTrend: p, prefer: "mean_reversion", reason: "hurst<0.45 & hmm_chop" };
  }
  return { regime: "random", hurst: h, pTrend: p, prefer: "stand_aside", reason: h === null || p === null ? "insufficient_data" : "signals_disagree" };
}

// ───────────────────────────── Kelly fracionado ─────────────────────────────

/**
 * Kelly para aposta binária com ganho médio W e perda média L (frações) e taxa de acerto p:
 *   f* = p/L − (1−p)/W. Usamos 1/4 de Kelly e teto rígido de 2% da banca. Edge ≤ 0 → 0.
 */
export function fractionalKelly(p: { winRate: number; avgWin: number; avgLoss: number; fraction?: number; cap?: number }): number {
  const { winRate, avgWin, avgLoss } = p;
  const fraction = p.fraction ?? 0.25;
  const cap = Math.min(p.cap ?? 0.02, 0.02);
  if (!(winRate > 0 && winRate < 1) || !(avgWin > 0) || !(avgLoss > 0)) return 0;
  const f = winRate / avgLoss - (1 - winRate) / avgWin;
  if (!(f > 0)) return 0;
  return Math.min(f * fraction, cap);
}

// ───────────────────────────── métricas ─────────────────────────────

export function maxDrawdown(equity: number[]): number {
  let peak = -Infinity, mdd = 0;
  for (const e of equity) {
    peak = Math.max(peak, e);
    if (peak > 0) mdd = Math.max(mdd, (peak - e) / peak);
  }
  return mdd;
}

/** Sharpe anualizado (taxa livre de risco 0) a partir de retornos por período. */
export function sharpe(periodReturns: number[], periodsPerYear: number): number {
  const s = std(periodReturns);
  return s > 0 ? (mean(periodReturns) / s) * Math.sqrt(periodsPerYear) : 0;
}
