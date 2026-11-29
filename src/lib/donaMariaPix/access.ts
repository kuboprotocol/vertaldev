// Dona Maria Pix: quem pode ver a subpágina, o cartão e o conector AbacatePay.
// O build (VITE_DONA_MARIA_PIX) só põe o código no site; quem decide é o SERVIDOR
// (DONA_MARIA_PIX_ENABLED + DONA_MARIA_PIX_USER_IDS; vazia = só o Laércio), na rota
// POST /functions/v1/dona-maria-pix/access. Falha fechada: carregando, erro ou negado = nada aparece.
import { useEffect, useState } from 'react'
import { supabase } from '@/integrations/supabase/client'
import { ABACATEPAY_SLUG, isDonaMariaPixEnabled } from './config'

export type DmAccess = 'checking' | 'allowed' | 'denied'

const cache = new Map<string, Promise<boolean>>()

export function resetDonaMariaPixAccessCache(): void {
  cache.clear()
}

export async function fetchDonaMariaPixAccess(fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  const uid = data.session?.user?.id
  if (!token || !uid) return false
  let p = cache.get(uid)
  if (!p) {
    const base = String(import.meta.env.VITE_SUPABASE_URL ?? '').replace(/\/+$/, '')
    p = fetchImpl(`${base}/functions/v1/dona-maria-pix/access`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: '{}',
    })
      .then(async (r) => r.ok && (await r.json().catch(() => ({})) as { allowed?: unknown }).allowed === true)
      .catch(() => false)
    cache.set(uid, p)
    p.then((ok) => { if (!ok) cache.delete(uid) })
  }
  return p
}

/** 'allowed' só com o build ligado E o servidor liberando esta conta. */
export function useDonaMariaPixAccess(enabledOverride?: boolean): DmAccess {
  const buildOn = isDonaMariaPixEnabled()
  const [state, setState] = useState<DmAccess>(() =>
    enabledOverride === true ? 'allowed' : enabledOverride === false || !buildOn ? 'denied' : 'checking',
  )
  useEffect(() => {
    if (enabledOverride !== undefined || !buildOn) return
    let alive = true
    fetchDonaMariaPixAccess()
      .then((ok) => alive && setState(ok ? 'allowed' : 'denied'))
      .catch(() => alive && setState('denied'))
    return () => { alive = false }
  }, [enabledOverride, buildOn])
  return state
}

/** Catálogo /connectors: o cartão AbacatePay só entra para quem o servidor libera. */
export function withDonaMariaPixConnectors<T extends { slug: string }>(list: T[], extra: T[], access: DmAccess): T[] {
  const base = list.filter((c) => c.slug !== ABACATEPAY_SLUG)
  return access === 'allowed' ? [...base, ...extra.filter((c) => c.slug === ABACATEPAY_SLUG)] : base
}
