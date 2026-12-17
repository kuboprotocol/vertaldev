/**
 * Interruptor do Input Universal (UNIVERSAL_INPUT). Ligado por padrão; VITE_VERTAL_UNIVERSAL_INPUT=false esconde
 * o Input Universal e o Painel Criativo volta a ser exatamente o de antes (as ferramentas não mudam em nenhum caso).
 */
export function universalInputEnabled(env: Record<string, unknown> = (import.meta as { env?: Record<string, unknown> }).env ?? {}): boolean {
  const v = String(env.VITE_VERTAL_UNIVERSAL_INPUT ?? '').trim().toLowerCase();
  return !(v === 'false' || v === '0' || v === 'off');
}
