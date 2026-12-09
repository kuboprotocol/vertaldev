// Vertal Trade AI · Fase 4 · ops novas da ação "trade_ai" (cada uma atrás do próprio flag; nenhuma mexe com dinheiro real).
//
//   POST {op:"robustness_lab", assets?, intervals?, strategies?, windows?}  → walk-forward × ativos × períodos, sensibilidade,
//                                                                            Monte Carlo, Sharpe deflacionado, porta robusta
//   POST {op:"liquidations", asset}       → liquidações EXECUTADAS (OKX pública) por faixa de preço + contexto Hyperliquid
//   POST {op:"sentiment", asset}          → Reddit JSON público + prévias públicas do Telegram (X/CryptoPanic indisponíveis)
//   POST {op:"onchain_flows", asset}      → grandes transferências na Base, movimentos de carteiras de corretoras na Solana,
//                                            profundidade real (impacto Jupiter, liquidez DexScreener)
//   POST {op:"chat_intent", text, lang?}  → rascunho de intenção (NÃO cria proposta; o usuário confirma → op "propose")
//   POST {op:"track_record"}              → cadeia de hashes do usuário + verificação + números (passado, não promessa)
//   POST {op:"track_record_sync"}         → anexa os resultados novos (paper + testnet) e grava a ponta no log de auditoria
//
// Nada aqui cria proposta, aprova, assina ou transmite.

import type { AnalystModel } from "./analyst.ts";
import { LAB_INTERVALS, labCandles } from "./backtestLab.ts";
import { STRATEGIES, type StrategyId } from "./backtest.ts";
import { type Phase4Flags, phase4Flags, type TradeEnv, type TradeLimits } from "./config.ts";
import { isLiqAsset, liquidationMap } from "./liquidations.ts";
import { livePrices } from "./livePrices.ts";
import { assetDef, type FetchLike } from "./market.ts";
import { onchainFlows } from "./onchainFlows.ts";
import type { Phase3Store } from "./phase3Store.ts";
import { type MatrixCell, runRobustness, summarizeMatrix } from "./robustness.ts";
import { sentimentFor } from "./sentiment.ts";
import type { TradeStore } from "./store.ts";
import { buildAppend, type Phase4Store, trackStats, verifyChain } from "./trackRecord.ts";
import { chatToIntent, type ChatLang } from "./tradeChat.ts";

export interface Phase4Ctx {
  env: TradeEnv;
  userId: string;
  store: TradeStore;
  p3?: Phase3Store;
  p4?: Phase4Store;
  fetch: FetchLike;
  now: () => number;
  random: () => string;
  keys: { coingecko: string | null; cmc: string | null };
  lim: TradeLimits;
  kill: boolean;
  callModel?: AnalystModel;
}

type R = { status: number; body: Record<string, unknown> };
const ok = (body: Record<string, unknown>): R => ({ status: 200, body: { ...body, disclaimer: "not_investment_advice" } });
const err = (status: number, error: string, extra: Record<string, unknown> = {}): R => ({ status, body: { error, ...extra } });

const OPS: Record<string, keyof Phase4Flags> = {
  robustness_lab: "robustnessLab",
  liquidations: "liquidations",
  sentiment: "sentiment",
  onchain_flows: "onchainFlows",
  chat_intent: "tradeChat",
  track_record: "trackRecord", track_record_sync: "trackRecord",
};
export const PHASE4_OPS = Object.keys(OPS);

/** Universo do laboratório de robustez: ativos com histórico real na Kraken (inclui os principais da Solana e da Base). */
export const ROBUST_ASSETS = ["SOL", "ETH", "BTC", "JUP", "BONK", "LINK", "DOGE"] as const;
export const MAX_CELLS = 6;

