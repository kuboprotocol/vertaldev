// Fuso IANA do navegador para a compra de domínio "compro pra você" (regra do Laércio, 05/12/2026 14:36: a moeda segue o
// país do cliente; o idioma NÃO decide a moeda). Módulo puro: sem Supabase, roda no navegador e no vitest (node).

/**
 * Fuso IANA do navegador (Intl.DateTimeFormat().resolvedOptions().timeZone). É o que acha o país (e a moeda) quando não há
 * cartão, cliente no Stripe nem geolocalização no pedido. O idioma do navegador NUNCA decide a moeda (regra 05/12/2026).
 */
export function browserTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Vibe Code e /builder: põe o fuso do navegador no corpo do pedido (`domainBuyTimeZone`), para a oferta "compro pra você"
 * sair na moeda do país mesmo sem geolocalização. Não sobrescreve um valor já posto. Devolve o mesmo objeto.
 */
export function domainBuyAttachTimeZone<T extends Record<string, unknown>>(payload: T, tz: string | undefined = browserTimeZone()): T {
  if (payload && typeof payload === 'object' && tz && payload.domainBuyTimeZone === undefined) (payload as Record<string, unknown>).domainBuyTimeZone = tz;
  return payload;
}
