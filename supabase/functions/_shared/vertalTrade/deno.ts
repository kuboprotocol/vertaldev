// Vertal Trade AI · peças que só rodam no Deno (edge function): ed25519 (@noble/curves, auditada) e banco.
// Fora dos testes do Vitest (imports por URL). A lógica testável está em handler.ts e nos módulos puros.

import { ed25519 } from "https://esm.sh/@noble/curves@1.6.0/ed25519";
import type { EventRow, FeeRow, ProposalRow, TradeStore } from "./store.ts";
import type { SecurityEvent } from "./security.ts";
import type { Phase3Store, SecurityEventRow, BacktestRunRow } from "./phase3Store.ts";
import type { PaperAccount, PaperFill } from "./paper.ts";
import type { AlertNotification, AlertRow } from "./alerts.ts";
import type { Phase4Store, TrackRow } from "./trackRecord.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

export async function verifyEd25519(message: Uint8Array, signature: Uint8Array, publicKey: Uint8Array): Promise<boolean> {
  try {
    return ed25519.verify(signature, message, publicKey);
  } catch {
    return false;
  }
}

const missing = (e: Loose) => e?.code === "42P01" || e?.code === "PGRST205" || /does not exist|schema cache/i.test(e?.message ?? "");

/** Tabelas trade_* propostas em supabase/manual/20261209_vertal_trade_ai.sql. Sem tabela: "missing_table". */
export function supabaseTradeStore(admin: Loose): TradeStore {
  return {
    async getProposal(u, id) {
      const { data, error } = await admin.from("trade_proposals").select("*").eq("user_id", u).eq("id", id).maybeSingle();
      if (error) return missing(error) ? "missing_table" : null;
      return (data as ProposalRow | null) ?? null;
    },
    async getProposalByKey(u, k) {
      const { data, error } = await admin.from("trade_proposals").select("*").eq("user_id", u).eq("idempotency_key", k).maybeSingle();
      if (error) return missing(error) ? "missing_table" : null;
      return (data as ProposalRow | null) ?? null;
    },
    async insertProposal(row) {
      const { error } = await admin.from("trade_proposals").insert(row);
      if (!error) return true;
      if (missing(error)) return "missing_table";
      return error.code === "23505" ? "duplicate" : "error";
    },
    async transition(u, id, from, patch) {
      const { data, error } = await admin.from("trade_proposals").update({ ...patch, updated_at: new Date().toISOString() })
        .eq("user_id", u).eq("id", id).eq("state", from).select("id");
      if (error) return missing(error) ? "missing_table" : false;
      return Array.isArray(data) && data.length === 1;
    },
    async listProposals(u, limit) {
      const { data, error } = await admin.from("trade_proposals").select("*").eq("user_id", u).order("created_at", { ascending: false }).limit(limit);
      if (error) return missing(error) ? "missing_table" : [];
      return (data ?? []) as ProposalRow[];
    },
    async usageToday(u, day) {
      const { data, error } = await admin.from("trade_proposals").select("trade_value_usd")
        .eq("user_id", u).gte("created_at", `${day}T00:00:00Z`).in("state", ["approved", "submitted", "confirmed"]);
      if (error) return missing(error) ? "missing_table" : { usd: Infinity, count: Infinity }; // falha fechada
      const rows = (data ?? []) as Array<{ trade_value_usd: number }>;
      return { usd: rows.reduce((a, r) => a + Number(r.trade_value_usd || 0), 0), count: rows.length };
    },
    async txHashUsed(h) {
      const { data, error } = await admin.from("trade_transactions").select("tx_hash").eq("tx_hash", h).maybeSingle();
      if (error) return missing(error) ? "missing_table" : true; // falha fechada
      if (data) return true;
      const p = await admin.from("trade_proposals").select("id").eq("tx_hash", h).maybeSingle();
      return !!p.data;
    },
    async addEvent(e: EventRow) {
      await admin.from("trade_events").insert(e);
      if (e.proposal_id && e.step === "approved") {
        await admin.from("trade_approvals").insert({ proposal_id: e.proposal_id, user_id: e.user_id, ack_trade_value_usd: (e.data as Loose).ackTradeValueUsd, ack_total_cost_usd: (e.data as Loose).ackTotalCostUsd });
      }
      if (e.proposal_id && /^(submitted|confirmed|failed)$/.test(e.step) && Array.isArray((e.data as Loose).txHashes)) {
        for (const h of (e.data as Loose).txHashes) await admin.from("trade_transactions").insert({ proposal_id: e.proposal_id, user_id: e.user_id, tx_hash: h, status: e.step });
      }
    },
    async listEvents(u, limit) {
      const { data, error } = await admin.from("trade_events").select("*").eq("user_id", u).order("created_at", { ascending: false }).limit(limit);
      if (error) return missing(error) ? "missing_table" : [];
      return (data ?? []) as EventRow[];
    },
    async addFee(f: FeeRow) {
      await admin.from("trade_fees").insert(f);
    },
    async listFees(u, limit) {
      const { data, error } = await admin.from("trade_fees").select("*").eq("user_id", u).order("created_at", { ascending: false }).limit(limit);
      if (error) return missing(error) ? "missing_table" : [];
      return (data ?? []) as FeeRow[];
    },
    async addSecurityEvent(userId: string, e: SecurityEvent) {
      await admin.from("security_events").insert({ user_id: userId, kind: e.kind, severity: e.severity, detail: e.detail }).then(() => {}, () => {});
    },
    async getSolanaWallet(u) {
      const { data, error } = await admin.from("trade_wallet_links").select("address, wallet, connected_at").eq("user_id", u).eq("family", "solana").maybeSingle();
      if (error) return missing(error) ? "missing_table" : null;
      return data ?? null;
    },
    async upsertSolanaWallet(u, w) {
      const { error } = await admin.from("trade_wallet_links").upsert({ user_id: u, family: "solana", ...w }, { onConflict: "user_id,family" });
      if (error) return missing(error) ? "missing_table" : "error";
      return true;
    },
    async removeSolanaWallet(u) {
      const { error } = await admin.from("trade_wallet_links").delete().eq("user_id", u).eq("family", "solana");
      if (error) return missing(error) ? "missing_table" : "error";
      return true;
    },
    // Fase 2: Stellar na tabela da Fase 1 (cabe: 56 caracteres); CKB na tabela nova trade_wallet_addresses (ckt1... é longo).
    async getWalletLink(u, f) {
      const t = f === "ckb" ? "trade_wallet_addresses" : "trade_wallet_links";
      const { data, error } = await admin.from(t).select("address, wallet, connected_at").eq("user_id", u).eq("family", f).maybeSingle();
      if (error) return missing(error) ? "missing_table" : null;
      return data ?? null;
    },
    async upsertWalletLink(u, f, w) {
      const t = f === "ckb" ? "trade_wallet_addresses" : "trade_wallet_links";
      const { error } = await admin.from(t).upsert({ user_id: u, family: f, ...w }, { onConflict: "user_id,family" });
      if (error) return missing(error) ? "missing_table" : "error";
      return true;
    },
    async removeWalletLink(u, f) {
      const t = f === "ckb" ? "trade_wallet_addresses" : "trade_wallet_links";
      const { error } = await admin.from(t).delete().eq("user_id", u).eq("family", f);
      if (error) return missing(error) ? "missing_table" : "error";
      return true;
    },
  };
}

