// Vertal Trade AI · acesso ao banco reduzido a uma interface (fácil de simular nos testes).
// Tabelas propostas em supabase/manual/20261209_vertal_trade_ai.sql (NÃO aplicadas). Sem tabela = "missing_table".

import type { ChainKey } from "./chains.ts";
import type { CostBreakdown } from "./fee.ts";
import type { SecurityEvent } from "./security.ts";

export type ProposalState =
  | "awaiting_approval" | "approved" | "submitted" | "confirmed" | "failed" | "cancelled" | "rejected" | "expired";

export interface ProposalRow {
  id: string;
  user_id: string;
  idempotency_key: string;
  chain: ChainKey;
  venue: string;
  side: "buy" | "sell";
  asset: string;
  amount_in: string; // texto decimal
  amount_in_base: string; // unidades-base (inteiro em texto)
  expected_out_base: string;
  min_out_base: string;
  slippage_bps: number;
  trade_value_usd: number;
  costs: CostBreakdown;
  risk: Record<string, unknown>;
  simulation: Record<string, unknown>;
  unsigned_txs: Array<Record<string, unknown>>;
  fingerprint: string;
  source: "manual" | "agent";
  signal_id: string | null;
  state: ProposalState;
  approval_nonce: string | null;
  tx_hash: string | null;
  owner: string;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

export interface EventRow { proposal_id: string | null; user_id: string; step: string; data: Record<string, unknown>; created_at: string }
export interface FeeRow { proposal_id: string; user_id: string; chain: ChainKey; asset: string; traded_base: string; fee_base: string; fee_bps: number; fee_usd: number; status: "recorded_not_collected" | "waived_failed" | "collected" }

export type Missing = "missing_table";

export interface TradeStore {
  getProposal(userId: string, id: string): Promise<ProposalRow | null | Missing>;
  getProposalByKey(userId: string, key: string): Promise<ProposalRow | null | Missing>;
  insertProposal(row: ProposalRow): Promise<true | "duplicate" | Missing | "error">;
  /** Compare-and-set: só muda se o estado atual for `from` (anti-corrida e anti-replay). */
  transition(userId: string, id: string, from: ProposalState, patch: Partial<ProposalRow>): Promise<boolean | Missing>;
  listProposals(userId: string, limit: number): Promise<ProposalRow[] | Missing>;
  /** Soma USD e contagem de propostas aprovadas/enviadas/confirmadas no dia (UTC). */
  usageToday(userId: string, dayIso: string): Promise<{ usd: number; count: number } | Missing>;
  txHashUsed(txHash: string): Promise<boolean | Missing>;
  addEvent(e: EventRow): Promise<void>;
  listEvents(userId: string, limit: number): Promise<EventRow[] | Missing>;
  addFee(f: FeeRow): Promise<void>;
  listFees(userId: string, limit: number): Promise<FeeRow[] | Missing>;
  addSecurityEvent(userId: string, e: SecurityEvent): Promise<void>;
  getSolanaWallet(userId: string): Promise<{ address: string; wallet: string; connected_at: string } | null | Missing>;
  upsertSolanaWallet(userId: string, w: { address: string; wallet: string; connected_at: string }): Promise<true | Missing | "error">;
  removeSolanaWallet(userId: string): Promise<true | Missing | "error">;
  /** Fase 2: Stellar (trade_wallet_links, endereço G... de 56 caracteres) e CKB (trade_wallet_addresses: o endereço
   *  ckt1... passa de 64 caracteres, limite da tabela da Fase 1 — ver supabase/manual/20261210_vertal_trade_ai_phase2.sql). */
  getWalletLink(userId: string, family: WalletFamily2): Promise<{ address: string; wallet: string; connected_at: string } | null | Missing>;
  upsertWalletLink(userId: string, family: WalletFamily2, w: { address: string; wallet: string; connected_at: string }): Promise<true | Missing | "error">;
  removeWalletLink(userId: string, family: WalletFamily2): Promise<true | Missing | "error">;
}

export type WalletFamily2 = "stellar" | "ckb";

/** Implementação em memória (testes e desenvolvimento). */
export function memoryTradeStore(): TradeStore & { _: Record<string, unknown[]> } {
  const proposals: ProposalRow[] = [];
  const events: EventRow[] = [];
  const fees: FeeRow[] = [];
  const sec: Array<{ userId: string; e: SecurityEvent }> = [];
  const sol = new Map<string, { address: string; wallet: string; connected_at: string }>();
  const links = new Map<string, { address: string; wallet: string; connected_at: string }>();
  return {
    _: { proposals, events, fees, sec },
    async getProposal(u, id) {
      return proposals.find((p) => p.user_id === u && p.id === id) ?? null;
    },
    async getProposalByKey(u, k) {
      return proposals.find((p) => p.user_id === u && p.idempotency_key === k) ?? null;
    },
    async insertProposal(row) {
      if (proposals.some((p) => p.user_id === row.user_id && p.idempotency_key === row.idempotency_key)) return "duplicate";
      proposals.push({ ...row });
      return true;
    },
    async transition(u, id, from, patch) {
      const p = proposals.find((x) => x.user_id === u && x.id === id);
      if (!p || p.state !== from) return false;
      Object.assign(p, patch, { updated_at: new Date().toISOString() });
      return true;
    },
    async listProposals(u, limit) {
      return proposals.filter((p) => p.user_id === u).slice(-limit).reverse();
    },
    async usageToday(u, day) {
      const rows = proposals.filter((p) => p.user_id === u && p.created_at.slice(0, 10) === day && ["approved", "submitted", "confirmed"].includes(p.state));
      return { usd: rows.reduce((a, p) => a + p.trade_value_usd, 0), count: rows.length };
    },
    async txHashUsed(h) {
      return proposals.some((p) => p.tx_hash === h);
    },
    async addEvent(e) {
      events.push(e);
    },
    async listEvents(u, limit) {
      return events.filter((e) => e.user_id === u).slice(-limit).reverse();
    },
    async addFee(f) {
      fees.push(f);
    },
    async listFees(u, limit) {
      return fees.filter((f) => f.user_id === u).slice(-limit).reverse();
    },
    async addSecurityEvent(userId, e) {
      sec.push({ userId, e });
    },
    async getSolanaWallet(u) {
      return sol.get(u) ?? null;
    },
    async upsertSolanaWallet(u, w) {
      sol.set(u, w);
      return true;
    },
    async removeSolanaWallet(u) {
      sol.delete(u);
      return true;
    },
    async getWalletLink(u, f) {
      return links.get(`${u}|${f}`) ?? null;
    },
    async upsertWalletLink(u, f, w) {
      links.set(`${u}|${f}`, w);
      return true;
    },
    async removeWalletLink(u, f) {
      links.delete(`${u}|${f}`);
      return true;
    },
  };
}
