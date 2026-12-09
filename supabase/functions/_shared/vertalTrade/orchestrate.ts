// Vertal Trade AI · busca os dados reais e chama o orquestrador puro (agents.ts). Fonte que falha = "unavailable".
import { runAgents, type OrchestratorResult } from "./agents.ts";
import { isPolymarketDataEnabled, phase4Flags, type TradeEnv } from "./config.ts";
import { krakenBook, krakenCandles, marketSnapshot, type FetchLike } from "./market.ts";
import { polymarketUpDownOdds } from "./polymarket.ts";
import { publicSignals } from "./signals.ts";

const PPY: Record<number, number> = { 15: 35_040, 60: 8_760, 240: 2_190, 1440: 365 };

export async function agentsFor(asset: string, interval: number, d: {
  env: TradeEnv; fetch: FetchLike; keys: { coingecko: string | null; cmc: string | null }; maxDivBps: number; now: number; publicSignals?: boolean;
}): Promise<OrchestratorResult> {
  const pmOn = isPolymarketDataEnabled(d.env) && (asset === "BTC" || asset === "ETH" || asset === "SOL");
  const [quotes, candles, book, pm, ps] = await Promise.all([
    marketSnapshot([asset], d.keys, d.fetch, d.maxDivBps, { fallback: phase4Flags(d.env).priceFallback }).catch(() => []),
    krakenCandles(asset, interval, d.fetch).catch(() => []),
    krakenBook(asset, d.fetch).catch(() => null),
    pmOn ? polymarketUpDownOdds(asset as "BTC" | "ETH" | "SOL", d.fetch as typeof fetch).catch(() => []) : Promise.resolve(null),
    d.publicSignals ? publicSignals(asset, d.fetch).catch(() => null) : Promise.resolve(null),
  ]);
  return runAgents({
    asset,
    quote: quotes[0] ?? null,
    candles,
    book,
    // Sem integração real com X/Reddit/Telegram nesta fase → indisponível (nunca inventado).
    sentimentSources: { x: false, reddit: false, telegram: false },
    polymarket: pm,
    onchain: { whaleFlows: null, dexPools: null },
    periodsPerYear: PPY[interval] ?? 365,
    now: d.now,
    publicSignals: ps,
  });
}
