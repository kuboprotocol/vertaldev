import { supabase } from '@/integrations/supabase/client'

export type EcosystemAccess = { vertal_id: boolean; gitmoon: boolean; gitmoon_url?: string | null; gitmoon_connector?: boolean }

/** O que esta conta pode ver do ecossistema (decidido no servidor; nada de e-mails no bundle). */
export async function fetchEcosystemAccess(): Promise<EcosystemAccess> {
  // chamada como método (mantém o this do cliente); a RPC ainda não está nos tipos gerados
  const client = supabase as unknown as { rpc: (fn: string) => Promise<{ data: unknown; error: unknown }> }
  const { data, error } = await client.rpc('vertal_ecosystem_access')
  if (error || !data || typeof data !== 'object') return { vertal_id: false, gitmoon: false, gitmoon_connector: false }
  const d = data as Record<string, unknown>
  return {
    vertal_id: d.vertal_id === true,
    gitmoon: d.gitmoon === true,
    gitmoon_url: typeof d.gitmoon_url === 'string' ? d.gitmoon_url : null,
    gitmoon_connector: d.gitmoon_connector === true,
  }
}
