// Vertal Trade AI · Fase 3 · ops novas da ação "trade_ai" (todas atrás do próprio flag, todas sem dinheiro real).
//
//   POST {op:"paper_status"}                                   → conta simulada marcada a mercado + execuções
//   POST {op:"paper_order", asset, side, usd? | qty?}           → execução SIMULADA a preço real (taxa 0,10% + gás + deslizamento)
//   POST {op:"paper_tick", assets?}                            → os agentes rodam ao vivo e operam SÓ a conta simulada
//   POST {op:"paper_reset"}                                    → nova conta simulada (o histórico antigo fica guardado)
//   POST {op:"backtest_lab", asset, interval?, strategies?, splitRatio?, slippageBps?, venueFeeBps?}
//   POST {op:"portfolio"}                                      → 6 testnets + conta simulada (nunca somadas)
//   POST {op:"tx_history"}                                     → histórico unificado (para a tela e o CSV)
//   POST {op:"alerts_list" | "alerts_save" | "alerts_delete" | "alerts_check"}   → SÓ AVISO, nunca executa
//   POST {op:"security_overview"}                              → eventos de segurança, limites, kill switch, auditoria
//   POST {op:"mainnet_readiness"}                              → checklist jurídico (mainnet continua bloqueada)
//
// Nada aqui cria proposta real, aprova, assina ou transmite.

import { agentsFor } from "./orchestrate.ts";
import { evaluateAlerts, MAX_ALERTS_PER_USER, parseAlertRule, type AlertReadings, type AlertRow } from "./alerts.ts";
import { LAB_INTERVALS, LAB_MIN_BARS, labCandles, runLab } from "./backtestLab.ts";
import { STRATEGIES, type StrategyId } from "./backtest.ts";
import type { ChainKey } from "./chains.ts";
import { type Phase3Flags, phase3Flags, type TradeEnv, type TradeLimits } from "./config.ts";
import { jupiterFillQuote, livePrices, SOLANA_MINTS } from "./livePrices.ts";
import { krakenBook, krakenCandles, type FetchLike } from "./market.ts";
import { mainnetReadiness } from "./mainnetReadiness.ts";
import { agentPaperDecision, applyPaperOrder, isPaperAsset, newPaperAccount, PAPER_ASSETS, PAPER_TICK_MIN_MS, paperEquity, paperGasUsd, type PaperAccount, type PaperOrder } from "./paper.ts";
import type { Phase3Store } from "./phase3Store.ts";
import { testnetHoldings, testnetTradeStats, unifiedHistory, type TestnetBalance } from "./portfolio.ts";
import { detectRegime } from "./quant.ts";
import { bookStats, simulateFill } from "./risk.ts";
import { fearGreed } from "./signals.ts";
import type { TradeStore } from "./store.ts";

export interface Phase3Ctx {
  env: TradeEnv;
  userId: string;
  store: TradeStore;
  p3?: Phase3Store;
  fetch: FetchLike;
  now: () => number;
  random: () => string;
  keys: { coingecko: string | null; cmc: string | null };
  lim: TradeLimits;
  kill: boolean;
  publicSignals: boolean;
  /** Saldos das testnets vinculadas (mesma lógica do op "balances"). */
  testnetBalances: () => Promise<Record<string, Array<{ symbol: string; baseUnits: string; decimals: number }> | null>>;
}

type R = { status: number; body: Record<string, unknown> };
const ok = (body: Record<string, unknown>): R => ({ status: 200, body: { ...body, disclaimer: "not_investment_advice" } });
const err = (status: number, error: string, extra: Record<string, unknown> = {}): R => ({ status, body: { error, ...extra } });

const OPS: Record<string, keyof Phase3Flags> = {
  paper_status: "paper", paper_order: "paper", paper_tick: "paper", paper_reset: "paper",
  backtest_lab: "backtestLab",
  portfolio: "portfolio", tx_history: "portfolio",
  alerts_list: "alerts", alerts_save: "alerts", alerts_delete: "alerts", alerts_check: "alerts",
  security_overview: "securityMonitor",
};
export const PHASE3_OPS = [...Object.keys(OPS), "mainnet_readiness"];

