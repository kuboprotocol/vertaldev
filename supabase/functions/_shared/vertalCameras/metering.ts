// Vertal Câmeras · medição por minuto e débito aos poucos. Módulo puro.
//
// Sem tabela nova: o navegador manda o uso ACUMULADO da sessão (minutos por tipo, sempre crescendo).
// O servidor calcula quanto a sessão deve no total, em micro-créditos, e debita 1 crédito inteiro por vez
// com chave de idempotência `vcam-<sessão>-c<n>` (a RPC execute_atomic_credit_deduction só aceita inteiros
// e devolve "replayed" se a chave já foi usada). Repetir o mesmo tique nunca cobra duas vezes.
// Limite honesto: a gravação é local, então os minutos vêm do navegador (confiança, como o relógio do app).
import { type CameraPrices, MICRO } from "./config.ts";

export type MeterKind = "live" | "record_video" | "record_audio" | "record_both" | "map";
export const METER_KINDS: MeterKind[] = ["live", "record_video", "record_audio", "record_both", "map"];

/** Minutos acumulados por tipo, somando todas as câmeras da sessão (2 câmeras × 10 min = 20). */
export type MeterUsage = Partial<Record<MeterKind, number>>;

const PRICE_KEY: Record<MeterKind, keyof CameraPrices> = {
  live: "live_per_min",
  record_video: "record_video_per_min",
  record_audio: "record_audio_per_min",
  record_both: "record_both_per_min",
  map: "map_per_min",
};

/** Teto de minutos por sessão (24 h × 16 câmeras): bloqueia números absurdos vindos do cliente. */
export const MAX_SESSION_MINUTES = 24 * 60 * 16;
/** Créditos inteiros debitados no máximo por tique (o resto fica para o próximo). */
export const MAX_DEBITS_PER_TICK = 20;

export function cleanUsage(raw: unknown): MeterUsage {
  const out: MeterUsage = {};
  if (!raw || typeof raw !== "object") return out;
  for (const k of METER_KINDS) {
    const n = Number((raw as Record<string, unknown>)[k]);
    if (Number.isFinite(n) && n > 0) out[k] = Math.min(n, MAX_SESSION_MINUTES);
  }
  return out;
}

/** Total devido pela sessão até agora, em micro-créditos (arredondado para baixo). */
export function owedMicro(prices: CameraPrices, usage: MeterUsage): number {
  let total = 0;
  for (const k of METER_KINDS) total += (usage[k] ?? 0) * prices[PRICE_KEY[k]] * MICRO;
  return Math.floor(total + 1e-6);
}

export interface TickPlan {
  owedMicro: number;
  /** Créditos inteiros devidos no total (floor). */
  owedWhole: number;
  /** Índices de crédito a debitar agora (1-based), cada um com sua chave. */
  debitIndexes: number[];
  /** Fração ainda acumulando (micro), ex.: 0,4 crédito = 400000. */
  pendingMicro: number;
}

/**
 * Planeja o tique. `chargedWhole` = quantos créditos o cliente diz que já foram debitados nesta sessão
 * (só otimização: se mentir para menos, as chaves repetidas voltam como "replayed" e nada é cobrado de novo).
 */
export function planTick(prices: CameraPrices, usage: MeterUsage, chargedWhole: number): TickPlan {
  const micro = owedMicro(prices, usage);
  const whole = Math.floor(micro / MICRO);
  const from = Math.max(0, Math.floor(Number(chargedWhole) || 0));
  const debitIndexes: number[] = [];
  for (let i = from + 1; i <= whole && debitIndexes.length < MAX_DEBITS_PER_TICK; i++) debitIndexes.push(i);
  return { owedMicro: micro, owedWhole: whole, debitIndexes, pendingMicro: micro - whole * MICRO };
}

export const debitKey = (sessionId: string, index: number) => `vcam-${sessionId}-c${index}`;
export const callKey = (requestId: string) => `vcam-call-${requestId}`;

/** Créditos de um pedido avulso (descrever, transcrever, e-mail). Frações sobem para 1 inteiro. */
export function callCredits(prices: CameraPrices, kind: "describe" | "transcribe" | "email", minutes = 0): number {
  const raw = kind === "describe" ? prices.describe
    : kind === "email" ? prices.email
    : Math.max(1, Math.ceil(Math.max(minutes, 0))) * prices.transcribe_per_min;
  return raw <= 0 ? 0 : Math.max(1, Math.ceil(raw - 1e-9));
}

/** Estimativa para a tela: por hora, por dia (horas abertas) e por mês de 30 dias, por câmera. */
export function estimate(prices: CameraPrices, kind: MeterKind, hoursPerDay = 12) {
  const perMin = prices[PRICE_KEY[kind]];
  const perHour = perMin * 60;
  return { perMin, perHour, perDay: perHour * hoursPerDay, perMonth: perHour * hoursPerDay * 30 };
}

export type TickDecision =
  | { action: "continue"; lowBalance: boolean }
  | { action: "stop"; reason: "low_balance" | "insufficient_credits" | "not_allowed" };

/** Depois de debitar: para com aviso quando o saldo caiu abaixo do mínimo. Saldo desconhecido = segue. */
export function decideAfterTick(balance: number | null, stopBelow: number, failedInsufficient: boolean): TickDecision {
  if (failedInsufficient) return { action: "stop", reason: "insufficient_credits" };
  if (balance === null) return { action: "continue", lowBalance: false };
  if (balance < stopBelow) return { action: "stop", reason: "low_balance" };
  return { action: "continue", lowBalance: balance < stopBelow * 5 };
}
