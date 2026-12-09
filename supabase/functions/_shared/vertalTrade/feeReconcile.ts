// Vertal Trade AI · Fase 7 · CONCILIAÇÃO da taxa (flag VERTAL_TRADE_FEE_RECONCILE, desligado por padrão).
//
// Depois que uma operação com a perna da taxa é confirmada, este módulo confere NA REDE (só leitura, RPC/Horizon
// públicos) que o valor da taxa chegou mesmo à carteira da Vertal naquela transação. Só "verified" conta como
// recebido; tudo o mais fica "pending" (rede ainda não mostra), "mismatch" (a transação não pagou a carteira certa ou
// pagou menos) ou "unverifiable" (o nó público não guarda o estado necessário — dito na tela, nunca escondido).
// Operação falha/cancelada continua com taxa zero (nem entra aqui). Nada é assinado nem enviado.
//
//   Base Sepolia (e Kaia Kairos, Fase 7):
//     venda (taxa em token)  → log ERC-20 Transfer(token, from=roteador, to=carteira Vertal, valor ≥ taxa) no recibo
//     compra (taxa nativa)   → saldo da carteira Vertal no bloco da transação − no bloco anterior ≥ taxa (eth_getBalance
//                              por bloco; nó sem esse estado = "unverifiable") e log Withdrawal do WETH pelo roteador
//   Stellar testnet          → operação "payment" da própria transação para a carteira Vertal, ativo e valor ≥ taxa
//   Solana devnet            → instrução SystemProgram transfer (jsonParsed) para a carteira Vertal com lamports ≥ taxa

import type { FeeLeg } from "./feeRecipients.ts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type ReceiptStatus = "verified" | "pending" | "mismatch" | "unverifiable" | "failed_tx";

export interface FeeReceiptCheck {
  status: ReceiptStatus;
  /** Como foi conferido (vai para a tela e para o CSV). */
  method: string;
  /** Valor observado na rede para a carteira Vertal (unidades-base), quando a rede mostra. */
  observedBase: string | null;
  /** Motivo curto quando não é "verified". */
  reason: string | null;
}

const TRANSFER_TOPIC = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const WITHDRAWAL_TOPIC = "0x7fcf532c15f0a6db0bd6d0e038bea71d30d808c7d98cb3bf7268a95bf5081b65";

const lc = (s: string) => s.toLowerCase();
const topicAddr = (t: string | undefined) => (t ? "0x" + t.slice(-40).toLowerCase() : "");
const big = (v: unknown): bigint => {
  try { return BigInt(String(v ?? "0")); } catch { return 0n; }
};
const res = (status: ReceiptStatus, method: string, observedBase: bigint | null, reason: string | null = null): FeeReceiptCheck =>
  ({ status, method, observedBase: observedBase === null ? null : observedBase.toString(), reason });

