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
  /** Créditos que ESTE vídeo vai custar agora (0 quando sai pelo grátis do dia). */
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
  test_mode?: boolean;
}

/** Decide o preço/aviso de um vídeo (mesma decisão para a cotação e para o início do trabalho). */
export function quoteVideoFree(i: VideoQuoteInput): VideoQuote {
  const seconds = Math.max(1, Math.round(i.modelSeconds || 4));
  const wanted = Number(i.requestedSeconds) > 0 ? Math.round(Number(i.requestedSeconds)) : seconds;
  const price = Math.max(1, Math.round(i.cost));
  const balance = Math.max(0, Math.floor(Number(i.balance) || 0));
  const freeAvailable = !i.paidUser && !i.freeUsedToday;
  const tooLongForFree = Math.max(wanted, seconds) > VIDEO_FREE_MAX_SECONDS;
  const free = freeAvailable && !tooLongForFree;
  const cost = free ? 0 : price;
  const enough = balance >= cost;
  const after = balance - cost;
  let reason: VideoQuote["reason"];
  if (free) reason = "free_today";
  else if (!enough) reason = "insufficient_credits";
  else if (i.paidUser) reason = "paid";
  else if (tooLongForFree && freeAvailable) reason = "free_too_long";
  else reason = "free_used";
  return {
    ok: true,
    cost,
    price,
    balance,
    enough,
    free,
    free_today_available: freeAvailable,
    max_free_seconds: VIDEO_FREE_MAX_SECONDS,
    seconds,
    paid_user: i.paidUser,
    needed: cost,
    missing: enough ? 0 : cost - balance,
    // Saldo acabando: depois deste vídeo sobra menos que 3 vídeos.
    low_balance: !free && enough && after < price * 3,
    // Pouco crédito: não vale pedir vídeo longo (cada vídeo a mais custa `price`).
    advise_short: !free && balance < price * 5,
    recharge_url: i.rechargeUrl,
    free_resets_at: i.resetAt,
    reason,
    ...(i.testMode ? { test_mode: true } : {}),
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
      free: `Este vídeo sai pelo grátis de hoje (até ${q.max_free_seconds} s). Depois dele, o próximo grátis volta amanhã às 00:00.`,
      paid: `Este vídeo custa ${q.cost} créditos. Saldo: ${q.balance}.`,
      low: " Seu saldo está acabando: vale recarregar.",
      short: " Com pouco crédito, prefira vídeos curtos.",
      used: "O vídeo grátis de hoje já foi usado. ",
      long: `O grátis vale só até ${q.max_free_seconds} s. `,
      no: `Você precisa de ${q.needed} créditos e tem ${q.balance}.`,
    },
    en: {
      free: `This video uses today's free video (up to ${q.max_free_seconds} s). The next free one comes back tomorrow at 00:00 (São Paulo).`,
      paid: `This video costs ${q.cost} credits. Balance: ${q.balance}.`,
      low: " Your balance is running low: consider topping up.",
      short: " With few credits, prefer short videos.",
      used: "Today's free video was already used. ",
      long: `The free video is up to ${q.max_free_seconds} s only. `,
      no: `You need ${q.needed} credits and have ${q.balance}.`,
    },
    es: {
      free: `Este video usa el gratis de hoy (hasta ${q.max_free_seconds} s). El próximo gratis vuelve mañana a las 00:00 (São Paulo).`,
      paid: `Este video cuesta ${q.cost} créditos. Saldo: ${q.balance}.`,
      low: " Tu saldo se está acabando: conviene recargar.",
      short: " Con pocos créditos, prefiere videos cortos.",
      used: "El video gratis de hoy ya se usó. ",
      long: `El gratis es solo hasta ${q.max_free_seconds} s. `,
      no: `Necesitas ${q.needed} créditos y tienes ${q.balance}.`,
    },
  }[lang];
  if (q.free) return L.free;
  const pre = q.reason === "free_used" || (q.reason === "insufficient_credits" && !q.paid_user && !q.free_today_available) ? L.used : q.reason === "free_too_long" ? L.long : "";
  if (!q.enough) return pre + L.no;
  return pre + L.paid + (q.low_balance ? L.low : "") + (q.advise_short ? L.short : "");
}
