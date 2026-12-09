// Vertal Trade AI · Fase 4 · MAPA DE LIQUIDAÇÕES REAIS (flag VERTAL_TRADE_LIQUIDATIONS, desligado por padrão).
//
// Só fontes públicas, grátis e sem chave:
//   - OKX: liquidações EXECUTADAS em perpétuos USDT (GET /api/v5/public/liquidation-orders, state=filled) e o tamanho
//     do contrato (GET /api/v5/public/instruments → ctVal). Cada liquidação vem com preço de falência (bkPx), lado da
//     posição (long/short), tamanho e horário.
//   - Hyperliquid: contexto do perpétuo (POST https://api.hyperliquid.xyz/info {"type":"metaAndAssetCtxs"}):
//     interesse em aberto, funding e preço de marcação.
// O "mapa" mostra ONDE as liquidações já aconteceram (faixas de preço × valor em USD, longs vs shorts) — não é previsão
// de níveis futuros. Binance/Bybit não respondem da nossa infraestrutura (451/403), então ficam de fora.
// Fonte que falha = "indisponível". Nada é estimado ou inventado.

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const timeout = (ms: number): AbortSignal | undefined =>
  typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : undefined;

export const LIQ_SOURCES = {
  okxOrders: (uly: string, after?: string) => `https://www.okx.com/api/v5/public/liquidation-orders?instType=SWAP&uly=${uly}&state=filled&limit=100${after ? `&after=${after}` : ""}`,
  okxInstrument: (instId: string) => `https://www.okx.com/api/v5/public/instruments?instType=SWAP&instId=${instId}`,
  hyperliquid: "https://api.hyperliquid.xyz/info",
};

/** Ativos com perpétuo líquido nas duas fontes. */
export const LIQ_ASSETS = ["BTC", "ETH", "SOL", "DOGE", "LINK", "JUP"] as const;
export const isLiqAsset = (a: unknown): a is string => typeof a === "string" && (LIQ_ASSETS as readonly string[]).includes(a.toUpperCase());

export interface LiqEvent { ts: number; price: number; usd: number; side: "long" | "short" }
export interface LiqBucket { low: number; high: number; longUsd: number; shortUsd: number; count: number }
export interface PerpContext { source: "hyperliquid"; markPx: number | null; openInterestUsd: number | null; fundingRate: number | null; dayVolumeUsd: number | null; ts: number }
export interface LiquidationMap {
  asset: string;
  available: boolean;
  reason?: string;
  source: string;
  kind: "executed_liquidations";
  from: number | null;
  to: number | null;
  events: number;
  totals: { longUsd: number; shortUsd: number };
  buckets: LiqBucket[];
  largest: LiqEvent[];
  perp: PerpContext | null;
  fetchedAt: number;
}

export function parseOkxLiquidations(raw: unknown, ctVal: number): LiqEvent[] {
  const d = raw as { code?: string; data?: Array<{ details?: Array<{ bkPx?: string; sz?: string; posSide?: string; side?: string; ts?: string }> }> };
  if (d?.code !== "0" || !Array.isArray(d.data)) return [];
  const out: LiqEvent[] = [];
  for (const g of d.data) {
    for (const x of g.details ?? []) {
      const price = Number(x.bkPx), sz = Number(x.sz), ts = Number(x.ts);
      if (!(price > 0) || !(sz > 0) || !(ts > 0)) continue;
      // posSide "long"/"short"; em modo net, side "sell" = liquidou um long e "buy" = liquidou um short
      const side = x.posSide === "long" || x.posSide === "short" ? x.posSide : x.side === "sell" ? "long" : "short";
      out.push({ ts, price, usd: sz * ctVal * price, side });
    }
  }
  return out;
}