async function jsonRpc<T>(f: FetchLike, url: string, method: string, params: unknown[]): Promise<T> {
  const r = await f(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const d = (await r.json().catch(() => null)) as { result?: T; error?: { message?: string } } | null;
  if (!r.ok || !d || d.error) throw new Error(`rpc_error:${d?.error?.message ?? r.status}`);
  return d.result as T;
}

// ───────────────────────────── EVM (Base Sepolia, Kaia Kairos) ─────────────────────────────

export interface EvmFeeContext {
  rpc: string;
  /** Roteador que executa a perna (SwapRouter02). */
  router: string;
  /** WETH/WKAIA do roteador (compra: o roteador desembrulha a taxa). */
  wnative: string;
  /** Endereço do token quando a taxa é em token (venda). null = taxa na moeda nativa. */
  feeToken: string | null;
}

interface EvmReceipt { status?: string; blockNumber?: string; logs?: Array<{ address: string; topics: string[]; data: string }> }

export async function verifyEvmFee(f: FetchLike, ctx: EvmFeeContext, txHash: string, leg: FeeLeg): Promise<FeeReceiptCheck> {
  if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) return res("mismatch", "evm", null, "bad_tx_hash");
  const want = big(leg.amountBase);
  let rc: EvmReceipt | null;
  try { rc = await jsonRpc<EvmReceipt | null>(f, ctx.rpc, "eth_getTransactionReceipt", [txHash]); } catch { return res("pending", "evm", null, "rpc_unavailable"); }
  if (!rc) return res("pending", "evm", null, "not_visible_yet");
  if (rc.status !== "0x1") return res("failed_tx", "evm", 0n, "tx_reverted");
  const logs = rc.logs ?? [];
  const to = lc(leg.recipient);
  if (ctx.feeToken) {
    // venda: o roteador faz sweepToken do MESMO token para a carteira Vertal → Transfer(token, router → Vertal)
    let paid = 0n;
    for (const l of logs) {
      if (lc(l.address) !== lc(ctx.feeToken) || lc(l.topics?.[0] ?? "") !== TRANSFER_TOPIC) continue;
      if (topicAddr(l.topics[2]) !== to) continue;
      paid += big(l.data);
    }
    return paid >= want && want > 0n ? res("verified", "erc20_transfer_log", paid) : res("mismatch", "erc20_transfer_log", paid, "fee_transfer_not_found");
  }
  // compra: taxa em moeda nativa (unwrapWETH9 do roteador para a Vertal). Não há log do envio de ETH; conferimos
  // (1) o Withdrawal do WETH pelo roteador e (2) o saldo da carteira Vertal entre o bloco anterior e o da transação.
  const withdrew = logs.some((l) => lc(l.address) === lc(ctx.wnative) && lc(l.topics?.[0] ?? "") === WITHDRAWAL_TOPIC && topicAddr(l.topics[1]) === lc(ctx.router) && big(l.data) >= want);
  if (!withdrew) return res("mismatch", "native_balance_delta", null, "router_unwrap_not_found");
  const bn = big(rc.blockNumber);
  if (bn <= 0n) return res("unverifiable", "native_balance_delta", null, "no_block_number");
  try {
    const [after, before] = await Promise.all([
      jsonRpc<string>(f, ctx.rpc, "eth_getBalance", [leg.recipient, "0x" + bn.toString(16)]),
      jsonRpc<string>(f, ctx.rpc, "eth_getBalance", [leg.recipient, "0x" + (bn - 1n).toString(16)]),
    ]);
    const delta = big(after) - big(before);
    return delta >= want && want > 0n ? res("verified", "native_balance_delta", delta) : res("mismatch", "native_balance_delta", delta, "balance_did_not_increase");
  } catch {
    // nó público sem o estado daquele bloco (poda): dizemos que não dá para provar — nunca "verified" por suposição
    return res("unverifiable", "native_balance_delta", null, "historical_state_unavailable");
  }
}

// ───────────────────────────── Stellar testnet ─────────────────────────────

interface HorizonOp { type?: string; to?: string; amount?: string; asset_type?: string; asset_code?: string; asset_issuer?: string; transaction_successful?: boolean }

/** "1.2345670" (7 casas) → unidades-base (stroops). */
export function stellarAmountToBase(a: string): bigint | null {
  const m = /^(\d+)(?:\.(\d{1,7}))?$/.exec(String(a ?? "").trim());
  if (!m) return null;
  return BigInt(m[1]) * 10_000_000n + BigInt((m[2] ?? "").padEnd(7, "0") || "0");
}

export async function verifyStellarFee(f: FetchLike, horizon: string, txHash: string, leg: FeeLeg, issuer: string | null = null): Promise<FeeReceiptCheck> {
  if (!/^[0-9a-f]{64}$/i.test(txHash)) return res("mismatch", "stellar_payment_op", null, "bad_tx_hash");
  const base = horizon.replace(/\/+$/, "");
  let r: Response;
  try { r = await f(`${base}/transactions/${txHash.toLowerCase()}/operations?limit=200`); } catch { return res("pending", "stellar_payment_op", null, "horizon_unavailable"); }
  if (r.status === 404) return res("pending", "stellar_payment_op", null, "not_visible_yet");
  if (!r.ok) return res("pending", "stellar_payment_op", null, `horizon_${r.status}`);
  const d = (await r.json().catch(() => null)) as { _embedded?: { records?: HorizonOp[] } } | null;
  const ops = d?._embedded?.records ?? [];
  if (ops.length && ops.every((o) => o.transaction_successful === false)) return res("failed_tx", "stellar_payment_op", 0n, "tx_failed");
  const want = big(leg.amountBase);
  const native = leg.asset.toUpperCase() === "XLM";
  let paid = 0n;
  for (const o of ops) {
    if (o.type !== "payment" || o.to !== leg.recipient) continue;
    const assetOk = native ? o.asset_type === "native" : (o.asset_code ?? "").toUpperCase() === leg.asset.toUpperCase() && (!issuer || o.asset_issuer === issuer);
    if (!assetOk) continue;
    paid += stellarAmountToBase(o.amount ?? "") ?? 0n;
  }
  return paid >= want && want > 0n ? res("verified", "stellar_payment_op", paid) : res("mismatch", "stellar_payment_op", paid, "fee_payment_not_found");
}

