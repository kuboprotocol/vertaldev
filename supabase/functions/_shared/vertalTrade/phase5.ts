// Vertal Trade AI · Fase 5 · endurecimento + beta (cada recurso com o PRÓPRIO flag, todos desligados; nada de dinheiro real).
//
//   Endurecimento (no invólucro de handler.ts, para TODAS as ops):
//     VERTAL_TRADE_RATE_LIMITS → limite por usuário e por op (janela de 60 s, tabela trade_rate_limits) → 429 rate_limited
//     VERTAL_TRADE_METRICS     → latência, status, erro e fontes externas que falharam (trade_metrics) + resumo na aba
//                                Monitoramento (op security_overview ganha "metrics"; aprovações 24 h / 7 d)
//   Ops novas (cada uma 404 feature_disabled com o flag desligado):
//     onboarding_status · onboarding_complete                   (VERTAL_TRADE_ONBOARDING)
//     notify_prefs_get · notify_prefs_save                      (VERTAL_TRADE_ALERT_NOTIFY; e-mail só com VERTAL_TRADE_ALERT_EMAIL)
//     paper_schedule_get · paper_schedule_save                  (VERTAL_TRADE_SCHEDULED_PAPER + VERTAL_TRADE_PAPER)
//     admin_beta_list · admin_beta_save · admin_audit_list      (VERTAL_TRADE_ADMIN_CONSOLE + is_admin; senão 404)
//     metrics_overview                                          (VERTAL_TRADE_METRICS)
//
// Nada aqui cria proposta, aprova, assina ou transmite. Agentes agendados só operam a conta SIMULADA (op paper_tick).

import { isPaperAsset } from "./paper.ts";
import { isKillSwitchOn, isTradeEnabled, type Phase5Flags, phase5Flags, tradeCronKey, tradeLimits, truthy, type TradeEnv } from "./config.ts";
import type { EventRow } from "./store.ts";
import type { AlertNotification } from "./alerts.ts";
import type { AdminAuditRow, BetaAccessRow, MetricRow, NotifyPrefs, PaperSchedule, Phase5Store, UserLimitOverrides } from "./phase5Store.ts";

type R = { status: number; body: Record<string, unknown> };
const ok = (body: Record<string, unknown>): R => ({ status: 200, body: { ...body, disclaimer: "not_investment_advice" } });
const err = (status: number, error: string, extra: Record<string, unknown> = {}): R => ({ status, body: { error, ...extra } });

// ─────────── Limites por op (por usuário, por minuto) ───────────
export const RATE_WINDOW_MS = 60_000;
export const RATE_LIMITS: Record<string, number> = {
  propose: 6, approve: 6, report: 10, confirm: 20, cancel: 20,
  chat_intent: 8, analyst: 6, agents: 6,
  robustness_lab: 2, backtest_lab: 4, paper_order: 10, paper_tick: 4, paper_reset: 2,
  alerts_check: 6, alerts_save: 10, alerts_delete: 10, track_record_sync: 4,
  liquidations: 10, sentiment: 10, onchain_flows: 10, market: 30, chart: 30, balances: 20,
  wallet_link: 6, solana_nonce: 6, solana_verify: 6,
  notify_prefs_save: 10, paper_schedule_save: 10, onboarding_complete: 10,
  admin_beta_save: 20,
  // Fase 6
  analyst_v2: 6, lab_v2: 2, risk_analytics: 6, agent_leaderboard: 10, devnet_swap_quote: 20, devnet_swap_build: 6, devnet_swap_report: 10, data_sources_health: 6,
};
export const RATE_DEFAULT = 60;
export const rateLimitFor = (op: string) => RATE_LIMITS[op] ?? RATE_DEFAULT;

export type RateCheck = { ok: true; degraded?: "missing_table" | "store_error" } | { ok: false; limit: number; retryAfterMs: number };

/** Falha ABERTA só se a tabela não existir ou o banco falhar (os tetos de valor/dia/contagem continuam valendo). */
export async function checkRateLimit(p5: Phase5Store, userId: string, op: string, now: number): Promise<RateCheck> {
  const start = Math.floor(now / RATE_WINDOW_MS) * RATE_WINDOW_MS;
  const limit = rateLimitFor(op);
  let n: number | "missing_table";
  try { n = await p5.rateHit(userId, op, new Date(start).toISOString()) } catch { return { ok: true, degraded: "store_error" } }
  if (n === "missing_table") return { ok: true, degraded: "missing_table" };
  return n <= limit ? { ok: true } : { ok: false, limit, retryAfterMs: start + RATE_WINDOW_MS - now };
}

