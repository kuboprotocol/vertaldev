// VIDEO_FREE_DAILY — parte de banco (cliente admin do Supabase passado de fora; o Vitest usa um falso).
// Ver videoFree.ts (regra) e supabase/migrations/20261210230000_video_free_daily.sql (tabela video_charge_jobs).
import {
  dailyLimitError,
  insufficientCreditsError,
  quoteVideoFree,
  type VideoQuote,
  VIDEO_JOB_DEADLINE_MS,
  videoFreeDay,
  videoFreeResetAt,
  videoFreeTestAccount,
  videoPriceFor,
  videoRechargeUrl,
} from "./videoFree.ts";

// deno-lint-ignore no-explicit-any
type Admin = any;
type Env = Record<string, string | undefined>;

export interface VideoAccount {
  balance: number;
  paidUser: boolean;
  freeUsedToday: boolean;
  isAdmin: boolean;
  testMode: boolean;
}

const ACTIVE_FREE = ["reserved", "running", "done"];

/** "Usuário pago" = já comprou algo: plano ativo que não é o grátis, recarga paga (credit_orders) ou crédito comprado no extrato. */
export async function readVideoAccount(admin: Admin, env: Env, userId: string, now: Date = new Date()): Promise<VideoAccount> {
  const testMode = videoFreeTestAccount(env, userId);
  const day = videoFreeDay(now);
  const [subR, freeR] = await Promise.all([
    admin.from("subscriptions").select("plan, edits_limit, edits_used").eq("user_id", userId).eq("is_active", true).maybeSingle(),
    admin.from("video_charge_jobs").select("id").eq("user_id", userId).eq("day", day).eq("mode", "free").in("status", ACTIVE_FREE).limit(1),
  ]);
  const sub = subR?.data ?? null;
  const freeUsedToday = Array.isArray(freeR?.data) && freeR.data.length > 0;
  if (testMode) return { balance: 0, paidUser: false, freeUsedToday, isAdmin: false, testMode };
  const balance = sub ? (Number(sub.edits_limit) || 0) - (Number(sub.edits_used) || 0) : 0;
  let paidUser = !!sub && typeof sub.plan === "string" && sub.plan.trim() !== "" && sub.plan.toLowerCase() !== "free";
  if (!paidUser) {
    const [ord, tx] = await Promise.all([
      admin.from("credit_orders").select("id").eq("user_id", userId).eq("status", "paid").limit(1),
      admin.from("credit_transactions").select("id").eq("user_id", userId).eq("reason", "credit_purchase").gt("delta", 0).limit(1),
    ]);
    paidUser = (Array.isArray(ord?.data) && ord.data.length > 0) || (Array.isArray(tx?.data) && tx.data.length > 0);
  }
  const { data: isAdmin } = await admin.rpc("is_admin", { p_user_id: userId });
  return { balance, paidUser, freeUsedToday, isAdmin: !!isAdmin, testMode };
}

export interface VideoPriceInput {
  requestedSeconds?: number | null;
  modelSeconds: number;
  /** Estimativa de sempre do modelo (retailCredits(mediaCostUsd(m), "video")). */
  retailCredits: number;
}

export function buildQuote(env: Env, acc: VideoAccount, p: VideoPriceInput, now: Date = new Date()): VideoQuote {
  return quoteVideoFree({
    requestedSeconds: p.requestedSeconds,
    modelSeconds: p.modelSeconds,
    cost: videoPriceFor(env, Math.max(1, Math.round(p.modelSeconds || 4)), p.retailCredits), // VIDEO_PER_SECOND
    balance: acc.balance,
    paidUser: acc.paidUser,
    freeUsedToday: acc.freeUsedToday,
    testMode: acc.testMode,
    rechargeUrl: videoRechargeUrl(env),
    resetAt: videoFreeResetAt(now),
  });
}

export async function videoQuoteFor(admin: Admin, env: Env, userId: string, p: VideoPriceInput, now: Date = new Date()): Promise<VideoQuote> {
  return buildQuote(env, await readVideoAccount(admin, env, userId, now), p, now);
}

export type VideoStart =
  | { ok: true; rowId: string; mode: "free" | "paid" | "admin"; credits: number; quote: VideoQuote }
  | { ok: false; status: number; body: Record<string, unknown> };

/**
 * Reserva o vídeo ANTES de chamar o motor e debita o preço (RPC atômica). Plano grátis: a reserva ocupa o "vídeo do dia"
 * (índice único = 1 por dia) e TAMBÉM é cobrada (VIDEO_DAILY_CHARGED). Falhou o envio ao motor → videoSettle(..., "failed")
 * devolve créditos e libera o vídeo do dia.
 */