/** null = não é op da Fase 4 (o handler segue). */
export async function handlePhase4(op: string, body: Record<string, unknown>, c: Phase4Ctx): Promise<R | null> {
  const feature = OPS[op];
  if (!feature) return null;
  if (!phase4Flags(c.env)[feature]) return err(404, "feature_disabled", { feature });
  const nowIso = () => new Date(c.now()).toISOString();
  const audit = (step: string, data: Record<string, unknown>) =>
    c.store.addEvent({ proposal_id: null, user_id: c.userId, step, data: { ...data, simulated: true }, created_at: nowIso() }).catch(() => {});

  // ─────────── Laboratório de robustez ───────────
  if (feature === "robustnessLab") {
    const assets = (Array.isArray(body.assets) ? body.assets.map((x) => String(x).toUpperCase()) : ["SOL", "ETH", "BTC"])
      .filter((a) => (ROBUST_ASSETS as readonly string[]).includes(a));
    const intervals = (Array.isArray(body.intervals) ? body.intervals.map(Number) : [1440]).filter((i) => LAB_INTERVALS[i]);
    const uniqA = [...new Set(assets)], uniqI = [...new Set(intervals)];
    if (!uniqA.length || !uniqI.length) return err(400, "invalid_selection");
    if (uniqA.length * uniqI.length > MAX_CELLS) return err(400, "too_many_series", { max: MAX_CELLS });
    const strategies = Array.isArray(body.strategies) ? (body.strategies.map(String).filter((s) => s in STRATEGIES) as StrategyId[]) : undefined;
    const windows = Number(body.windows) || 5;
    const cells: Array<MatrixCell & { report?: ReturnType<typeof runRobustness>; range?: { from: string; to: string } }> = [];
    for (const asset of uniqA) {
      for (const interval of uniqI) {
        const { candles, source } = await labCandles(asset, interval, c.fetch, c.keys.coingecko).catch(() => ({ candles: [], source: "unavailable" }));
        if (candles.length < 200) { cells.push({ asset, interval, source, bars: candles.length, passed: [], error: "insufficient_history" }); continue; }
        const run = runRobustness(candles, { windows, periodsPerYear: LAB_INTERVALS[interval], strategies, mcRuns: 600 });
        cells.push({
          asset, interval, source, bars: run.bars, passed: run.reports.filter((r) => r.passed).map((r) => r.strategy), report: run,
          range: { from: new Date(candles[0].t).toISOString(), to: new Date(candles[candles.length - 1].t).toISOString() },
        });
      }
    }
    const matrix = summarizeMatrix(cells);
    if (c.p3) {
      await c.p3.saveBacktestRun({
        id: `rb_${c.random().slice(0, 24)}`, user_id: c.userId, asset: uniqA.join(","), interval_min: uniqI[0], source: [...new Set(cells.map((x) => x.source))].join(","),
        settings: { kind: "robustness", windows, intervals: uniqI },
        summary: { cells: cells.map((x) => ({ a: x.asset, i: x.interval, bars: x.bars, passed: x.passed, error: x.error ?? null })), matrix },
        created_at: nowIso(),
      }).catch(() => "error");
    }
    await audit("robustness_lab_run", { assets: uniqA, intervals: uniqI, robust: matrix.filter((m) => m.robust).map((m) => m.strategy) });
    return ok({ cells, matrix, gateRule: "walk_forward_beats_buy_and_hold_after_costs", executesRealFunds: false });
  }

  const asset = String(body.asset ?? "SOL").toUpperCase();

  // ─────────── Liquidações ───────────
  if (feature === "liquidations") {
    if (!isLiqAsset(asset)) return err(400, "unknown_asset");
    return ok({ map: await liquidationMap(asset, c.fetch, c.now()) });
  }

  // ─────────── Sentimento ───────────
  if (feature === "sentiment") {
    if (!assetDef(asset)) return err(400, "unknown_asset");
    return ok({ sentiment: await sentimentFor(asset, c.fetch, c.now()) });
  }

  // ─────────── Fluxos on-chain + profundidade ───────────
  if (feature === "onchainFlows") {
    if (!assetDef(asset)) return err(400, "unknown_asset");
    const minUsd = Math.min(Math.max(Number(body.minUsd) || 100_000, 25_000), 10_000_000);
    const px = await livePrices([...new Set(["SOL", "ETH", "USDC", asset])], c.fetch, c.keys.coingecko, c.now()).catch(() => ({} as Record<string, { priceUsd: number }>));
    const prices = Object.fromEntries(Object.entries(px).map(([k, v]) => [k, v.priceUsd]));
    return ok({ flows: await onchainFlows(asset, prices, c.fetch, c.now(), minUsd), prices });
  }

  // ─────────── Trade Chat (rascunho de intenção) ───────────
  if (feature === "tradeChat") {
    const text = String(body.text ?? "");
    if (!text.trim()) return err(400, "empty_text");
    const lang = body.lang === "en" || body.lang === "es" || body.lang === "pt" ? (body.lang as ChatLang) : undefined;
    const r = await chatToIntent(text, c.callModel, lang, c.env as Record<string, string | undefined>);
    if (r.ok === false) {
      const e = (r as Extract<typeof r, { ok: false }>).error;
      await audit("chat_intent", { ok: false, source: r.source, error: e, intent: null });
      return err(e === "mainnet_blocked" ? 403 : 422, e, { source: r.source });
    }
    await audit("chat_intent", { ok: true, source: r.source, error: null, intent: r.intent });
    // só um rascunho: o cliente mostra o resumo e, se o usuário confirmar, chama "propose" (risco + simulação + aprovação + assinatura)
    return ok({ intent: r.intent, summary: r.summary, source: r.source, model: r.model, next: "confirm_then_propose", proposalCreated: false });
  }

  // ─────────── Histórico verificável ───────────
  if (feature === "trackRecord") {
    if (!c.p4) return err(503, "migration_pending");
    const rows = await c.p4.listTrack(c.userId, 5000);
    if (rows === "missing_table") return err(503, "migration_pending");
    if (op === "track_record_sync") {
      const [fills, proposals] = await Promise.all([
        c.p3 ? c.p3.listPaperFills(c.userId, null, 1000) : Promise.resolve([]),
        c.store.listProposals(c.userId, 500),
      ]);
      const add = await buildAppend(c.userId, rows, fills === "missing_table" ? [] : fills, proposals === "missing_table" ? [] : proposals, nowIso());
      if (add.length) {
        const s = await c.p4.appendTrack(add);
        if (s === "missing_table") return err(503, "migration_pending");
        if (s === "conflict") return err(409, "track_record_conflict");
        if (s !== true) return err(500, "save_failed");
        await audit("track_record_append", { from: add[0].seq, to: add[add.length - 1].seq, head: add[add.length - 1].hash });
      }
      const all = [...rows, ...add];
      return ok({ appended: add.length, verify: await verifyChain(all), stats: trackStats(all) });
    }
    return ok({ rows, verify: await verifyChain(rows), stats: trackStats(rows), algorithm: "sha256(prev_hash|seq|kind|ref_id|at|canonical_json(payload))" });
  }
  return null;
}