// ─────────── Acesso (lista do config = raiz; console só acrescenta) e limites por usuário ───────────
export interface AccessDecision { allowed: boolean; root: boolean; overrides: UserLimitOverrides | null }

export async function resolveAccess(env: TradeEnv, userId: string, p5: Phase5Store | undefined, flags: Phase5Flags): Promise<AccessDecision> {
  const root = isTradeEnabled(env, userId);
  if (!truthy(env.VERTAL_TRADE_ENABLED) || !userId) return { allowed: false, root: false, overrides: null };
  if (!flags.adminConsole || !p5) return { allowed: root, root, overrides: null };
  const row = await p5.getBeta(userId).catch(() => null);
  const r = row && row !== "missing_table" ? row : null;
  if (root) return { allowed: true, root: true, overrides: r?.limits ?? null };
  return r?.status === "allowed" ? { allowed: true, root: false, overrides: r.limits ?? null } : { allowed: false, root: false, overrides: null };
}

const LIMIT_KEYS: Array<[keyof UserLimitOverrides, string, "maxTradeUsd" | "dailyUsd" | "dailyCount" | "maxSlippageBps"]> = [
  ["maxTradeUsd", "VERTAL_TRADE_MAX_TRADE_USD", "maxTradeUsd"],
  ["dailyUsd", "VERTAL_TRADE_DAILY_USD", "dailyUsd"],
  ["dailyCount", "VERTAL_TRADE_DAILY_COUNT", "dailyCount"],
  ["maxSlippageBps", "VERTAL_TRADE_MAX_SLIPPAGE_BPS", "maxSlippageBps"],
];

/** Ambiente desta chamada: quem o console liberou entra na lista SÓ nesta requisição; limites por usuário só APERTAM. */
export function requestEnv(env: TradeEnv, userId: string, access: AccessDecision): TradeEnv {
  const out: TradeEnv = { ...env };
  if (access.allowed && !access.root) out.VERTAL_TRADE_USER_IDS = [env.VERTAL_TRADE_USER_IDS ?? "", userId].filter(Boolean).join(",");
  if (access.overrides) {
    const g = tradeLimits(env);
    for (const [k, envKey, gk] of LIMIT_KEYS) {
      const v = Number(access.overrides[k]);
      if (Number.isFinite(v) && v > 0 && v < g[gk]) out[envKey] = String(v);
    }
  }
  return out;
}

/** Valida limites vindos do console: números positivos, inteiros onde precisa, e nunca acima do global. */
export function sanitizeOverrides(input: unknown, env: TradeEnv): UserLimitOverrides | { error: string } {
  if (input === null || input === undefined) return {};
  if (typeof input !== "object" || Array.isArray(input)) return { error: "invalid_limits" };
  const g = tradeLimits(env);
  const out: UserLimitOverrides = {};
  for (const [k, , gk] of LIMIT_KEYS) {
    const raw = (input as Record<string, unknown>)[k];
    if (raw === undefined || raw === null || raw === "") continue;
    const v = Number(raw);
    if (!Number.isFinite(v) || v <= 0) return { error: "invalid_limits", field: k } as never;
    if ((k === "dailyCount" || k === "maxSlippageBps") && !Number.isInteger(v)) return { error: "invalid_limits", field: k } as never;
    if (v > g[gk]) return { error: "limit_above_global", field: k, max: g[gk] } as never;
    out[k] = v;
  }
  return out;
}

// ─────────── Métricas e rastreio de erros ───────────
export interface FetchFailures { list: string[] }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function instrumentFetch<F extends (...args: any[]) => Promise<{ ok: boolean; status: number }>>(f: F): { fetch: F; failures: FetchFailures } {
  const failures: FetchFailures = { list: [] };
  const host = (u: string) => { try { return new URL(u).host } catch { return "invalid" } };
  const wrapped = (async (...args: Parameters<F>) => {
    const target = host(String(args[0]));
    try {
      const r = await f(...args);
      if (!r.ok && failures.list.length < 20) failures.list.push(`${target}:${r.status}`);
      return r;
    } catch (e) {
      if (failures.list.length < 20) failures.list.push(`${target}:error`);
      throw e;
    }
  }) as F;
  return { fetch: wrapped, failures };
}

