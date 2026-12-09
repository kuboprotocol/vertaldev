// Vertal Trade AI · Fase 8 · ops novas da ação "trade_ai" (cada uma atrás do PRÓPRIO flag; todas desligadas por padrão).
// Só testnet. Nada aqui assina, transmite ou cobra: leitura na rede (RPC/Horizon públicos) + montagem de transação SEM
// assinatura para a carteira do usuário assinar (revogar permissão). Nunca chave privada nem semente.
//
//   POST {op:"history_unified", chain?}       → histórico único entre redes (propostas + trocas da devnet) com o status
//                                               da taxa e do recibo conferido na rede          (VERTAL_TRADE_UNIFIED_HISTORY)
//   POST {op:"history_unified_csv", chain?}   → o mesmo em CSV (RFC 4180, proteção contra fórmula)
//   POST {op:"history_integrity", ids?}       → confere na rede até 10 transações registradas: o estado salvo bate com a
//                                               rede? (ok / mismatch / behind / pending / not_found / unverifiable)
//   POST {op:"allowances", spenders?}         → permissões de token (allowance) da carteira EVM ligada, por testnet ligada
//                                               (VERTAL_TRADE_APPROVALS_V2; avisos de contrato suspeito com
//                                               VERTAL_TRADE_SUSPICIOUS_CONTRACTS)
//   POST {op:"revoke_propose", chain, token, spender} → transação approve(spender, 0) SEM assinatura; a MetaMask assina
//   POST {op:"contract_check", address}       → o endereço está numa lista pública de golpes?   (VERTAL_TRADE_SUSPICIOUS_CONTRACTS)

import { CHAINS, type ChainKey, isChainUsable, rpcFor } from "./chains.ts";
import { phase8Flags, type TradeEnv } from "./config.ts";
import type { ReceiptRow } from "./feeReconcile.ts";
import type { EventRow, FeeRow, ProposalRow, TradeStore } from "./store.ts";
import type { Phase7Store } from "./phase7Store.ts";
import { BASE_SEPOLIA_DEX, BASE_SEPOLIA_TOKENS } from "./adapters/base.ts";
import { EVM_TESTNETS, type Phase7EvmChain } from "./adapters/evmTestnet.ts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const PHASE8_OPS = ["history_unified", "history_unified_csv", "history_integrity", "allowances", "revoke_propose", "contract_check"];
export const INTEGRITY_BATCH = 10;
export const MAX_EXTRA_SPENDERS = 5;
/** Lista pública de endereços de golpe (ScamSniffer, MIT). Em sua maioria endereços de MAINNET: na testnet um acerto é raro. */
export const SCAM_LIST_URL = "https://raw.githubusercontent.com/scamsniffer/scam-database/main/blacklist/address.json";
/** Permit2 da Uniswap: mesmo endereço em toda rede onde existe (aparece como "gastador" comum). */
export const PERMIT2 = "0x000000000022D473030F116dDEE9F6B43aC78BA3";
const UNLIMITED = 1n << 255n;

export interface Phase8Ctx {
  env: TradeEnv; userId: string; store: TradeStore; p7?: Phase7Store; fetch: FetchLike; now: () => number;
  evmWallet: { get(userId: string): Promise<{ address: string; chain_id: number; connected_at: string } | null | "missing_table"> };
  /** Endereços conhecidos como golpe (testes); sem isso, a lista pública é baixada e guardada por 6 h. */
  scamList?: Set<string>;
}

type R = { status: number; body: Record<string, unknown> };
const ok = (body: Record<string, unknown>): R => ({ status: 200, body: { ...body, testnetOnly: true } });
const err = (status: number, error: string, extra: Record<string, unknown> = {}): R => ({ status, body: { error, ...extra } });
const isEvmAddr = (a: unknown): a is string => typeof a === "string" && /^0x[0-9a-fA-F]{40}$/.test(a);

// ───────────────────────────── histórico único ─────────────────────────────

export interface UnifiedRow {
  id: string;
  kind: "proposal" | "devnet_swap";
  chain: string;
  side: string | null;
  asset: string | null;
  amount: string | null;
  valueUsd: number | null;
  state: string;
  txHash: string | null;
  explorerTx: string | null;
  createdAt: string;
  fee: { status: string; feeUsd: number; feeBase: string; asset: string } | null;
  receipt: { status: string; method: string } | null;
}

