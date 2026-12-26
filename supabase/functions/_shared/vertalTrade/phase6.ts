// Vertal Trade AI · Fase 6 · ops novas da ação "trade_ai" (cada uma atrás do PRÓPRIO flag; todas desligadas por padrão).
// Só testnet/paper e dados públicos. Nada aqui aprova, assina ou transmite por conta própria.
//
//   POST {op:"analyst_v2", asset, interval?, lang?}         → texto da IA com fontes citadas [n]; falha = texto automático ROTULADO
//   POST {op:"lab_v2", assets?, intervals?, strategies?}   → laboratório v2 (walk-forward + trecho final); "sem sinal" quando não passa
//   POST {op:"risk_analytics"}                             → risco da carteira simulada + saldos de testnet (só leitura)
//   POST {op:"agent_leaderboard"}                          → ranking dos agentes no paper a partir da cadeia de hashes
//   POST {op:"devnet_swap_quote", lamports?, slippageBps?} → pool Orca SOL/devUSDC na devnet + cotação (só leitura)
//   POST {op:"devnet_swap_build", lamports, slippageBps?}  → transação SEM assinatura para a carteira vinculada + simulação
//   POST {op:"devnet_swap_report", signature}              → confere a troca na devnet e registra (auditoria + histórico)
//   POST {op:"data_sources_health"}                        → saúde de Coinbase/Binance/Kraken (também no Monitoramento)

import type { AnalystModel } from "./analyst.ts";
import { analystV2, type Lang } from "./analystV2.ts";
import { b58decode } from "./b58.ts";
import { rpcFor } from "./chains.ts";
import { isPublicSignalsEnabled, type Phase6Flags, phase6Flags, type TradeEnv, type TradeLimits } from "./config.ts";
import { candlesWithFallback, probeSources, type SourceHealth } from "./dataSources.ts";
import { buildLeaderboard } from "./leaderboard.ts";
import { feeBaseUnits } from "./fee.ts";
import { feePolicy, type FeeLeg } from "./feeRecipients.ts";
import { labCandles } from "./backtestLab.ts";
import { V2_ASSETS, V2_INTERVALS, v2Cell, type V2Cell, type V2StrategyId } from "./labV2.ts";
import { livePrices } from "./livePrices.ts";
import { assetDef, type FetchLike } from "./market.ts";
import { agentsFor } from "./orchestrate.ts";
import type { Phase3Store } from "./phase3Store.ts";
import { type Holding, portfolioRisk } from "./riskAnalytics.ts";
import type { TradeStore } from "./store.ts";
import type { Phase4Store } from "./trackRecord.ts";
import {
  buildSwapTx, DEVNET_SOL_DEVUSDC_POOL, MAX_DEVNET_SWAP_LAMPORTS, poolPrice, quoteAtoB, readPool, rpcCall, simulateUnsigned, verifySwapSignature,
} from "./adapters/solanaDevnetSwap.ts";

/** Mínimo de aluguel de uma conta de sistema vazia na Solana (0 bytes de dados). */
export const SOLANA_RENT_EXEMPT_MIN_LAMPORTS = 890_880n;

export interface Phase6Ctx {
  env: TradeEnv; userId: string; store: TradeStore; p3?: Phase3Store; p4?: Phase4Store; fetch: FetchLike; now: () => number;
  keys: { coingecko: string | null; cmc: string | null }; lim: TradeLimits; kill: boolean; callModel?: AnalystModel;
  testnetBalances: () => Promise<Record<string, Array<{ symbol: string; baseUnits: string; decimals: number }> | null>>;
}

type R = { status: number; body: Record<string, unknown> };
const ok = (body: Record<string, unknown>): R => ({ status: 200, body: { ...body, disclaimer: "not_investment_advice" } });
const err = (status: number, error: string, extra: Record<string, unknown> = {}): R => ({ status, body: { error, ...extra } });

const OPS: Record<string, keyof Phase6Flags> = {
  analyst_v2: "aiAnalystV2", lab_v2: "labV2", risk_analytics: "riskAnalytics", agent_leaderboard: "leaderboard",
  devnet_swap_quote: "solanaDevnetSwap", devnet_swap_build: "solanaDevnetSwap", devnet_swap_report: "solanaDevnetSwap",
  data_sources_health: "dataSourcesV2",
};
export const PHASE6_OPS = Object.keys(OPS);
export const LAB_V2_MAX_CELLS = 4;
const ANALYST_INTERVALS = new Set([60, 240, 1440]);
const sigRe = /^[1-9A-HJ-NP-Za-km-z]{80,90}$/;

