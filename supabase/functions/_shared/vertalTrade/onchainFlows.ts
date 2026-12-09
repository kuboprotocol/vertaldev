// Vertal Trade AI · Fase 4 · FLUXOS ON-CHAIN + PROFUNDIDADE DE DEX (flag VERTAL_TRADE_ONCHAIN_FLOWS, desligado).
// Só LEITURA da mainnet por RPC/APIs públicas e grátis — nenhuma transação, nenhuma chave.
//
//   Base: eventos Transfer (ERC-20) de USDC e WETH nos últimos ~100 blocos (≈ 3–4 min) por eth_getLogs no RPC público
//         (base-rpc.publicnode.com; reserva mainnet.base.org). Mostra as transferências acima do limite em USD.
//   Solana: movimentos das carteiras QUENTES de corretoras com rótulo público (Arkham/Solscan) — saldo de SOL e USDC
//         antes/depois de cada transação recente (getSignaturesForAddress + getTransaction). Entrada na corretora =
//         possível venda; saída = possível retirada. É leitura de rótulo público: o rótulo pode estar errado.
//   Profundidade: impacto de preço REAL da Jupiter (cotação, nada enviado) em tamanhos crescentes, e liquidez dos
//         maiores pares no DexScreener (api.dexscreener.com, pública).
// Falha = "indisponível". Nada é estimado.

import { SOLANA_MINTS } from "./adapters/solana.ts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const timeout = (ms: number): AbortSignal | undefined =>
  typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : undefined;

export const FLOW_SOURCES = {
  baseRpcs: ["https://base-rpc.publicnode.com", "https://mainnet.base.org"],
  solanaRpcs: ["https://api.mainnet-beta.solana.com", "https://solana-rpc.publicnode.com"],
  jupiter: "https://lite-api.jup.ag/swap/v1/quote",
  dexscreener: (addr: string) => `https://api.dexscreener.com/latest/dex/tokens/${addr}`,
};

export const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
export const BASE_TOKENS: Record<string, { address: string; decimals: number; symbol: string }> = {
  USDC: { address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", decimals: 6, symbol: "USDC" },
  WETH: { address: "0x4200000000000000000000000000000000000006", decimals: 18, symbol: "WETH" },
};

/** Carteiras quentes de corretoras na Solana, com o rótulo público de onde veio. */
export const SOLANA_EXCHANGE_WALLETS: Array<{ address: string; label: string; labelSource: string }> = [
  { address: "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9", label: "Binance hot wallet", labelSource: "arkham+codex" },
  { address: "8DfHuYFv7VQ6wgcGtVDN2vtFn5ezF52hHNtPWYcqm8hU", label: "Binance hot wallet (8DfHu)", labelSource: "solscan" },
  { address: "FpwQQhQQoEaVu3WU2qZMfF1hx48YyfwsLoRgXG83E99Q", label: "Coinbase hot wallet", labelSource: "arkham" },
  { address: "is6MTRHEgyFLNTfYcuV4QBWLjrZBfmhVNYR6ccgr8KV", label: "OKX hot wallet", labelSource: "arkham" },
];

/** Endereço do token por rede no DexScreener (para a liquidez dos pares). */
export const DEX_TOKENS: Record<string, { chain: "solana" | "base"; address: string }> = {
  SOL: { chain: "solana", address: SOLANA_MINTS.SOL.mint },
  JUP: { chain: "solana", address: SOLANA_MINTS.JUP.mint },
  BONK: { chain: "solana", address: SOLANA_MINTS.BONK.mint },
  ETH: { chain: "base", address: BASE_TOKENS.WETH.address },
};

export interface BigTransfer { chain: "base"; token: string; usd: number; amount: number; from: string; to: string; tx: string; block: number }
export interface ExchangeMove { chain: "solana"; wallet: string; label: string; labelSource: string; asset: "SOL" | "USDC"; direction: "into_exchange" | "out_of_exchange"; amount: number; usd: number; tx: string; ts: number }
export interface DepthStep { sizeUsd: number; priceImpactPct: number | null; route: string[] }
export interface PoolLiq { dex: string; pair: string; liquidityUsd: number; volume24hUsd: number | null; url: string }
export interface Depth { asset: string; jupiter: DepthStep[] | null; pools: PoolLiq[] | null; source: string[] }
export interface FlowsReport {
  base: { status: "ok" | "unavailable"; reason?: string; fromBlock?: number; toBlock?: number; minUsd: number; transfers: BigTransfer[]; scanned: number; rpc?: string };
  solana: { status: "ok" | "unavailable"; reason?: string; minUsd: number; moves: ExchangeMove[]; netIntoExchangesUsd: number; scannedTx: number };
  depth: Depth | null;
  fetchedAt: number;
}

async function rpc<T>(f: FetchLike, urls: string[], method: string, params: unknown[]): Promise<{ result: T; url: string } | null> {
  for (const url of urls) {
    try {
      const r = await f(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: timeout(9000) });
      if (!r.ok) continue;
      const d = (await r.json()) as { result?: T; error?: unknown };
      if (d && "result" in d && d.result !== undefined && !d.error) return { result: d.result as T, url };
    } catch { /* tenta o próximo */ }
  }
  return null;
}

