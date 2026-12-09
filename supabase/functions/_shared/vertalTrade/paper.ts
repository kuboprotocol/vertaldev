// Vertal Trade AI · Fase 3 · PAPER TRADING (simulado). Lógica pura: sem rede, sem banco.
//
// Cada usuário tem uma carteira VIRTUAL (US$ 10.000 fictícios). As estratégias dos agentes rodam contra preços REAIS
// da mainnet (CoinGecko × DefiLlama; preço executável da Jupiter quando o ativo é da Solana), e cada execução
// simulada paga o que uma real pagaria:
//   • taxa Vertal 0,10% do valor negociado (sempre, como a taxa de verdade);
//   • gás estimado da rede de referência (Solana ou Base), em USD;
//   • deslizamento realista: preço executável da rota Jupiter (já inclui taxa do pool e impacto) ou, sem Jupiter,
//     caminhada no livro de ofertas real (Kraken) — e, sem livro, um piso conservador.
// Nada aqui assina, envia ou guarda chave. Todo resultado é rotulado "simulado".

export const PAPER_START_USD = 10_000;
/** Taxa Vertal aplicada em TODA execução simulada (0,10%). Fixa: não depende de flag nem de configuração. */
export const PAPER_FEE_BPS = 10;
/** Piso de deslizamento quando não há rota nem livro (conservador, por lado). */
export const PAPER_FALLBACK_SLIPPAGE_BPS = 30;
/** Deslizamento mínimo mesmo com rota/livro perfeitos (latência entre cotação e execução). */
export const PAPER_MIN_SLIPPAGE_BPS = 2;
/** Mínimo por ordem simulada (USD) para não poluir o histórico com poeira. */
export const PAPER_MIN_ORDER_USD = 1;
/** Intervalo mínimo entre duas rodadas automáticas dos agentes por usuário. */
export const PAPER_TICK_MIN_MS = 60_000;

/** Rede de referência de cada ativo (define o gás estimado e a fonte de preço executável). */
export type PaperVenue = "solana" | "base";
export const PAPER_ASSETS: Record<string, { venue: PaperVenue; decimals: number }> = {
  SOL: { venue: "solana", decimals: 9 },
  JUP: { venue: "solana", decimals: 6 },
  BONK: { venue: "solana", decimals: 5 },
  ETH: { venue: "base", decimals: 18 },
  BTC: { venue: "base", decimals: 8 },
  LINK: { venue: "base", decimals: 18 },
};
export const isPaperAsset = (a: unknown): a is string => typeof a === "string" && Object.prototype.hasOwnProperty.call(PAPER_ASSETS, a.toUpperCase());

/**
 * Gás ESTIMADO por execução, na moeda nativa da rede de referência (documentado, não medido):
 *   Solana: 5.000 lamports de taxa base + ~20.000 de prioridade ≈ 0,000025 SOL.
 *   Base:   swap ~180 mil de gás a ~0,01 gwei + taxa de dados da L1 ≈ 0,000005 ETH (estimativa conservadora).
 */
export const PAPER_GAS_NATIVE: Record<PaperVenue, { symbol: "SOL" | "ETH"; amount: number }> = {
  solana: { symbol: "SOL", amount: 0.000025 },
  base: { symbol: "ETH", amount: 0.000005 },
};
export function paperGasUsd(venue: PaperVenue, nativePriceUsd: number | null): number {
  if (!nativePriceUsd || !(nativePriceUsd > 0)) return 0;
  return round(PAPER_GAS_NATIVE[venue].amount * nativePriceUsd, 6);
}

/** byAgent: aberta pelos agentes e só mexida por eles. Ordem manual no mesmo ativo passa a posição para o usuário
 *  (os agentes nunca vendem uma posição que o usuário abriu ou reforçou). */