/** null = não é op da Fase 3 (o handler segue). */
export async function handlePhase3(op: string, body: Record<string, unknown>, c: Phase3Ctx): Promise<R | null> {
  if (op === "mainnet_readiness") return ok({ readiness: mainnetReadiness(c.env) });
  const feature = OPS[op];
  if (!feature) return null;
  const flags = phase3Flags(c.env);
  if (!flags[feature]) return err(404, "feature_disabled", { feature });
  const p3 = c.p3;
  const nowIso = () => new Date(c.now()).toISOString();

  // ─────────── Paper trading ───────────
  if (feature === "paper") {
    if (!p3) return err(503, "migration_pending");
    const loaded = await p3.getPaperAccount(c.userId);
    if (loaded === "missing_table") return err(503, "migration_pending");
    let acc: PaperAccount = loaded ?? newPaperAccount(c.userId, nowIso());
    if (!loaded) {
      const s = await p3.savePaperAccount(acc);
      if (s !== true) return err(s === "missing_table" ? 503 : 500, s === "missing_table" ? "migration_pending" : "save_failed");
    }

    if (op === "paper_reset") {
      acc = newPaperAccount(c.userId, nowIso(), acc.epoch + 1);
      const s = await p3.savePaperAccount(acc);
      if (s !== true) return err(500, "save_failed");
      await audit(c, "paper_reset", { epoch: acc.epoch });
      return ok({ account: paperEquity(acc, {}), epoch: acc.epoch });
    }

    if (op === "paper_status") {
      const syms = [...new Set([...acc.positions.map((p) => p.asset), "SOL", "ETH"])];
      const [px, fills] = await Promise.all([livePrices(syms, c.fetch, c.keys.coingecko, c.now()).catch(() => ({})), p3.listPaperFills(c.userId, acc.epoch, 100)]);
      const prices = Object.fromEntries(Object.entries(px).map(([k, v]) => [k, v.priceUsd]));
      return ok({ account: paperEquity(acc, prices), epoch: acc.epoch, lastTickAt: acc.last_tick_at, fills: fills === "missing_table" ? [] : fills, assets: Object.keys(PAPER_ASSETS), prices: px });
    }

    if (c.kill) return err(423, "kill_switch_on");

    if (op === "paper_order") {
      const asset = String(body.asset ?? "").toUpperCase();
      const side = body.side === "buy" || body.side === "sell" ? body.side : null;
      if (!isPaperAsset(asset)) return err(400, "unknown_asset");
      if (!side) return err(400, "invalid_side");
      const pos = acc.positions.find((p) => p.asset === asset) ?? null;
      const usd = side === "buy" ? Number(body.usd) : undefined;
      const qty = side === "sell" ? (body.qty === "all" || body.qty === undefined ? "all" : Number(body.qty)) : undefined;
      if (side === "buy" && !(Number.isFinite(usd) && usd! > 0)) return err(400, "invalid_amount");
      if (side === "buy" && usd! > c.lim.maxTradeUsd) return err(400, "above_max_trade", { maxTradeUsd: c.lim.maxTradeUsd });
      const order = await priceOrder(c, { asset, side, usd, qty: qty === "all" ? pos?.qty ?? 0 : qty });
      if ("error" in order) return err(422, order.error);
      const r = applyPaperOrder(acc, { ...order, qty, source: "manual" }, `pf_${c.random().slice(0, 24)}`, nowIso());
      if (!r.ok) return err(409, (r as { error: string }).error);
      const saved = await persistFill(p3, r.account, r.fill);
      if (saved !== true) return err(500, "save_failed");
      await audit(c, "paper_fill", { fill: r.fill.id, asset, side, source: "manual", notional: r.fill.notional_usd, fee: r.fill.fee_usd, slippageBps: r.fill.slippage_bps });
      return ok({ fill: r.fill, account: paperEquity(r.account, { [asset]: order.midUsd }) });
    }

    if (op === "paper_tick") {
      if (acc.last_tick_at && c.now() - Date.parse(acc.last_tick_at) < PAPER_TICK_MIN_MS) return err(429, "tick_too_soon", { retryAfterMs: PAPER_TICK_MIN_MS - (c.now() - Date.parse(acc.last_tick_at)) });
      const wanted = Array.isArray(body.assets) ? body.assets.map((a) => String(a).toUpperCase()).filter(isPaperAsset) : [];
      const assets = [...new Set(wanted.length ? wanted : ["SOL", "ETH"])].slice(0, 3);
      const decisions: Array<Record<string, unknown>> = [];
      acc = { ...acc, last_tick_at: nowIso() };
      for (const asset of assets) {
        const r = await agentsFor(asset, 1440, { env: c.env, fetch: c.fetch, keys: c.keys, maxDivBps: c.lim.maxSourceDivergenceBps, now: c.now(), publicSignals: c.publicSignals }).catch(() => null);
        if (!r) { decisions.push({ asset, action: "hold", reason: "agents_unavailable" }); continue; }
        // Sinais só existem se passaram na porta do backtest; a melhor estratégia aprovada decide.
        const top = r.signals[0] ?? null;
        const px = await livePrices([asset], c.fetch, c.keys.coingecko, c.now()).catch(() => ({} as Record<string, { priceUsd: number }>));
        const mid = px[asset]?.priceUsd ?? r.market.quote?.priceUsd ?? null;
        if (!mid) { decisions.push({ asset, action: "hold", reason: "price_unavailable" }); continue; }
        const eq = paperEquity(acc, { [asset]: mid }).equityUsd;
        const pos = acc.positions.find((p) => p.asset === asset) ?? null;
        const d = agentPaperDecision({ asset, signal: top ? { id: top.id, side: top.side, strategy: top.strategy, sizeFraction: top.sizeFraction, stopPct: top.stopPct, passed: top.backtest.passed } : null, position: pos, equityUsd: eq, midUsd: mid });
        if (d.action === "hold") { decisions.push({ asset, ...d, regime: r.regime.regime }); continue; }
        const order = await priceOrder(c, { asset, side: d.action === "buy" ? "buy" : "sell", usd: d.action === "buy" ? d.usd : undefined, qty: d.action === "sell_all" ? pos?.qty ?? 0 : undefined });
        if ("error" in order) { decisions.push({ asset, action: "hold", reason: order.error }); continue; }
        const res = applyPaperOrder(acc, { ...order, qty: d.action === "sell_all" ? "all" : undefined, source: "agent", strategy: top?.strategy ?? null, signalId: top?.id ?? null, reason: d.reason }, `pf_${c.random().slice(0, 24)}`, nowIso());
        if (!res.ok) { decisions.push({ asset, action: "hold", reason: (res as { error: string }).error }); continue; }
        acc = res.account;
        const s = await p3.addPaperFill(res.fill);
        if (s !== true) return err(500, "save_failed");
        decisions.push({ asset, action: d.action, reason: d.reason, fill: res.fill.id, strategy: top?.strategy ?? null });
        await audit(c, "paper_agent_fill", { asset, action: d.action, reason: d.reason, strategy: top?.strategy ?? null, fill: res.fill.id, notional: res.fill.notional_usd, fee: res.fill.fee_usd });
      }
      const s = await p3.savePaperAccount(acc);
      if (s !== true) return err(500, "save_failed");
      await audit(c, "paper_tick", { assets, decisions: decisions.map((x) => ({ asset: x.asset, action: x.action, reason: x.reason })) });
      return ok({ decisions, account: paperEquity(acc, {}), executesRealFunds: false });
    }
  }

  // ─────────── Laboratório de backtest ───────────
  if (feature === "backtestLab") {
    const asset = String(body.asset ?? "SOL").toUpperCase();
    const interval = LAB_INTERVALS[Number(body.interval)] ? Number(body.interval) : 1440;
    const strategies = Array.isArray(body.strategies) ? (body.strategies.map(String).filter((s) => s in STRATEGIES) as StrategyId[]) : undefined;
    const { candles, source } = await labCandles(asset, interval, c.fetch, c.keys.coingecko);
    if (candles.length < LAB_MIN_BARS) return err(422, "insufficient_history", { bars: candles.length, source });
    const run = runLab(candles, { strategies, splitRatio: Number(body.splitRatio), slippageBps: Number(body.slippageBps), venueFeeBps: Number(body.venueFeeBps), periodsPerYear: LAB_INTERVALS[interval] });
    const first = candles[0].t, last = candles[candles.length - 1].t;
    if (p3) {
      await p3.saveBacktestRun({
        id: `bt_${c.random().slice(0, 24)}`, user_id: c.userId, asset, interval_min: interval, source, settings: { costs: run.costs, gate: run.gate },
        summary: { bars: run.bars, passed: run.passedCount, best: run.bestPassed, reports: run.reports.map((r) => ({ s: r.strategy, oos: r.outOfSample.totalReturn, bh: r.buyHoldOutOfSample.totalReturn, passed: r.passed })) },
        created_at: nowIso(),
      }).catch(() => "error");
    }
    await audit(c, "backtest_lab_run", { asset, interval, source, passed: run.passedCount, best: run.bestPassed });
    return ok({ asset, interval, source, range: { from: new Date(first).toISOString(), to: new Date(last).toISOString() }, ...run });
  }

  // ─────────── Portfólio e histórico ───────────
  if (feature === "portfolio") {
    const [proposals, fees] = await Promise.all([c.store.listProposals(c.userId, 200), c.store.listFees(c.userId, 200)]);
    if (proposals === "missing_table") return err(503, "migration_pending");
    const feeRows = fees === "missing_table" ? [] : fees;
    const acc = p3 ? await p3.getPaperAccount(c.userId) : null;
    const paperAcc = acc && acc !== "missing_table" ? acc : null;
    const fills = p3 && paperAcc ? await p3.listPaperFills(c.userId, null, 500) : [];
    const fillRows = fills === "missing_table" ? [] : fills;
    if (op === "tx_history") return ok({ rows: unifiedHistory(proposals, fillRows, feeRows) });
    const bal = await c.testnetBalances();
    const flat: TestnetBalance[] = Object.entries(bal).flatMap(([chain, list]) => (list ?? []).map((b) => ({ chain: chain as ChainKey, ...b })));
    const syms = [...new Set([...flat.map((b) => (b.symbol === "WETH" ? "ETH" : b.symbol)), ...(paperAcc?.positions.map((p) => p.asset) ?? [])])];
    const px = await livePrices(syms, c.fetch, c.keys.coingecko, c.now()).catch(() => ({} as Record<string, { priceUsd: number }>));
    const prices = Object.fromEntries(Object.entries(px).map(([k, v]) => [k, v.priceUsd]));
    return ok({
      testnet: { holdings: testnetHoldings(flat, prices), stats: testnetTradeStats(proposals, feeRows), label: "testnet_no_real_value" },
      paper: paperAcc ? paperEquity(paperAcc, prices) : null,
      neverSummed: true,
    });
  }

  // ─────────── Alertas (só aviso) ───────────
  if (feature === "alerts") {
    if (!p3) return err(503, "migration_pending");
    const list = await p3.listAlerts(c.userId);
    if (list === "missing_table") return err(503, "migration_pending");
    if (op === "alerts_list") {
      const notes = await p3.listNotifications(c.userId, 30);
      return ok({ alerts: list, notifications: notes === "missing_table" ? [] : notes, action: "notify_only" });
    }
    if (op === "alerts_save") {
      const asset = String(body.asset ?? "").toUpperCase();
      if (!PAPER_ASSETS[asset] && !["XLM", "CKB", "BOBA", "BONE", "SHIB", "DOGE", "USDC"].includes(asset)) return err(400, "unknown_asset");
      const rule = parseAlertRule(body.rule);
      if (!rule) return err(400, "invalid_rule");
      const id = typeof body.id === "string" && /^al_[A-Za-z0-9]{8,40}$/.test(body.id) ? body.id : `al_${c.random().slice(0, 24)}`;
      const exists = list.find((a) => a.id === id);
      if (!exists && list.length >= MAX_ALERTS_PER_USER) return err(429, "too_many_alerts", { max: MAX_ALERTS_PER_USER });
      const row: AlertRow = { id, user_id: c.userId, asset, rule, active: body.active !== false, last_triggered_at: exists?.last_triggered_at ?? null, last_value: exists?.last_value ?? null, created_at: exists?.created_at ?? nowIso() };
      const s = await p3.saveAlert(row);
      if (s !== true) return err(500, "save_failed");
      return ok({ alert: row });
    }
    if (op === "alerts_delete") {
      const id = String(body.id ?? "");
      if (!list.some((a) => a.id === id)) return err(404, "not_found");
      await p3.deleteAlert(c.userId, id);
      return ok({ deleted: id });
    }
    // alerts_check: coleta as leituras reais e devolve AVISOS. Nenhuma proposta, aprovação ou envio.
    const active = list.filter((a) => a.active);
    const assets = [...new Set(active.map((a) => a.asset))].slice(0, 5);
    const lang = body.lang === "en" || body.lang === "es" ? body.lang : "pt";
    if (!assets.length) return ok({ notifications: [], checked: 0, action: "notify_only" });
    const needRegime = new Set(active.filter((a) => a.rule.kind === "regime").map((a) => a.asset));
    const needBook = new Set(active.filter((a) => a.rule.kind === "risk" && a.rule.metric === "spread_bps").map((a) => a.asset));
    const needFg = active.some((a) => a.rule.kind === "risk" && a.rule.metric === "fear_greed");
    const [px, fg] = await Promise.all([livePrices(assets, c.fetch, c.keys.coingecko, c.now()).catch(() => ({} as Awaited<ReturnType<typeof livePrices>>)), needFg ? fearGreed(c.fetch).catch(() => null) : Promise.resolve(null)]);
    const readings: Record<string, AlertReadings> = {};
    for (const a of assets) {
      const [cs, book] = await Promise.all([
        needRegime.has(a) ? krakenCandles(a, 1440, c.fetch).catch(() => []) : Promise.resolve([]),
        needBook.has(a) ? krakenBook(a, c.fetch).catch(() => null) : Promise.resolve(null),
      ]);
      const bs = book ? bookStats(book) : null;
      readings[a] = {
        priceUsd: px[a]?.priceUsd ?? null,
        regime: cs.length >= 60 ? detectRegime(cs.map((x) => x.c)).regime : null,
        sourceDivergenceBps: px[a]?.divergenceBps ?? null,
        spreadBps: bs?.spreadBps ?? null,
        fearGreed: fg?.value ?? null,
      };
    }
    const ev = evaluateAlerts(active, readings, c.now(), lang);
    for (const o of ev.observed) await p3.patchAlert(c.userId, o.id, { last_value: o.value });
    for (const t of ev.triggered) await p3.patchAlert(c.userId, t.id, { last_triggered_at: nowIso(), ...(typeof t.value === "string" ? { last_value: t.value } : {}) });
    if (ev.notifications.length) await p3.addNotifications(ev.notifications);
    return ok({ notifications: ev.notifications, checked: active.length, readings, action: "notify_only" });
  }

  // ─────────── Monitoramento de segurança ───────────
  if (feature === "securityMonitor") {
    const day = new Date(c.now()).toISOString().slice(0, 10);
    const [events, usage, audits] = await Promise.all([
      p3 ? p3.listSecurityEvents(c.userId, 100) : Promise.resolve([] as never[]),
      c.store.usageToday(c.userId, day),
      c.store.listEvents(c.userId, 100),
    ]);
    const ev = events === "missing_table" ? [] : events;
    const since = (ms: number) => ev.filter((e) => c.now() - Date.parse(e.created_at) <= ms);
    const count = (list: typeof ev) => list.reduce((m, e) => ({ ...m, [e.kind]: (m[e.kind] ?? 0) + 1 }), {} as Record<string, number>);
    const AGENT_STEPS = new Set(["agents_run", "analyst_run", "risk_veto", "paper_agent_fill", "paper_tick", "paper_fill", "paper_reset", "backtest_lab_run", "simulation_failed", "tx_mismatch"]);
    return ok({
      killSwitch: c.kill,
      limits: c.lim,
      usageToday: usage === "missing_table" ? null : usage,
      securityEvents: ev.slice(0, 50),
      counts: { last24h: count(since(86_400_000)), last7d: count(since(7 * 86_400_000)), critical24h: since(86_400_000).filter((e) => e.severity === "critical").length },
      agentAudit: (audits === "missing_table" ? [] : audits).filter((e) => AGENT_STEPS.has(e.step) || (e.data as Record<string, unknown>)?.by === "agent").slice(0, 50),
      mainnet: mainnetReadiness(c.env),
    });
  }
  return null;
}

