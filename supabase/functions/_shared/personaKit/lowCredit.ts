// Persona Kit · nível de crédito baixo (genérico, lógica pura). Usado pela LOUCA e reutilizável por qualquer persona do
// Vertal Chat / Vibe Code: nível pelo saldo existente (subscriptions) e pela recarga de referência. Não cobra nada.

export type LowCreditLevel = "ok" | "low" | "critical" | "empty";

export interface LowCreditState {
  level: LowCreditLevel;
  balance: number;
  reference: number;
  pct: number | null;
}

/**
 * Nível pelo saldo e pela recarga de referência ("o que ele costuma colocar"): ≤ 20% → low, ≤ 5% → critical,
 * ≤ 0 → empty. Sem referência conhecida, só o zero conta. Saldo desconhecido → ok (nunca assusta à toa).
 */
export function lowCreditLevel(balance: number | null, reference: number | null, ratios: [number, number] = [0.2, 0.05]): LowCreditState {
  if (balance === null || !Number.isFinite(balance)) return { level: "ok", balance: 0, reference: 0, pct: null };
  const ref = reference && Number.isFinite(reference) && reference > 0 ? reference : 0;
  const pct = ref ? Math.max(0, Math.round((balance / ref) * 100)) : null;
  if (balance <= 0) return { level: "empty", balance, reference: ref, pct };
  if (!ref) return { level: "ok", balance, reference: 0, pct: null };
  if (balance <= ref * ratios[1]) return { level: "critical", balance, reference: ref, pct };
  if (balance <= ref * ratios[0]) return { level: "low", balance, reference: ref, pct };
  return { level: "ok", balance, reference: ref, pct };
}

/**
 * Recarga de referência: a maior entrada positiva dos últimos 30 dias que não seja devolução/recompensa pequena
 * (créditos do plano, compra, bônus), ou o limite do plano quando não há nenhuma.
 */
export function referenceTopUp(entries: Array<{ delta: number; reason?: string | null }>, planLimit: number | null): number | null {
  const real = entries
    .filter((e) => Number.isFinite(e.delta) && e.delta > 0)
    .filter((e) => !/^(refund:|reward:)/i.test(String(e.reason ?? "")))
    .map((e) => e.delta);
  if (real.length) return Math.max(...real);
  return planLimit && planLimit > 0 ? planLimit : null;
}
