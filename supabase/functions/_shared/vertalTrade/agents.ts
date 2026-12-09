// Vertal Trade AI · camada multiagente. Um orquestrador e 8 agentes especializados alimentam o pipeline.
// Regras fixas: agente NUNCA assina, NUNCA envia transação, NUNCA promete retorno. Só métricas verificáveis.
// Fonte ausente = "unavailable" (nunca inventamos dado). O Risco tem poder de veto; o Backtest é a porta de entrada.

import { backtestStrategy, type BacktestReport, directionalEstimate, scoreLadder, type LadderRow, STRATEGIES, type StrategyId } from "./backtest.ts";
import { detectRegime, type Candle, type RegimeReading } from "./quant.ts";
import { bookStats, type BookStats, type OrderBook, simulateFill } from "./risk.ts";
import type { MergedQuote } from "./market.ts";
import type { PmOdds } from "./polymarket.ts";
import type { PublicSignals } from "./signals.ts";

export type AgentId = "mercado" | "sentimento" | "onchain" | "estrategia" | "backtest" | "risco" | "execucao" | "auditoria";

export const AGENTS: Array<{ id: AgentId; role: string }> = [
  { id: "mercado", role: "Preços (CoinGecko × CoinMarketCap), livro de ofertas, liquidez" },
  { id: "sentimento", role: "X / Reddit / Telegram / Polymarket (só fontes reais configuradas)" },
  { id: "onchain", role: "Fluxo de baleias, pools de DEX" },
  { id: "estrategia", role: "Sinais com tese escrita, escolhidos pelo regime" },
  { id: "backtest", role: "Teste histórico com custos e fora da amostra antes de qualquer sinal" },
  { id: "risco", role: "Tamanho de posição, stop, limite diário, VETO" },
  { id: "execucao", role: "Monta a transação e a melhor rota; só envia após assinatura do usuário" },
  { id: "auditoria", role: "Registro público de acertos e erros, métricas verificáveis" },
];

export interface AgentLogEntry { agent: AgentId; ts: number; level: "info" | "warn" | "veto"; message: string; data?: Record<string, unknown> }

export interface AgentInputs {
  asset: string;
  quote: MergedQuote | null;
  candles: Candle[];
  book: OrderBook | null;
  sentimentSources: { x: boolean; reddit: boolean; telegram: boolean };
  polymarket: PmOdds[] | null; // null = flag desligado
  onchain: { whaleFlows: unknown[] | null; dexPools: Array<{ venue: string; priceUsd: number; liquidityUsd: number }> | null };
  periodsPerYear: number;
  now?: number;
  /** Fase 2 (VERTAL_TRADE_PUBLIC_SIGNALS): Fear & Greed, volume de DEX e métricas on-chain públicas. Ausente = indisponível. */
  publicSignals?: PublicSignals | null;
}

export interface Signal {
  id: string;
  asset: string;
  side: "buy" | "flat";
  strategy: StrategyId;
  thesis: string;
  regime: RegimeReading;
  backtest: BacktestReport;
  stopPct: number;
  sizeFraction: number; // fração da banca (1/4 Kelly, teto 2%)
  /** "estimate" sempre: não é previsão garantida. */
  label: "signal_not_advice";
}

export interface OrchestratorResult {
  asset: string;
  market: { quote: MergedQuote | null; book: BookStats | null; status: "ok" | "partial" | "unavailable" };
  sentiment: { status: "ok" | "unavailable"; sources: string[]; polymarket: PmOdds[] | null; fearGreed?: PublicSignals["fearGreed"] };
  onchain: { status: "ok" | "unavailable"; dexPools: AgentInputs["onchain"]["dexPools"]; dexVolume?: PublicSignals["dexVolume"]; metrics?: PublicSignals["onchain"] };
  regime: RegimeReading;
  backtests: BacktestReport[];
  ladder: LadderRow[];
  signals: Signal[];
  estimate: ReturnType<typeof directionalEstimate>;
  exitSimulation: { qtyUsd: number; slippageBps: number | null } | null;
  log: AgentLogEntry[];
  disclaimer: "not_investment_advice";
}