// ───────────────────────────── Solana devnet ─────────────────────────────

interface ParsedIx { program?: string; programId?: string; parsed?: { type?: string; info?: { destination?: string; lamports?: number | string; source?: string } } }
interface SolTx { meta?: { err?: unknown; innerInstructions?: Array<{ instructions?: ParsedIx[] }> } | null; transaction?: { message?: { instructions?: ParsedIx[] } } }

const SYSTEM_PROGRAM = "11111111111111111111111111111111";

export async function verifySolanaFee(f: FetchLike, rpc: string, signature: string, leg: FeeLeg): Promise<FeeReceiptCheck> {
  if (!/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(signature)) return res("mismatch", "system_transfer", null, "bad_signature");
  let tx: SolTx | null;
  try {
    tx = await jsonRpc<SolTx | null>(f, rpc, "getTransaction", [signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]);
  } catch { return res("pending", "system_transfer", null, "rpc_unavailable"); }
  if (!tx) return res("pending", "system_transfer", null, "not_visible_yet");
  if (tx.meta?.err) return res("failed_tx", "system_transfer", 0n, "tx_failed");
  const ixs = [...(tx.transaction?.message?.instructions ?? []), ...((tx.meta?.innerInstructions ?? []).flatMap((x) => x.instructions ?? []))];
  const want = big(leg.amountBase);
  let paid = 0n;
  for (const ix of ixs) {
    const sys = ix.program === "system" || ix.programId === SYSTEM_PROGRAM;
    if (!sys || ix.parsed?.type !== "transfer" || ix.parsed.info?.destination !== leg.recipient) continue;
    paid += big(ix.parsed.info?.lamports);
  }
  return paid >= want && want > 0n ? res("verified", "system_transfer", paid) : res("mismatch", "system_transfer", paid, "fee_transfer_not_found");
}

/**
 * Troca da devnet (Fase 6, Orca): a perna é um SystemProgram transfer do dono para a Vertal na MESMA transação. A taxa
 * esperada sai da própria transação: 0,10% (bps) do SOL que o dono mandou para a conta WSOL (entrada exata da troca).
 */
export async function verifySolanaSwapFee(f: FetchLike, rpc: string, signature: string, owner: string, recipient: string, bps: number): Promise<FeeReceiptCheck & { expectedBase: string | null }> {
  if (!/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(signature)) return { ...res("mismatch", "system_transfer", null, "bad_signature"), expectedBase: null };
  let tx: SolTx | null;
  try {
    tx = await jsonRpc<SolTx | null>(f, rpc, "getTransaction", [signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }]);
  } catch { return { ...res("pending", "system_transfer", null, "rpc_unavailable"), expectedBase: null }; }
  if (!tx) return { ...res("pending", "system_transfer", null, "not_visible_yet"), expectedBase: null };
  if (tx.meta?.err) return { ...res("failed_tx", "system_transfer", 0n, "tx_failed"), expectedBase: "0" };
  const ixs = tx.transaction?.message?.instructions ?? [];
  let input = 0n, paid = 0n;
  for (const ix of ixs) {
    const sys = ix.program === "system" || ix.programId === SYSTEM_PROGRAM;
    if (!sys || ix.parsed?.type !== "transfer" || ix.parsed.info?.source !== owner) continue;
    if (ix.parsed.info?.destination === recipient) paid += big(ix.parsed.info?.lamports);
    else input += big(ix.parsed.info?.lamports);
  }
  const expected = (input * BigInt(Math.max(0, Math.floor(bps)))) / 10_000n;
  if (expected <= 0n) return { ...res("mismatch", "system_transfer", paid, "no_swap_input_found"), expectedBase: "0" };
  const r = paid >= expected ? res("verified", "system_transfer", paid) : res("mismatch", "system_transfer", paid, "fee_transfer_not_found");
  return { ...r, expectedBase: expected.toString() };
}

// ───────────────────────────── resumo (painel admin + CSV) ─────────────────────────────

