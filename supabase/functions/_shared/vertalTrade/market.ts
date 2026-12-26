// Vertal Trade AI · Market Data Engine (agente Mercado). Puro: chaves e fetch entram por parâmetro.
//   - Preço: CoinGecko + CoinMarketCap em paralelo; cruza os dois e marca DIVERGÊNCIA (bps). Uma fonte só = aviso.
//   - Velas (OHLC) e livro de ofertas: Kraken (API pública, sem chave) — fonte real para gráfico, profundidade,
//     spread e backtest. Sem fonte real para mapa de liquidações → "unavailable" (nunca inventamos dado).
// A detecção demo/pro da CoinGecko segue a do market_quote (supabase/functions/_shared/marketData.ts no PR #160).

import type { Candle } from "./quant.ts";
import type { OrderBook } from "./risk.ts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const COINGECKO_DEMO_BASE = "https://api.coingecko.com/api/v3";
export const COINGECKO_PRO_BASE = "https://pro-api.coingecko.com/api/v3";
export const CMC_BASE = "https://pro-api.coinmarketcap.com";
export const KRAKEN_BASE = "https://api.kraken.com/0/public";

export interface AssetDef { symbol: string; coingeckoId: string; cmcSymbol: string; krakenPair: string | null; name: string }

/** Universo do screener na Fase 1 (ativos com liquidez real e dados nas três fontes). */
export const ASSETS: Record<string, AssetDef> = {
  BTC: { symbol: "BTC", coingeckoId: "bitcoin", cmcSymbol: "BTC", krakenPair: "XBTUSD", name: "Bitcoin" },
  ETH: { symbol: "ETH", coingeckoId: "ethereum", cmcSymbol: "ETH", krakenPair: "ETHUSD", name: "Ethereum" },
  SOL: { symbol: "SOL", coingeckoId: "solana", cmcSymbol: "SOL", krakenPair: "SOLUSD", name: "Solana" },
  USDC: { symbol: "USDC", coingeckoId: "usd-coin", cmcSymbol: "USDC", krakenPair: "USDCUSD", name: "USD Coin" },
  JUP: { symbol: "JUP", coingeckoId: "jupiter-exchange-solana", cmcSymbol: "JUP", krakenPair: "JUPUSD", name: "Jupiter" },
  BONK: { symbol: "BONK", coingeckoId: "bonk", cmcSymbol: "BONK", krakenPair: "BONKUSD", name: "Bonk" },
  LINK: { symbol: "LINK", coingeckoId: "chainlink", cmcSymbol: "LINK", krakenPair: "LINKUSD", name: "Chainlink" },
  DOGE: { symbol: "DOGE", coingeckoId: "dogecoin", cmcSymbol: "DOGE", krakenPair: "XDGUSD", name: "Dogecoin" },
  // Fase 2 (moedas e ativos das redes Stellar, Boba, Nervos e Shibarium). Sem par na Kraken = sem livro (aviso no Risco).
  XLM: { symbol: "XLM", coingeckoId: "stellar", cmcSymbol: "XLM", krakenPair: "XLMUSD", name: "Stellar" },
  BOBA: { symbol: "BOBA", coingeckoId: "boba-network", cmcSymbol: "BOBA", krakenPair: null, name: "Boba Network" },
  CKB: { symbol: "CKB", coingeckoId: "nervos-network", cmcSymbol: "CKB", krakenPair: null, name: "Nervos Network" },
  BONE: { symbol: "BONE", coingeckoId: "bone-shibaswap", cmcSymbol: "BONE", krakenPair: null, name: "Bone ShibaSwap" },
  SHIB: { symbol: "SHIB", coingeckoId: "shiba-inu", cmcSymbol: "SHIB", krakenPair: "SHIBUSD", name: "Shiba Inu" },
};

export function assetDef(sym: unknown): AssetDef | null {
  return typeof sym === "string" ? ASSETS[sym.trim().toUpperCase()] ?? null : null;
}

const timeout = (ms: number): AbortSignal | undefined =>
  typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : undefined;

export async function coingeckoGet(path: string, key: string | null, f: FetchLike): Promise<Response> {
  if (!key) return f(`${COINGECKO_DEMO_BASE}${path}`, { signal: timeout(8000) });
  const demo = await f(`${COINGECKO_DEMO_BASE}${path}`, { headers: { "x-cg-demo-api-key": key }, signal: timeout(8000) });
  if (demo.status === 400 || demo.status === 401) {
    return f(`${COINGECKO_PRO_BASE}${path}`, { headers: { "x-cg-pro-api-key": key }, signal: timeout(8000) });
  }
  return demo;
}

export interface SourcePrice { source: "coingecko" | "coinmarketcap" | "defillama" | "kraken"; priceUsd: number; change24hPct: number | null; volume24hUsd: number | null; marketCapUsd: number | null }

export interface MergedQuote {
  symbol: string;
  name: string;
  priceUsd: number | null;
  change24hPct: number | null;
  volume24hUsd: number | null;
  marketCapUsd: number | null;
  sources: SourcePrice[];
  divergenceBps: number | null;
  diverged: boolean;
  ts: number;
}

