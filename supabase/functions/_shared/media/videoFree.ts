// VIDEO_FREE_DAILY (2026-12-10, pedido do Laércio): vídeo nos chats (Vertal Dev, LOUCA, Picucho) com regra única no servidor.
//  - Plano grátis (nunca pagou nem recarregou): 1 vídeo grátis por dia, até 10 s, zera 00:00 America/Sao_Paulo.
//  - Quem já pagou/recarregou: quantos quiser, cobrados em créditos com o PREÇO DE SEMPRE do vídeo (retailCredits do modelo).
//  - O chat pergunta o preço antes (action "video_quote") e mostra o aviso/recarga; erro estruturado "insufficient_credits".
// Módulo puro (sem Deno nem DOM): o servidor e o Vitest usam o mesmo código. A parte de banco fica em videoFreeEdge.ts.
//
// Flags (env ou VERTAL_GPU_CONFIG):
//  - VERTAL_VIDEO_FREE_DAILY_ENABLED: "false" = ninguém (tudo como antes); "all"/"*" = todos (só com decisão dele).
//  - VERTAL_VIDEO_FREE_DAILY_USER_IDS: lista; vazio = só a conta do Laércio.
//  - VERTAL_VIDEO_FREE_DAILY_TEST_FREE_IDS: contas tratadas como plano grátis E com saldo 0 (teste ao vivo sem gastar crédito).
//  - VERTAL_VIDEO_FREE_DAILY_RECHARGE_URL: página de recarga (padrão https://vertal.dev/pricing#topup-title).
//  - VERTAL_VIDEO_PRICE_CREDITS: preço fixo do vídeo em créditos (inteiro > 0); vazio = estimativa de sempre arredondada.
//
// VIDEO_DAILY_CHARGED (2026-12-10 20:11, correção do Laércio: "Grátis entre aspas é descontado os créditos que a gente dá a eles"):
//  o "vídeo do dia" do plano grátis NÃO é custo zero. Plano grátis = 1 vídeo por dia, até 10 s, cobrado no preço normal dos
//  créditos que a conta tem (inclusive os de boas-vindas/presente). Sem saldo → "precisa de X, tem Y" + recarga.
//  Pago = quantos quiser, mesmo preço. Os nomes antigos (free, free_today_available, mode "free") ficam por compatibilidade:
//  "free" agora é sempre false; free_today_available = o vídeo do dia ainda está disponível.

export const VIDEO_FREE_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"];
export const VIDEO_FREE_MAX_SECONDS = 10;
export const VIDEO_FREE_PER_DAY = 1;
export const VIDEO_FREE_TZ = "America/Sao_Paulo";
export const VIDEO_RECHARGE_URL = "https://vertal.dev/pricing#topup-title";
/** Prazo máximo de um trabalho de vídeo: passou disso sem terminar = falha (devolve crédito/cota). */
export const VIDEO_JOB_DEADLINE_MS = 15 * 60_000;

type Env = Record<string, string | undefined>;

function readFlag(env: Env, k: string): string {
  const own = String(env[k] ?? "").trim();
  if (own) return own;
  try {
    const v = (JSON.parse(String(env.VERTAL_GPU_CONFIG ?? "").trim() || "{}") as Record<string, unknown>)?.[k];
    return Array.isArray(v) ? v.map(String).join(",") : v == null ? "" : String(v);
  } catch {
    return "";
  }
}

const idList = (s: string) => s.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);

/** A regra nova vale para esta conta? Padrão (nada configurado): só a conta do Laércio. */
export function videoFreeAllowed(env: Env, userId: string | null | undefined): boolean {
  if (!userId) return false;
  const en = readFlag(env, "VERTAL_VIDEO_FREE_DAILY_ENABLED");
  if (/^(0|false|no|off|nao|não)$/i.test(en)) return false;
  if (/^(all|\*)$/i.test(en)) return true;
  const ids = idList(readFlag(env, "VERTAL_VIDEO_FREE_DAILY_USER_IDS"));
  return (ids.length ? ids : VIDEO_FREE_OWNER_IDS).includes(String(userId).toLowerCase());
}