/** Orquestrador: roda os agentes em ordem e devolve só sinais que passaram no Backtest e não foram vetados. */
export function runAgents(i: AgentInputs): OrchestratorResult {
  const now = i.now ?? Date.now();
  const log: AgentLogEntry[] = [];
  const L = (agent: AgentId, level: AgentLogEntry["level"], message: string, data?: Record<string, unknown>) => log.push({ agent, ts: now, level, message, data });

  // Mercado
  const bs = i.book ? bookStats(i.book) : null;
  const mStatus = i.quote?.priceUsd && bs ? "ok" : i.quote?.priceUsd || bs ? "partial" : "unavailable";
  L("mercado", i.quote?.diverged ? "warn" : "info", i.quote?.priceUsd ? `price_usd=${i.quote.priceUsd.toFixed(6)} sources=${i.quote.sources.length}` : "price_unavailable", {
    divergenceBps: i.quote?.divergenceBps ?? null, spreadBps: bs?.spreadBps ?? null, depthUsd1pct: bs?.depthUsd1pct ?? null,
  });

  // Sentimento: só fontes reais configuradas (nesta fase nenhuma rede social tem integração → unavailable)
  const ps = i.publicSignals ?? null;
  const sources = [i.sentimentSources.x && "x", i.sentimentSources.reddit && "reddit", i.sentimentSources.telegram && "telegram", i.polymarket && i.polymarket.length ? "polymarket" : null, ps?.fearGreed ? "fear_greed" : null].filter(Boolean) as string[];
  L("sentimento", sources.length ? "info" : "warn", sources.length ? `sources=${sources.join(",")}${ps?.fearGreed ? ` fear_greed=${ps.fearGreed.value}(${ps.fearGreed.classification})` : ""}` : "unavailable_no_real_source");

  // On-chain
  const ocOk = !!(i.onchain.dexPools && i.onchain.dexPools.length) || !!ps?.dexVolume || !!ps?.onchain.length;
  L("onchain", ocOk ? "info" : "warn", ocOk
    ? [i.onchain.dexPools?.length ? `dex_pools=${i.onchain.dexPools.length}` : null, ps?.dexVolume ? `dex_volume_24h_usd=${Math.round(ps.dexVolume.total24hUsd)}(${ps.dexVolume.chain})` : null, ...(ps?.onchain ?? []).map((m) => `${m.name}=${m.value}`)].filter(Boolean).join(" ")
    : "unavailable");

  // Regime (Estratégia escolhe a família pelo regime)
  const closes = i.candles.map((c) => c.c);
  const regime = detectRegime(closes);
  L("estrategia", "info", `regime=${regime.regime} hurst=${regime.hurst?.toFixed(3) ?? "n/a"} p_trend=${regime.pTrend?.toFixed(2) ?? "n/a"}`);

  // Backtest: todas as estratégias são testadas (para a escada), mas só as da família do regime viram sinal
  const backtests = (Object.keys(STRATEGIES) as StrategyId[]).map((id) => backtestStrategy(i.candles, id, { periodsPerYear: i.periodsPerYear }));
  for (const b of backtests) {
    L("backtest", b.passed ? "info" : "warn", `${b.strategy}: oos=${(b.outOfSample.totalReturn * 100).toFixed(2)}% bh=${(b.buyHoldOutOfSample.totalReturn * 100).toFixed(2)}% dd=${(b.outOfSample.maxDrawdown * 100).toFixed(1)}% win=${(b.outOfSample.winRate * 100).toFixed(0)}% sharpe=${b.outOfSample.sharpe.toFixed(2)} trades=${b.outOfSample.trades}`, { passed: b.passed, reasons: b.rejectReasons });
  }
  const ladder = scoreLadder(backtests);

  const signals: Signal[] = [];
  const lastIdx = closes.length - 1;
  for (const b of backtests) {
    if (!b.passed) continue;
    if (regime.prefer === "stand_aside") {
      L("risco", "veto", `${b.strategy}: veto no_clear_regime`);
      continue;
    }
    if (b.family !== regime.prefer) continue;
    if (i.quote?.diverged) {
      L("risco", "veto", `${b.strategy}: veto price_sources_diverge`);
      continue;
    }
    const pos = STRATEGIES[b.strategy].positions(closes, b.params);
    const side = pos[lastIdx] === 1 ? "buy" : "flat";
    const stopPct = Math.max(0.01, Math.min(0.1, b.outOfSample.avgLoss || 0.03));
    signals.push({
      id: `${i.asset}:${b.strategy}:${i.candles[lastIdx]?.t ?? now}`,
      asset: i.asset, side, strategy: b.strategy, thesis: b.thesis, regime, backtest: b, stopPct,
      sizeFraction: b.kellyFraction, label: "signal_not_advice",
    });
    L("estrategia", "info", `${b.strategy}: signal=${side}`, { thesis: b.thesis });
  }

  // Simulador de saída (Execução consulta o livro antes de qualquer entrada): US$ 100 de referência
  let exitSim: OrchestratorResult["exitSimulation"] = null;
  if (i.book && bs) {
    const qty = 100 / bs.mid;
    const f = simulateFill(i.book, "sell", qty);
    exitSim = { qtyUsd: 100, slippageBps: Number.isFinite(f.slippageBps) ? f.slippageBps : null };
    L("execucao", "info", `exit_sim_100usd_slippage_bps=${exitSim.slippageBps?.toFixed(2) ?? "n/a"}`);
  }

  const estimate = directionalEstimate(closes);
  L("auditoria", "info", `signals=${signals.length} passed_backtests=${backtests.filter((b) => b.passed).length}/${backtests.length} estimate=${estimate.direction} hit_rate=${estimate.backtestedHitRate === null ? "n/a" : (estimate.backtestedHitRate * 100).toFixed(1) + "%"}`);

  return {
    asset: i.asset,
    market: { quote: i.quote, book: bs, status: mStatus },
    sentiment: { status: sources.length ? "ok" : "unavailable", sources, polymarket: i.polymarket, ...(ps ? { fearGreed: ps.fearGreed } : {}) },
    onchain: { status: ocOk ? "ok" : "unavailable", dexPools: i.onchain.dexPools, ...(ps ? { dexVolume: ps.dexVolume, metrics: ps.onchain } : {}) },
    regime, backtests, ladder, signals, estimate, exitSimulation: exitSim, log,
    disclaimer: "not_investment_advice",
  };
}