export async function videoStart(admin: Admin, env: Env, userId: string, p: VideoPriceInput & { app?: string | null }, now: Date = new Date()): Promise<VideoStart> {
  const acc = await readVideoAccount(admin, env, userId, now);
  const q = buildQuote(env, acc, p, now);
  const day = videoFreeDay(now);
  const app = typeof p.app === "string" ? p.app.slice(0, 24) : null;
  if (q.blocked) return { ok: false, status: 429, body: { ...dailyLimitError(q), quote: q } };
  if (!q.enough) return { ok: false, status: 402, body: { ...insufficientCreditsError(q), quote: q } };
  if (acc.isAdmin) {
    const { data, error } = await admin.from("video_charge_jobs")
      .insert({ user_id: userId, day, mode: "admin", seconds: q.seconds, credits: 0, status: "reserved", app })
      .select("id").single();
    if (error || !data?.id) return { ok: false, status: 500, body: { error: "video_quota_failed" } };
    return { ok: true, rowId: data.id, mode: "admin", credits: 0, quote: q };
  }
  const mode: "free" | "paid" = q.daily ? "free" : "paid";
  const { data: row, error: insErr } = await admin.from("video_charge_jobs")
    .insert({ user_id: userId, day, mode, seconds: q.seconds, credits: q.cost, status: "reserved", app })
    .select("id").single();
  if (insErr && mode === "free" && String(insErr.code) === "23505") {
    // Outro pedido levou o vídeo do dia ao mesmo tempo.
    const q2 = buildQuote(env, { ...acc, freeUsedToday: true }, p, now);
    return { ok: false, status: 429, body: { ...dailyLimitError(q2), quote: q2 } };
  }
  if (insErr || !row?.id) return { ok: false, status: 500, body: { error: "video_quota_failed" } };
  const chargeKey = `video_free:charge:${row.id}`;
  const { data: ded, error: dedErr } = await admin.rpc("execute_atomic_credit_deduction", {
    _user_id: userId,
    _amount: q.cost,
    _reason: "video_chat",
    _category: "creative_economy",
    _metadata: { video_job_row: row.id, seconds: q.seconds, app, daily: q.daily },
    _idempotency_key: chargeKey,
  });
  if (dedErr || !(ded as { success?: boolean } | null)?.success) {
    await admin.from("video_charge_jobs").delete().eq("id", row.id);
    if (/insufficient_credits|subscription_not_found/i.test(String(dedErr?.message ?? ""))) {
      // O saldo mudou entre a leitura e o débito (outro gasto ao mesmo tempo): mesma resposta estruturada.
      const fresh = await readVideoAccount(admin, env, userId, now);
      const q2 = buildQuote(env, fresh, p, now);
      return { ok: false, status: 402, body: { ...insufficientCreditsError(q2), quote: q2 } };
    }
    return { ok: false, status: 500, body: { error: "video_charge_failed" } };
  }
  await admin.from("video_charge_jobs").update({ charge_key: chargeKey, updated_at: new Date().toISOString() }).eq("id", row.id);
  const balanceAfter = Number((ded as { balance_after?: number }).balance_after);
  return { ok: true, rowId: row.id, mode, credits: q.cost, quote: { ...q, balance: Number.isFinite(balanceAfter) ? balanceAfter : q.balance - q.cost } };
}

/** Liga a reserva ao trabalho do motor (o job assinado que o cliente consulta). */
export async function videoAttach(admin: Admin, rowId: string, job: string): Promise<void> {
  await admin.from("video_charge_jobs").update({ job, status: "running", updated_at: new Date().toISOString() }).eq("id", rowId);
}

export interface VideoJobRow {
  id: string;
  user_id: string;
  mode: "free" | "paid" | "admin";
  credits: number;
  status: string;
  created_at: string;
}

export async function videoJobRow(admin: Admin, userId: string, job: string): Promise<VideoJobRow | null> {
  const { data } = await admin.from("video_charge_jobs").select("id, user_id, mode, credits, status, created_at").eq("job", job).eq("user_id", userId).maybeSingle();
  return (data as VideoJobRow | null) ?? null;
}

/** Trabalho ainda sem fim depois do prazo (15 min) = falha. */
export function videoJobExpired(row: Pick<VideoJobRow, "created_at" | "status">, now: Date = new Date()): boolean {
  return row.status === "running" && now.getTime() - new Date(row.created_at).getTime() > VIDEO_JOB_DEADLINE_MS;
}

/** Fecha a reserva: "done" mantém; "failed" devolve a cota grátis ou os créditos (idempotente). */
export async function videoSettleRow(admin: Admin, row: Pick<VideoJobRow, "id" | "user_id" | "mode" | "credits" | "status">, outcome: "done" | "failed"): Promise<{ refunded: number; released: boolean }> {
  if (!["reserved", "running"].includes(row.status)) return { refunded: 0, released: false };
  const ts = new Date().toISOString();
  if (outcome === "done") {
    await admin.from("video_charge_jobs").update({ status: "done", updated_at: ts }).eq("id", row.id).in("status", ["reserved", "running"]);
    return { refunded: 0, released: false };
  }
  if (row.mode === "admin" || !(row.credits > 0)) {
    await admin.from("video_charge_jobs").update({ status: "released", updated_at: ts }).eq("id", row.id).in("status", ["reserved", "running"]);
    return { refunded: 0, released: row.mode === "free" };
  }
  const { error } = await admin.rpc("execute_atomic_credit_topup", {
    _user_id: row.user_id,
    _amount: row.credits,
    _reason: "refund:video_chat",
    _category: "creative_refund",
    _metadata: { video_job_row: row.id },
    _idempotency_key: `video_free:refund:${row.id}`,
  });
  if (error) {
    console.error("[video-free] refund failed:", error.message ?? error);
    return { refunded: 0, released: false };
  }
  // "refunded" fica fora do índice do vídeo do dia: o plano grátis pode tentar de novo hoje.
  await admin.from("video_charge_jobs").update({ status: "refunded", updated_at: ts }).eq("id", row.id).in("status", ["reserved", "running"]);
  return { refunded: row.credits, released: row.mode === "free" };
}

export async function videoSettleById(admin: Admin, rowId: string, outcome: "done" | "failed") {
  const { data } = await admin.from("video_charge_jobs").select("id, user_id, mode, credits, status, created_at").eq("id", rowId).maybeSingle();
  return data ? videoSettleRow(admin, data as VideoJobRow, outcome) : { refunded: 0, released: false };
}
