/**
 * Conector Airbnb · flag do front (cartão em Conectores, página /connectors/airbnb e volta do cadastro da landing).
 * VITE_VERTAL_AIRBNB=true liga no build. Quem vê de fato o cartão é decidido pelo SERVIDOR
 * (VERTAL_AIRBNB_ENABLED + VERTAL_AIRBNB_USER_IDS no VERTAL_GPU_CONFIG, rota creative-router {tool:"airbnb_access"}).
 * Desligada (padrão) = nenhum cartão, nenhuma rota nova. A ferramenta do chat depende só do servidor.
 * Doc: docs/AIRBNB-CONECTOR.md
 */
export const AIRBNB_CONNECTOR_SLUG = 'airbnb'
export const AIRBNB_CONNECTOR_ROUTE = '/connectors/airbnb'
/** Vertal Chat (onde a busca roda). A landing pública manda o cadastro de volta para cá. */
export const AIRBNB_CHAT_ROUTE = '/creative/chat'

type Env = Record<string, string | boolean | undefined>

export function isAirbnbConnectorEnabled(env: Env = (import.meta as { env?: Env }).env ?? {}): boolean {
  return /^(1|true|yes|on|sim)$/i.test(String(env?.VITE_VERTAL_AIRBNB ?? '').trim())
}

/** /auth?redirect=… aceita voltar para o Vertal Chat vindo da landing do Airbnb (só com a flag ligada). */
export function isAirbnbRedirect(path: string, env?: Env): boolean {
  if (!isAirbnbConnectorEnabled(env)) return false
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) return false
  return path === AIRBNB_CHAT_ROUTE || path.startsWith(`${AIRBNB_CHAT_ROUTE}?`)
}