async function audit(c: Phase3Ctx, step: string, data: Record<string, unknown>) {
  await c.store.addEvent({ proposal_id: null, user_id: c.userId, step, data: { ...data, simulated: true }, created_at: new Date(c.now()).toISOString() }).catch(() => {});
}

async function persistFill(p3: Phase3Store, acc: PaperAccount, fill: Parameters<Phase3Store["addPaperFill"]>[0]) {
  const a = await p3.addPaperFill(fill);
  if (a !== true) return a;
  return p3.savePaperAccount(acc);
}

/** Preço justo (CoinGecko × DefiLlama), preço executável (Jupiter ou livro Kraken) e gás estimado — tudo real e público. */
async function priceOrder(c: Phase3Ctx, o: { asset: string; side: "buy" | "sell"; usd?: number; qty?: number }):
  Promise<Omit<PaperOrder, "source" | "qty"> | { error: string }> {
  const venue = PAPER_ASSETS[o.asset].venue;
  const native = venue === "solana" ? "SOL" : "ETH";
  const px = await livePrices([o.asset, native, "USDC"], c.fetch, c.keys.coingecko, c.now()).catch(() => ({} as Awaited<ReturnType<typeof livePrices>>));
  const mid = px[o.asset];
  if (!mid) return { error: "price_unavailable" };
  if (mid.divergenceBps !== null && mid.divergenceBps > c.lim.maxSourceDivergenceBps) return { error: "price_sources_diverge" };
  let routePriceUsd: number | null = null;
  let bookSlippageBps: number | null = null;
  const notionalUsd = o.side === "buy" ? (o.usd ?? 0) : (o.qty ?? 0) * mid.priceUsd;
  if (venue === "solana" && o.asset !== "USDC" && notionalUsd > 0) {
    const usdcPx = px.USDC?.priceUsd ?? 1;
    const dec = SOLANA_MINTS[o.asset].decimals;
    const q = o.side === "buy"
      ? await jupiterFillQuote({ inputSymbol: "USDC", outputSymbol: o.asset, amountBase: BigInt(Math.floor((notionalUsd / usdcPx) * 1e6)), f: c.fetch }).catch(() => null)
      : await jupiterFillQuote({ inputSymbol: o.asset, outputSymbol: "USDC", amountBase: BigInt(Math.floor((o.qty ?? 0) * 10 ** dec)), f: c.fetch }).catch(() => null);
    if (q && q.outAmount > 0n && q.inAmount > 0n) {
      routePriceUsd = o.side === "buy"
        ? ((Number(q.inAmount) / 1e6) * usdcPx) / (Number(q.outAmount) / 10 ** dec)
        : ((Number(q.outAmount) / 1e6) * usdcPx) / (Number(q.inAmount) / 10 ** dec);
    }
  }
  if (routePriceUsd === null && notionalUsd > 0) {
    const book = await krakenBook(o.asset, c.fetch).catch(() => null);
    if (book) {
      const sim = simulateFill(book, o.side, notionalUsd / mid.priceUsd);
      if (sim.complete && Number.isFinite(sim.slippageBps)) bookSlippageBps = Math.max(0, sim.slippageBps);
    }
  }
  return {
    asset: o.asset, side: o.side, usd: o.usd, midUsd: mid.priceUsd, priceSources: mid.sources.map((s) => s.source),
    routePriceUsd, bookSlippageBps, gasUsd: paperGasUsd(venue, px[native]?.priceUsd ?? null),
  };
}
