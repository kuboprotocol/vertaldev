// Persona Kit · aviso de crédito baixo no Vertal Chat (genérico, voz neutra da Vertal). Lógica pura.
// Ação "persona_kit" (op "credit") da edge function vertal-code-ai: só LÊ o saldo existente; não cobra nada.
//
//   VERTAL_CHAT_LOW_CREDIT_ENABLED   "true" liga (padrão: desligado → 404)
//   VERTAL_CHAT_LOW_CREDIT_USER_IDS  vazio/ausente = só a conta do Laércio; "*" = todos (decisão dele)
//   VERTAL_CHAT_LOW_CREDIT_PCTS      limiares em % da recarga de referência (padrão "20,5")
import { type LowCreditState, lowCreditLevel } from "./lowCredit.ts";

export type ChatCreditEnv = Record<string, string | undefined>;
export const CHAT_LOW_CREDIT_DEFAULT_USER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"] as const;
const KEY = /^VERTAL_CHAT_LOW_CREDIT_[A-Z0-9_]+$/;
const truthy = (v?: string) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());

export function expandChatCreditEnv(env: ChatCreditEnv): ChatCreditEnv {
  let cfg: unknown;
  try {
    cfg = JSON.parse((env.VERTAL_GPU_CONFIG ?? "").trim() || "null");
  } catch {
    return env;
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return env;
  const out: ChatCreditEnv = { ...env };
  for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
    if (!KEY.test(k) || (out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
  }
  return out;
}

export function isChatLowCreditEnabled(env: ChatCreditEnv, userId: string | null | undefined): boolean {
  if (!truthy(env.VERTAL_CHAT_LOW_CREDIT_ENABLED) || !userId) return false;
  const list = (env.VERTAL_CHAT_LOW_CREDIT_USER_IDS ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  const ids = list.length ? list : [...CHAT_LOW_CREDIT_DEFAULT_USER_IDS];
  return ids.includes("*") || ids.includes(userId.trim().toLowerCase());
}

function ratios(env: ChatCreditEnv): [number, number] {
  const n = (env.VERTAL_CHAT_LOW_CREDIT_PCTS ?? "").split(/[\s,;]+/).map(Number).filter((x) => Number.isFinite(x) && x > 0 && x < 100).sort((a, b) => b - a);
  return n.length >= 2 ? [n[0] / 100, n[1] / 100] : [0.2, 0.05];
}

const fmt = (n: number, pt: boolean) => new Intl.NumberFormat(pt ? "pt-BR" : "en-US", { maximumFractionDigits: 2 }).format(Math.max(0, Math.floor(n * 100) / 100));

/** Texto neutro da Vertal (sério e claro, como o aviso de crédito baixo aprovado em 26/11/2026). */
export function chatCreditNotice(state: LowCreditState, lang: string | null | undefined) {
  if (state.level === "ok") return null;
  const pt = (lang ?? "pt").toLowerCase().startsWith("pt");
  const bal = fmt(state.balance, pt);
  const text = state.level === "empty"
    ? (pt ? "Seus créditos acabaram. Os pedidos de IA ficam pausados até uma nova recarga; seus apps e dados continuam salvos." : "Your credits ran out. AI requests are paused until you top up; your apps and data stay saved.")
    : pt
      ? `Seus créditos estão acabando: restam ${bal}${state.pct !== null ? ` (cerca de ${state.pct}% da sua recarga)` : ""}. Recarregue para continuar sem interrupção.`
      : `Your credits are running low: ${bal} left${state.pct !== null ? ` (about ${state.pct}% of your top-up)` : ""}. Top up to keep going without interruption.`;
  return { level: state.level, text, cta: pt ? "Recarregar" : "Top up", balance: state.balance, pct: state.pct };
}

export function handleChatCredit(env: ChatCreditEnv, userId: string | null, c: { balance: number | null; reference: number | null } | null, lang: string | null) {
  if (!isChatLowCreditEnabled(env, userId)) return { status: 404, body: { error: "not_found" } };
  const state = lowCreditLevel(c?.balance ?? null, c?.reference ?? null, ratios(env));
  return { status: 200, body: { enabled: true, credit: chatCreditNotice(state, lang) } };
}
