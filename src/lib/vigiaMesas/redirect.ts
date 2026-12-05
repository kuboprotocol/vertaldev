// Vigia de Mesas · volta para a ferramenta depois do cadastro/login
// (landing "câmera com IA para restaurante" → /auth?redirect=/creative/vigia-mesas&mode=signup).
// Módulo mínimo para a tela de login: só a rota da ferramenta (com ?lang=…), nada externo.
import { isVigiaMesasEnabled, VIGIA_MESAS_ROUTE } from './flags'

type Env = Record<string, string | boolean | undefined>

export function isVigiaMesasRedirect(p: string, env?: Env): boolean {
  if (!(env ? isVigiaMesasEnabled(env) : isVigiaMesasEnabled())) return false
  return p === VIGIA_MESAS_ROUTE || p.startsWith(`${VIGIA_MESAS_ROUTE}?`)
}
