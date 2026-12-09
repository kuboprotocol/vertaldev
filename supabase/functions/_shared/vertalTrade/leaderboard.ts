// Vertal Trade AI · Fase 6 · RANKING DOS AGENTES NO PAPER (flag VERTAL_TRADE_LEADERBOARD, desligado por padrão).
//
// Fonte única: o histórico verificável da Fase 4 (cadeia de hashes SHA-256). O ranking só é mostrado se a cadeia confere;
// cada agente traz a ponta da cadeia e os seq das próprias linhas, para qualquer pessoa refazer a conta. Manuais ficam
// numa linha separada ("você") e nunca entram no ranking dos agentes. Amostra pequena é rotulada. Passado, não promessa.

import { type TrackRow, verifyChain } from "./trackRecord.ts";

export const MIN_CLOSED_FOR_RANK = 10;

export interface AgentRow {
  agent: string; kind: "agent" | "manual"; fills: number; closedTrades: number; wins: number; winRate: number | null;
  realizedPnlUsd: number; feesUsd: number; gasUsd: number; netPnlUsd: number; firstAt: string | null; lastAt: string | null;
  seqs: number[]; smallSample: boolean; rank: number | null;
}
export interface Leaderboard {
  verified: boolean; checked: number; head: string; brokenAt: number | null;
  agents: AgentRow[]; manual: AgentRow | null; disclaimer: "past_records_not_a_promise"; minClosedForRank: number;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);

export async function buildLeaderboard(rows: TrackRow[]): Promise<Leaderboard> {
  const v = await verifyChain(rows);
  const groups = new Map<string, AgentRow>();
  for (const r of [...rows].sort((a, b) => a.seq - b.seq)) {
    if (r.kind !== "paper_fill") continue;
    const p = r.payload;
    const isAgent = p.source === "agent";
    const key = isAgent ? String(p.strategy ?? "unknown") : "__manual__";
    const g = groups.get(key) ?? { agent: isAgent ? key : "manual", kind: isAgent ? "agent" : "manual", fills: 0, closedTrades: 0, wins: 0, winRate: null, realizedPnlUsd: 0, feesUsd: 0, gasUsd: 0, netPnlUsd: 0, firstAt: null, lastAt: null, seqs: [], smallSample: true, rank: null } as AgentRow;
    g.fills++;
    if (typeof p.realizedPnlUsd === "number") { g.closedTrades++; g.realizedPnlUsd += num(p.realizedPnlUsd); if (num(p.realizedPnlUsd) > 0) g.wins++; }
    g.feesUsd += num(p.feeUsd); g.gasUsd += num(p.gasUsd);
    g.firstAt = g.firstAt ?? r.at; g.lastAt = r.at; g.seqs.push(r.seq);
    groups.set(key, g);
  }
  const all = [...groups.values()].map((g) => ({
    ...g,
    winRate: g.closedTrades ? round(g.wins / g.closedTrades) : null,
    realizedPnlUsd: round(g.realizedPnlUsd), feesUsd: round(g.feesUsd), gasUsd: round(g.gasUsd),
    // líquido = resultado realizado menos o gás simulado (conservador)
    netPnlUsd: round(g.realizedPnlUsd - g.gasUsd),
    smallSample: g.closedTrades < MIN_CLOSED_FOR_RANK,
  }));
  const agents = all.filter((g) => g.kind === "agent");
  // sem cadeia válida não há ranking (só os números, marcados como não verificados)
  const rankable = v.ok ? agents.filter((a) => !a.smallSample).sort((a, b) => b.netPnlUsd - a.netPnlUsd) : [];
  rankable.forEach((a, i) => { a.rank = i + 1; });
  agents.sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || b.closedTrades - a.closedTrades);
  return { verified: v.ok, checked: v.checked, head: v.head, brokenAt: v.brokenAt, agents, manual: all.find((g) => g.kind === "manual") ?? null, disclaimer: "past_records_not_a_promise", minClosedForRank: MIN_CLOSED_FOR_RANK };
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;
