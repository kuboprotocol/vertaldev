// Vertal Trade AI · Fase 7 · acesso ao banco (interface + memória para testes). Tabela trade_fee_receipts proposta em
// supabase/manual/20261214_vertal_trade_ai_phase7.sql (NÃO aplicada). Sem tabela = "missing_table".
// userId null = todas as contas (só o painel admin chama assim, e só depois do portão adminFeesAllowed).

import type { ReceiptRow } from "./feeReconcile.ts";
import type { EventRow, FeeRow, ProposalRow } from "./store.ts";

export type Missing = "missing_table";
export type FeeRowWithDate = FeeRow & { created_at?: string };

export interface Phase7Store {
  listCollectedFees(userId: string | null, limit: number): Promise<FeeRowWithDate[] | Missing>;
  getProposals(ids: string[]): Promise<Array<Pick<ProposalRow, "id" | "user_id" | "chain" | "tx_hash" | "costs" | "owner" | "side" | "asset">> | Missing>;
  /** Trocas da devnet (Fase 6) com a perna da taxa: eventos "devnet_swap_report" com feeCollected=true. */
  listDevnetSwapFeeEvents(userId: string | null, limit: number): Promise<EventRow[] | Missing>;
  listReceipts(userId: string | null, limit: number): Promise<ReceiptRow[] | Missing>;
  upsertReceipt(r: ReceiptRow): Promise<true | Missing | "error">;
}

export function memoryPhase7Store(seed: { fees?: FeeRowWithDate[]; proposals?: ProposalRow[]; events?: EventRow[] } = {}): Phase7Store & { receipts: ReceiptRow[] } {
  const receipts: ReceiptRow[] = [];
  const fees = seed.fees ?? [], proposals = seed.proposals ?? [], events = seed.events ?? [];
  return {
    receipts,
    async listCollectedFees(u, limit) {
      return fees.filter((f) => f.status === "collected" && (u === null || f.user_id === u)).slice(-limit).reverse();
    },
    async getProposals(ids) {
      return proposals.filter((p) => ids.includes(p.id));
    },
    async listDevnetSwapFeeEvents(u, limit) {
      return events.filter((e) => e.step === "devnet_swap_report" && (e.data as Record<string, unknown>)?.feeCollected === true && (u === null || e.user_id === u)).slice(-limit).reverse();
    },
    async listReceipts(u, limit) {
      return receipts.filter((r) => u === null || r.user_id === u).slice(-limit).reverse();
    },
    async upsertReceipt(r) {
      const i = receipts.findIndex((x) => x.proposal_id === r.proposal_id);
      if (i >= 0) receipts[i] = { ...r, created_at: receipts[i].created_at };
      else receipts.push(r);
      return true;
    },
  };
}
