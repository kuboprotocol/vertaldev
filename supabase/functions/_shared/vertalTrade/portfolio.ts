// Vertal Trade AI · Fase 3 · PORTFÓLIO + PnL e HISTÓRICO UNIFICADO (puro).
// Duas contas que NUNCA se misturam no total:
//   • testnets (6 redes): saldos reais de redes de TESTE — moedas sem valor; mostramos o valor de referência da
//     mainnet só como informação, rotulado "testnet — sem valor real";
//   • paper (simulada): carteira virtual, marcada a mercado com preços reais, rotulada "simulado".

import { CHAINS, type ChainKey } from "./chains.ts";
import type { FeeRow, ProposalRow } from "./store.ts";
import type { PaperFill } from "./paper.ts";

export interface TestnetBalance { chain: ChainKey; symbol: string; baseUnits: string; decimals: number }

export function testnetHoldings(bal: TestnetBalance[], prices: Record<string, number | null | undefined>) {
  return bal.map((b) => {
    const qty = Number(b.baseUnits) / 10 ** b.decimals;
    const ref = prices[b.symbol === "WETH" ? "ETH" : b.symbol] ?? null;
    return {
      chain: b.chain, chainName: CHAINS[b.chain]?.name ?? b.chain, symbol: b.symbol, qty,
      referenceUsd: ref === null ? null : qty * ref,
      label: "testnet_no_real_value" as const,
    };
  });
}

/** PnL da testnet por operação confirmada: o que saiu × o que entrou, a preço de referência (só informativo). */
export function testnetTradeStats(proposals: ProposalRow[], fees: FeeRow[]) {
  const by = (s: string) => proposals.filter((p) => p.state === s).length;
  return {
    confirmed: by("confirmed"), failed: by("failed"), cancelled: by("cancelled"), rejected: by("rejected"), pending: by("awaiting_approval") + by("approved") + by("submitted"),
    tradedUsd: round(proposals.filter((p) => p.state === "confirmed").reduce((a, p) => a + (p.trade_value_usd || 0), 0), 2),
    feesRecordedUsd: round(fees.filter((f) => f.status === "recorded_not_collected").reduce((a, f) => a + (f.fee_usd || 0), 0), 6),
    feesCollectedUsd: 0, // testnet: nada é cobrado
  };
}

export interface HistoryRow {
  id: string;
  at: string;
  account: "testnet" | "paper";
  chain: string;
  side: "buy" | "sell";
  asset: string;
  amount: string;
  valueUsd: number | null;
  feeUsd: number;
  gasUsd: number | null;
  state: string;
  tx: string | null;
  source: string;
  label: "testnet" | "simulado";
}

/** Uma linha por operação, das duas contas, em ordem do mais recente; ids únicos (testnet tp_…, paper pf_…). */
export function unifiedHistory(proposals: ProposalRow[], fills: PaperFill[], fees: FeeRow[] = []): HistoryRow[] {
  const feeBy = new Map(fees.map((f) => [f.proposal_id, f]));
  const rows: HistoryRow[] = [
    ...proposals.map((p): HistoryRow => ({
      id: p.id, at: p.created_at, account: "testnet", chain: p.chain, side: p.side, asset: p.asset, amount: p.amount_in,
      valueUsd: p.trade_value_usd ?? null, feeUsd: feeBy.get(p.id)?.fee_usd ?? 0, gasUsd: p.costs?.gasUsd ?? null,
      state: p.state, tx: p.tx_hash, source: p.source, label: "testnet",
    })),
    ...fills.map((f): HistoryRow => ({
      id: f.id, at: f.created_at, account: "paper", chain: "paper", side: f.side, asset: f.asset, amount: String(f.qty),
      valueUsd: f.notional_usd, feeUsd: f.fee_usd, gasUsd: f.gas_usd, state: "filled_simulated", tx: null,
      source: f.source === "agent" ? `agent:${f.strategy ?? "?"}` : "manual", label: "simulado",
    })),
  ];
  const seen = new Set<string>();
  return rows
    .filter((r) => (seen.has(r.id) ? false : (seen.add(r.id), true)))
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? 1 : -1));
}

function round(n: number, d: number) {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}
