// Vertal Shorts (creative-video, modo padrão): decide se o roteiro gerado é entregável.
// Módulo puro, testado no Vitest. Regra (2026-12-07): roteiro vazio/só espaços/curto demais = falha
// ("script_generation_failed"), a função responde 502 e o withRefundOnFailure devolve os créditos.

export const SHORTS_MIN_SCRIPT_CHARS = 40;

export type ShortsOutcome = { ok: true; script: string } | { ok: false; error: "script_generation_failed" };

export function shortsOutcome(script: unknown): ShortsOutcome {
  const s = typeof script === "string" ? script.trim() : "";
  if (s.length < SHORTS_MIN_SCRIPT_CHARS) return { ok: false, error: "script_generation_failed" };
  return { ok: true, script: s };
}
