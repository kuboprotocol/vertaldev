// Vertal Trade AI · Fase 7 · ops novas da ação "trade_ai" (cada uma atrás do PRÓPRIO flag; todas desligadas por padrão).
// Só leitura na rede + gravação de recibos. Nada aqui aprova, assina, transmite ou cobra nada.
//
//   POST {op:"fee_reconcile"}   → confere na rede as taxas cobradas desta conta que ainda não têm recibo verificado (até 10)
//   POST {op:"fee_receipts"}    → recibos desta conta (verificada / pendente / problema), para o histórico
//   POST {op:"admin_fees"}      → painel admin: taxa por rede/ativo, verificada × pendente × problema, últimos recibos
//   POST {op:"admin_fees_csv"}  → mesmo conteúdo em CSV (uma linha por operação com taxa)
// Admin = flag VERTAL_TRADE_ADMIN_FEES + is_admin no banco + id em VERTAL_TRADE_ADMIN_FEES_USER_IDS (os três).

import { CHAINS, type ChainKey, rpcFor } from "./chains.ts";
import { adminFeesAllowed, phase7Flags, type TradeEnv, tradeLimits } from "./config.ts";
import {
  aggregateFees, type EvmFeeContext, type FeeReceiptCheck, feesCsv, type FetchLike, type ReceiptRow, verifyEvmFee, verifySolanaSwapFee, verifyStellarFee,
} from "./feeReconcile.ts";
import type { FeeLeg } from "./feeRecipients.ts";
import type { Phase7Store } from "./phase7Store.ts";
import { BASE_SEPOLIA_DEX, BASE_SEPOLIA_TOKENS } from "./adapters/base.ts";
import { STELLAR_TESTNET } from "./adapters/stellar.ts";
import { EVM_TESTNETS } from "./adapters/evmTestnet.ts";

export const PHASE7_OPS = ["fee_reconcile", "fee_receipts", "admin_fees", "admin_fees_csv"];
export const RECONCILE_BATCH = 10;

export interface Phase7Ctx {
  env: TradeEnv; userId: string; p7?: Phase7Store; fetch: FetchLike; now: () => number;
  isAdmin?: () => Promise<boolean>;
}

type R = { status: number; body: Record<string, unknown> };
const ok = (body: Record<string, unknown>): R => ({ status: 200, body: { ...body, testnetOnly: true } });
const err = (status: number, error: string, extra: Record<string, unknown> = {}): R => ({ status, body: { error, ...extra } });

/** Casas decimais do ativo da taxa (para mostrar e exportar). */
export function feeDecimals(chain: string, asset: string): number {
  const a = asset.toUpperCase();
  if (chain === "stellar-testnet") return 7;
  if (chain === "solana-devnet") return a === "SOL" ? 9 : 6;
  if (chain === "base-sepolia") return BASE_SEPOLIA_TOKENS[a]?.decimals ?? 18;
  const cfg = (EVM_TESTNETS as Record<string, { asset: { symbol: string; decimals: number } }>)[chain];
  if (cfg && cfg.asset.symbol === a) return cfg.asset.decimals;
  return CHAINS[chain as ChainKey]?.nativeDecimals ?? 18;
}

/** Contexto de conferência EVM por rede (só onde a perna existe: Base Sepolia e Kaia Kairos). */
function evmCtx(env: TradeEnv, chain: ChainKey, leg: FeeLeg): EvmFeeContext | null {
  if (chain === "base-sepolia") {
    const tok = BASE_SEPOLIA_TOKENS[leg.asset.toUpperCase()];
    return { rpc: rpcFor(env, chain), router: BASE_SEPOLIA_DEX.swapRouter02, wnative: BASE_SEPOLIA_DEX.weth, feeToken: leg.asset.toUpperCase() === "ETH" ? null : tok?.address ?? "0x" };
  }
  if (chain === "kaia-kairos") {
    const c = EVM_TESTNETS["kaia-kairos"];
    if (!c.dex) return null;
    return { rpc: rpcFor(env, chain), router: c.dex.router, wnative: c.dex.wnative, feeToken: leg.asset.toUpperCase() === c.native ? null : c.asset.address };
  }
  return null;
}

async function checkLeg(env: TradeEnv, f: FetchLike, chain: ChainKey, txHash: string, leg: FeeLeg): Promise<FeeReceiptCheck> {
  if (chain === "stellar-testnet") {
    return verifyStellarFee(f, rpcFor(env, chain), txHash, leg, leg.asset.toUpperCase() === "USDC" ? STELLAR_TESTNET.usdc.issuer : null);
  }
  const ctx = evmCtx(env, chain, leg);
  if (ctx) return verifyEvmFee(f, ctx, txHash, leg);
  return { status: "unverifiable", method: "none", observedBase: null, reason: "chain_has_no_fee_leg" };
}