/** Conta em modo de teste: tratada como plano grátis e com saldo 0 (nunca debita). */
export function videoFreeTestAccount(env: Env, userId: string | null | undefined): boolean {
  return !!userId && idList(readFlag(env, "VERTAL_VIDEO_FREE_DAILY_TEST_FREE_IDS")).includes(String(userId).toLowerCase());
}

/** Preço fixo do vídeo (VERTAL_VIDEO_PRICE_CREDITS) ou null para usar a estimativa de sempre. */
export function videoPriceOverride(env: Env): number | null {
  const n = Number(readFlag(env, "VERTAL_VIDEO_PRICE_CREDITS"));
  return Number.isFinite(n) && n >= 1 && n <= 1000 ? Math.ceil(n) : null;
}

/**
 * VIDEO_PER_SECOND (Laércio 10/12 22:22: "15 créditos por cada vídeo de 10 segundos descontados"): créditos por segundo
 * (VERTAL_VIDEO_PRICE_CREDITS_PER_SECOND, ex. "1.5") ou null. Com ele, o preço = ⌈por segundo × segundos⌉ (4 s = 6, 10 s = 15)
 * e vence o preço fixo VERTAL_VIDEO_PRICE_CREDITS.
 */
export function videoPricePerSecond(env: Env): number | null {
  const n = Number(readFlag(env, "VERTAL_VIDEO_PRICE_CREDITS_PER_SECOND").replace(",", "."));
  return Number.isFinite(n) && n > 0 && n <= 100 ? n : null;
}

/** Duração que o Vertal gera: pedido arredondado, entre 2 e 10 s (padrão 4 s). */
export const VIDEO_MIN_SECONDS = 2;
export const VIDEO_MAX_SECONDS = 10;
export function videoSeconds(requested: unknown, fallback = 4): number {
  const n = Math.round(Number(requested));
  const v = Number.isFinite(n) && n > 0 ? n : fallback;
  return Math.max(VIDEO_MIN_SECONDS, Math.min(VIDEO_MAX_SECONDS, v));
}

/** Preço final em créditos para `seconds`: por segundo → fixo → estimativa de sempre. */
export function videoPriceFor(env: Env, seconds: number, retailCreditsEstimate: number): number {
  const ps = videoPricePerSecond(env);
  if (ps !== null) return Math.max(1, Math.ceil(ps * Math.max(1, seconds) - 1e-9));
  return videoPriceOverride(env) ?? videoPriceCredits(retailCreditsEstimate);
}

export function videoRechargeUrl(env: Env): string {
  const u = readFlag(env, "VERTAL_VIDEO_FREE_DAILY_RECHARGE_URL");
  return /^https:\/\//i.test(u) ? u : VIDEO_RECHARGE_URL;
}

/** Dia corrente em São Paulo (YYYY-MM-DD): a cota grátis zera à meia-noite de lá. */
export function videoFreeDay(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: VIDEO_FREE_TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** Próxima meia-noite em São Paulo, em ISO (para "volta amanhã às 00:00"). Brasil sem horário de verão: UTC−3. */
export function videoFreeResetAt(now: Date = new Date()): string {
  const [y, m, d] = videoFreeDay(now).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1, 3, 0, 0)).toISOString();
}

/**
 * Preço em créditos do vídeo: o preço de sempre (estimativa retailCredits do modelo) arredondado para cima, porque o
 * extrato de créditos só guarda números inteiros. Ex.: Vertal Vídeo · Própria 4 s = 4,51 → 5 créditos.
 */
export function videoPriceCredits(retailCreditsEstimate: number): number {
  const n = Number(retailCreditsEstimate);
  if (!Number.isFinite(n) || n <= 0) return 1;
  return Math.max(1, Math.ceil(Math.round(n * 100) / 100));
}

export interface VideoQuoteInput {
  /** Duração pedida (s). O modelo atual gera `modelSeconds`; o pedido só serve para a regra dos 10 s grátis. */
  requestedSeconds?: number | null;
  modelSeconds: number;
  cost: number;
  balance: number;
  paidUser: boolean;
  freeUsedToday: boolean;
  testMode?: boolean;
  rechargeUrl: string;
  resetAt: string;
}

