// Maria Pay: quem vê o cartão (servidor decide: POST /functions/v1/dona-maria-pix/sniperpay-access).
// Falha fechada: carregando/erro = sem cartão.
import { useEffect, useState } from 'react'
import { supabase } from '@/integrations/supabase/client'
import type { SniperPayAccess } from './config'

export type { SniperPayAccess }

let cached: Promise<SniperPayAccess> | null = null
export function resetSniperPayAccessCache(): void {
  cached = null
}

export async function fetchSniperPayAccess(fetchImpl: typeof fetch = fetch): Promise<SniperPayAccess> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return { state: 'disabled' }
  if (!cached) {
    const base = String(import.meta.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '')
    cached = fetchImpl(`${base}/functions/v1/dona-maria-pix/sniperpay-access`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: '{}',
    })
      .then(async (r) => {
        const j = (r.ok ? await r.json().catch(() => ({})) : {}) as { enabled?: unknown; connected?: unknown; test_mode?: unknown }
        return j.enabled === true
          ? { state: 'enabled' as const, connected: j.connected === true, ...(typeof j.test_mode === 'boolean' ? { testMode: j.test_mode } : {}) }
          : { state: 'disabled' as const }
      })
      .catch(() => ({ state: 'disabled' as const }))
    cached.then((a) => { if (a.state !== 'enabled') cached = null })
  }
  return cached
}

export function useSniperPayAccess(override?: SniperPayAccess): SniperPayAccess {
  const [s, setS] = useState<SniperPayAccess>(override ?? { state: 'checking' })
  useEffect(() => {
    if (override) return
    let alive = true
    fetchSniperPayAccess().then((a) => alive && setS(a)).catch(() => alive && setS({ state: 'disabled' }))
    return () => { alive = false }
  }, [override])
  return s
}

