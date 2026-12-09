// Vertal Trade AI · Risk Engine + agente Risco (poder de VETO). Puro e testado.
// Bloqueia: limites por usuário (por operação, por dia, nº de operações), deslizamento acima do teto, spread largo,
// livro raso, fontes de preço divergentes, backtest reprovado, regime "random" para sinais de estratégia,
// tamanho acima do Kelly fracionado (teto 2% da banca). Também simula a SAÍDA antes de deixar entrar.

import type { TradeLimits } from "./config.ts";

export interface Level { price: number; size: number } // size na moeda-base
export interface OrderBook { bids: Level[]; asks: Level[]; source: string; ts: number }

export interface BookStats { mid: number; spreadBps: number; depthUsd1pct: number; bestBid: number; bestAsk: number }

export function bookStats(book: OrderBook): BookStats | null {
  const bids = [...book.bids].sort((a, b) => b.price - a.price);
  const asks = [...book.asks].sort((a, b) => a.price - b.price);
  if (!bids.length || !asks.length) return null;
  const bestBid = bids[0].price, bestAsk = asks[0].price;
  if (!(bestBid > 0 && bestAsk >= bestBid)) return null;
  const mid = (bestBid + bestAsk) / 2;
  const lo = mid * 0.99, hi = mid * 1.01;
  const depth = bids.filter((l) => l.price >= lo).reduce((a, l) => a + l.price * l.size, 0) +
    asks.filter((l) => l.price <= hi).reduce((a, l) => a + l.price * l.size, 0);
  return { mid, spreadBps: ((bestAsk - bestBid) / mid) * 10_000, depthUsd1pct: depth, bestBid, bestAsk };
}

/**
 * Simulador de saída: quanto se receberia vendendo `qty` agora no livro (caminha pelos bids).
 * Para entrada (compra), caminha pelos asks. Devolve preço médio e deslizamento vs. meio do livro.
 */
export function simulateFill(book: OrderBook, side: "buy" | "sell", qty: number): { filled: number; avgPrice: number; slippageBps: number; complete: boolean } {
  const levels = side === "buy" ? [...book.asks].sort((a, b) => a.price - b.price) : [...book.bids].sort((a, b) => b.price - a.price);
  const st = bookStats(book);
  let left = qty, cost = 0, filled = 0;
  for (const l of levels) {
    if (left <= 0) break;
    const take = Math.min(left, l.size);
    cost += take * l.price;
    filled += take;
    left -= take;
  }
  const avg = filled > 0 ? cost / filled : 0;
  const slip = st && avg > 0 ? (side === "buy" ? (avg - st.mid) / st.mid : (st.mid - avg) / st.mid) * 10_000 : Infinity;
  return { filled, avgPrice: avg, slippageBps: slip, complete: left <= 1e-12 };
}

export interface RiskInput {
  tradeUsd: number;
  slippageBps: number;
  /** Usado hoje pelo usuário (USD e nº de operações já confirmadas/pendentes). */
  usedTodayUsd: number;
  usedTodayCount: number;
  bankrollUsd: number | null;
  /** Divergência entre CoinGecko e CoinMarketCap (bps); null se só há uma fonte. */
  sourceDivergenceBps: number | null;
  book: BookStats | null;
  /** Saída simulada para a mesma quantidade (bps de deslizamento). */
  exitSlippageBps: number | null;
  /** Para sinais vindos do agente Estratégia: backtest precisa ter passado. Ordem manual: null. */
  backtestPassed: boolean | null;
  regime: "trend" | "mean_reversion" | "random" | null;
  kellyFraction: number | null;
  testnet: boolean;
}

export interface RiskVerdict {
  allowed: boolean;
  vetoes: string[];
  warnings: string[];
  maxAllowedUsd: number;
  score: number; // 0 (ruim) – 100 (folgado); informativo
}