export async function coingeckoPrices(syms: string[], key: string | null, f: FetchLike): Promise<Record<string, SourcePrice>> {
  const defs = syms.map(assetDef).filter(Boolean) as AssetDef[];
  if (!defs.length) return {};
  const ids = defs.map((d) => d.coingeckoId).join(",");
  const r = await coingeckoGet(`/simple/price?ids=${ids}&vs_currencies=usd&include_24hr_change=true&include_24hr_vol=true&include_market_cap=true`, key, f);
  if (!r.ok) return {};
  const d = (await r.json().catch(() => ({}))) as Record<string, Record<string, number>>;
  const out: Record<string, SourcePrice> = {};
  for (const def of defs) {
    const row = d[def.coingeckoId];
    if (row && Number(row.usd) > 0) {
      out[def.symbol] = {
        source: "coingecko", priceUsd: Number(row.usd), change24hPct: num(row.usd_24h_change),
        volume24hUsd: num(row.usd_24h_vol), marketCapUsd: num(row.usd_market_cap),
      };
    }
  }
  return out;
}

export async function cmcPrices(syms: string[], key: string | null, f: FetchLike): Promise<Record<string, SourcePrice>> {
  if (!key) return {};
  const defs = syms.map(assetDef).filter(Boolean) as AssetDef[];
  if (!defs.length) return {};
  const r = await f(`${CMC_BASE}/v2/cryptocurrency/quotes/latest?symbol=${defs.map((d) => d.cmcSymbol).join(",")}&convert=USD`, {
    headers: { "X-CMC_PRO_API_KEY": key, Accept: "application/json" }, signal: timeout(8000),
  });
  if (!r.ok) return {};
  const d = (await r.json().catch(() => ({}))) as { data?: Record<string, Array<{ name?: string; cmc_rank?: number; quote?: { USD?: Record<string, number> } }>> };
  const out: Record<string, SourcePrice> = {};
  for (const def of defs) {
    const list = d.data?.[def.cmcSymbol] ?? [];
    // símbolo repetido na CMC: pega o de melhor rank (menor número)
    const best = [...list].filter((x) => x.quote?.USD?.price).sort((a, b) => (a.cmc_rank ?? 1e9) - (b.cmc_rank ?? 1e9))[0];
    const q = best?.quote?.USD;
    if (q && Number(q.price) > 0) {
      out[def.symbol] = {
        source: "coinmarketcap", priceUsd: Number(q.price), change24hPct: num(q.percent_change_24h),
        volume24hUsd: num(q.volume_24h), marketCapUsd: num(q.market_cap),
      };
    }
  }
  return out;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Junta as fontes: preço = média das fontes disponíveis; divergência = |a−b| / média em bps. */
export function mergeQuotes(sym: string, srcs: SourcePrice[], maxDivBps: number, now = Date.now()): MergedQuote {
  const def = assetDef(sym);
  const ok = srcs.filter((s) => s.priceUsd > 0);
  const price = ok.length ? ok.reduce((a, s) => a + s.priceUsd, 0) / ok.length : null;
  let div: number | null = null;
  if (ok.length >= 2 && price) {
    const ps = ok.map((s) => s.priceUsd);
    div = ((Math.max(...ps) - Math.min(...ps)) / price) * 10_000;
  }
  const first = <K extends keyof SourcePrice>(k: K) => (ok.find((s) => s[k] !== null)?.[k] ?? null) as SourcePrice[K] | null;
  return {
    symbol: def?.symbol ?? sym.toUpperCase(),
    name: def?.name ?? sym,
    priceUsd: price,
    change24hPct: first("change24hPct") as number | null,
    volume24hUsd: first("volume24hUsd") as number | null,
    marketCapUsd: first("marketCapUsd") as number | null,
    sources: ok,
    divergenceBps: div,
    diverged: div !== null && div > maxDivBps,
    ts: now,
  };
}

export async function marketSnapshot(
  syms: string[], keys: { coingecko: string | null; cmc: string | null }, f: FetchLike, maxDivBps: number, opts: { fallback?: boolean } = {},
): Promise<MergedQuote[]> {
  const [cg, cmc] = await Promise.all([
    coingeckoPrices(syms, keys.coingecko, f).catch(() => ({} as Record<string, SourcePrice>)),
    cmcPrices(syms, keys.cmc, f).catch(() => ({} as Record<string, SourcePrice>)),
  ]);
  // Fase 4 (VERTAL_TRADE_PRICE_FALLBACK): só para o ativo que ficou SEM preço (ex.: CoinGecko pública em 429 e sem chave
  // da CMC), busca DefiLlama + Kraken (públicas, sem chave). As duas entram como fontes rotuladas e a divergência continua
  // sendo medida entre elas — o guarda de divergência segue valendo. Sem nenhuma fonte = sem preço (nunca inventamos).
  const missing = opts.fallback ? syms.filter((s) => assetDef(s) && !cg[s.toUpperCase()] && !cmc[s.toUpperCase()]) : [];
  const fb = missing.length ? await fallbackPrices(missing, f).catch(() => ({} as Record<string, SourcePrice[]>)) : {};
  return syms.filter((s) => assetDef(s)).map((s) => {
    const k = s.toUpperCase();
    return mergeQuotes(s, [cg[k], cmc[k], ...(fb[k] ?? [])].filter(Boolean) as SourcePrice[], maxDivBps);
  });
}

export const DEFILLAMA_CURRENT = "https://coins.llama.fi/prices/current";

/** Reserva sem chave: DefiLlama (coins.llama.fi, id coingecko:*) e último negócio da Kraken (Ticker). */
export async function fallbackPrices(syms: string[], f: FetchLike): Promise<Record<string, SourcePrice[]>> {
  const defs = syms.map(assetDef).filter(Boolean) as AssetDef[];
  const out: Record<string, SourcePrice[]> = {};
  const push = (sym: string, p: SourcePrice) => { (out[sym] ??= []).push(p); };
  const blank = { change24hPct: null, volume24hUsd: null, marketCapUsd: null };
  const llama = (async () => {
    if (!defs.length) return;
    const r = await f(`${DEFILLAMA_CURRENT}/${defs.map((d) => `coingecko:${d.coingeckoId}`).join(",")}`, { signal: timeout(7000) });
    if (!r.ok) return;
    const d = (await r.json().catch(() => ({}))) as { coins?: Record<string, { price?: number }> };
    for (const def of defs) {
      const p = Number(d.coins?.[`coingecko:${def.coingeckoId}`]?.price);
      if (Number.isFinite(p) && p > 0) push(def.symbol, { source: "defillama", priceUsd: p, ...blank });
    }
  })().catch(() => {});
  const kraken = Promise.all(defs.filter((d) => d.krakenPair).map(async (def) => {
    const p = await krakenLast(def.symbol, f).catch(() => null);
    if (p) push(def.symbol, { source: "kraken", priceUsd: p.price, ...blank, volume24hUsd: p.volume24hUsd });
  }));
  await Promise.all([llama, kraken]);
  return out;
}

/** Último preço negociado na Kraken (Ticker público). */
export async function krakenLast(sym: string, f: FetchLike): Promise<{ price: number; volume24hUsd: number | null } | null> {
  const def = assetDef(sym);
  if (!def?.krakenPair) return null;
  const r = await f(`${KRAKEN_BASE}/Ticker?pair=${def.krakenPair}`, { signal: timeout(7000) });
  if (!r.ok) return null;
  const d = (await r.json().catch(() => ({}))) as { error?: string[]; result?: Record<string, { c?: string[]; v?: string[] }> };
  if (d.error?.length || !d.result) return null;
  const row = Object.values(d.result)[0];
  const price = Number(row?.c?.[0]);
  if (!Number.isFinite(price) || price <= 0) return null;
  const vol = Number(row?.v?.[1]);
  return { price, volume24hUsd: Number.isFinite(vol) ? vol * price : null };
}

/** Velas da Kraken. interval em minutos (1, 5, 15, 60, 240, 1440). */
export async function krakenCandles(sym: string, interval: number, f: FetchLike): Promise<Candle[]> {
  const def = assetDef(sym);
  if (!def?.krakenPair) return [];
  const r = await f(`${KRAKEN_BASE}/OHLC?pair=${def.krakenPair}&interval=${interval}`, { signal: timeout(8000) });
  if (!r.ok) return [];
  const d = (await r.json().catch(() => ({}))) as { error?: string[]; result?: Record<string, unknown> };
  if (d.error?.length || !d.result) return [];
  const key = Object.keys(d.result).find((k) => k !== "last");
  const rows = (key ? d.result[key] : []) as Array<[number, string, string, string, string, string, string, number]>;
  return (rows ?? []).map((x) => ({ t: x[0] * 1000, o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[6] })).filter((c) => c.c > 0);
}

export async function krakenBook(sym: string, f: FetchLike, count = 100): Promise<OrderBook | null> {
  const def = assetDef(sym);
  if (!def?.krakenPair) return null;
  const r = await f(`${KRAKEN_BASE}/Depth?pair=${def.krakenPair}&count=${count}`, { signal: timeout(8000) });
  if (!r.ok) return null;
  const d = (await r.json().catch(() => ({}))) as { error?: string[]; result?: Record<string, { bids: string[][]; asks: string[][] }> };
  if (d.error?.length || !d.result) return null;
  const v = Object.values(d.result)[0];
  if (!v) return null;
  const lv = (a: string[][]) => a.map((x) => ({ price: +x[0], size: +x[1] })).filter((l) => l.price > 0 && l.size > 0);
  return { bids: lv(v.bids), asks: lv(v.asks), source: "kraken", ts: Date.now() };
}

/** Mapa de liquidações: não há fonte pública e confiável configurada nesta fase. */
export const LIQUIDATION_HEATMAP = { available: false, reason: "no_real_source_configured" } as const;