/** Velas: com DATA_SOURCES_V2 ligado, Binance → Kraken → Coinbase com saúde; senão o caminho da Fase 3 (Kraken/CoinGecko). */
async function candlesFor(asset: string, interval: number, c: Phase6Ctx, minBars = 200): Promise<{ candles: { t: number; o: number; h: number; l: number; c: number; v: number }[]; source: string | null; health: SourceHealth[] }> {
  if (phase6Flags(c.env).dataSourcesV2) {
    const r = await candlesWithFallback(asset, interval, c.fetch, { minBars, now: c.now });
    return { candles: r.candles, source: r.source, health: r.health };
  }
  const r = await labCandles(asset, interval, c.fetch, c.keys.coingecko).catch(() => ({ candles: [], source: "kraken:ohlc" }));
  return { candles: r.candles, source: r.candles.length ? r.source : null, health: [] };
}

/** null = não é op da Fase 6 (o handler segue). */
export async function handlePhase6(op: string, body: Record<string, unknown>, c: Phase6Ctx): Promise<R | null> {
  const feature = OPS[op];
  if (!feature) return null;
  if (!phase6Flags(c.env)[feature]) return err(404, "feature_disabled", { feature });
  const nowIso = () => new Date(c.now()).toISOString();
  const audit = (step: string, data: Record<string, unknown>) =>
    c.store.addEvent({ proposal_id: null, user_id: c.userId, step, data, created_at: nowIso() }).catch(() => {});

  if (feature === "aiAnalystV2") {
    const asset = String(body.asset ?? "SOL").toUpperCase();
    const interval = ANALYST_INTERVALS.has(Number(body.interval)) ? Number(body.interval) : 1440;
    const lang: Lang = body.lang === "en" || body.lang === "es" ? body.lang : "pt";
    if (!assetDef(asset)) return err(400, "unknown_asset");
    const r = await agentsFor(asset, interval, { env: c.env, fetch: c.fetch, keys: c.keys, maxDivBps: c.lim.maxSourceDivergenceBps, now: c.now(), publicSignals: isPublicSignalsEnabled(c.env) }).catch(() => null);
    if (!r) return err(502, "agents_failed");
    const a = await analystV2(r, lang, c.callModel, [{ name: "kraken", what: "candles" }]);
    await audit("analyst_v2_run", { asset, interval, source: a.source, attempts: a.attempts, cited: a.cited, model: a.model });
    return ok({ asset, interval, ...a, result: { regime: r.regime, ladder: r.ladder.slice(0, 4), estimate: r.estimate, signals: r.signals.length } });
  }

  if (feature === "labV2") {
    const assets = (Array.isArray(body.assets) ? body.assets.map((x) => String(x).toUpperCase()) : ["BTC", "ETH"]).filter((a) => (V2_ASSETS as readonly string[]).includes(a));
    const intervals = (Array.isArray(body.intervals) ? body.intervals.map(Number) : [1440]).filter((i) => V2_INTERVALS[i]);
    const ua = [...new Set(assets)], ui = [...new Set(intervals)];
    if (!ua.length || !ui.length) return err(400, "invalid_selection");
    if (ua.length * ui.length > LAB_V2_MAX_CELLS) return err(400, "too_many_series", { max: LAB_V2_MAX_CELLS });
    const strategies = Array.isArray(body.strategies) ? body.strategies.map(String).filter((s) => ["bollinger_revert", "trend_vol", "mtf_trend", "dca"].includes(s)) as V2StrategyId[] : undefined;
    const cells: V2Cell[] = [];
    const health: SourceHealth[] = [];
    for (const a of ua) for (const i of ui) {
      const d = await candlesFor(a, i, c);
      health.push(...d.health);
      cells.push(v2Cell(a, i, d.source, d.candles, strategies));
    }
    const verdict = cells.some((x) => x.verdict === "signal") ? "signal" : cells.every((x) => x.verdict === "no_data") ? "no_data" : "no_signal";
    await audit("lab_v2_run", { cells: cells.map((x) => ({ a: x.asset, i: x.interval, src: x.source, bars: x.bars, verdict: x.verdict, best: x.best })), simulated: true });
    return ok({ verdict, cells, health, note: verdict === "signal" ? "passed_research_gate_only_not_a_recommendation" : "sem_sinal" });
  }

  if (feature === "riskAnalytics") {
    const acc = c.p3 ? await c.p3.getPaperAccount(c.userId) : null;
    const paper = acc && acc !== "missing_table" ? acc : null;
    const bal = await c.testnetBalances().catch(() => ({} as Awaited<ReturnType<Phase6Ctx["testnetBalances"]>>));
    const flat = Object.entries(bal).flatMap(([chain, list]) => (list ?? []).map((b) => ({ chain, ...b, symbol: b.symbol === "WETH" ? "ETH" : b.symbol })));
    const syms = [...new Set([...(paper?.positions.map((p) => p.asset) ?? []), ...flat.map((b) => b.symbol)])].slice(0, 10);
    const px = syms.length ? await livePrices(syms, c.fetch, c.keys.coingecko, c.now()).catch(() => ({} as Record<string, { priceUsd: number }>)) : {};
    const price = (s: string) => (px as Record<string, { priceUsd: number }>)[s]?.priceUsd ?? null;
    const holdings: Holding[] = [
      ...(paper?.positions ?? []).map((p) => ({ asset: p.asset, usd: (price(p.asset) ?? 0) * p.qty, origin: "paper" as const })),
      ...flat.map((b) => ({ asset: b.symbol, usd: (price(b.symbol) ?? 0) * (Number(b.baseUnits) / 10 ** b.decimals), origin: "testnet" as const })),
    ].filter((h) => h.usd > 0);
    const dailyCloses: Record<string, number[]> = {};
    for (const s of [...new Set(holdings.map((h) => h.asset))].slice(0, 6)) {
      const d = await candlesFor(s, 1440, c, 60);
      if (d.candles.length) dailyCloses[s] = d.candles.slice(-366).map((x) => x.c);
    }
    const report = portfolioRisk({ holdings, cashUsd: paper?.cash_usd ?? 0, dailyCloses });
    return ok({ report, labels: { paper: "simulado", testnet: "testnet_no_real_value" }, unpricedTestnetTokens: flat.filter((b) => price(b.symbol) === null).map((b) => b.symbol) });
  }

  if (feature === "leaderboard") {
    if (!c.p4) return err(503, "migration_pending");
    const rows = await c.p4.listTrack(c.userId, 5000);
    if (rows === "missing_table") return err(503, "migration_pending");
    return ok({ leaderboard: await buildLeaderboard(rows) });
  }

  if (feature === "solanaDevnetSwap") {
    const rpc = rpcFor(c.env, "solana-devnet");
    if (op === "devnet_swap_report") {
      const sig = String(body.signature ?? "");
      if (!sigRe.test(sig) || b58decode(sig)?.length !== 64) return err(400, "invalid_signature");
      const w = await c.store.getSolanaWallet(c.userId);
      if (!w || w === "missing_table") return err(400, "wallet_not_linked");
      const v = await verifySwapSignature(rpc, c.fetch, sig, w.address).catch((e) => ({ ok: false, reason: e instanceof Error ? e.message.slice(0, 60) : "rpc_error", slot: null, accountKeys: [] as string[] }));
      const pol = feePolicy(c.env, c.userId, "solana-devnet", true);
      // taxa "cobrada" só se a troca confirmou E a transação assinada levou a perna para o destinatário configurado
      const feeCollected = v.ok && pol.collect && !!pol.recipient && (v.accountKeys ?? []).includes(pol.recipient);
      await audit("devnet_swap_report", { signature: sig, ok: v.ok, reason: v.reason, slot: v.slot, pool: DEVNET_SOL_DEVUSDC_POOL, testnet: true, feeCollected, feeRecipient: feeCollected ? pol.recipient : null, owner: w.address });
      return v.ok ? ok({ verified: true, slot: v.slot, explorer: `https://explorer.solana.com/tx/${sig}?cluster=devnet` }) : err(409, "not_verified", { reason: v.reason });
    }
    if (c.kill) return err(423, "kill_switch_on");
    const lamports = (() => { try { return BigInt(String(body.lamports ?? "10000000")); } catch { return -1n; } })();
    if (lamports <= 0n || lamports > MAX_DEVNET_SWAP_LAMPORTS) return err(400, "amount_out_of_range", { maxLamports: MAX_DEVNET_SWAP_LAMPORTS.toString() });
    const slippageBps = Math.min(Math.max(Math.round(Number(body.slippageBps ?? 100)) || 100, 10), Math.min(1000, c.lim.maxSlippageBps));
    let pool;
    try { pool = await readPool(rpc, c.fetch); } catch (e) { return err(502, "pool_unavailable", { reason: e instanceof Error ? e.message.slice(0, 60) : "rpc_error" }); }
    const q = quoteAtoB(pool, lamports, slippageBps);
    const poolInfo = { address: pool.address, priceDevUsdcPerSol: poolPrice(pool), feeRatePpm: pool.feeRate, tick: pool.tick, liquidity: pool.liquidity.toString(), venue: "orca_whirlpool_devnet" };
    const quote = { amountInLamports: q.amountIn.toString(), feeLamports: q.feeAmount.toString(), estimatedOutDevUsdc: q.estimatedOut.toString(), minOutDevUsdc: q.minOut.toString(), priceImpactBps: q.priceImpactBps, withinTick: q.withinTick, slippageBps };
    // Taxa Vertal 0,10% sobre os lamports de entrada (exatos), como perna na MESMA transação — só com a cobrança de
    // testnet ligada para esta conta e destinatário válido. Destinatário sem conta na devnet e taxa abaixo do mínimo de
    // aluguel = perna fora (a transação falharia), com o motivo na tela.
    const pol = feePolicy(c.env, c.userId, "solana-devnet", true);
    const feeLamports = feeBaseUnits(lamports, c.lim.feeBps);
    let feeLeg: FeeLeg | null = null;
    let feeLegSkipped: string | null = pol.collect ? null : pol.reason;
    if (pol.collect && pol.recipient) {
      if (feeLamports <= 0n) feeLegSkipped = "fee_rounds_to_zero";
      else {
        const bal = await rpcCall<{ value: number }>(rpc, c.fetch, "getBalance", [pol.recipient, { commitment: "confirmed" }]).then((r) => BigInt(r.value)).catch(() => null);
        if (bal === null) feeLegSkipped = "recipient_check_failed";
        else if (bal === 0n && feeLamports < SOLANA_RENT_EXEMPT_MIN_LAMPORTS) feeLegSkipped = "recipient_not_activated";
        else feeLeg = { recipient: pol.recipient, amountBase: feeLamports.toString(), asset: "SOL", decimals: 9, bps: c.lim.feeBps, basis: "exact_input", mode: "same_transaction" };
      }
    }
    const vertalFee = { bps: c.lim.feeBps, amountLamports: feeLamports.toString(), collected: !!feeLeg, leg: feeLeg, skipped: feeLegSkipped };
    if (op === "devnet_swap_quote") return ok({ pool: poolInfo, quote, vertalFee, testnet: true, tokensHaveNoValue: true });
    const w = await c.store.getSolanaWallet(c.userId);
    if (!w || w === "missing_table") return err(400, "wallet_not_linked");
    if (feeLeg && feeLeg.recipient === w.address) {
      feeLeg = null;
      feeLegSkipped = "recipient_is_owner";
      Object.assign(vertalFee, { collected: false, leg: null, skipped: feeLegSkipped });
    }
    try {
      const bh = await rpcCall<{ value: { blockhash: string } }>(rpc, c.fetch, "getLatestBlockhash", [{ commitment: "finalized" }]);
      const built = await buildSwapTx(w.address, pool, lamports, slippageBps, bh.value.blockhash, feeLeg ? { recipient: feeLeg.recipient, lamports: feeLamports } : null);
      const sim = await simulateUnsigned(rpc, c.fetch, built.txBase64).catch((e) => ({ ok: false, err: e instanceof Error ? e.message.slice(0, 80) : "rpc_error", logs: [], unitsConsumed: null }));
      await audit("devnet_swap_build", { lamports: lamports.toString(), slippageBps, minOut: quote.minOutDevUsdc, simulationOk: sim.ok, testnet: true, vertalFee: { lamports: feeLamports.toString(), collected: !!feeLeg, recipient: feeLeg?.recipient ?? null, skipped: feeLegSkipped } });
      return ok({ pool: poolInfo, quote, vertalFee, txBase64: built.txBase64, accounts: built.accounts, simulation: sim, owner: w.address, testnet: true, tokensHaveNoValue: true, signWith: "user_wallet" });
    } catch (e) {
      return err(400, e instanceof Error ? e.message.slice(0, 60) : "build_failed");
    }
  }

  if (feature === "dataSourcesV2") {
    return ok({ health: await probeSources(c.fetch, c.now), order: ["binance", "kraken", "coinbase"] });
  }
  return null;
}