const pct = (xs: number[], p: number) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
};

export function summarizeMetrics(rows: MetricRow[], events: EventRow[], now: number) {
  const byOp: Record<string, { count: number; p50: number | null; p95: number | null; errors: number; clientErrors: number; rateLimited: number }> = {};
  const groups = new Map<string, MetricRow[]>();
  for (const r of rows) groups.set(r.op, [...(groups.get(r.op) ?? []), r]);
  for (const [op, list] of groups) {
    const ms = list.map((r) => r.ms);
    byOp[op] = {
      count: list.length, p50: pct(ms, 50), p95: pct(ms, 95),
      errors: list.filter((r) => r.status >= 500).length,
      clientErrors: list.filter((r) => r.status >= 400 && r.status < 500 && r.status !== 429).length,
      rateLimited: list.filter((r) => r.status === 429).length,
    };
  }
  const sources: Record<string, number> = {};
  for (const r of rows) for (const s of r.sources_failed ?? []) sources[s] = (sources[s] ?? 0) + 1;
  const topSources = Object.entries(sources).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([source, count]) => ({ source, count }));
  const within = (ms: number) => events.filter((e) => e.step === "approved" && now - Date.parse(e.created_at) <= ms).length;
  const total = rows.length;
  return {
    window: "24h",
    requests: total,
    errorRate: total ? rows.filter((r) => r.status >= 500).length / total : 0,
    byOp,
    sourceFailures: topSources,
    approvals: { last24h: within(86_400_000), last7d: within(7 * 86_400_000) },
    recentErrors: rows.filter((r) => r.status >= 500 || (r.error ?? "").startsWith("exception:")).slice(0, 20).map((r) => ({ op: r.op, status: r.status, error: r.error, at: r.created_at })),
  };
}

// ─────────── Tutorial ───────────
export const ONBOARDING_VERSION = 1;
/** Só faucets OFICIAIS (ou listados na documentação oficial da rede). Conferidos em 09/12/2026. */
export const OFFICIAL_FAUCETS = [
  { chain: "solana-devnet", name: "Solana Faucet (Solana Foundation)", url: "https://faucet.solana.com" },
  { chain: "base-sepolia", name: "Coinbase Developer Platform (docs.base.org)", url: "https://portal.cdp.coinbase.com/onchain-tools/faucet" },
  { chain: "base-sepolia", name: "Circle — USDC de teste", url: "https://faucet.circle.com" },
  { chain: "stellar-testnet", name: "Stellar Lab — Friendbot (testnet)", url: "https://lab.stellar.org" },
  { chain: "boba-sepolia", name: "Boba ETH Faucet (oficial)", url: "https://faucet.sepolia.boba.network" },
  { chain: "nervos-testnet", name: "Nervos Pudge Faucet", url: "https://faucet.nervos.org" },
  { chain: "shibarium-puppynet", name: "Shibarium Faucet (docs.shib.io)", url: "https://docs.shib.io/faucet" },
] as const;
export const ONBOARDING_STEPS = ["non_custody", "approval", "testnet_paper", "risk", "faucets"] as const;

// ─────────── Avisos (no app + e-mail opcional) ───────────
export const EMAIL_DAILY_MAX = 5;
export const EMAIL_DEFAULT_DAILY = 3;
export const EMAIL_PER_ALERT_MIN_MS = 60 * 60_000;
export const EMAIL_PER_RUN = 3;
const defaultPrefs = (userId: string, nowIso: string): NotifyPrefs => ({ user_id: userId, in_app: true, browser: false, email: false, email_daily_max: EMAIL_DEFAULT_DAILY, updated_at: nowIso });

