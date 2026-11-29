// O que o botão "Connect <nome>" da página /connectors/:slug faz.
//
// Bug (2026-11-29): para conectores sem OAuth próprio (ex.: AbacatePay, por chave de API) o botão
// esperava 2 s, mostrava "connected" e gravava "connected (simulated)" no histórico, mas nada era
// salvo: ao recarregar, voltava a "Not connected". Agora conector por chave vai para a página de
// configuração (onde a chave é salva cifrada de verdade) e o resto avisa que ainda não conecta daqui.
import type { ConnectorConfig } from './connectorsConfig'

export type ConnectAction = 'coming_soon' | 'github' | 'setup' | 'stripe' | 'unavailable'

export function connectorConnectAction(
  c: Pick<ConnectorConfig, 'slug' | 'status' | 'authType'> & { fluxosApp?: string },
): ConnectAction {
  if (c.status === 'coming_soon') return 'coming_soon'
  if (c.slug === 'github') return 'github'
  if (c.fluxosApp) return 'setup'
  if (c.slug === 'stripe') return 'stripe'
  if (c.authType === 'api_key') return 'setup'
  return 'unavailable'
}