export interface VideoQuote {
  ok: true;
  /** Créditos que ESTE vídeo vai custar (sempre o preço: o vídeo do dia também é cobrado). */
  cost: number;
  /** Preço normal do vídeo em créditos (o que custa quando não é grátis). */
  price: number;
  balance: number;
  enough: boolean;
  free: boolean;
  free_today_available: boolean;
  max_free_seconds: number;
  seconds: number;
  paid_user: boolean;
  needed: number;
  missing: number;
  low_balance: boolean;
  advise_short: boolean;
  recharge_url: string;
  free_resets_at: string;
  reason: "free_today" | "paid" | "free_used" | "free_too_long" | "insufficient_credits";
  /** Plano grátis: este é o vídeo do dia (1/dia, até 10 s), cobrado em créditos. */
  daily: boolean;
  /** Plano grátis sem poder gerar agora por limite (não por saldo): "daily_used" ou "too_long". */
  blocked: "daily_used" | "too_long" | null;
  test_mode?: boolean;
}

/** Decide o preço/aviso de um vídeo (mesma decisão para a cotação e para o início do trabalho). */
export function quoteVideoFree(i: VideoQuoteInput): VideoQuote {
  const seconds = Math.max(1, Math.round(i.modelSeconds || 4));
  const wanted = Number(i.requestedSeconds) > 0 ? Math.round(Number(i.requestedSeconds)) : seconds;
  const price = Math.max(1, Math.round(i.cost));
  const balance = Math.max(0, Math.floor(Number(i.balance) || 0));
  const daily = !i.paidUser;
  const dailyAvailable = daily && !i.freeUsedToday;
  const tooLong = Math.max(wanted, seconds) > VIDEO_FREE_MAX_SECONDS;
  const blocked: VideoQuote["blocked"] = !daily ? null : i.freeUsedToday ? "daily_used" : tooLong ? "too_long" : null;
  const cost = price;
  const hasCredits = balance >= cost;
  const enough = !blocked && hasCredits;
  const after = balance - cost;
  let reason: VideoQuote["reason"];
  if (blocked === "daily_used") reason = "free_used";
  else if (blocked === "too_long") reason = "free_too_long";
  else if (!hasCredits) reason = "insufficient_credits";
  else reason = i.paidUser ? "paid" : "free_today";
  return {
    ok: true,
    cost,
    price,
    balance,
    enough,
    free: false,
    free_today_available: dailyAvailable,
    max_free_seconds: VIDEO_FREE_MAX_SECONDS,
    seconds,
    paid_user: i.paidUser,
    needed: cost,
    missing: blocked || hasCredits ? 0 : cost - balance,
    // Saldo acabando: depois deste vídeo sobra menos que 3 vídeos.
    low_balance: enough && after < price * 3,
    // Pouco crédito: não vale pedir vídeo longo (cada vídeo a mais custa `price`).
    advise_short: !blocked && balance < price * 5,
    recharge_url: i.rechargeUrl,
    free_resets_at: i.resetAt,
    reason,
    daily,
    blocked,
    ...(i.testMode ? { test_mode: true } : {}),
  };
}

/** Corpo do erro 429 do plano grátis (vídeo do dia já feito, ou pedido acima de 10 s). */
export function dailyLimitError(q: VideoQuote) {
  return {
    error: q.blocked === "too_long" ? "daily_video_too_long" : "daily_video_used",
    needed: q.needed,
    balance: q.balance,
    recharge_url: q.recharge_url,
    free_today_available: q.free_today_available,
    free_resets_at: q.free_resets_at,
    max_free_seconds: q.max_free_seconds,
    message: videoQuoteLine("pt", q),
  };
}

/** Corpo do erro estruturado 402 (o chat mostra "você precisa de X créditos, tem Y" + botão de recarga). */
export function insufficientCreditsError(q: Pick<VideoQuote, "needed" | "balance" | "recharge_url" | "free_today_available" | "free_resets_at">) {
  return {
    error: "insufficient_credits",
    needed: q.needed,
    balance: q.balance,
    missing: Math.max(0, q.needed - q.balance),
    recharge_url: q.recharge_url,
    free_today_available: q.free_today_available,
    free_resets_at: q.free_resets_at,
    message: videoCreditMessage("pt", { needed: q.needed, balance: q.balance }),
  };
}