export interface PaperPosition { asset: string; qty: number; avgCostUsd: number; openedAt: string; byAgent?: boolean }
export interface PaperAccount {
  user_id: string;
  epoch: number;
  start_usd: number;
  cash_usd: number;
  positions: PaperPosition[];
  realized_pnl_usd: number;
  fees_paid_usd: number;
  gas_paid_usd: number;
  last_tick_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PaperFill {
  id: string;
  user_id: string;
  epoch: number;
  asset: string;
  side: "buy" | "sell";
  qty: number;
  mid_price_usd: number;
  fill_price_usd: number;
  notional_usd: number;
  fee_usd: number;
  gas_usd: number;
  slippage_bps: number;
  /** De onde veio o preço executável: "jupiter", "orderbook:kraken" ou "fallback". */
  slippage_model: "jupiter" | "orderbook" | "fallback";
  price_sources: string[];
  realized_pnl_usd: number | null;
  source: "manual" | "agent";
  strategy: string | null;
  signal_id: string | null;
  reason: string | null;
  label: "simulado";
  created_at: string;
}

export function newPaperAccount(userId: string, nowIso: string, epoch = 1): PaperAccount {
  return {
    user_id: userId, epoch, start_usd: PAPER_START_USD, cash_usd: PAPER_START_USD, positions: [], realized_pnl_usd: 0,
    fees_paid_usd: 0, gas_paid_usd: 0, last_tick_at: null, created_at: nowIso, updated_at: nowIso,
  };
}

/** Taxa Vertal de uma execução simulada: 0,10% do valor negociado. */
export const paperFee = (notionalUsd: number) => round((notionalUsd * PAPER_FEE_BPS) / 10_000, 8);

export interface FillQuoteInput {
  side: "buy" | "sell";
  /** Preço justo de referência (média das fontes). */
  midUsd: number;
  /** Preço executável da rota real (Jupiter), se houver. */
  routePriceUsd?: number | null;
  /** Deslizamento medido no livro real (bps), se houver. */
  bookSlippageBps?: number | null;
}

/** Preço de execução simulado e o deslizamento em bps, sempre contra o usuário. */
export function paperFillPrice(i: FillQuoteInput): { price: number; slippageBps: number; model: PaperFill["slippage_model"] } {
  const dir = i.side === "buy" ? 1 : -1;
  if (i.routePriceUsd && i.routePriceUsd > 0) {
    const raw = ((i.routePriceUsd - i.midUsd) / i.midUsd) * 10_000 * dir; // positivo = pior para o usuário
    const bps = Math.max(raw, PAPER_MIN_SLIPPAGE_BPS);
    return { price: i.midUsd * (1 + (dir * bps) / 10_000), slippageBps: round(bps, 2), model: "jupiter" };
  }
  if (i.bookSlippageBps !== null && i.bookSlippageBps !== undefined && Number.isFinite(i.bookSlippageBps)) {
    const bps = Math.max(i.bookSlippageBps, PAPER_MIN_SLIPPAGE_BPS);
    return { price: i.midUsd * (1 + (dir * bps) / 10_000), slippageBps: round(bps, 2), model: "orderbook" };
  }
  return { price: i.midUsd * (1 + (dir * PAPER_FALLBACK_SLIPPAGE_BPS) / 10_000), slippageBps: PAPER_FALLBACK_SLIPPAGE_BPS, model: "fallback" };
}

export interface PaperOrder {
  asset: string;
  side: "buy" | "sell";
  /** Compra: valor em USD a gastar (antes de taxa e gás). Venda: quantidade do ativo (ou "all"). */
  usd?: number;
  qty?: number | "all";
  midUsd: number;
  priceSources: string[];
  routePriceUsd?: number | null;
  bookSlippageBps?: number | null;
  gasUsd: number;
  source: "manual" | "agent";
  strategy?: string | null;
  signalId?: string | null;
  reason?: string | null;
}

export type PaperResult = { ok: true; account: PaperAccount; fill: PaperFill } | { ok: false; error: string };

/** Aplica uma ordem simulada na conta (imutável: devolve uma conta nova). */
export function applyPaperOrder(acc: PaperAccount, o: PaperOrder, id: string, nowIso: string): PaperResult {
  const asset = o.asset.toUpperCase();
  if (!isPaperAsset(asset)) return { ok: false, error: "unknown_asset" };
  if (!(o.midUsd > 0)) return { ok: false, error: "price_unavailable" };
  const gas = Math.max(0, o.gasUsd || 0);
  const { price, slippageBps, model } = paperFillPrice({ side: o.side, midUsd: o.midUsd, routePriceUsd: o.routePriceUsd, bookSlippageBps: o.bookSlippageBps });
  const positions = acc.positions.map((p) => ({ ...p }));
  const pos = positions.find((p) => p.asset === asset);
  let qty: number, notional: number, fee: number, realized: number | null = null, cash = acc.cash_usd;

  if (o.side === "buy") {
    const usd = Number(o.usd);
    if (!(usd >= PAPER_MIN_ORDER_USD)) return { ok: false, error: "order_too_small" };
    notional = usd;
    fee = paperFee(notional);
    if (cash + 1e-9 < notional + fee + gas) return { ok: false, error: "insufficient_virtual_cash" };
    qty = notional / price;
    cash = cash - notional - fee - gas;
    if (pos) {
      const cost = pos.qty * pos.avgCostUsd + notional;
      pos.qty += qty;
      pos.avgCostUsd = cost / pos.qty;
      if (o.source !== "agent") pos.byAgent = false;
    } else positions.push({ asset, qty, avgCostUsd: notional / qty, openedAt: nowIso, byAgent: o.source === "agent" });
  } else {
    if (!pos || !(pos.qty > 0)) return { ok: false, error: "no_position" };
    qty = o.qty === "all" || o.qty === undefined ? pos.qty : Number(o.qty);
    if (!(qty > 0)) return { ok: false, error: "invalid_qty" };
    if (qty > pos.qty * (1 + 1e-9)) return { ok: false, error: "insufficient_position" };
    qty = Math.min(qty, pos.qty);
    notional = qty * price;
    if (notional < PAPER_MIN_ORDER_USD && qty < pos.qty) return { ok: false, error: "order_too_small" };
    fee = paperFee(notional);
    const proceeds = notional - fee - gas;
    realized = proceeds - qty * pos.avgCostUsd;
    cash = cash + proceeds;
    pos.qty -= qty;
  }
  const kept = positions.filter((p) => p.qty > 1e-12);
  const account: PaperAccount = {
    ...acc,
    cash_usd: round(cash, 8),
    positions: kept,
    realized_pnl_usd: round(acc.realized_pnl_usd + (realized ?? 0), 8),
    fees_paid_usd: round(acc.fees_paid_usd + fee, 8),
    gas_paid_usd: round(acc.gas_paid_usd + gas, 8),
    updated_at: nowIso,
  };
  const fill: PaperFill = {
    id, user_id: acc.user_id, epoch: acc.epoch, asset, side: o.side, qty: round(qty, 12), mid_price_usd: o.midUsd, fill_price_usd: round(price, 10),
    notional_usd: round(notional, 8), fee_usd: fee, gas_usd: round(gas, 8), slippage_bps: slippageBps, slippage_model: model,
    price_sources: o.priceSources, realized_pnl_usd: realized === null ? null : round(realized, 8), source: o.source,
    strategy: o.strategy ?? null, signal_id: o.signalId ?? null, reason: o.reason ?? null, label: "simulado", created_at: nowIso,
  };
  return { ok: true, account, fill };
}

/** Valor da conta simulada marcado a mercado (preço justo, sem custo de saída). */
export function paperEquity(acc: PaperAccount, prices: Record<string, number | null | undefined>) {
  const rows = acc.positions.map((p) => {
    const mark = prices[p.asset] ?? null;
    const value = mark ? p.qty * mark : null;
    return { ...p, markUsd: mark, valueUsd: value, unrealizedPnlUsd: value === null ? null : value - p.qty * p.avgCostUsd };
  });
  const posValue = rows.reduce((a, r) => a + (r.valueUsd ?? r.qty * r.avgCostUsd), 0);
  const equity = acc.cash_usd + posValue;
  return {
    label: "simulado" as const,
    cashUsd: round(acc.cash_usd, 2),
    positions: rows,
    equityUsd: round(equity, 2),
    pnlUsd: round(equity - acc.start_usd, 2),
    pnlPct: acc.start_usd ? (equity - acc.start_usd) / acc.start_usd : 0,
    realizedPnlUsd: round(acc.realized_pnl_usd, 2),
    feesPaidUsd: round(acc.fees_paid_usd, 4),
    gasPaidUsd: round(acc.gas_paid_usd, 4),
    unpricedPositions: rows.filter((r) => r.markUsd === null).map((r) => r.asset),
  };
}

export interface AgentSignalLite { id: string; side: "buy" | "flat"; strategy: string; sizeFraction: number; stopPct: number; passed: boolean }

/**
 * Decisão do agente na conta simulada (só "comprado" ou "fora"; nunca vendido a descoberto):
 *  • sem sinal aprovado no backtest → não abre nada;
 *  • sinal "buy" e sem posição → compra sizeFraction (¼ Kelly, teto 2%) do patrimônio;
 *  • sinal "flat" com posição → vende tudo;
 *  • stop: preço abaixo de custo × (1 − stopPct) → vende tudo;
 *  • posição aberta pelo usuário (ordem manual) → os agentes não mexem.
 */
export function agentPaperDecision(p: { asset: string; signal: AgentSignalLite | null; position: PaperPosition | null; equityUsd: number; midUsd: number }):
  | { action: "buy"; usd: number; reason: string } | { action: "sell_all"; reason: string } | { action: "hold"; reason: string } {
  const cur = p.position && p.position.qty > 0 ? p.position : null;
  // Posição aberta pelo usuário: os agentes não tocam (nem vendem, nem reforçam).
  if (cur && !cur.byAgent) return { action: "hold", reason: "manual_position_untouched" };
  const pos = cur;
  if (pos && p.signal && p.signal.stopPct > 0 && p.midUsd < pos.avgCostUsd * (1 - p.signal.stopPct)) return { action: "sell_all", reason: "stop_loss" };
  if (!p.signal || !p.signal.passed) return pos ? { action: "hold", reason: "no_approved_signal_keep_position" } : { action: "hold", reason: "no_approved_signal" };
  if (p.signal.side === "flat") return pos ? { action: "sell_all", reason: "signal_flat" } : { action: "hold", reason: "signal_flat_no_position" };
  if (pos) return { action: "hold", reason: "already_positioned" };
  const frac = Math.min(Math.max(p.signal.sizeFraction, 0), 0.02);
  const usd = round(p.equityUsd * frac, 2);
  if (usd < PAPER_MIN_ORDER_USD) return { action: "hold", reason: "size_below_minimum" };
  return { action: "buy", usd, reason: "signal_buy" };
}

export function round(n: number, d: number): number {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}
