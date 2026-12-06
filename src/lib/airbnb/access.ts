// Conector Airbnb: quem vê o cartão e a página (o servidor decide: creative-router {tool:"airbnb_access"}).
// Flag do build desligada = nem pergunta ao servidor. Falha fechada: carregando/erro = escondido.
import { useEffect, useState } from 'react'
import { supabase } from '@/integrations/supabase/client'
import { isAirbnbConnectorEnabled } from './flags'
import type { AirbnbConnectorAccess } from './connector'

export interface AirbnbAccessInfo {
  access: AirbnbConnectorAccess
  mode?: 'read' | 'link'
  credits?: number
}

let cached: Promise<AirbnbAccessInfo> | null = null

export async function fetchAirbnbAccess(): Promise<AirbnbAccessInfo> {
  if (!isAirbnbConnectorEnabled()) return { access: 'hidden' }
  if (!cached) {
    cached = supabase.functions
      .invoke('creative-router', { body: { tool: 'airbnb_access' } })
      .then(({ data, error }) => {
        const d = (data ?? {}) as { enabled?: unknown; mode?: unknown; credits?: unknown }
        if (error || d.enabled !== true) return { access: 'hidden' as const }
        return {
          access: 'allowed' as const,
          mode: d.mode === 'link' ? ('link' as const) : ('read' as const),
          ...(typeof d.credits === 'number' ? { credits: d.credits } : {}),
        }
      })
      .catch(() => ({ access: 'hidden' as const }))
    cached.then((a) => { if (a.access !== 'allowed') cached = null })
  }
  return cached
}

export function useAirbnbAccess(): AirbnbAccessInfo {
  const [s, setS] = useState<AirbnbAccessInfo>({ access: isAirbnbConnectorEnabled() ? 'checking' : 'hidden' })
  useEffect(() => {
    if (!isAirbnbConnectorEnabled()) return
    let alive = true
    fetchAirbnbAccess().then((a) => alive && setS(a)).catch(() => alive && setS({ access: 'hidden' }))
    return () => { alive = false }
  }, [])
  return s
}