/** Link do explorador para uma transação de testnet (só redes conhecidas). */
export function explorerTx(chain: string, hash: string | null): string | null {
  if (!hash) return null;
  const c = CHAINS[chain as ChainKey];
  if (!c) return null;
  if (chain === "solana-devnet") return `https://explorer.solana.com/tx/${hash}?cluster=devnet`;
  if (chain === "stellar-testnet") return `https://stellar.expert/explorer/testnet/tx/${hash}`;
  if (chain === "nervos-testnet") return `https://pudge.explorer.nervos.org/transaction/${hash}`;
  return `${c.explorer.replace(/\/$/, "")}/tx/${hash}`;
}

/** Junta propostas (todas as redes), trocas da devnet (Fase 6), taxas e recibos num histórico só, mais novo primeiro. */
export function buildUnifiedHistory(
  proposals: Array<Pick<ProposalRow, "id" | "chain" | "side" | "asset" | "amount_in" | "trade_value_usd" | "state" | "tx_hash" | "created_at">>,
  events: EventRow[],
  fees: FeeRow[],
  receipts: ReceiptRow[],
  chain: string | null = null,
): UnifiedRow[] {
  const feeBy = new Map(fees.map((f) => [f.proposal_id, f]));
  const recBy = new Map(receipts.map((r) => [r.proposal_id, r]));
  const rows: UnifiedRow[] = [];
  for (const p of proposals) {
    const f = feeBy.get(p.id), r = recBy.get(p.id);
    rows.push({
      id: p.id, kind: "proposal", chain: p.chain, side: p.side, asset: p.asset, amount: p.amount_in, valueUsd: Number(p.trade_value_usd) || 0,
      state: p.state, txHash: p.tx_hash, explorerTx: explorerTx(p.chain, p.tx_hash), createdAt: p.created_at,
      fee: f ? { status: f.status, feeUsd: Number(f.fee_usd) || 0, feeBase: String(f.fee_base), asset: f.asset } : null,
      receipt: r ? { status: r.status, method: r.method } : null,
    });
  }
  for (const e of events) {
    if (e.step !== "devnet_swap_report") continue;
    const d = (e.data ?? {}) as Record<string, unknown>;
    const sig = typeof d.signature === "string" ? d.signature : null;
    if (!sig) continue;
    const id = `sol:${sig}`;
    const r = recBy.get(id);
    rows.push({
      id, kind: "devnet_swap", chain: "solana-devnet", side: "sell", asset: "SOL", amount: null, valueUsd: null,
      state: d.ok === true ? "confirmed" : "failed", txHash: sig, explorerTx: explorerTx("solana-devnet", sig), createdAt: e.created_at,
      fee: d.feeCollected === true ? { status: "collected", feeUsd: 0, feeBase: "", asset: "SOL" } : null,
      receipt: r ? { status: r.status, method: r.method } : null,
    });
  }
  return rows
    .filter((x) => !chain || x.chain === chain)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
}

export function summarizeUnified(rows: UnifiedRow[]): { byChain: Record<string, number>; byState: Record<string, number>; feeByReceipt: Record<string, number> } {
  const byChain: Record<string, number> = {}, byState: Record<string, number> = {}, feeByReceipt: Record<string, number> = {};
  for (const r of rows) {
    byChain[r.chain] = (byChain[r.chain] ?? 0) + 1;
    byState[r.state] = (byState[r.state] ?? 0) + 1;
    if (r.fee?.status === "collected") {
      const k = r.receipt?.status ?? "pending";
      feeByReceipt[k] = (feeByReceipt[k] ?? 0) + 1;
    }
  }
  return { byChain, byState, feeByReceipt };
}

/** Célula CSV segura: RFC 4180 + apóstrofo antes de = + - @ (exceto número de verdade). */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?(e-?\d+)?$/i.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function unifiedCsv(rows: UnifiedRow[]): string {
  const head = ["created_at", "id", "kind", "chain", "side", "asset", "amount", "value_usd", "state", "tx_hash", "fee_status", "fee_usd", "fee_asset", "fee_receipt", "receipt_method", "explorer"];
  const lines = [head.join(",")];
  for (const r of rows) {
    lines.push([
      r.createdAt, r.id, r.kind, r.chain, r.side, r.asset, r.amount, r.valueUsd, r.state, r.txHash,
      r.fee?.status ?? "", r.fee?.feeUsd ?? "", r.fee?.asset ?? "", r.fee?.status === "collected" ? (r.receipt?.status ?? "pending") : "", r.receipt?.method ?? "", r.explorerTx,
    ].map(csvCell).join(","));
  }
  return lines.join("\r\n") + "\r\n";
}

// ───────────────────────────── integridade (registro × rede) ─────────────────────────────

export type OnchainStatus = "success" | "reverted" | "not_found" | "unverifiable";
export type IntegrityVerdict = "ok" | "mismatch" | "behind" | "pending" | "not_found" | "unverifiable";

