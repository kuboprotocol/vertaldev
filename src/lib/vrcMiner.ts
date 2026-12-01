// Simulador Miner (VRC). Os cálculos oficiais ficam no Postgres (migração 20261201100000,
// funções reward_engine_summary e reward_engine_convert). Aqui só formatação e regra de troca
// para a interface. VRC é token de simulação: sem valor de mercado e sem resgate em dinheiro.

export interface VrcToday {
  day: string;
  plan: string;
  tasks: number;
  music: number;
  video: number;
  node: boolean;
  games: number;
  presence_seconds: number;
  violation: boolean;
  penalty: number;
  base_vrc: number;
  bonus: number;
  multiplier: number;
  raw_vrc: number;
  user_cap_vrc: number;
  amount_vrc: number;
}

export interface VrcHistoryDay {
  day: string;
  amount_vrc: number;
  base_vrc: number;
  multiplier: number;
  global_capped: boolean;
}

export interface VrcSummary {
  balance_vrc: number;
  balance_credits_equivalent: number;
  vrc_per_credit: number;
  min_credits: number;
  conversion_enabled: boolean;
  today: VrcToday;
  history: VrcHistoryDay[];
}

/** Número inteiro de créditos que o saldo cobre (1.000 VRC = 1 crédito, sem fração). */
export function creditsFromVrc(vrc: number, perCredit: number): number {
  if (!Number.isFinite(vrc) || !Number.isFinite(perCredit) || perCredit <= 0) return 0;
  return Math.max(0, Math.floor(vrc / perCredit));
}

/** Tempo no app hoje, em minutos (inteiro para exibir). */
export function presenceMinutes(seconds: number): number {
  return Math.max(0, Math.floor(seconds / 60));
}

export function formatVrc(vrc: number): string {
  return Math.max(0, Math.round(vrc)).toLocaleString('en-US');
}

export type ConvertCheck = { ok: true } | { ok: false; reason: 'disabled' | 'below_minimum' | 'insufficient' };

/** Checagem local da troca. O servidor refaz a mesma checagem; isto só evita pedido inútil. */
export function checkConversion(summary: VrcSummary, credits: number): ConvertCheck {
  if (!summary.conversion_enabled) return { ok: false, reason: 'disabled' };
  if (!Number.isInteger(credits) || credits < summary.min_credits) return { ok: false, reason: 'below_minimum' };
  if (credits * summary.vrc_per_credit > summary.balance_vrc) return { ok: false, reason: 'insufficient' };
  return { ok: true };
}