export function assessRisk(i: RiskInput, lim: TradeLimits): RiskVerdict {
  const v: string[] = [], w: string[] = [];
  if (!(i.tradeUsd > 0)) v.push("invalid_amount");
  if (i.tradeUsd > lim.maxTradeUsd) v.push("over_max_trade");
  if (i.usedTodayUsd + i.tradeUsd > lim.dailyUsd) v.push("over_daily_limit");
  if (i.usedTodayCount + 1 > lim.dailyCount) v.push("over_daily_count");
  if (i.slippageBps > lim.maxSlippageBps) v.push("slippage_too_high");
  if (i.sourceDivergenceBps !== null && i.sourceDivergenceBps > lim.maxSourceDivergenceBps) v.push("price_sources_diverge");
  if (i.sourceDivergenceBps === null) w.push("single_price_source");
  if (i.book) {
    if (i.book.spreadBps > lim.maxSpreadBps) v.push("spread_too_wide");
    if (i.book.depthUsd1pct < lim.minDepthUsd) v.push("order_book_too_thin");
    if (i.book.depthUsd1pct > 0 && i.tradeUsd > i.book.depthUsd1pct * 0.05) v.push("size_vs_depth_too_large");
  } else {
    w.push("no_order_book");
  }
  if (i.exitSlippageBps !== null && i.exitSlippageBps > lim.maxSlippageBps) v.push("exit_would_slip_too_much");
  if (i.backtestPassed === false) v.push("backtest_failed");
  if (i.backtestPassed !== null && i.regime === "random") v.push("no_clear_regime");
  let maxAllowed = Math.min(lim.maxTradeUsd, Math.max(0, lim.dailyUsd - i.usedTodayUsd));
  if (i.bankrollUsd !== null && i.bankrollUsd > 0) {
    const cap = i.bankrollUsd * Math.min(i.kellyFraction ?? lim.maxBankrollFraction, lim.maxBankrollFraction);
    maxAllowed = Math.min(maxAllowed, cap);
    if (i.tradeUsd > cap + 1e-9) v.push("over_position_size_cap");
  }
  if (!i.testnet) v.push("mainnet_blocked_phase1");
  const score = Math.max(0, Math.min(100, 100 - v.length * 30 - w.length * 10));
  return { allowed: v.length === 0, vetoes: v, warnings: w, maxAllowedUsd: Math.max(0, Math.floor(maxAllowed * 100) / 100), score };
}

/**
 * Arbitragem de par complementar (generalizada para diferença de preço entre DEXs na MESMA rede):
 * só existe oportunidade se o ganho bruto superar TODOS os custos (taxas das duas pernas, taxa Vertal nas duas,
 * deslizamento e gás). Ex. Polymarket: custo(YES)+custo(NO)+taxas < 1 (pagamento). Aqui: venda − compra − custos > 0.
 */
export function arbitrageCheck(p: {
  buyPrice: number; sellPrice: number; qty: number;
  buyFeeBps: number; sellFeeBps: number; vertalFeeBps: number; slippageBps: number; gasUsdTotal: number;
}): { profitable: boolean; grossUsd: number; costsUsd: number; netUsd: number } {
  const gross = (p.sellPrice - p.buyPrice) * p.qty;
  const notionalBuy = p.buyPrice * p.qty, notionalSell = p.sellPrice * p.qty;
  const costs = (notionalBuy * (p.buyFeeBps + p.vertalFeeBps + p.slippageBps) + notionalSell * (p.sellFeeBps + p.vertalFeeBps + p.slippageBps)) / 10_000 + p.gasUsdTotal;
  const net = gross - costs;
  return { profitable: net > 0, grossUsd: gross, costsUsd: costs, netUsd: net };
}

/** Versão binária (par complementar): comprar os dois lados custa menos que o pagamento garantido, já com custos. */
export function complementaryPairCheck(p: { priceYes: number; priceNo: number; payout: number; feeBps: number; gasUsd: number; qty: number }): { profitable: boolean; netUsd: number } {
  const cost = (p.priceYes + p.priceNo) * p.qty;
  const fees = (cost * p.feeBps) / 10_000 + p.gasUsd;
  const net = p.payout * p.qty - cost - fees;
  return { profitable: net > 0, netUsd: net };
}