const topicAddr = (t: string | undefined) => (t && t.length >= 42 ? `0x${t.slice(-40)}` : "");

export function parseTransferLogs(logs: Array<{ address?: string; topics?: string[]; data?: string; transactionHash?: string; blockNumber?: string }>, prices: Record<string, number>, minUsd: number): BigTransfer[] {
  const out: BigTransfer[] = [];
  for (const l of logs ?? []) {
    const tok = Object.values(BASE_TOKENS).find((t) => t.address.toLowerCase() === String(l.address ?? "").toLowerCase());
    if (!tok || l.topics?.[0] !== TRANSFER_TOPIC || !l.data) continue;
    let raw: bigint;
    try { raw = BigInt(l.data); } catch { continue; }
    const amount = Number(raw) / 10 ** tok.decimals;
    const px = tok.symbol === "WETH" ? prices.ETH : prices.USDC ?? 1;
    if (!(px > 0)) continue;
    const usd = amount * px;
    if (usd < minUsd) continue;
    out.push({ chain: "base", token: tok.symbol, usd, amount, from: topicAddr(l.topics?.[1]), to: topicAddr(l.topics?.[2]), tx: String(l.transactionHash ?? ""), block: Number(l.blockNumber ?? 0) });
  }
  return out.sort((a, b) => b.usd - a.usd);
}

export async function baseBigTransfers(f: FetchLike, prices: Record<string, number>, minUsd = 100_000, blocks = 100): Promise<FlowsReport["base"]> {
  const bn = await rpc<string>(f, FLOW_SOURCES.baseRpcs, "eth_blockNumber", []);
  if (!bn) return { status: "unavailable", reason: "rpc_unreachable", minUsd, transfers: [], scanned: 0 };
  const to = Number(BigInt(bn.result));
  const from = to - Math.max(10, Math.min(blocks, 300));
  const logs = await rpc<Array<Record<string, string & string[]>>>(f, [bn.url, ...FLOW_SOURCES.baseRpcs.filter((u) => u !== bn.url)], "eth_getLogs", [{
    fromBlock: `0x${from.toString(16)}`, toBlock: `0x${to.toString(16)}`, address: Object.values(BASE_TOKENS).map((t) => t.address), topics: [TRANSFER_TOPIC],
  }]);
  if (!logs) return { status: "unavailable", reason: "get_logs_refused", minUsd, transfers: [], scanned: 0 };
  return { status: "ok", fromBlock: from, toBlock: to, minUsd, transfers: parseTransferLogs(logs.result as never, prices, minUsd).slice(0, 25), scanned: logs.result.length, rpc: logs.url };
}

interface SolTx {
  blockTime?: number;
  meta?: { err?: unknown; preBalances?: number[]; postBalances?: number[]; preTokenBalances?: Array<{ owner?: string; mint?: string; uiTokenAmount?: { uiAmount?: number | null } }>; postTokenBalances?: Array<{ owner?: string; mint?: string; uiTokenAmount?: { uiAmount?: number | null } }> };
  transaction?: { signatures?: string[]; message?: { accountKeys?: Array<string | { pubkey: string }> } };
}

/** Variação de SOL e USDC da carteira numa transação (pós − pré). */
export function walletDeltas(tx: SolTx, wallet: string): { sol: number; usdc: number } {
  const keys = (tx.transaction?.message?.accountKeys ?? []).map((k) => (typeof k === "string" ? k : k.pubkey));
  const i = keys.indexOf(wallet);
  const sol = i >= 0 ? ((tx.meta?.postBalances?.[i] ?? 0) - (tx.meta?.preBalances?.[i] ?? 0)) / 1e9 : 0;
  type TB = Array<{ owner?: string; mint?: string; uiTokenAmount?: { uiAmount?: number | null } }> | undefined;
  const usdcOf = (list: TB) => (list ?? []).filter((b) => b.owner === wallet && b.mint === SOLANA_MINTS.USDC.mint).reduce((a, b) => a + Number(b.uiTokenAmount?.uiAmount ?? 0), 0);
  const usdc = usdcOf(tx.meta?.postTokenBalances) - usdcOf(tx.meta?.preTokenBalances);
  return { sol, usdc };
}

