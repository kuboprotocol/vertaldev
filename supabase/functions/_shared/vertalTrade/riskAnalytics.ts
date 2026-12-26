// Vertal Trade AI · Fase 6 · RISCO DO PORTFÓLIO (flag VERTAL_TRADE_RISK_ANALYTICS, desligado por padrão). Só leitura.
//
// Entrada: posições da conta SIMULADA (paper) + saldos de testnet só leitura, já em USD, e velas diárias reais por ativo.
// Saída (medidas do PASSADO aplicadas aos pesos de hoje — não é previsão):
//   volatilidade anualizada, VaR e CVaR históricos de 1 dia (95% e 99%), drawdown máximo da carteira com os pesos atuais,
//   matriz de correlação dos retornos diários e avisos de concentração (um ativo, índice HHI, pares muito correlacionados).
// Testnet: tokens de teste não têm valor real; entram só se tiverem preço de referência e aparecem rotulados.

import { std } from "./quant.ts";

export interface Holding { asset: string; usd: number; origin: "paper" | "testnet" }
export interface RiskInput { holdings: Holding[]; cashUsd: number; dailyCloses: Record<string, number[]> }
export interface RiskWarning { kind: "single_asset" | "hhi" | "correlated_pair" | "no_history"; detail: Record<string, unknown> }
export interface RiskReport {
  totalUsd: number; investedUsd: number; cashUsd: number;
  weights: Array<{ asset: string; usd: number; weight: number; origins: string[] }>;
  volAnnual: number | null; var95: number | null; var99: number | null; cvar95: number | null; maxDrawdown: number | null; days: number;
  correlation: { assets: string[]; matrix: number[][] };
  hhi: number; warnings: RiskWarning[]; method: "historical_simulation"; disclaimer: "past_data_not_a_forecast";
}

export const LIMITS = { singleAsset: 0.5, hhi: 0.4, corr: 0.8, corrMinWeight: 0.2 };

export const dailyReturns = (c: number[]) => c.slice(1).map((x, i) => (c[i] > 0 ? x / c[i] - 1 : 0));

export function pearson(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 3) return NaN;
  const x = a.slice(-n), y = b.slice(-n);
  const mx = x.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : NaN;
}

/** Quantil inferior (perda) por simulação histórica: devolve a PERDA como número positivo. */
export function historicalVar(rets: number[], level: number): { var: number; cvar: number } | null {
  if (rets.length < 30) return null;
  const s = [...rets].sort((a, b) => a - b);
  const k = Math.max(0, Math.floor((1 - level) * s.length) - 1);
  const tail = s.slice(0, k + 1);
  return { var: Math.max(0, -s[k]), cvar: Math.max(0, -(tail.reduce((a, b) => a + b, 0) / tail.length)) };
}

export function portfolioRisk(i: RiskInput): RiskReport {
  const by = new Map<string, { usd: number; origins: Set<string> }>();
  for (const h of i.holdings) {
    if (!(h.usd > 0)) continue;
    const k = h.asset.toUpperCase(), cur = by.get(k) ?? { usd: 0, origins: new Set<string>() };
    cur.usd += h.usd; cur.origins.add(h.origin); by.set(k, cur);
  }
  const investedUsd = [...by.values()].reduce((a, b) => a + b.usd, 0);
  const cashUsd = Math.max(0, i.cashUsd || 0);
  const totalUsd = investedUsd + cashUsd;
  const weights = [...by.entries()].map(([asset, v]) => ({ asset, usd: v.usd, weight: totalUsd > 0 ? v.usd / totalUsd : 0, origins: [...v.origins].sort() }))
    .sort((a, b) => b.usd - a.usd);
  const warnings: RiskWarning[] = [];
  const rets: Record<string, number[]> = {};
  for (const w of weights) {
    const c = i.dailyCloses[w.asset] ?? [];
    if (c.length < 31) warnings.push({ kind: "no_history", detail: { asset: w.asset, days: Math.max(0, c.length - 1) } });
    else rets[w.asset] = dailyReturns(c);
  }
  const withHist = weights.filter((w) => rets[w.asset]);
  const days = withHist.length ? Math.min(...withHist.map((w) => rets[w.asset].length)) : 0;
  // retorno diário da carteira com os pesos de hoje (caixa rende 0)
  const port: number[] = [];
  for (let d = 0; d < days; d++) port.push(withHist.reduce((a, w) => a + w.weight * rets[w.asset][rets[w.asset].length - days + d], 0));
  const v95 = historicalVar(port, 0.95), v99 = historicalVar(port, 0.99);
  let eq = 1, peak = 1, dd = 0;
  for (const r of port) { eq *= 1 + r; peak = Math.max(peak, eq); dd = Math.max(dd, (peak - eq) / peak); }
  const assets = withHist.map((w) => w.asset);
  const matrix = assets.map((a) => assets.map((b) => (a === b ? 1 : Math.round(pearson(rets[a].slice(-days), rets[b].slice(-days)) * 1000) / 1000)));
  const hhi = weights.reduce((a, w) => a + w.weight ** 2, 0);
  const top = weights[0];
  if (top && top.weight > LIMITS.singleAsset) warnings.push({ kind: "single_asset", detail: { asset: top.asset, weight: round(top.weight) } });
  if (weights.length > 1 && hhi > LIMITS.hhi) warnings.push({ kind: "hhi", detail: { hhi: round(hhi), limit: LIMITS.hhi } });
  for (let a = 0; a < assets.length; a++) for (let b = a + 1; b < assets.length; b++) {
    const wa = withHist[a].weight, wb = withHist[b].weight;
    if (matrix[a][b] >= LIMITS.corr && wa >= LIMITS.corrMinWeight && wb >= LIMITS.corrMinWeight) warnings.push({ kind: "correlated_pair", detail: { a: assets[a], b: assets[b], corr: matrix[a][b] } });
  }
  return {
    totalUsd: round(totalUsd, 2), investedUsd: round(investedUsd, 2), cashUsd: round(cashUsd, 2), weights: weights.map((w) => ({ ...w, usd: round(w.usd, 2), weight: round(w.weight) })),
    volAnnual: port.length >= 30 ? round(std(port) * Math.sqrt(365)) : null,
    var95: v95 ? round(v95.var) : null, var99: v99 ? round(v99.var) : null, cvar95: v95 ? round(v95.cvar) : null,
    maxDrawdown: port.length >= 30 ? round(dd) : null, days,
    correlation: { assets, matrix }, hhi: round(hhi), warnings, method: "historical_simulation", disclaimer: "past_data_not_a_forecast",
  };
}

const round = (n: number, d = 4) => Math.round(n * 10 ** d) / 10 ** d;
