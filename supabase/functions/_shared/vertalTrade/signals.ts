// Vertal Trade AI · sinais PÚBLICOS e GRÁTIS de sentimento/on-chain (Fase 2, flag VERTAL_TRADE_PUBLIC_SIGNALS, desligado).
// Só fontes reais, sem chave e sem custo. Fonte que falha = null ("indisponível"); nada é inventado nem estimado.
//   - Fear & Greed Index (alternative.me): https://api.alternative.me/fng/?limit=1 — índice 0–100 do mercado cripto.
//   - Volume de DEX por rede (DefiLlama): https://api.llama.fi/overview/dexs/<rede> — total 24 h e variação diária.
//   - Métricas on-chain por RPC público (só LEITURA da mainnet; nunca transação): Solana TPS médio
//     (getRecentPerformanceSamples) e preço do gás da Base (eth_gasPrice).
// X/Reddit/Telegram continuam "indisponível" (sem integração real). Mapa de liquidações: sem fonte grátis real → indisponível.

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const timeout = (ms: number): AbortSignal | undefined =>
  typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : undefined;

export const SIGNAL_SOURCES = {
  fearGreed: "https://api.alternative.me/fng/?limit=1",
  defillamaDex: (chain: string) => `https://api.llama.fi/overview/dexs/${encodeURIComponent(chain)}?excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true`,
  solanaRpc: "https://api.mainnet-beta.solana.com",
  baseRpc: "https://mainnet.base.org",
};

export interface FearGreed { value: number; classification: string; ts: number; source: "alternative.me" }
export interface DexVolume { chain: string; total24hUsd: number; change1dPct: number | null; source: "defillama" }
export interface OnchainMetric { name: "solana_tps" | "base_gas_gwei"; value: number; source: string }
export interface PublicSignals { fearGreed: FearGreed | null; dexVolume: DexVolume | null; onchain: OnchainMetric[] }

export async function fearGreed(f: FetchLike): Promise<FearGreed | null> {
  try {
    const r = await f(SIGNAL_SOURCES.fearGreed, { signal: timeout(6000) });
    if (!r.ok) return null;
    const d = (await r.json()) as { data?: Array<{ value: string; value_classification: string; timestamp: string }> };
    const row = d.data?.[0];
    const v = Number(row?.value);
    if (!row || !Number.isFinite(v) || v < 0 || v > 100) return null;
    return { value: v, classification: String(row.value_classification), ts: Number(row.timestamp) * 1000, source: "alternative.me" };
  } catch {
    return null;
  }
}

/** Rede do DefiLlama para cada ativo (só onde o ativo é a moeda da rede; o resto fica null). */
export const DEX_CHAIN: Record<string, string> = { SOL: "solana", ETH: "ethereum", XLM: "stellar", BNB: "bsc" };

export async function dexVolume(asset: string, f: FetchLike): Promise<DexVolume | null> {
  const chain = DEX_CHAIN[asset.toUpperCase()];
  if (!chain) return null;
  try {
    const r = await f(SIGNAL_SOURCES.defillamaDex(chain), { signal: timeout(8000) });
    if (!r.ok) return null;
    const d = (await r.json()) as { total24h?: number; change_1d?: number };
    const t = Number(d.total24h);
    if (!Number.isFinite(t) || t < 0) return null;
    const c = Number(d.change_1d);
    return { chain, total24hUsd: t, change1dPct: Number.isFinite(c) ? c : null, source: "defillama" };
  } catch {
    return null;
  }
}

async function rpc<T>(f: FetchLike, url: string, method: string, params: unknown[]): Promise<T | null> {
  try {
    const r = await f(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: timeout(6000) });
    const d = (await r.json().catch(() => null)) as { result?: T; error?: unknown } | null;
    return r.ok && d && !d.error ? (d.result as T) : null;
  } catch {
    return null;
  }
}

export async function onchainMetrics(asset: string, f: FetchLike): Promise<OnchainMetric[]> {
  const a = asset.toUpperCase();
  const out: OnchainMetric[] = [];
  if (a === "SOL") {
    const s = await rpc<Array<{ numTransactions: number; samplePeriodSecs: number }>>(f, SIGNAL_SOURCES.solanaRpc, "getRecentPerformanceSamples", [5]);
    const tot = (s ?? []).reduce((acc, x) => ({ tx: acc.tx + x.numTransactions, secs: acc.secs + x.samplePeriodSecs }), { tx: 0, secs: 0 });
    if (tot.secs > 0) out.push({ name: "solana_tps", value: Math.round((tot.tx / tot.secs) * 10) / 10, source: "solana-rpc:getRecentPerformanceSamples" });
  }
  if (a === "ETH") {
    const g = await rpc<string>(f, SIGNAL_SOURCES.baseRpc, "eth_gasPrice", []);
    if (g) out.push({ name: "base_gas_gwei", value: Math.round((Number(BigInt(g)) / 1e9) * 1e4) / 1e4, source: "base-rpc:eth_gasPrice" });
  }
  return out;
}

export async function publicSignals(asset: string, f: FetchLike): Promise<PublicSignals> {
  const [fg, dv, oc] = await Promise.all([fearGreed(f), dexVolume(asset, f), onchainMetrics(asset, f)]);
  return { fearGreed: fg, dexVolume: dv, onchain: oc };
}