export type EmailSender = (msg: { to: string; subject: string; text: string; html: string; idempotencyKey: string }) => Promise<{ sent: boolean; reason?: string }>;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
export function alertEmail(n: AlertNotification, lang: "pt" | "en" | "es") {
  const L = {
    pt: { subj: `Vertal Trade AI · alerta de ${n.asset}`, only: "Só aviso: nenhuma operação foi criada, aprovada ou enviada.", open: "Abrir alertas", stop: "Para parar estes e-mails, desligue “Avisos por e-mail” na aba Alertas.", adv: "Não é recomendação de investimento." },
    en: { subj: `Vertal Trade AI · ${n.asset} alert`, only: "Notice only: no trade was created, approved or sent.", open: "Open alerts", stop: "To stop these emails, turn off “Email notices” in the Alerts tab.", adv: "Not investment advice." },
    es: { subj: `Vertal Trade AI · alerta de ${n.asset}`, only: "Solo aviso: no se creó, aprobó ni envió ninguna operación.", open: "Abrir alertas", stop: "Para dejar de recibir estos correos, desactiva “Avisos por correo” en la pestaña Alertas.", adv: "No es asesoría de inversión." },
  }[lang];
  const url = "https://vertal.dev/trade?tab=alerts";
  const text = [n.message, "", L.only, `${L.open}: ${url}`, "", L.stop, L.adv].join("\n");
  const html = `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#111">
<p style="font-size:16px;line-height:1.5;margin:0 0 16px">${esc(n.message)}</p>
<p style="font-size:13px;color:#555;margin:0 0 20px">${esc(L.only)}</p>
<p style="margin:0 0 24px"><a href="${url}" style="display:inline-block;background:#111;color:#fff;text-decoration:none;border-radius:999px;padding:10px 18px;font-size:14px">${esc(L.open)}</a></p>
<p style="font-size:12px;color:#777;margin:0">${esc(L.stop)}<br>${esc(L.adv)}</p></div>`;
  return { subject: L.subj, text, html };
}

/** Manda por e-mail os avisos novos de quem ligou o e-mail. Limite diário, intervalo mínimo por alerta e teto por rodada. */
export async function dispatchAlertEmails(c: {
  p5: Phase5Store; userId: string; now: number; random: () => string; lang: "pt" | "en" | "es";
  sendEmail?: EmailSender; userEmail?: () => Promise<string | null>;
}, notifications: AlertNotification[]): Promise<{ sent: number; skipped: number; reason?: string }> {
  if (!notifications.length) return { sent: 0, skipped: 0 };
  const prefs = await c.p5.getNotifyPrefs(c.userId);
  if (!prefs || prefs === "missing_table" || !prefs.email) return { sent: 0, skipped: notifications.length, reason: "email_off" };
  if (!c.sendEmail || !c.userEmail) return { sent: 0, skipped: notifications.length, reason: "no_sender" };
  const to = await c.userEmail().catch(() => null);
  if (!to) return { sent: 0, skipped: notifications.length, reason: "no_address" };
  const dayAgo = new Date(c.now - 86_400_000).toISOString();
  const recent = await c.p5.listNotifyLog(c.userId, dayAgo);
  const log = recent === "missing_table" ? [] : recent;
  const cap = Math.min(Math.max(1, Math.floor(prefs.email_daily_max || EMAIL_DEFAULT_DAILY)), EMAIL_DAILY_MAX);
  let sentToday = log.filter((l) => l.status === "sent").length;
  let sent = 0, skipped = 0;
  for (const n of notifications) {
    const nowIso = new Date(c.now).toISOString();
    const lastForAlert = log.filter((l) => l.alert_id === n.alert_id && l.status === "sent").map((l) => Date.parse(l.created_at)).sort((a, b) => b - a)[0];
    let reason: string | null = null;
    if (sent >= EMAIL_PER_RUN) reason = "per_run_cap";
    else if (sentToday >= cap) reason = "daily_cap";
    else if (lastForAlert && c.now - lastForAlert < EMAIL_PER_ALERT_MIN_MS) reason = "too_soon_for_alert";
    if (reason) {
      skipped++;
      await c.p5.addNotifyLog({ id: `nl_${c.random().slice(0, 24)}`, user_id: c.userId, channel: "email", alert_id: n.alert_id, status: "skipped", reason, created_at: nowIso });
      continue;
    }
    const m = alertEmail(n, c.lang);
    const r = await c.sendEmail({ to, subject: m.subject, text: m.text, html: m.html, idempotencyKey: `vt-alert-${n.alert_id}-${n.created_at}` }).catch(() => ({ sent: false, reason: "send_error" }));
    await c.p5.addNotifyLog({ id: `nl_${c.random().slice(0, 24)}`, user_id: c.userId, channel: "email", alert_id: n.alert_id, status: r.sent ? "sent" : "failed", reason: r.sent ? null : r.reason ?? "send_failed", created_at: nowIso });
    if (r.sent) { sent++; sentToday++ } else skipped++;
  }
  return { sent, skipped };
}