async function jsonRpc<T>(f: FetchLike, url: string, method: string, params: unknown[]): Promise<T> {
  const r = await f(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const d = (await r.json().catch(() => null)) as { result?: T; error?: { message?: string } } | null;
  if (!r.ok || !d || d.error) throw new Error(`rpc_error:${d?.error?.message ?? r.status}`);
  return d.result as T;
}

/** Lê o resultado de UMA transação na rede (só leitura). Erro de rede = "unverifiable" (nunca vira "falhou"). */
export async function onchainStatus(env: TradeEnv, f: FetchLike, chain: string, hash: string): Promise<OnchainStatus> {
  const c = CHAINS[chain as ChainKey];
  if (!c || !c.testnet) return "unverifiable";
  const url = rpcFor(env, c.key);
  try {
    if (c.family === "evm") {
      if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) return "unverifiable";
      const id = BigInt(await jsonRpc<string>(f, url, "eth_chainId", []));
      if (c.evmChainId && id !== BigInt(c.evmChainId)) return "unverifiable"; // nó da rede errada (ou mainnet): não confia
      const rc = await jsonRpc<{ status?: string } | null>(f, url, "eth_getTransactionReceipt", [hash]);
      if (!rc) return "not_found";
      return rc.status === "0x1" ? "success" : "reverted";
    }
    if (c.family === "solana") {
      const r = await jsonRpc<{ value: Array<{ err: unknown; confirmationStatus?: string } | null> }>(f, url, "getSignatureStatuses", [[hash], { searchTransactionHistory: true }]);
      const s = r?.value?.[0];
      if (!s) return "not_found";
      return s.err ? "reverted" : "success";
    }
    if (c.family === "stellar") {
      if (!/^[0-9a-f]{64}$/i.test(hash)) return "unverifiable";
      const res = await f(`${url.replace(/\/$/, "")}/transactions/${hash.toLowerCase()}`);
      if (res.status === 404) return "not_found";
      if (!res.ok) return "unverifiable";
      const d = (await res.json().catch(() => null)) as { successful?: boolean } | null;
      return d?.successful === true ? "success" : d?.successful === false ? "reverted" : "unverifiable";
    }
    if (c.family === "ckb") {
      const r = await jsonRpc<{ tx_status?: { status?: string } } | null>(f, url, "get_transaction", [hash]);
      const st = r?.tx_status?.status;
      if (!r || !st || st === "unknown") return "not_found";
      if (st === "committed") return "success";
      if (st === "rejected") return "reverted";
      return "not_found"; // pending/proposed: ainda não está no bloco
    }
  } catch {
    return "unverifiable";
  }
  return "unverifiable";
}

/** Estado salvo × resultado na rede. */
export function integrityVerdict(state: string, chainStatus: OnchainStatus): IntegrityVerdict {
  if (chainStatus === "unverifiable") return "unverifiable";
  if (state === "confirmed") return chainStatus === "success" ? "ok" : chainStatus === "not_found" ? "not_found" : "mismatch";
  if (state === "failed") return chainStatus === "success" ? "mismatch" : "ok";
  if (state === "submitted") return chainStatus === "success" ? "behind" : chainStatus === "not_found" ? "pending" : "behind";
  return chainStatus === "not_found" ? "ok" : "mismatch"; // sem envio registrado, mas há transação com o hash salvo
}

// ───────────────────────────── permissões de token (allowance) ─────────────────────────────

export interface AllowanceTarget { chain: ChainKey; chainId: number; token: { symbol: string; address: string; decimals: number }; spenders: Array<{ address: string; label: string }> }

/** Pares (token, gastador) conhecidos em cada testnet EVM ligada. Só leitura. */
export function allowanceTargets(env: TradeEnv, extra: string[] = []): AllowanceTarget[] {
  const extras = extra.filter(isEvmAddr).slice(0, MAX_EXTRA_SPENDERS).map((a) => ({ address: a, label: "custom" }));
  const out: AllowanceTarget[] = [];
  if (isChainUsable("base-sepolia", env)) {
    for (const t of Object.values(BASE_SEPOLIA_TOKENS)) {
      out.push({ chain: "base-sepolia", chainId: BASE_SEPOLIA_DEX.chainId, token: t, spenders: [{ address: BASE_SEPOLIA_DEX.swapRouter02, label: "uniswap_v3_router" }, { address: PERMIT2, label: "permit2" }, ...extras] });
    }
  }
  for (const k of Object.keys(EVM_TESTNETS) as Phase7EvmChain[]) {
    const cfg = EVM_TESTNETS[k];
    if (!isChainUsable(k, env) || !cfg.asset.address) continue;
    const spenders = [...(cfg.dex ? [{ address: cfg.dex.router, label: cfg.dex.name }] : []), { address: PERMIT2, label: "permit2" }, ...extras];
    out.push({ chain: k, chainId: cfg.chainId, token: cfg.asset, spenders });
  }
  return out;
}