// ───────────── Fase 3 (supabase/manual/20261211_vertal_trade_ai_phase3.sql — NÃO aplicado) ─────────────

export function supabasePhase3Store(admin: Loose): Phase3Store {
  const res = (error: Loose): true | "missing_table" | "error" => (!error ? true : missing(error) ? "missing_table" : "error");
  return {
    async getPaperAccount(u) {
      const { data, error } = await admin.from("trade_paper_accounts").select("*").eq("user_id", u).maybeSingle();
      if (error) return missing(error) ? "missing_table" : null;
      return (data as PaperAccount | null) ?? null;
    },
    async savePaperAccount(a) {
      const { error } = await admin.from("trade_paper_accounts").upsert({ ...a, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      return res(error);
    },
    async addPaperFill(f) {
      const { error } = await admin.from("trade_paper_fills").insert(f);
      return res(error);
    },
    async listPaperFills(u, epoch, limit) {
      let q = admin.from("trade_paper_fills").select("*").eq("user_id", u);
      if (epoch !== null) q = q.eq("epoch", epoch);
      const { data, error } = await q.order("created_at", { ascending: false }).limit(limit);
      if (error) return missing(error) ? "missing_table" : [];
      return (data ?? []) as PaperFill[];
    },
    async listAlerts(u) {
      const { data, error } = await admin.from("trade_alerts").select("*").eq("user_id", u).order("created_at", { ascending: true });
      if (error) return missing(error) ? "missing_table" : [];
      return (data ?? []) as AlertRow[];
    },
    async saveAlert(a) {
      const { error } = await admin.from("trade_alerts").upsert(a, { onConflict: "id" });
      return res(error);
    },
    async deleteAlert(u, id) {
      const { error } = await admin.from("trade_alerts").delete().eq("user_id", u).eq("id", id);
      return res(error);
    },
    async patchAlert(u, id, patch) {
      const { error } = await admin.from("trade_alerts").update(patch).eq("user_id", u).eq("id", id);
      return res(error);
    },
    async addNotifications(rows: AlertNotification[]) {
      const { error } = await admin.from("trade_alert_notifications").insert(rows);
      return res(error);
    },
    async listNotifications(u, limit) {
      const { data, error } = await admin.from("trade_alert_notifications").select("*").eq("user_id", u).order("created_at", { ascending: false }).limit(limit);
      if (error) return missing(error) ? "missing_table" : [];
      return (data ?? []) as AlertNotification[];
    },
    async listSecurityEvents(u, limit) {
      // security_events é da Fase 1 (já aplicada).
      const { data, error } = await admin.from("security_events").select("kind, severity, detail, created_at").eq("user_id", u).order("created_at", { ascending: false }).limit(limit);
      if (error) return missing(error) ? "missing_table" : [];
      return (data ?? []) as SecurityEventRow[];
    },
    async saveBacktestRun(r: BacktestRunRow) {
      const { error } = await admin.from("trade_backtest_runs").insert(r);
      return res(error);
    },
    async listBacktestRuns(u, limit) {
      const { data, error } = await admin.from("trade_backtest_runs").select("*").eq("user_id", u).order("created_at", { ascending: false }).limit(limit);
      if (error) return missing(error) ? "missing_table" : [];
      return (data ?? []) as BacktestRunRow[];
    },
  };
}

/** Fase 4: tabela trade_track_record proposta em supabase/manual/20261212_vertal_trade_ai_phase4.sql. Sem tabela: "missing_table". */
export function supabasePhase4Store(admin: Loose): Phase4Store {
  return {
    async listTrack(u, limit) {
      const { data, error } = await admin.from("trade_track_record").select("user_id, seq, kind, ref_id, at, payload, prev_hash, hash, recorded_at").eq("user_id", u).order("seq", { ascending: true }).limit(limit);
      if (error) return missing(error) ? "missing_table" : [];
      return (data ?? []) as TrackRow[];
    },
    async appendTrack(rows) {
      const { error } = await admin.from("trade_track_record").insert(rows);
      if (!error) return true;
      if (missing(error)) return "missing_table";
      return error.code === "23505" ? "conflict" : "error";
    },
  };
}
