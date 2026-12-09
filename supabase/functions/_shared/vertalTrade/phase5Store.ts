// Vertal Trade AI · Fase 5 · acesso ao banco reduzido a uma interface (fácil de simular nos testes).
// Tabelas propostas em supabase/manual/20261213_vertal_trade_ai_phase5.sql (NÃO aplicadas). Sem tabela = "missing_table".

import type { Missing } from "./store.ts";

/** Limites por usuário que o admin pode definir. Só APERTAM os globais (ver effectiveLimitsEnv em phase5.ts). */
export interface UserLimitOverrides { maxTradeUsd?: number; dailyUsd?: number; dailyCount?: number; maxSlippageBps?: number }

export interface BetaAccessRow {
  user_id: string;
  status: "allowed" | "revoked";
  limits: UserLimitOverrides;
  note: string | null;
  updated_by: string;
  created_at: string;
  updated_at: string;
}

export interface AdminAuditRow {
  id: string;
  admin_id: string;
  action: "beta_allow" | "beta_revoke" | "beta_limits" | "beta_note";
  target_user_id: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  created_at: string;
}

export interface MetricRow {
  user_id: string;
  op: string;
  status: number;
  ms: number;
  error: string | null;
  /** Hosts das fontes externas que falharam nesta chamada (ex.: "www.reddit.com:403"). */
  sources_failed: string[];
  scheduled: boolean;
  created_at: string;
}

export interface NotifyPrefs {
  user_id: string;
  in_app: boolean;
  browser: boolean;
  email: boolean;
  email_daily_max: number;
  updated_at: string;
}

export interface NotifyLogRow {
  id: string;
  user_id: string;
  channel: "email";
  alert_id: string;
  status: "sent" | "skipped" | "failed";
  reason: string | null;
  created_at: string;
}

export interface OnboardingRow { user_id: string; version: number; completed_at: string }

export interface PaperSchedule {
  user_id: string;
  enabled: boolean;
  interval_min: number;
  assets: string[];
  next_run_at: string;
  last_run_at: string | null;
  last_status: string | null;
  updated_at: string;
}

export interface Phase5Store {
  /** Conta +1 na janela (user, op, início da janela) e devolve o total. Atômico no banco (função trade_rate_hit). */
  rateHit(userId: string, op: string, windowStartIso: string): Promise<number | Missing>;
  addMetric(m: MetricRow): Promise<void>;
  listMetrics(sinceIso: string, limit: number, userId: string | null): Promise<MetricRow[] | Missing>;
  getBeta(userId: string): Promise<BetaAccessRow | null | Missing>;
  listBeta(limit: number): Promise<BetaAccessRow[] | Missing>;
  upsertBeta(row: BetaAccessRow): Promise<true | Missing | "error">;
  addAdminAudit(row: AdminAuditRow): Promise<true | Missing | "error">;
  listAdminAudit(limit: number): Promise<AdminAuditRow[] | Missing>;
  getNotifyPrefs(userId: string): Promise<NotifyPrefs | null | Missing>;
  saveNotifyPrefs(p: NotifyPrefs): Promise<true | Missing | "error">;
  listEmailOptIns(limit: number): Promise<string[] | Missing>;
  listNotifyLog(userId: string, sinceIso: string): Promise<NotifyLogRow[] | Missing>;
  addNotifyLog(row: NotifyLogRow): Promise<true | Missing | "error">;
  getOnboarding(userId: string): Promise<OnboardingRow | null | Missing>;
  saveOnboarding(row: OnboardingRow): Promise<true | Missing | "error">;
  getSchedule(userId: string): Promise<PaperSchedule | null | Missing>;
  saveSchedule(s: PaperSchedule): Promise<true | Missing | "error">;
  listDueSchedules(nowIso: string, limit: number): Promise<PaperSchedule[] | Missing>;
  /** Compare-and-set em next_run_at: só uma execução por horário, mesmo com dois disparos ao mesmo tempo. */
  claimSchedule(userId: string, expectedNextRunAt: string, newNextRunAt: string): Promise<boolean | Missing>;
  finishSchedule(userId: string, patch: Pick<PaperSchedule, "last_run_at" | "last_status">): Promise<void>;
}

/** Implementação em memória (testes e desenvolvimento). */
export function memoryPhase5Store(): Phase5Store & { _: Record<string, unknown> } {
  const hits = new Map<string, number>();
  const metrics: MetricRow[] = [];
  const beta = new Map<string, BetaAccessRow>();
  const audit: AdminAuditRow[] = [];
  const prefs = new Map<string, NotifyPrefs>();
  const log: NotifyLogRow[] = [];
  const onboarding = new Map<string, OnboardingRow>();
  const schedules = new Map<string, PaperSchedule>();
  return {
    _: { hits, metrics, beta, audit, prefs, log, onboarding, schedules },
    async rateHit(u, op, w) { const k = `${u}|${op}|${w}`; const n = (hits.get(k) ?? 0) + 1; hits.set(k, n); return n },
    async addMetric(m) { metrics.push({ ...m }) },
    async listMetrics(since, limit, u) { return metrics.filter((m) => m.created_at >= since && (u === null || m.user_id === u)).slice(-limit).reverse() },
    async getBeta(u) { const r = beta.get(u); return r ? structuredClone(r) : null },
    async listBeta(limit) { return [...beta.values()].slice(0, limit).map((r) => structuredClone(r)) },
    async upsertBeta(r) { beta.set(r.user_id, structuredClone(r)); return true },
    async addAdminAudit(r) { audit.push(structuredClone(r)); return true },
    async listAdminAudit(limit) { return audit.slice(-limit).reverse() },
    async getNotifyPrefs(u) { const p = prefs.get(u); return p ? { ...p } : null },
    async saveNotifyPrefs(p) { prefs.set(p.user_id, { ...p }); return true },
    async listEmailOptIns(limit) { return [...prefs.values()].filter((p) => p.email).slice(0, limit).map((p) => p.user_id) },
    async listNotifyLog(u, since) { return log.filter((l) => l.user_id === u && l.created_at >= since) },
    async addNotifyLog(r) { log.push({ ...r }); return true },
    async getOnboarding(u) { const o = onboarding.get(u); return o ? { ...o } : null },
    async saveOnboarding(r) { onboarding.set(r.user_id, { ...r }); return true },
    async getSchedule(u) { const s = schedules.get(u); return s ? structuredClone(s) : null },
    async saveSchedule(s) { schedules.set(s.user_id, structuredClone(s)); return true },
    async listDueSchedules(now, limit) { return [...schedules.values()].filter((s) => s.enabled && s.next_run_at <= now).sort((a, b) => a.next_run_at.localeCompare(b.next_run_at)).slice(0, limit).map((s) => structuredClone(s)) },
    async claimSchedule(u, expected, next) { const s = schedules.get(u); if (!s || s.next_run_at !== expected) return false; s.next_run_at = next; return true },
    async finishSchedule(u, patch) { const s = schedules.get(u); if (s) Object.assign(s, patch) },
  };
}