const pad32 = (h: string) => h.replace(/^0x/, "").toLowerCase().padStart(64, "0");
export const encodeAllowanceCall = (owner: string, spender: string) => "0xdd62ed3e" + pad32(owner) + pad32(spender);
export const encodeRevoke = (spender: string) => "0x095ea7b3" + pad32(spender) + "0".repeat(64);

let scamCache: { at: number; set: Set<string> } | null = null;
/** Lista pública (ScamSniffer) com cache de 6 h. Falha = null (a tela diz "lista indisponível"; nunca "seguro"). */
export async function loadScamList(f: FetchLike, now: number, injected?: Set<string>): Promise<Set<string> | null> {
  if (injected) return injected;
  if (scamCache && now - scamCache.at < 6 * 3_600_000) return scamCache.set;
  try {
    const r = await f(SCAM_LIST_URL);
    if (!r.ok) return null;
    const d = (await r.json()) as unknown;
    if (!Array.isArray(d)) return null;
    const set = new Set(d.filter((x): x is string => typeof x === "string" && /^0x[0-9a-fA-F]{40}$/.test(x)).map((x) => x.toLowerCase()));
    scamCache = { at: now, set };
    return set;
  } catch {
    return null;
  }
}
export function _resetScamCache() { scamCache = null; }

// ───────────────────────────── entrada ─────────────────────────────