export type VideoLang = "pt" | "en" | "es";

/** Frases neutras (sem gênero) para o aviso; a LOUCA usa as dela no app, mas os números são estes. */
export function videoCreditMessage(lang: VideoLang, v: { needed: number; balance: number }): string {
  if (lang === "en") return `You need ${v.needed} credits for this video and have ${v.balance}. Top up to continue.`;
  if (lang === "es") return `Necesitas ${v.needed} créditos para este video y tienes ${v.balance}. Recarga para continuar.`;
  return `Você precisa de ${v.needed} créditos para este vídeo e tem ${v.balance}. Recarregue para continuar.`;
}

/** Linha de aviso antes de gerar (pt/en/es), neutra. */
export function videoQuoteLine(lang: VideoLang, q: VideoQuote): string {
  const L = {
    pt: {
      daily: `Seu vídeo do dia (até ${q.max_free_seconds} s) custa ${q.cost} créditos, descontados do seu saldo (${q.balance}). No plano grátis é 1 vídeo por dia; o próximo libera amanhã às 00:00.`,
      paid: `Este vídeo custa ${q.cost} créditos. Saldo: ${q.balance}.`,
      low: " Seu saldo está acabando: vale recarregar.",
      short: " Com pouco crédito, prefira vídeos curtos.",
      used: "Você já fez seu vídeo do dia. No plano grátis é 1 por dia; o próximo libera amanhã às 00:00. Recarregue para fazer quantos quiser.",
      long: `No plano grátis o vídeo do dia vai até ${q.max_free_seconds} s. Peça um mais curto ou recarregue para vídeos maiores.`,
      no: `Você precisa de ${q.needed} créditos e tem ${q.balance}.`,
      noDaily: `Seu vídeo do dia custa ${q.needed} créditos e você tem ${q.balance}. Recarregue para continuar.`,
    },
    en: {
      daily: `Your video of the day (up to ${q.max_free_seconds} s) costs ${q.cost} credits, taken from your balance (${q.balance}). The free plan includes 1 video per day; the next one unlocks tomorrow at 00:00 (São Paulo).`,
      paid: `This video costs ${q.cost} credits. Balance: ${q.balance}.`,
      low: " Your balance is running low: consider topping up.",
      short: " With few credits, prefer short videos.",
      used: "You already made your video of the day. The free plan includes 1 per day; the next one unlocks tomorrow at 00:00 (São Paulo). Top up to make as many as you like.",
      long: `On the free plan the video of the day is up to ${q.max_free_seconds} s. Ask for a shorter one or top up for longer videos.`,
      no: `You need ${q.needed} credits and have ${q.balance}.`,
      noDaily: `Your video of the day costs ${q.needed} credits and you have ${q.balance}. Top up to continue.`,
    },
    es: {
      daily: `Tu video del día (hasta ${q.max_free_seconds} s) cuesta ${q.cost} créditos, descontados de tu saldo (${q.balance}). En el plan gratis es 1 video por día; el próximo se libera mañana a las 00:00 (São Paulo).`,
      paid: `Este video cuesta ${q.cost} créditos. Saldo: ${q.balance}.`,
      low: " Tu saldo se está acabando: conviene recargar.",
      short: " Con pocos créditos, prefiere videos cortos.",
      used: "Ya hiciste tu video del día. En el plan gratis es 1 por día; el próximo se libera mañana a las 00:00 (São Paulo). Recarga para hacer todos los que quieras.",
      long: `En el plan gratis el video del día es de hasta ${q.max_free_seconds} s. Pide uno más corto o recarga para videos más largos.`,
      no: `Necesitas ${q.needed} créditos y tienes ${q.balance}.`,
      noDaily: `Tu video del día cuesta ${q.needed} créditos y tienes ${q.balance}. Recarga para continuar.`,
    },
  }[lang];
  if (q.blocked === "daily_used") return L.used;
  if (q.blocked === "too_long") return L.long;
  if (!q.enough) return q.daily ? L.noDaily : L.no;
  return (q.daily ? L.daily : L.paid) + (q.low_balance ? L.low : "") + (q.advise_short ? L.short : "");
}
