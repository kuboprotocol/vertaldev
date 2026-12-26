// Vertal Trade AI · Fase 6 · mais fontes públicas de velas e preço (flag VERTAL_TRADE_DATA_SOURCES_V2, desligado por padrão).
//
//   Coinbase Exchange (api.exchange.coinbase.com, pública, sem chave)
//   Binance — espelho PÚBLICO só de dados de mercado (data-api.binance.vision; não é corretora, não precisa de conta)
//   Kraken (api.kraken.com/0/public, já usada desde a Fase 1)
//
// Ordem de reserva: a primeira fonte que devolver histórico suficiente vence; as outras ficam como checagem de preço.
// Cada tentativa vira um registro de SAÚDE (ok, ms, velas, erro) que aparece no Monitoramento. Sem dado = sem backtest.
// Nada aqui opera: só lê dados públicos.

import { assetDef, type FetchLike, krakenCandles } from "./market.ts";
import type { Candle } from "./quant.ts";

export type CandleSource = "coinbase" | "binance" | "kraken";
export const CANDLE_SOURCES: CandleSource[] = ["coinbase", "binance", "kraken"];
export const COINBASE_BASE = "https://api.exchange.coinbase.com";
export const BINANCE_DATA_BASE = "https://data-api.binance.vision/api/v3";

/** Pares por fonte (null = a fonte não lista o ativo). */
export const PAIRS: Record<string, Partial<Record<CandleSource, string | null>>> = {
  BTC: { coinbase: "BTC-USD", binance: "BTCUSDT", kraken: "XBTUSD" },
  ETH: { coinbase: "ETH-USD", binance: "ETHUSDT", kraken: "ETHUSD" },
  SOL: { coinbase: "SOL-USD", binance: "SOLUSDT", kraken: "SOLUSD" },
  XLM: { coinbase: "XLM-USD", binance: "XLMUSDT", kraken: "XLMUSD" },
  CKB: { coinbase: null, binance: "CKBUSDT", kraken: null },
};

/** Intervalos suportados (minutos) por fonte. A Coinbase não tem 4 h. */
const COINBASE_GRAN: Record<number, number> = { 60: 3600, 1440: 86400 };
const BINANCE_INT: Record<number, string> = { 60: "1h", 240: "4h", 1440: "1d" };

export interface SourceHealth { source: CandleSource; ok: boolean; ms: number; bars: number; error: string | null; checkedAt: string }

const timeout = (ms: number) => (typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(ms) : undefined);
const clean = (c: Candle[]) => c.filter((x) => Number.isFinite(x.c) && x.c > 0 && Number.isFinite(x.t)).sort((a, b) => a.t - b.t);

/** Coinbase: [time(s), low, high, open, close, volume], mais novo primeiro, até 300 por chamada. */
export function parseCoinbase(rows: unknown): Candle[] {
  if (!Array.isArray(rows)) return [];
  return clean(rows.filter((r) => Array.isArray(r) && r.length >= 6).map((r) => {
    const x = r as number[];
    return { t: Number(x[0]) * 1000, l: +x[1], h: +x[2], o: +x[3], c: +x[4], v: +x[5] };
  }));
}

/** Binance klines: [openTime(ms), open, high, low, close, volume, ...]. */
export function parseBinance(rows: unknown): Candle[] {
  if (!Array.isArray(rows)) return [];
  return clean(rows.filter((r) => Array.isArray(r) && r.length >= 6).map((r) => {
    const x = r as Array<number | string>;
    return { t: Number(x[0]), o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[5] };
  }));
}

export async function coinbaseCandles(asset: string, interval: number, f: FetchLike): Promise<Candle[]> {
  const pair = PAIRS[asset]?.coinbase, gran = COINBASE_GRAN[interval];
  if (!pair || !gran) return [];
  const r = await f(`${COINBASE_BASE}/products/${pair}/candles?granularity=${gran}`, { signal: timeout(8000), headers: { "User-Agent": "VertalTradeAI/1.0" } });
  if (!r.ok) throw new Error(`http_${r.status}`);
  return parseCoinbase(await r.json());
}

export async function binanceCandles(asset: string, interval: number, f: FetchLike, limit = 1000): Promise<Candle[]> {
  const pair = PAIRS[asset]?.binance, iv = BINANCE_INT[interval];
  if (!pair || !iv) return [];
  const r = await f(`${BINANCE_DATA_BASE}/klines?symbol=${pair}&interval=${iv}&limit=${Math.min(Math.max(limit, 50), 1000)}`, { signal: timeout(8000) });
  if (!r.ok) throw new Error(`http_${r.status}`);
  // a última vela da Binance ainda está aberta: fica fora (sem olhar o futuro)
  return parseBinance(await r.json()).slice(0, -1);
}