/** Uma rodada de conciliação (usuário ou admin). Recibo "verified" não é conferido de novo. */
export async function reconcile(c: Phase7Ctx, scope: string | null): Promise<{ checked: number; receipts: ReceiptRow[] } | "missing_table"> {
  const p7 = c.p7!;
  const nowIso = new Date(c.now()).toISOString();
  const [fees, existing, events] = await Promise.all([p7.listCollectedFees(scope, 200), p7.listReceipts(scope, 500), p7.listDevnetSwapFeeEvents(scope, 100)]);
  if (fees === "missing_table" || existing === "missing_table" || events === "missing_table") return "missing_table";
  const done = new Set(existing.filter((r) => r.status === "verified" || r.status === "failed_tx").map((r) => r.proposal_id));
  const todo = fees.filter((fe) => !done.has(fe.proposal_id)).slice(0, RECONCILE_BATCH);
  const props = todo.length ? await p7.getProposals(todo.map((t) => t.proposal_id)) : [];
  if (props === "missing_table") return "missing_table";
  const out: ReceiptRow[] = [];
  for (const fe of todo) {
    const p = props.find((x) => x.id === fe.proposal_id);
    const leg = (p?.costs as { feeLeg?: FeeLeg | null } | undefined)?.feeLeg ?? null;
    if (!p || !p.tx_hash || !leg) continue;
    const chk = await checkLeg(c.env, c.fetch, p.chain, p.tx_hash, leg).catch(() => ({ status: "pending" as const, method: "error", observedBase: null, reason: "check_failed" }));
    const prev = existing.find((r) => r.proposal_id === p.id);
    const row: ReceiptRow = {
      proposal_id: p.id, user_id: p.user_id, chain: p.chain, asset: leg.asset, recipient: leg.recipient, tx_hash: p.tx_hash,
      fee_base: leg.amountBase, decimals: leg.decimals, fee_usd: Number(fe.fee_usd) || 0, status: chk.status, method: chk.method,
      observed_base: chk.observedBase, reason: chk.reason, checked_at: nowIso, created_at: prev?.created_at ?? nowIso,
    };
    const w = await p7.upsertReceipt(row);
    if (w === "missing_table") return "missing_table";
    out.push(row);
  }
  // trocas da devnet (Fase 6): o recibo usa "sol:<assinatura>" como chave (não há proposta nesse fluxo)
  const solLeft = Math.max(0, RECONCILE_BATCH - out.length);
  const solTodo = events.filter((e) => typeof (e.data as Record<string, unknown>)?.signature === "string" && !done.has(`sol:${(e.data as Record<string, string>).signature}`)).slice(0, solLeft);
  for (const e of solTodo) {
    const d = e.data as Record<string, unknown>;
    const sig = String(d.signature), recipient = String(d.feeRecipient ?? "");
    const owner = typeof d.owner === "string" ? d.owner : null;
    if (!recipient) continue;
    const bps = tradeLimits(c.env).feeBps;
    const chk = owner
      ? await verifySolanaSwapFee(c.fetch, rpcFor(c.env, "solana-devnet"), sig, owner, recipient, bps).catch(() => ({ status: "pending" as const, method: "error", observedBase: null, reason: "check_failed", expectedBase: null }))
      : { status: "unverifiable" as const, method: "system_transfer", observedBase: null, reason: "owner_not_recorded", expectedBase: null };
    const key = `sol:${sig}`;
    const prev = existing.find((r) => r.proposal_id === key);
    const row: ReceiptRow = {
      proposal_id: key, user_id: e.user_id, chain: "solana-devnet", asset: "SOL", recipient, tx_hash: sig,
      fee_base: chk.expectedBase ?? "0", decimals: 9, fee_usd: 0, status: chk.status, method: chk.method, observed_base: chk.observedBase,
      reason: chk.reason, checked_at: nowIso, created_at: prev?.created_at ?? nowIso,
    };
    const w = await p7.upsertReceipt(row);
    if (w === "missing_table") return "missing_table";
    out.push(row);
  }
  return { checked: out.length, receipts: out };
}

/** Taxas "virtuais" das trocas da devnet (não estão em trade_fees): entram no painel pelo recibo. */
function devnetFeeRows(receipts: ReceiptRow[]) {
  return receipts.filter((r) => r.proposal_id.startsWith("sol:")).map((r) => ({
    proposal_id: r.proposal_id, user_id: r.user_id, chain: r.chain, asset: r.asset, fee_base: r.fee_base, fee_usd: r.fee_usd, status: "collected", created_at: r.created_at,
  }));
}

export async function handlePhase7(op: string, _body: Record<string, unknown>, c: Phase7Ctx): Promise<R | null> {
  if (!PHASE7_OPS.includes(op)) return null;
  const flags = phase7Flags(c.env);
  if (op === "fee_reconcile" || op === "fee_receipts") {
    if (!flags.feeReconcile) return err(404, "feature_disabled", { feature: "feeReconcile" });
    if (!c.p7) return err(503, "migration_pending");
    if (op === "fee_receipts") {
      const r = await c.p7.listReceipts(c.userId, 100);
      return r === "missing_table" ? err(503, "migration_pending") : ok({ receipts: r });
    }
    const r = await reconcile(c, c.userId);
    return r === "missing_table" ? err(503, "migration_pending") : ok(r);
  }
  // admin
  const isAdminDb = c.isAdmin ? await c.isAdmin().catch(() => false) : false;
  if (!adminFeesAllowed(c.env, c.userId, isAdminDb)) return err(404, "feature_disabled", { feature: "adminFees" });
  if (!c.p7) return err(503, "migration_pending");
  const [fees, receipts] = await Promise.all([c.p7.listCollectedFees(null, 5000), c.p7.listReceipts(null, 5000)]);
  if (fees === "missing_table" || receipts === "missing_table") return err(503, "migration_pending");
  const all = [...fees, ...devnetFeeRows(receipts)];
  if (op === "admin_fees_csv") {
    return ok({ filename: `vertal-trade-fees-${new Date(c.now()).toISOString().slice(0, 10)}.csv`, csv: feesCsv(all, receipts, feeDecimals) });
  }
  return ok({
    byChain: aggregateFees(all, receipts, feeDecimals),
    recent: receipts.slice(0, 50),
    totals: { operations: all.length, verified: receipts.filter((r) => r.status === "verified").length },
    note: "testnet_tokens_have_no_market_value",
  });
}
