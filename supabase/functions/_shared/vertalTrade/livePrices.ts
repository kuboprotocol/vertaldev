// Vertal Trade AI · Fase 3 · preços REAIS da mainnet, só leitura, de fontes públicas grátis:
//   CoinGecko (pública ou com a chave do VERTAL_GPU_CONFIG), DefiLlama (coins.llama.fi) e cotação da Jupiter
//   (lite-api, só a rota/impacto — nada é enviado). Usado pelo paper trading e pelos alertas.
// Fonte que falha fica de fora; sem nenhuma fonte = sem preço (nunca inventamos).

import { assetDef, coingeckoPrices, type FetchLike } from "./market.ts";
import { JUPITER_QUOTE_URL, SOLANA_MINTS } from "./adapters/solana.ts";

const timeout = (ms: number) => (typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(ms) : undefined);

export const DEFILLAMA_PRICES_URL = "https://coins.llama.fi/prices/current";

export interface LivePrice {
  symbol: string;
  /** Média das fontes disponíveis (USD). */
  priceUsd: number;
  sources: Array<{ source: "coingecko" | "defillama"; priceUsd: number }>;
  /** Maior distância entre as fontes, em bps (null com uma fonte só). */
  divergenceBps: number | null;
  ts: number;
}

export async function defillamaPrices(syms: string[], f: FetchLike): Promise<Record<string, number>> {
  const defs = syms.map(assetDef).filter(Boolean) as NonNullable<ReturnType<typeof assetDef>>[];
  if (!defs.length) return {};
  const ids = defs.map((d) => `coingecko:${d.coingeckoId}`).join(",");
  const r = await f(`${DEFILLAMA_PRICES_URL}/${ids}`, { signal: timeout(7000) });
  if (!r.ok) return {};
  const d = (await r.json().catch(() => ({}))) as { coins?: Record<string, { price?: number }> };
  const out: Record<string, number> = {};
  for (const def of defs) {
    const p = d.coins?.[`coingecko:${def.coingeckoId}`]?.price;
    if (typeof p === "number" && Number.isFinite(p) && p > 0) out[def.symbol] = p;
  }
  return out;
}

/** CoinGecko × DefiLlama. Pura na mistura (mergeLivePrice) para teste. */
export function mergeLivePrice(symbol: string, cg: number | null, ll: number | null, now: number): LivePrice | null {
  const sources: LivePrice["sources"] = [];
  if (cg && cg > 0) sources.push({ source: "coingecko", priceUsd: cg });
  if (ll && ll > 0) sources.push({ source: "defillama", priceUsd: ll });
  if (!sources.length) return null;
  const avg = sources.reduce((a, s) => a + s.priceUsd, 0) / sources.length;
  const div = sources.length > 1 ? Math.round((Math.abs(sources[0].priceUsd - sources[1].priceUsd) / avg) * 10_000) : null;
  return { symbol, priceUsd: avg, sources, divergenceBps: div, ts: now };
}

export async function livePrices(syms: string[], f: FetchLike, cgKey: string | null, now = Date.now()): Promise<Record<string, LivePrice>> {
  const list = [...new Set(syms.map((s) => s.toUpperCase()))].filter((s) => assetDef(s));
  const [cg, ll] = await Promise.all([
    coingeckoPrices(list, cgKey, f).catch(() => ({} as Record<string, { priceUsd: number }>)),
    defillamaPrices(list, f).catch(() => ({} as Record<string, number>)),
  ]);
  const out: Record<string, LivePrice> = {};
  for (const s of list) {
    const m = mergeLivePrice(s, cg[s]?.priceUsd ?? null, ll[s] ?? null, now);
    if (m) out[s] = m;
  }
  return out;
}

/** Cotação real da Jupiter (mainnet) só para medir o preço executável e o impacto — nada é assinado nem enviado. */
export interface JupiterFillQuote { inAmount: bigint; outAmount: bigint; priceImpactPct: number; routeLabels: string[] }
export async function jupiterFillQuote(p: { inputSymbol: string; outputSymbol: string; amountBase: bigint; f: FetchLike }): Promise<JupiterFillQuote | null> {
  const i = SOLANA_MINTS[p.inputSymbol];
  const o = SOLANA_MINTS[p.outputSymbol];
  if (!i || !o || p.amountBase <= 0n) return null;
  const url = `${JUPITER_QUOTE_URL}?inputMint=${i.mint}&outputMint=${o.mint}&amount=${p.amountBase}&slippageBps=50&restrictIntermediateTokens=true`;
  const r = await p.f(url, { signal: timeout(7000) });
  if (!r.ok) return null;
  const d = (await r.json().catch(() => null)) as { inAmount?: string; outAmount?: string; priceImpactPct?: string; routePlan?: Array<{ swapInfo?: { label?: string } }> } | null;
  if (!d?.outAmount || !d.inAmount) return null;
  try {
    return {
      inAmount: BigInt(d.inAmount), outAmount: BigInt(d.outAmount), priceImpactPct: Math.abs(Number(d.priceImpactPct ?? 0)) || 0,
      routeLabels: (d.routePlan ?? []).map((x) => x.swapInfo?.label ?? "").filter(Boolean).slice(0, 4),
    };
  } catch {
    return null;
  }
}

export { SOLANA_MINTS };