export function supports(asset: string, interval: number, s: CandleSource): boolean {
  const p = PAIRS[asset]?.[s];
  if (!p) return false;
  if (s === "coinbase") return !!COINBASE_GRAN[interval];
  if (s === "binance") return !!BINANCE_INT[interval];
  return !!assetDef(asset)?.krakenPair && [1, 5, 15, 60, 240, 1440].includes(interval);
}

/**
 * Ordem de reserva por intervalo: para histórico longo a Binance (até 1000 velas) vem primeiro; depois Kraken (720);
 * a Coinbase (300) fecha a fila. Cada fonte só entra se listar o ativo/intervalo.
 */
export function fallbackOrder(asset: string, interval: number, preferred?: CandleSource[]): CandleSource[] {
  const base: CandleSource[] = preferred?.length ? preferred : ["binance", "kraken", "coinbase"];
  return base.filter((s, i) => base.indexOf(s) === i && CANDLE_SOURCES.includes(s) && supports(asset, interval, s));
}

export interface CandleResult { candles: Candle[]; source: CandleSource | null; health: SourceHealth[]; crossCheck: { source: CandleSource; at: number; close: number; refClose: number; diffBps: number }[] }

/** Tenta as fontes em ordem até ter `minBars`; mede a saúde de cada tentativa; confere o último fechamento entre fontes. */
export async function candlesWithFallback(
  asset: string, interval: number, f: FetchLike, o: { minBars?: number; order?: CandleSource[]; now?: () => number; crossCheck?: boolean } = {},
): Promise<CandleResult> {
  const now = o.now ?? Date.now;
  const minBars = o.minBars ?? 120;
  const health: SourceHealth[] = [];
  const got: Partial<Record<CandleSource, Candle[]>> = {};
  let chosen: CandleSource | null = null;
  for (const s of fallbackOrder(asset, interval, o.order)) {
    const t0 = now();
    try {
      const raw = s === "coinbase" ? await coinbaseCandles(asset, interval, f) : s === "binance" ? await binanceCandles(asset, interval, f) : await krakenCandles(asset, interval, f);
      // vela ainda aberta fica de fora em todas as fontes (sem olhar o futuro / sem comparar parcial com fechada)
      const c = raw.filter((x) => x.t + interval * 60_000 <= now());
      got[s] = c;
      health.push({ source: s, ok: c.length > 0, ms: Math.max(0, now() - t0), bars: c.length, error: c.length ? null : "empty", checkedAt: new Date(now()).toISOString() });
      if (!chosen && c.length >= minBars) { chosen = s; if (!o.crossCheck) break; }
    } catch (e) {
      health.push({ source: s, ok: false, ms: Math.max(0, now() - t0), bars: 0, error: e instanceof Error ? e.message.slice(0, 60) : "error", checkedAt: new Date(now()).toISOString() });
    }
  }
  const candles = chosen ? got[chosen]! : [];
  // conferência entre fontes na MESMA vela (mesmo horário de abertura), nunca vela fechada × vela ainda aberta
  const byT = new Map(candles.map((x) => [x.t, x.c]));
  const crossCheck = (Object.entries(got) as Array<[CandleSource, Candle[]]>)
    .filter(([s, c]) => s !== chosen && c.length)
    .flatMap(([s, c]) => {
      const m = [...c].reverse().find((x) => byT.has(x.t));
      if (!m) return [];
      const ref = byT.get(m.t)!;
      return [{ source: s, at: m.t, close: m.c, refClose: ref, diffBps: Math.round((Math.abs(m.c - ref) / ref) * 10_000) }];
    });
  return { candles, source: chosen, health, crossCheck };
}

/** Sonda leve das três fontes (BTC 1 h) para o Monitoramento. */
export async function probeSources(f: FetchLike, now: () => number = Date.now): Promise<SourceHealth[]> {
  const r = await candlesWithFallback("BTC", 60, f, { minBars: 1, order: ["coinbase", "binance", "kraken"], now, crossCheck: true });
  return r.health;
}

/** Último preço com reserva (do fechamento mais recente da primeira fonte que responder). */
export async function lastPriceWithFallback(asset: string, f: FetchLike): Promise<{ priceUsd: number; source: CandleSource } | null> {
  const r = await candlesWithFallback(asset, 60, f, { minBars: 1 });
  const c = r.candles[r.candles.length - 1];
  return c && r.source ? { priceUsd: c.c, source: r.source } : null;
}
