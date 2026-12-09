// Vertal Trade AI · Fase 3 · acesso ao banco (interface + memória para testes).
// Tabelas propostas em supabase/manual/20261211_vertal_trade_ai_phase3.sql (NÃO aplicadas). Sem tabela = "missing_table".

import type { AlertNotification, AlertRow } from "./alerts.ts";
import type { PaperAccount, PaperFill } from "./paper.ts";
import type { Missing } from "./store.ts";

export interface SecurityEventRow { kind: string; severity: "info" | "warn" | "critical"; detail: Record<string, unknown>; created_at: string }
export interface BacktestRunRow { id: string; user_id: string; asset: string; interval_min: number; source: string; settings: Record<string, unknown>; summary: Record<string, unknown>; created_at: string }

export interface Phase3Store {
  getPaperAccount(userId: string): Promise<PaperAccount | null | Missing>;
  savePaperAccount(acc: PaperAccount): Promise<true | Missing | "error">;
  addPaperFill(f: PaperFill): Promise<true | Missing | "error">;
  listPaperFills(userId: string, epoch: number | null, limit: number): Promise<PaperFill[] | Missing>;
  listAlerts(userId: string): Promise<AlertRow[] | Missing>;
  saveAlert(a: AlertRow): Promise<true | Missing | "error">;
  deleteAlert(userId: string, id: string): Promise<true | Missing | "error">;
  patchAlert(userId: string, id: string, patch: Partial<Pick<AlertRow, "last_triggered_at" | "last_value" | "active">>): Promise<true | Missing | "error">;
  addNotifications(rows: AlertNotification[]): Promise<true | Missing | "error">;
  listNotifications(userId: string, limit: number): Promise<AlertNotification[] | Missing>;
  listSecurityEvents(userId: string, limit: number): Promise<SecurityEventRow[] | Missing>;
  saveBacktestRun(r: BacktestRunRow): Promise<true | Missing | "error">;
  listBacktestRuns(userId: string, limit: number): Promise<BacktestRunRow[] | Missing>;
}

export function memoryPhase3Store(seed: { securityEvents?: Array<SecurityEventRow & { user_id: string }> } = {}): Phase3Store & { _: Record<string, unknown> } {
  const accounts = new Map<string, PaperAccount>();
  const fills: PaperFill[] = [];
  const alerts: AlertRow[] = [];
  const notes: AlertNotification[] = [];
  const runs: BacktestRunRow[] = [];
  const sec = seed.securityEvents ?? [];
  return {
    _: { accounts, fills, alerts, notes, runs, sec },
    async getPaperAccount(u) { const a = accounts.get(u); return a ? structuredClone(a) : null },
    async savePaperAccount(a) { accounts.set(a.user_id, structuredClone(a)); return true },
    async addPaperFill(f) { fills.push({ ...f }); return true },
    async listPaperFills(u, epoch, limit) { return fills.filter((f) => f.user_id === u && (epoch === null || f.epoch === epoch)).slice(-limit).reverse() },
    async listAlerts(u) { return alerts.filter((a) => a.user_id === u).map((a) => ({ ...a })) },
    async saveAlert(a) { const i = alerts.findIndex((x) => x.id === a.id && x.user_id === a.user_id); if (i >= 0) alerts[i] = { ...a }; else alerts.push({ ...a }); return true },
    async deleteAlert(u, id) { const i = alerts.findIndex((x) => x.id === id && x.user_id === u); if (i >= 0) alerts.splice(i, 1); return true },
    async patchAlert(u, id, patch) { const a = alerts.find((x) => x.id === id && x.user_id === u); if (a) Object.assign(a, patch); return true },
    async addNotifications(rows) { notes.push(...rows); return true },
    async listNotifications(u, limit) { return notes.filter((n) => n.user_id === u).slice(-limit).reverse() },
    async listSecurityEvents(u, limit) { return sec.filter((e) => e.user_id === u).slice(-limit).reverse().map(({ user_id: _u, ...e }) => e) },
    async saveBacktestRun(r) { runs.push(r); return true },
    async listBacktestRuns(u, limit) { return runs.filter((r) => r.user_id === u).slice(-limit).reverse() },
  };
}