/** Agrupa por faixas de preço iguais (bins) entre o menor e o maior preço observado. */
export function bucketize(events: LiqEvent[], bins = 12): LiqBucket[] {
  if (!events.length) return [];
  const lo = Math.min(...events.map((e) => e.price)), hi = Math.max(...events.map((e) => e.price));
  if (!(hi > lo)) return [{ low: lo, high: hi, longUsd: sum(events.filter((e) => e.side === "long")), shortUsd: sum(events.filter((e) => e.side === "short")), count: events.length }];
  const step = (hi - lo) / bins;
  const out: LiqBucket[] = Array.from({ length: bins }, (_, i) => ({ low: lo + i * step, high: lo + (i + 1) * step, longUsd: 0, shortUsd: 0, count: 0 }));
  for (const e of events) {
    const i = Math.min(bins - 1, Math.floor((e.price - lo) / step));
    if (e.side === "long") out[i].longUsd += e.usd; else out[i].shortUsd += e.usd;
    out[i].count++;
  }
  return out;
}
const sum = (x: LiqEvent[]) => x.reduce((a, e) => a + e.usd, 0);

export function parseHyperliquidCtx(raw: unknown, asset: string, now: number): PerpContext | null {
  if (!Array.isArray(raw) || raw.length < 2) return null;
  const uni = (raw[0] as { universe?: Array<{ name?: string }> })?.universe;
  const ctxs = raw[1] as Array<Record<string, string>>;
  if (!Array.isArray(uni) || !Array.isArray(ctxs)) return null;
  const i = uni.findIndex((u) => String(u?.name).toUpperCase() === asset.toUpperCase());
  const c = i >= 0 ? ctxs[i] : null;
  if (!c) return null;
  const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : null; };
  const mark = n(c.markPx), oi = n(c.openInterest);
  return { source: "hyperliquid", markPx: mark, openInterestUsd: mark !== null && oi !== null ? mark * oi : null, fundingRate: n(c.funding), dayVolumeUsd: n(c.dayNtlVlm), ts: now };
}

const okJson = async (f: FetchLike, url: string, init: RequestInit = {}) => {
  const r = await f(url, { ...init, signal: timeout(8000) });
  if (!r.ok) throw new Error(`http_${r.status}`);
  return r.json();
};

export async function liquidationMap(asset: string, f: FetchLike, now = Date.now(), pages = 3): Promise<LiquidationMap> {
  const a = asset.toUpperCase();
  const base: LiquidationMap = { asset: a, available: false, source: "okx:liquidation-orders", kind: "executed_liquidations", from: null, to: null, events: 0, totals: { longUsd: 0, shortUsd: 0 }, buckets: [], largest: [], perp: null, fetchedAt: now };
  if (!isLiqAsset(a)) return { ...base, reason: "asset_not_supported" };
  const uly = `${a}-USDT`;
  const [inst, perpRaw] = await Promise.all([
    okJson(f, LIQ_SOURCES.okxInstrument(`${uly}-SWAP`)).catch(() => null),
    okJson(f, LIQ_SOURCES.hyperliquid, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "metaAndAssetCtxs" }) }).catch(() => null),
  ]);
  const perp = perpRaw ? parseHyperliquidCtx(perpRaw, a, now) : null;
  const ctVal = Number((inst as { data?: Array<{ ctVal?: string }> } | null)?.data?.[0]?.ctVal);
  if (!(ctVal > 0)) return { ...base, perp, reason: "okx_unreachable" };
  const events: LiqEvent[] = [];
  let after: string | undefined;
  for (let p = 0; p < Math.max(1, Math.min(pages, 5)); p++) {
    const raw = await okJson(f, LIQ_SOURCES.okxOrders(uly, after)).catch(() => null);
    if (!raw) break;
    const ev = parseOkxLiquidations(raw, ctVal);
    if (!ev.length) break;
    events.push(...ev);
    after = String(Math.min(...ev.map((e) => e.ts)));
    if (ev.length < 100) break;
  }
  if (!events.length) return { ...base, perp, reason: "no_recent_liquidations_or_unreachable" };
  const ts = events.map((e) => e.ts);
  return {
    ...base, available: true, from: Math.min(...ts), to: Math.max(...ts), events: events.length,
    totals: { longUsd: sum(events.filter((e) => e.side === "long")), shortUsd: sum(events.filter((e) => e.side === "short")) },
    buckets: bucketize(events), largest: [...events].sort((x, y) => y.usd - x.usd).slice(0, 5), perp,
  };
}