export interface ReceiptRow {
  proposal_id: string; user_id: string; chain: string; asset: string; recipient: string; tx_hash: string;
  fee_base: string; decimals: number; fee_usd: number; status: ReceiptStatus; method: string; observed_base: string | null;
  reason: string | null; checked_at: string; created_at: string;
}

export interface FeeAggregate {
  chain: string; asset: string; decimals: number;
  verified: { count: number; base: string; usd: number };
  pending: { count: number; base: string; usd: number };
  problems: { count: number; base: string };
}

/** Taxa cobrada por rede/ativo: VERIFICADA na rede × pendente (inclui "unverifiable") × problema (mismatch). */
export function aggregateFees(
  fees: Array<{ proposal_id: string; chain: string; asset: string; fee_base: string; fee_usd: number; status: string }>,
  receipts: ReceiptRow[],
  decimalsOf: (chain: string, asset: string) => number,
): FeeAggregate[] {
  const byId = new Map(receipts.map((r) => [r.proposal_id, r]));
  const out = new Map<string, FeeAggregate & { _v: bigint; _p: bigint; _x: bigint }>();
  for (const f of fees) {
    if (f.status !== "collected") continue; // só o que entrou como perna e foi confirmado
    const k = `${f.chain}|${f.asset}`;
    const a = out.get(k) ?? { chain: f.chain, asset: f.asset, decimals: decimalsOf(f.chain, f.asset), verified: { count: 0, base: "0", usd: 0 }, pending: { count: 0, base: "0", usd: 0 }, problems: { count: 0, base: "0" }, _v: 0n, _p: 0n, _x: 0n };
    const r = byId.get(f.proposal_id);
    const fb = big(f.fee_base);
    if (r?.status === "verified") { a.verified.count++; a._v += fb; a.verified.usd += Number(f.fee_usd) || 0; }
    else if (r?.status === "mismatch" || r?.status === "failed_tx") { a.problems.count++; a._x += fb; }
    else { a.pending.count++; a._p += fb; a.pending.usd += Number(f.fee_usd) || 0; }
    out.set(k, a);
  }
  return [...out.values()].map(({ _v, _p, _x, ...a }) => ({
    ...a, verified: { ...a.verified, base: _v.toString(), usd: Math.round(a.verified.usd * 100) / 100 },
    pending: { ...a.pending, base: _p.toString(), usd: Math.round(a.pending.usd * 100) / 100 }, problems: { ...a.problems, base: _x.toString() },
  })).sort((x, y) => (x.chain + x.asset).localeCompare(y.chain + y.asset));
}

/** Valor em unidades-base → texto decimal exato (sem float). */
export function formatBase(base: string, decimals: number): string {
  const v = big(base);
  const neg = v < 0n;
  const s = (neg ? -v : v).toString().padStart(decimals + 1, "0");
  const int = s.slice(0, s.length - decimals) || "0";
  const frac = decimals ? s.slice(s.length - decimals).replace(/0+$/, "") : "";
  return `${neg ? "-" : ""}${int}${frac ? "." + frac : ""}`;
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  // neutraliza fórmula em planilha (=,+,-,@) e escapa aspas
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** CSV das taxas (uma linha por operação confirmada com taxa), com o status da conferência na rede. */
export function feesCsv(
  fees: Array<{ proposal_id: string; user_id: string; chain: string; asset: string; fee_base: string; fee_usd: number; status: string; created_at?: string }>,
  receipts: ReceiptRow[],
  decimalsOf: (chain: string, asset: string) => number,
): string {
  const byId = new Map(receipts.map((r) => [r.proposal_id, r]));
  const head = ["created_at", "proposal_id", "user_id", "chain", "asset", "fee", "fee_base", "fee_usd", "recipient", "tx_hash", "onchain_status", "method", "observed", "checked_at"];
  const lines = [head.join(",")];
  for (const f of fees) {
    if (f.status !== "collected") continue;
    const r = byId.get(f.proposal_id);
    const d = decimalsOf(f.chain, f.asset);
    lines.push([
      f.created_at ?? "", f.proposal_id, f.user_id, f.chain, f.asset, formatBase(f.fee_base, d), f.fee_base, f.fee_usd,
      r?.recipient ?? "", r?.tx_hash ?? "", r?.status ?? "pending", r?.method ?? "", r?.observed_base ? formatBase(r.observed_base, d) : "", r?.checked_at ?? "",
    ].map(csvCell).join(","));
  }
  return lines.join("\n") + "\n";
}