/** Auditoria: acertos/erros de sinais já resolvidos (preço de saída conhecido). Métrica verificável, sem promessa. */
export function auditScore(resolved: Array<{ side: "buy"; entry: number; exit: number; costPerSide: number }>): {
  total: number; hits: number; misses: number; hitRate: number | null; avgNetReturn: number | null;
} {
  const nets = resolved.map((r) => (r.exit * (1 - r.costPerSide)) / (r.entry * (1 + r.costPerSide)) - 1);
  const hits = nets.filter((n) => n > 0).length;
  return {
    total: nets.length, hits, misses: nets.length - hits,
    hitRate: nets.length ? hits / nets.length : null,
    avgNetReturn: nets.length ? nets.reduce((a, b) => a + b, 0) / nets.length : null,
  };
}

/** Texto do analista: só métricas, nunca promessa. Bloqueia palavras de garantia por segurança. */
export const PROMISE = /(garantid|guarantee|sem risco|risk[- ]free|lucro certo|sure profit|vai subir com certeza|100% de acerto|ganho garantido|retorno garantido)/i;
export function analystText(r: OrchestratorResult, lang: "pt" | "en" | "es" = "pt"): string {
  const b = r.ladder[0];
  const lines: string[] = [];
  const t = {
    pt: { reg: "Regime", none: "Nenhuma estratégia bateu o buy-and-hold depois dos custos fora da amostra — sem sinal.", best: "Melhor na escada", est: "Estimativa (não é previsão; pode errar)", acc: "acerto medido", na: "sem amostra suficiente", disc: "Não é recomendação de investimento." },
    en: { reg: "Regime", none: "No strategy beat buy-and-hold after costs out of sample — no signal.", best: "Top of the ladder", est: "Estimate (not a forecast; it can be wrong)", acc: "measured hit rate", na: "not enough samples", disc: "Not investment advice." },
    es: { reg: "Régimen", none: "Ninguna estrategia superó al buy-and-hold después de costos fuera de muestra — sin señal.", best: "Mejor en la escalera", est: "Estimación (no es pronóstico; puede fallar)", acc: "acierto medido", na: "muestra insuficiente", disc: "No es recomendación de inversión." },
  }[lang];
  lines.push(`${t.reg}: ${r.regime.regime} (Hurst ${r.regime.hurst?.toFixed(2) ?? "n/a"}, HMM p=${r.regime.pTrend?.toFixed(2) ?? "n/a"}).`);
  if (!r.signals.length) lines.push(t.none);
  if (b) lines.push(`${t.best}: ${b.strategy} — OOS ${(b.oosReturn * 100).toFixed(2)}%, vs B&H ${(b.edgeVsBuyHold * 100).toFixed(2)} p.p., Sharpe ${b.oosSharpe.toFixed(2)}.`);
  lines.push(`${t.est}: ${r.estimate.direction} — ${t.acc} ${r.estimate.backtestedHitRate === null ? t.na : (r.estimate.backtestedHitRate * 100).toFixed(1) + "%"} (n=${r.estimate.samples}).`);
  lines.push(t.disc);
  // Os rótulos acima não podem conter "garantid"/"guarantee": o filtro abaixo trocaria o texto todo só pelo aviso (bug da Fase 6).
  const out = lines.join("\n");
  return PROMISE.test(out) ? t.disc : out;
}
