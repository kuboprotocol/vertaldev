// Vertal Trade AI · Fase 4 · HISTÓRICO VERIFICÁVEL (flag VERTAL_TRADE_TRACK_RECORD, desligado por padrão).
//
// Cada resultado do paper trading (execução simulada) e de testnet (operação confirmada ou falha) vira UMA linha
// numa cadeia de hashes por usuário: hash = SHA-256(prev_hash | seq | kind | ref_id | at | JSON canônico do resultado).
// Alterar, apagar ou reordenar qualquer linha quebra todas as seguintes — qualquer pessoa pode conferir com o arquivo
// exportado (o algoritmo está aqui e no docs/VERTAL-TRADE-AI.md). Cada anexo também grava o hash da ponta no log de
// auditoria (trade_events, passo "track_record_append").
// Isto é um REGISTRO do que aconteceu, com rótulo "simulado"/"testnet" — nunca uma promessa de retorno.

import type { PaperFill } from "./paper.ts";
import type { ProposalRow } from "./store.ts";
import type { Missing } from "./store.ts";

export const GENESIS = "0".repeat(64);
export type TrackKind = "paper_fill" | "testnet_trade";

export interface TrackRow {
  user_id: string;
  seq: number;
  kind: TrackKind;
  ref_id: string;
  at: string;
  payload: Record<string, unknown>;
  prev_hash: string;
  hash: string;
  recorded_at: string;
}

export interface Phase4Store {
  listTrack(userId: string, limit: number): Promise<TrackRow[] | Missing>;
  appendTrack(rows: TrackRow[]): Promise<true | Missing | "conflict" | "error">;
}

export function memoryPhase4Store(): Phase4Store & { _: { rows: TrackRow[] } } {
  const rows: TrackRow[] = [];
  return {
    _: { rows },
    async listTrack(u, limit) { return rows.filter((r) => r.user_id === u).sort((a, b) => a.seq - b.seq).slice(0, limit).map((r) => structuredClone(r)) },
    async appendTrack(add) {
      for (const r of add) if (rows.some((x) => x.user_id === r.user_id && (x.seq === r.seq || (x.kind === r.kind && x.ref_id === r.ref_id)))) return "conflict";
      rows.push(...add.map((r) => structuredClone(r)));
      return true;
    },
  };
}

/** JSON canônico: chaves em ordem, sem espaços; números finitos; undefined some. */
export function canonical(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v === "number") return Number.isFinite(v) ? JSON.stringify(v) : "null";
  if (typeof v === "string" || typeof v === "boolean") return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`).join(",")}}`;
  }
  return "null";
}

export async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const hashInput = (r: Pick<TrackRow, "prev_hash" | "seq" | "kind" | "ref_id" | "at" | "payload">) => `${r.prev_hash}|${r.seq}|${r.kind}|${r.ref_id}|${r.at}|${canonical(r.payload)}`;

export async function verifyChain(rows: TrackRow[]): Promise<{ ok: boolean; checked: number; brokenAt: number | null; head: string }> {
  let prev = GENESIS;
  const sorted = [...rows].sort((a, b) => a.seq - b.seq);
  for (let i = 0; i < sorted.length; i++) {
    const r = sorted[i];
    if (r.seq !== i + 1 || r.prev_hash !== prev || (await sha256Hex(hashInput(r))) !== r.hash) return { ok: false, checked: i, brokenAt: r.seq, head: prev };
    prev = r.hash;
  }
  return { ok: true, checked: sorted.length, brokenAt: null, head: prev };
}

/** O que vai para a cadeia de uma execução simulada. */
export function paperPayload(f: PaperFill): Record<string, unknown> {
  return {
    label: "simulado", asset: f.asset, side: f.side, qty: f.qty, fillPriceUsd: f.fill_price_usd, midPriceUsd: f.mid_price_usd, notionalUsd: f.notional_usd,
    feeUsd: f.fee_usd, gasUsd: f.gas_usd, slippageBps: f.slippage_bps, slippageModel: f.slippage_model, realizedPnlUsd: f.realized_pnl_usd ?? null,
    source: f.source, strategy: f.strategy ?? null, priceSources: f.price_sources ?? [], epoch: f.epoch,
  };
}

/** O que vai para a cadeia de uma operação de testnet que terminou (confirmada ou falha). */
export function testnetPayload(p: ProposalRow): Record<string, unknown> {
  return {
    label: "testnet", chain: p.chain, side: p.side, asset: p.asset, amountIn: p.amount_in, state: p.state, tradeValueUsd: p.trade_value_usd ?? null,
    vertalFeeRecordedUsd: (p.costs as unknown as Record<string, unknown> | undefined)?.vertalFeeUsd ?? null, feeCollected: false, txHash: p.tx_hash ?? null, venue: p.venue ?? null, source: p.source,
  };
}

export const TRACKED_TESTNET_STATES = new Set(["confirmed", "failed"]);

/** Monta as linhas novas (em ordem de tempo) a partir das fontes; não grava. */
export async function buildAppend(userId: string, existing: TrackRow[], fills: PaperFill[], proposals: ProposalRow[], nowIso: string): Promise<TrackRow[]> {
  const seen = new Set(existing.map((r) => `${r.kind}:${r.ref_id}`));
  type Src = { kind: TrackKind; ref: string; at: string; payload: Record<string, unknown> };
  const src: Src[] = [
    ...fills.map((f) => ({ kind: "paper_fill" as const, ref: f.id, at: f.created_at, payload: paperPayload(f) })),
    ...proposals.filter((p) => TRACKED_TESTNET_STATES.has(p.state))
      .map((p) => ({ kind: "testnet_trade" as const, ref: p.id, at: p.updated_at ?? p.created_at, payload: testnetPayload(p) })),
  ].filter((s) => s.ref && !seen.has(`${s.kind}:${s.ref}`)).sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.ref.localeCompare(b.ref));
  const sorted = [...existing].sort((a, b) => a.seq - b.seq);
  let prev = sorted.length ? sorted[sorted.length - 1].hash : GENESIS;
  let seq = sorted.length ? sorted[sorted.length - 1].seq : 0;
  const out: TrackRow[] = [];
  for (const s of src) {
    seq++;
    const base = { user_id: userId, seq, kind: s.kind, ref_id: s.ref, at: s.at, payload: s.payload, prev_hash: prev, recorded_at: nowIso };
    const hash = await sha256Hex(hashInput(base));
    out.push({ ...base, hash });
    prev = hash;
  }
  return out;
}

/** Números do registro — descrição do passado, nunca promessa. */
export function trackStats(rows: TrackRow[]): Record<string, unknown> {
  const paper = rows.filter((r) => r.kind === "paper_fill").map((r) => r.payload);
  const tn = rows.filter((r) => r.kind === "testnet_trade").map((r) => r.payload);
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const closed = paper.filter((p) => typeof p.realizedPnlUsd === "number");
  return {
    paper: {
      fills: paper.length, closedTrades: closed.length, realizedPnlUsd: closed.reduce((a, p) => a + n(p.realizedPnlUsd), 0),
      wins: closed.filter((p) => n(p.realizedPnlUsd) > 0).length, feesUsd: paper.reduce((a, p) => a + n(p.feeUsd), 0), gasUsd: paper.reduce((a, p) => a + n(p.gasUsd), 0),
      byAgent: paper.filter((p) => p.source === "agent").length,
    },
    testnet: { trades: tn.length, confirmed: tn.filter((p) => p.state === "confirmed").length, failed: tn.filter((p) => p.state === "failed").length },
    disclaimer: "past_records_not_a_promise",
  };
}
