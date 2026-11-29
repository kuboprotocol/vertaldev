// Dona Maria Pix: quais conectores a pessoa tem (só nomes e dica mascarada, via api_credentials_safe),
// qual ela escolheu para cobrar e a loja dela (tabela dona_maria_pix_stores, migração proposta).
// Sem a migração aplicada, a escolha fica no aparelho (localStorage) e a loja fica sem id.
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '@/integrations/supabase/client'
import { useAuth } from '@/hooks/useAuth'
import {
  DONA_MARIA_PAYMENT_PROVIDERS,
  choosePaymentProvider,
  isPaymentProvider,
  type DonaMariaPaymentProvider,
  type DonaMariaProduct,
} from '@/lib/donaMariaPix/config'
// SniperPay: principal quando o servidor libera (VERTAL_SNIPERPAY_*); loja que escolhe SniperPay guarda null (= padrão).
import { useSniperPayAccess } from '@/lib/sniperpay/config'
import { toDbStoreProvider } from '../../supabase/functions/_shared/sniperpay'

const STORES = 'dona_maria_pix_stores' as never
const PREF_KEY = 'dona-maria-pix-provider'
/** Conectores que a tela mostra: pagamento (escolha da pessoa) e publicação que já existe no Vertal. */
export const DM_CONNECTOR_SLUGS = [...DONA_MARIA_PAYMENT_PROVIDERS, 'cloudflare'] as const

export interface DmConnectorState {
  slug: string
  connected: boolean
  /** Dica mascarada (ex.: sk_t••••1234). Nunca a chave. */
  hint?: string
}

/** Chave de teste pela dica mascarada (só a Stripe dá para saber pelos 4 primeiros caracteres). */
export function isTestHint(slug: string, hint?: string | null): boolean {
  if (slug === 'sniperpay') return !!hint && /^sp_t/.test(hint)
  return slug === 'stripe' && !!hint && /^(sk|rk)_t/.test(hint)
}

function readPref(): DonaMariaPaymentProvider | null {
  try {
    const v = window.localStorage.getItem(PREF_KEY)
    return isPaymentProvider(v) ? v : null
  } catch {
    return null
  }
}

export function useDonaMariaPix() {
  const { user } = useAuth()
  const sniperpayOn = useSniperPayAccess().state === 'enabled'
  const [connectors, setConnectors] = useState<DmConnectorState[]>(DM_CONNECTOR_SLUGS.map((slug) => ({ slug, connected: false })))
  const [preferred, setPreferred] = useState<DonaMariaPaymentProvider | null>(() => readPref())
  const [storeId, setStoreId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    if (!user) return
    setLoading(true)
    try {
      const { data } = await supabase
        .from('api_credentials_safe')
        .select('connector_slug, masked_hint')
        .in('connector_slug', [...DM_CONNECTOR_SLUGS])
      const rows = (data ?? []) as Array<{ connector_slug: string | null; masked_hint: string | null }>
      setConnectors(DM_CONNECTOR_SLUGS.map((slug) => {
        const row = rows.find((r) => r.connector_slug === slug)
        return { slug, connected: !!row, ...(row?.masked_hint ? { hint: row.masked_hint } : {}) }
      }))

      // Loja da pessoa (uma por conta). Tabela ausente = migração não aplicada: segue sem loja.
      const { data: store, error } = await supabase.from(STORES).select('id, payment_provider').eq('user_id', user.id).maybeSingle()
      if (!error) {
        let row = store as { id: string; payment_provider: string | null } | null
        if (!row) {
          const ins = await supabase.from(STORES).insert({ user_id: user.id } as never).select('id, payment_provider').single()
          row = (ins.data as typeof row) ?? null
        }
        if (row) {
          setStoreId(row.id)
          if (isPaymentProvider(row.payment_provider)) setPreferred(row.payment_provider)
        }
      }
    } finally {
      setLoading(false)
    }
  }, [user])

  useEffect(() => {
    void load()
  }, [load])

  const connectedSlugs = connectors.filter((c) => c.connected).map((c) => c.slug)
  /** Conector que a loja vai usar agora (escolha da pessoa se estiver conectado). */
  const provider = choosePaymentProvider(connectedSlugs, preferred, { sniperpay: sniperpayOn })

  const choose = useCallback(async (p: DonaMariaPaymentProvider) => {
    setPreferred(p)
    try {
      window.localStorage.setItem(PREF_KEY, p)
    } catch {
      // aparelho sem armazenamento: vale só nesta visita
    }
    if (storeId) await supabase.from(STORES).update({ payment_provider: toDbStoreProvider(p) } as never).eq('id', storeId)
  }, [storeId])

  /** Salva o catálogo que o agente mandou no prompt do app (o preço cobrado vem daqui). */
  const saveCatalog = useCallback(async (catalog: { storeName: string; products: DonaMariaProduct[] }) => {
    if (!storeId) return false
    const { error } = await supabase
      .from(STORES)
      .update({
        products: catalog.products,
        ...(catalog.storeName ? { name: catalog.storeName } : {}),
        ...(provider ? { payment_provider: toDbStoreProvider(provider) } : {}),
      } as never)
      .eq('id', storeId)
    return !error
  }, [storeId, provider])

  return { connectors, connectedSlugs, preferred, provider, storeId, loading, reload: load, choose, saveCatalog, sniperpayOn }
}