export async function handlePhase8(op: string, body: Record<string, unknown>, c: Phase8Ctx): Promise<R | null> {
  if (!PHASE8_OPS.includes(op)) return null;
  const fl = phase8Flags(c.env);
  const need = op.startsWith("history_") ? fl.unifiedHistory : op === "contract_check" ? fl.suspiciousContracts : fl.approvalsV2;
  if (!need) return err(404, "feature_disabled");
  const chainFilter = typeof body.chain === "string" && body.chain in CHAINS ? body.chain : null;

  if (op === "history_unified" || op === "history_unified_csv") {
    const [proposals, events, fees] = await Promise.all([c.store.listProposals(c.userId, 200), c.store.listEvents(c.userId, 300), c.store.listFees(c.userId, 200)]);
    if (proposals === "missing_table") return err(503, "migration_pending");
    const receipts = c.p7 ? await c.p7.listReceipts(c.userId, 300).catch(() => "missing_table" as const) : [];
    const rows = buildUnifiedHistory(proposals, events === "missing_table" ? [] : events, fees === "missing_table" ? [] : fees, receipts === "missing_table" ? [] : receipts, chainFilter);
    if (op === "history_unified_csv") return ok({ csv: unifiedCsv(rows), count: rows.length });
    return ok({ rows, summary: summarizeUnified(rows), receiptsAvailable: receipts !== "missing_table" && !!c.p7 });
  }

  if (op === "history_integrity") {
    const proposals = await c.store.listProposals(c.userId, 200);
    if (proposals === "missing_table") return err(503, "migration_pending");
    const ids = Array.isArray(body.ids) ? new Set(body.ids.map(String)) : null;
    const todo = proposals.filter((p) => p.tx_hash && (!ids || ids.has(p.id)) && (!chainFilter || p.chain === chainFilter)).slice(0, INTEGRITY_BATCH);
    const results = [];
    for (const p of todo) {
      const st = await onchainStatus(c.env, c.fetch, p.chain, String(p.tx_hash));
      results.push({ id: p.id, chain: p.chain, state: p.state, txHash: p.tx_hash, onchain: st, verdict: integrityVerdict(p.state, st), explorerTx: explorerTx(p.chain, p.tx_hash) });
    }
    const counts: Record<string, number> = {};
    for (const r of results) counts[r.verdict] = (counts[r.verdict] ?? 0) + 1;
    return ok({ checked: results.length, results, counts, checkedAt: new Date(c.now()).toISOString() });
  }

  if (op === "contract_check") {
    const a = String(body.address ?? "");
    if (!isEvmAddr(a)) return err(400, "invalid_address");
    const list = await loadScamList(c.fetch, c.now(), c.scamList);
    return ok({ address: a, listed: list ? list.has(a.toLowerCase()) : null, listAvailable: !!list, source: "scamsniffer/scam-database" });
  }

  // permissões de token: só com a carteira EVM ligada (o endereço vem do banco, nunca do corpo do pedido)
  const w = await c.evmWallet.get(c.userId);
  if (w === "missing_table") return err(503, "migration_pending");
  if (!w) return err(400, "wallet_not_connected");
  const owner = w.address;

  if (op === "allowances") {
    const extra = Array.isArray(body.spenders) ? body.spenders.map(String) : [];
    const targets = allowanceTargets(c.env, extra);
    const list = fl.suspiciousContracts ? await loadScamList(c.fetch, c.now(), c.scamList) : null;
    const items: Array<Record<string, unknown>> = [];
    const errors: Array<{ chain: string; reason: string }> = [];
    for (const t of targets) {
      const url = rpcFor(c.env, t.chain);
      try {
        const id = BigInt(await jsonRpc<string>(c.fetch, url, "eth_chainId", []));
        if (id !== BigInt(t.chainId)) { errors.push({ chain: t.chain, reason: "wrong_chain" }); continue; }
      } catch { errors.push({ chain: t.chain, reason: "rpc_unavailable" }); continue; }
      for (const s of t.spenders) {
        let amount: bigint;
        try { amount = BigInt(await jsonRpc<string>(c.fetch, url, "eth_call", [{ to: t.token.address, data: encodeAllowanceCall(owner, s.address) }, "latest"]) || "0x0"); }
        catch { errors.push({ chain: t.chain, reason: "allowance_read_failed" }); continue; }
        if (amount === 0n) continue;
        const listed = list ? list.has(s.address.toLowerCase()) : null;
        items.push({
          chain: t.chain, chainId: t.chainId, token: t.token.symbol, tokenAddress: t.token.address, decimals: t.token.decimals,
          spender: s.address, spenderLabel: s.label, amountBase: amount.toString(), unlimited: amount >= UNLIMITED,
          suspicious: listed === true, risk: listed ? "listed_scam" : amount >= UNLIMITED ? "unlimited" : "limited",
        });
      }
    }
    return ok({ owner, items, errors, scanned: targets.map((t) => ({ chain: t.chain, token: t.token.symbol, spenders: t.spenders.length })), suspiciousList: fl.suspiciousContracts ? (list ? "loaded" : "unavailable") : "off" });
  }

  if (op === "revoke_propose") {
    const chain = String(body.chain ?? "");
    const info = CHAINS[chain as ChainKey];
    if (!info) return err(400, "unknown_chain");
    if (!info.testnet || /mainnet/i.test(chain)) return err(403, "mainnet_blocked");
    if (info.family !== "evm" || !isChainUsable(chain, c.env)) return err(403, "chain_not_enabled");
    const token = String(body.token ?? ""), spender = String(body.spender ?? "");
    if (!isEvmAddr(token) || !isEvmAddr(spender)) return err(400, "invalid_address");
    const known = allowanceTargets(c.env).some((t) => t.chain === chain && t.token.address.toLowerCase() === token.toLowerCase());
    if (!known) return err(400, "unknown_token");
    const url = rpcFor(c.env, info.key);
    let current: bigint;
    try {
      const id = BigInt(await jsonRpc<string>(c.fetch, url, "eth_chainId", []));
      if (id !== BigInt(info.evmChainId ?? -1)) return err(403, "mainnet_blocked");
      current = BigInt(await jsonRpc<string>(c.fetch, url, "eth_call", [{ to: token, data: encodeAllowanceCall(owner, spender) }, "latest"]) || "0x0");
    } catch { return err(502, "rpc_unavailable"); }
    if (current === 0n) return err(409, "nothing_to_revoke");
    const data = encodeRevoke(spender);
    let simulationOk = true, simulationError: string | null = null;
    try { await jsonRpc<string>(c.fetch, url, "eth_call", [{ from: owner, to: token, data, value: "0x0" }, "latest"]); }
    catch (e) { simulationOk = false; simulationError = e instanceof Error ? e.message.slice(0, 120) : "simulation_failed"; }
    await c.store.addEvent({ proposal_id: null, user_id: c.userId, step: "revoke_proposed", data: { chain, token, spender, previous: current.toString(), testnet: true }, created_at: new Date(c.now()).toISOString() }).catch(() => {});
    return ok({
      signer: "user_wallet", custody: "non_custodial",
      unsignedTx: { kind: "evm_tx", chainId: info.evmChainId, from: owner, to: token, data, value: "0x0" },
      previousAmountBase: current.toString(), simulation: { ok: simulationOk, error: simulationError },
    });
  }
  return err(400, "unknown_op");
}
