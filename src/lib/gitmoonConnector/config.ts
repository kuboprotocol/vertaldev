// GitMoon no catálogo de Conectores (módulo puro: o vite.config importa o catálogo).
// Quem vê o cartão: o SERVIDOR decide (vertal_ecosystem_config 'gitmoon_connector', RPC vertal_ecosystem_access).
// Falha fechada: carregando/erro = sem cartão. Docs: docs/GITMOON-CONECTOR.md
import { GitBranch } from 'lucide-react'
import type { ConnectorConfig } from '../connectorsConfig'
import { GITMOON_CONNECTOR_SLUG } from '../../../supabase/functions/_shared/gitmoonConnector'

export { GITMOON_CONNECTOR_SLUG }

/** Cartão do conector (inglês: as telas logadas são em inglês; o catálogo pt-BR não o lista). */
export const gitmoonConnector: ConnectorConfig = {
  name: 'GitMoon',
  slug: GITMOON_CONNECTOR_SLUG,
  icon: GitBranch,
  logoUrl: '/connectors/gitmoon.png',
  color: '#7C5CFF',
  authType: 'oauth',
  category: 'development',
  pinned: true,
  badge: 'Connected · automatic',
  internalRoute: `/connectors/${GITMOON_CONNECTOR_SLUG}`,
  description: 'Every app you save is kept on GitMoon as a private repository. Nothing to set up.',
  longDescription:
    'GitMoon is the code home of the Vertal ecosystem. Your Vertal account already works there, so each app you save in Vertal Dev becomes a private GitMoon repository, with one commit per saved version. GitHub stays optional.',
  features: ['Automatic, no setup', 'One private repository per app', 'One commit per saved version', '2,500 free tokens'],
  status: 'available',
  apiKeyLabel: '',
  apiKeyPlaceholder: '',
  apiKeyHelp: '',
  setupSteps: [],
}

export type GitMoonConnectorAccess = 'checking' | 'allowed' | 'hidden'

/** Catálogo /connectors: o cartão GitMoon entra (fixado no topo) só com o servidor liberando. */
export function withGitMoonConnector<T extends { slug: string }>(list: T[], card: T, access: GitMoonConnectorAccess): T[] {
  const base = list.filter((c) => c.slug !== GITMOON_CONNECTOR_SLUG)
  return access === 'allowed' ? [card, ...base] : base
}