export async function solanaExchangeMoves(f: FetchLike, solUsd: number, minUsd = 100_000, perWallet = 6): Promise<FlowsReport["solana"]> {
  const moves: ExchangeMove[] = [];
  let scanned = 0, reached = false;
  for (const w of SOLANA_EXCHANGE_WALLETS) {
    const sigs = await rpc<Array<{ signature: string; err: unknown }>>(f, FLOW_SOURCES.solanaRpcs, "getSignaturesForAddress", [w.address, { limit: perWallet }]);
    if (!sigs) continue;
    reached = true;
    for (const s of sigs.result.filter((x) => !x.err)) {
      const tx = await rpc<SolTx>(f, [sigs.url], "getTransaction", [s.signature, { encoding: "json", maxSupportedTransactionVersion: 0, commitment: "confirmed" }]);
      if (!tx?.result) continue;
      scanned++;
      const d = walletDeltas(tx.result, w.address);
      const ts = Number(tx.result.blockTime ?? 0) * 1000;
      for (const [asset, amt, px] of [["SOL", d.sol, solUsd], ["USDC", d.usdc, 1]] as const) {
        const usd = Math.abs(amt) * px;
        if (!(px > 0) || usd < minUsd) continue;
        moves.push({ chain: "solana", wallet: w.address, label: w.label, labelSource: w.labelSource, asset, direction: amt > 0 ? "into_exchange" : "out_of_exchange", amount: Math.abs(amt), usd, tx: s.signature, ts });
      }
    }
  }
  if (!reached) return { status: "unavailable", reason: "rpc_unreachable", minUsd, moves: [], netIntoExchangesUsd: 0, scannedTx: 0 };
  const net = moves.reduce((a, m) => a + (m.direction === "into_exchange" ? m.usd : -m.usd), 0);
  return { status: "ok", minUsd, moves: moves.sort((a, b) => b.usd - a.usd).slice(0, 20), netIntoExchangesUsd: net, scannedTx: scanned };
}

/** Impacto de preço real da Jupiter vendendo o ativo por USDC em tamanhos crescentes (só cotação). */
export async function jupiterDepth(asset: string, priceUsd: number, f: FetchLike, sizes = [1_000, 10_000, 100_000, 1_000_000]): Promise<DepthStep[] | null> {
  const tok = SOLANA_MINTS[asset];
  if (!tok || asset === "USDC" || !(priceUsd > 0)) return null;
  const out: DepthStep[] = [];
  for (const usd of sizes) {
    const amt = BigInt(Math.floor((usd / priceUsd) * 10 ** tok.decimals));
    try {
      const r = await f(`${FLOW_SOURCES.jupiter}?inputMint=${tok.mint}&outputMint=${SOLANA_MINTS.USDC.mint}&amount=${amt}&slippageBps=50&restrictIntermediateTokens=true`, { signal: timeout(7000) });
      if (!r.ok) { out.push({ sizeUsd: usd, priceImpactPct: null, route: [] }); continue; }
      const d = (await r.json()) as { priceImpactPct?: string; routePlan?: Array<{ swapInfo?: { label?: string } }> };
      const imp = Math.abs(Number(d.priceImpactPct ?? NaN)) * 100;
      out.push({ sizeUsd: usd, priceImpactPct: Number.isFinite(imp) ? imp : null, route: (d.routePlan ?? []).map((x) => x.swapInfo?.label ?? "").filter(Boolean).slice(0, 3) });
    } catch {
      out.push({ sizeUsd: usd, priceImpactPct: null, route: [] });
    }
  }
  return out.some((s) => s.priceImpactPct !== null) ? out : null;
}

export async function dexPools(asset: string, f: FetchLike): Promise<PoolLiq[] | null> {
  const t = DEX_TOKENS[asset];
  if (!t) return null;
  try {
    const r = await f(FLOW_SOURCES.dexscreener(t.address), { signal: timeout(7000) });
    if (!r.ok) return null;
    const d = (await r.json()) as { pairs?: Array<{ chainId?: string; dexId?: string; url?: string; baseToken?: { symbol?: string }; quoteToken?: { symbol?: string }; liquidity?: { usd?: number }; volume?: { h24?: number } }> };
    return (d.pairs ?? []).filter((p) => p.chainId === t.chain && Number(p.liquidity?.usd) > 0)
      .sort((a, b) => Number(b.liquidity?.usd) - Number(a.liquidity?.usd)).slice(0, 5)
      .map((p) => ({ dex: String(p.dexId ?? ""), pair: `${p.baseToken?.symbol ?? "?"}/${p.quoteToken?.symbol ?? "?"}`, liquidityUsd: Number(p.liquidity?.usd), volume24hUsd: Number.isFinite(Number(p.volume?.h24)) ? Number(p.volume?.h24) : null, url: String(p.url ?? "") }));
  } catch {
    return null;
  }
}

export async function onchainFlows(asset: string, prices: Record<string, number>, f: FetchLike, now = Date.now(), minUsd = 100_000): Promise<FlowsReport> {
  const a = asset.toUpperCase();
  const [base, solana, jup, pools] = await Promise.all([
    baseBigTransfers(f, prices, minUsd).catch(() => ({ status: "unavailable" as const, reason: "error", minUsd, transfers: [], scanned: 0 })),
    solanaExchangeMoves(f, prices.SOL ?? 0, minUsd).catch(() => ({ status: "unavailable" as const, reason: "error", minUsd, moves: [], netIntoExchangesUsd: 0, scannedTx: 0 })),
    jupiterDepth(a, prices[a] ?? 0, f).catch(() => null),
    dexPools(a, f).catch(() => null),
  ]);
  const depth: Depth | null = jup || pools ? { asset: a, jupiter: jup, pools, source: [jup ? "jupiter:quote" : "", pools ? "dexscreener" : ""].filter(Boolean) } : null;
  return { base, solana, depth, fetchedAt: now };
}
