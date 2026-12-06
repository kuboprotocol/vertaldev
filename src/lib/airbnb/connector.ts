// Conector Airbnb no catálogo de Conectores (módulo puro: o vite.config importa o catálogo).
// Quem vê o cartão: VITE_VERTAL_AIRBNB ligado no build E o servidor liberando a conta
// (VERTAL_AIRBNB_ENABLED + VERTAL_AIRBNB_USER_IDS; rota creative-router {tool:"airbnb_access"}).
// Falha fechada: carregando/erro = sem cartão. Não entra no catálogo público (/integracoes) nem no SEO de integrações.
import { BedDouble } from 'lucide-react'
import type { ConnectorConfig } from '../connectorsConfig'
import { AIRBNB_CONNECTOR_ROUTE, AIRBNB_CONNECTOR_SLUG } from './flags'

/** Cartão (inglês: as telas logadas são em inglês). Sem logo do Airbnb: só o nome, uso nominativo. */
export const airbnbConnector: ConnectorConfig = {
  name: 'Airbnb',
  slug: AIRBNB_CONNECTOR_SLUG,
  icon: BedDouble,
  color: '#A1A1AA',
  authType: 'manual',
  category: 'communication',
  badge: 'No sign-in needed',
  internalRoute: AIRBNB_CONNECTOR_ROUTE,
  description: 'Ask Vertal Chat for a place to stay and get Airbnb options with your dates, guests and budget.',
  longDescription:
    'Vertal Chat turns a request like "a whole place in Florianópolis for 2, Dec 20–27, under R$600 a night" into the exact Airbnb search, with your filters. It shows up to six stays when it can and always gives you the full search to open on Airbnb, where you check prices and book. No Airbnb account is needed and nothing is booked for you. Vertal is not affiliated with, sponsored by or endorsed by Airbnb, Inc.',
  features: ['No sign-in or key', 'Dates, guests, budget, type and amenities', 'Up to 6 stays in the chat', 'Opens the full search on Airbnb'],
  status: 'available',
  apiKeyLabel: '',
  apiKeyPlaceholder: '',
  apiKeyHelp: '',
  setupSteps: [],
}

export type AirbnbConnectorAccess = 'checking' | 'allowed' | 'hidden'

/** Catálogo /connectors: o cartão entra só com o servidor liberando. */
export function withAirbnbConnector<T extends { slug: string }>(list: T[], card: T, access: AirbnbConnectorAccess): T[] {
  const base = list.filter((c) => c.slug !== AIRBNB_CONNECTOR_SLUG)
  return access === 'allowed' ? [...base, card] : base
}