// ─────────── Agentes do paper agendados ───────────
export const SCHEDULE_INTERVALS = [60, 240, 720, 1440] as const;
export const SCHEDULE_MAX_PER_TICK = 10;

export interface Phase5Ctx {
  env: TradeEnv;
  userId: string;
  p5?: Phase5Store;
  now: () => number;
  random: () => string;
  isAdmin?: () => Promise<boolean>;
  listEvents?: (limit: number) => Promise<EventRow[] | "missing_table">;
}

const OPS: Record<string, keyof Phase5Flags | "admin"> = {
  onboarding_status: "onboarding", onboarding_complete: "onboarding",
  notify_prefs_get: "alertNotify", notify_prefs_save: "alertNotify",
  paper_schedule_get: "scheduledPaper", paper_schedule_save: "scheduledPaper",
  admin_beta_list: "admin", admin_beta_save: "admin", admin_audit_list: "admin",
  metrics_overview: "metrics",
};
export const PHASE5_OPS = Object.keys(OPS);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** null = não é op da Fase 5 (o handler segue). Chamado DEPOIS do portão de acesso. */
export async function handlePhase5(op: string, body: Record<string, unknown>, c: Phase5Ctx): Promise<R | null> {
  const feature = OPS[op];
  if (!feature) return null;
  const flags = phase5Flags(c.env);
  const nowIso = () => new Date(c.now()).toISOString();

  if (feature === "admin") {
    // mesmo 404 com flag desligado e para quem não é admin (não revela que o console existe)
    if (!flags.adminConsole || !c.isAdmin || !(await c.isAdmin().catch(() => false))) return err(404, "feature_disabled", { feature: "adminConsole" });
    if (!c.p5) return err(503, "migration_pending");
    const p5 = c.p5;
    const rootIds = String(c.env.VERTAL_TRADE_USER_IDS ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter((s) => s && s !== "*");
    if (op === "admin_beta_list") {
      const rows = await p5.listBeta(500);
      if (rows === "missing_table") return err(503, "migration_pending");
      return ok({ rows, rootAllowlist: rootIds.map((id) => ({ user_id: id, source: "config" })), globalLimits: tradeLimits(c.env) });
    }
    if (op === "admin_audit_list") {
      const rows = await p5.listAdminAudit(200);
      if (rows === "missing_table") return err(503, "migration_pending");
      return ok({ rows });
    }
    // admin_beta_save
    const target = String(body.userId ?? "").trim().toLowerCase();
    if (!UUID.test(target)) return err(400, "invalid_user_id");
    const status = body.status === undefined ? undefined : body.status === "allowed" || body.status === "revoked" ? body.status : null;
    if (status === null) return err(400, "invalid_status");
    if (status && rootIds.includes(target)) return err(409, "root_allowlist_managed_by_config");
    const lim = sanitizeOverrides(body.limits, c.env);
    if ("error" in lim) return err(400, String((lim as { error: string }).error), lim as Record<string, unknown>);
    const note = typeof body.note === "string" ? [...body.note].map((ch) => (ch.charCodeAt(0) < 32 ? " " : ch)).join("").slice(0, 200) : undefined;
    const prev = await p5.getBeta(target);
    if (prev === "missing_table") return err(503, "migration_pending");
    const t = nowIso();
    const row: BetaAccessRow = {
      user_id: target,
      status: status ?? prev?.status ?? "revoked", // criar sem status = registro desligado (ninguém é liberado sem pedido explícito)
      limits: body.limits === undefined ? prev?.limits ?? {} : lim,
      note: note === undefined ? prev?.note ?? null : note || null,
      updated_by: c.userId, created_at: prev?.created_at ?? t, updated_at: t,
    };
    const s = await p5.upsertBeta(row);
    if (s !== true) return err(s === "missing_table" ? 503 : 500, s === "missing_table" ? "migration_pending" : "save_failed");
    const action: AdminAuditRow["action"] = status === "allowed" ? "beta_allow" : status === "revoked" ? "beta_revoke" : body.limits !== undefined ? "beta_limits" : "beta_note";
    const a = await p5.addAdminAudit({ id: `aa_${c.random().slice(0, 24)}`, admin_id: c.userId, action, target_user_id: target, before: prev ? { status: prev.status, limits: prev.limits, note: prev.note } : null, after: { status: row.status, limits: row.limits, note: row.note }, created_at: t });
    if (a !== true) return err(500, "audit_failed");
    return ok({ row });
  }

  if (!flags[feature]) return err(404, "feature_disabled", { feature });

  if (feature === "metrics") {
    if (!c.p5) return err(503, "migration_pending");
    const rows = await c.p5.listMetrics(new Date(c.now() - 86_400_000).toISOString(), 5000, c.userId);
    if (rows === "missing_table") return err(503, "migration_pending");
    const ev = c.listEvents ? await c.listEvents(500) : [];
    return ok({ metrics: summarizeMetrics(rows, ev === "missing_table" ? [] : ev, c.now()) });
  }

  if (feature === "onboarding") {
    if (op === "onboarding_status") {
      const row = c.p5 ? await c.p5.getOnboarding(c.userId) : null;
      const r = row && row !== "missing_table" ? row : null;
      return ok({ version: ONBOARDING_VERSION, completed: !!r && r.version >= ONBOARDING_VERSION, completedAt: r?.completed_at ?? null, steps: ONBOARDING_STEPS, faucets: OFFICIAL_FAUCETS, executesRealFunds: false });
    }
    if (Number(body.version) !== ONBOARDING_VERSION) return err(400, "invalid_version");
    if (!c.p5) return err(503, "migration_pending");
    const s = await c.p5.saveOnboarding({ user_id: c.userId, version: ONBOARDING_VERSION, completed_at: nowIso() });
    if (s !== true) return err(s === "missing_table" ? 503 : 500, s === "missing_table" ? "migration_pending" : "save_failed");
    return ok({ completed: true, version: ONBOARDING_VERSION });
  }

  if (feature === "alertNotify") {
    if (!c.p5) return err(503, "migration_pending");
    const cur = await c.p5.getNotifyPrefs(c.userId);
    if (cur === "missing_table") return err(503, "migration_pending");
    const prefs = cur ?? defaultPrefs(c.userId, nowIso());
    if (op === "notify_prefs_get") return ok({ prefs: { ...prefs, email: flags.alertEmail ? prefs.email : false }, emailAvailable: flags.alertEmail, emailDailyMax: EMAIL_DAILY_MAX, action: "notify_only" });
    const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
    const wantsEmail = bool(body.email, prefs.email);
    if (wantsEmail && !flags.alertEmail) return err(404, "feature_disabled", { feature: "alertEmail" });
    const daily = body.emailDailyMax === undefined ? prefs.email_daily_max : Number(body.emailDailyMax);
    if (!Number.isInteger(daily) || daily < 1 || daily > EMAIL_DAILY_MAX) return err(400, "invalid_email_daily_max", { max: EMAIL_DAILY_MAX });
    const next: NotifyPrefs = { user_id: c.userId, in_app: bool(body.inApp, prefs.in_app), browser: bool(body.browser, prefs.browser), email: wantsEmail, email_daily_max: daily, updated_at: nowIso() };
    const s = await c.p5.saveNotifyPrefs(next);
    if (s !== true) return err(500, "save_failed");
    return ok({ prefs: next, action: "notify_only" });
  }

  if (feature === "scheduledPaper") {
    if (!truthy(c.env.VERTAL_TRADE_PAPER)) return err(404, "feature_disabled", { feature: "paper" });
    if (!c.p5) return err(503, "migration_pending");
    const cur = await c.p5.getSchedule(c.userId);
    if (cur === "missing_table") return err(503, "migration_pending");
    if (op === "paper_schedule_get") {
      return ok({ schedule: cur ?? { user_id: c.userId, enabled: false, interval_min: 240, assets: ["SOL", "ETH"], next_run_at: null, last_run_at: null, last_status: null }, intervals: SCHEDULE_INTERVALS, simulatedOnly: true, executesRealFunds: false });
    }
    const interval = Number(body.intervalMin ?? cur?.interval_min ?? 240);
    if (!(SCHEDULE_INTERVALS as readonly number[]).includes(interval)) return err(400, "invalid_interval", { allowed: SCHEDULE_INTERVALS });
    const assetsIn = Array.isArray(body.assets) ? body.assets : cur?.assets ?? ["SOL", "ETH"];
    const assets = [...new Set(assetsIn.map((a) => String(a).toUpperCase()).filter(isPaperAsset))].slice(0, 3);
    if (!assets.length) return err(400, "invalid_assets");
    const enabled = body.enabled === true;
    const t = c.now();
    const row: PaperSchedule = { user_id: c.userId, enabled, interval_min: interval, assets, next_run_at: new Date(t + interval * 60_000).toISOString(), last_run_at: cur?.last_run_at ?? null, last_status: cur?.last_status ?? null, updated_at: new Date(t).toISOString() };
    const s = await c.p5.saveSchedule(row);
    if (s !== true) return err(500, "save_failed");
    return ok({ schedule: row, simulatedOnly: true, executesRealFunds: false });
  }
  return null;
}

// ─────────── Disparo do pg_cron (?app=trade_cron) ───────────
/** Comparação em tempo constante da chave do cron. Sem chave configurada (ou curta) = sempre recusado. */
export function cronAuthorized(env: TradeEnv, header: string | null): boolean {
  const key = tradeCronKey(env);
  const got = String(header ?? "");
  if (!key || got.length !== key.length) return false;
  let diff = 0;
  for (let i = 0; i < key.length; i++) diff |= key.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}

export async function runScheduledTick(o: {
  env: TradeEnv; p5: Phase5Store; now: () => number;
  /** Executa a op como se fosse o próprio usuário (passa pelo portão, limites e auditoria de sempre). */
  runFor: (userId: string, body: Record<string, unknown>) => Promise<R>;
}): Promise<Record<string, unknown>> {
  const flags = phase5Flags(o.env);
  if (!truthy(o.env.VERTAL_TRADE_ENABLED)) return { skipped: "trade_disabled" };
  if (isKillSwitchOn(o.env)) return { skipped: "kill_switch" };
  const out: Record<string, unknown> = { paper: null, alerts: null };
  if (flags.scheduledPaper && truthy(o.env.VERTAL_TRADE_PAPER)) {
    const due = await o.p5.listDueSchedules(new Date(o.now()).toISOString(), SCHEDULE_MAX_PER_TICK);
    if (due === "missing_table") out.paper = { skipped: "migration_pending" };
    else {
      const runs: Array<Record<string, unknown>> = [];
      for (const s of due) {
        const next = new Date(Math.max(Date.parse(s.next_run_at) + s.interval_min * 60_000, o.now() + 60_000)).toISOString();
        const claimed = await o.p5.claimSchedule(s.user_id, s.next_run_at, next);
        if (claimed !== true) { runs.push({ user: s.user_id.slice(0, 8), skipped: "claimed_elsewhere" }); continue }
        const r = await o.runFor(s.user_id, { op: "paper_tick", assets: s.assets, scheduled: true }).catch(() => ({ status: 500, body: { error: "run_failed" } }));
        const status = r.status === 200 ? "ok" : String(r.body?.error ?? r.status);
        await o.p5.finishSchedule(s.user_id, { last_run_at: new Date(o.now()).toISOString(), last_status: status });
        runs.push({ user: s.user_id.slice(0, 8), status });
      }
      out.paper = { due: due.length, runs };
    }
  }
  if (flags.alertEmail && truthy(o.env.VERTAL_TRADE_ALERTS)) {
    const users = await o.p5.listEmailOptIns(20);
    if (users === "missing_table") out.alerts = { skipped: "migration_pending" };
    else {
      let checked = 0;
      for (const u of users) { const r = await o.runFor(u, { op: "alerts_check", scheduled: true }).catch(() => null); if (r?.status === 200) checked++ }
      out.alerts = { users: users.length, checked };
    }
  }
  return out;
}
