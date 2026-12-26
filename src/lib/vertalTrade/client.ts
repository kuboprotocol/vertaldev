// Cliente do Vertal Trade AI: fala com a ação "trade_ai" da edge function vertal-code-ai (sem função nova).
import { useEffect, useState } from 'react'
import { supabase } from '@/integrations/supabase/client'
import { functionUrl } from '@/lib/vertalCodeAi/client'
import { isVertalTradeEnabled } from './config'

export interface TradeCall<T> { ok: boolean; data?: T; status: number; error?: string }

export async function callTrade<T>(op: string, payload: Record<string, unknown> = {}, fetchImpl: typeof fetch = fetch): Promise<TradeCall<T>> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return { ok: false, status: 401, error: 'not_signed_in' }
  try {
    const r = await fetchImpl(functionUrl(), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, action: 'trade_ai', op }),
    })
    const d = (await r.json().catch(() => ({}))) as Record<string, unknown>
    if (!r.ok) return { ok: false, status: r.status, error: String(d.error ?? 'request_failed') }
    return { ok: true, status: r.status, data: d as T }
  } catch {
    return { ok: false, status: 0, error: 'network_error' }
  }
}

export type TradeAccess = 'checking' | 'allowed' | 'denied'
let cached: Promise<boolean> | null = null
export function resetTradeAccessCache(): void { cached = null }

/** 'allowed' só com VITE_VERTAL_TRADE ligado E o servidor liberando este usuário. Falha fechada. */
export function useVertalTradeAccess(enabledOverride?: boolean): TradeAccess {
  const buildOn = isVertalTradeEnabled()
  const [s, set] = useState<TradeAccess>(enabledOverride === true ? 'allowed' : enabledOverride === false || !buildOn ? 'denied' : 'checking')
  useEffect(() => {
    if (enabledOverride !== undefined || !buildOn) return
    let alive = true
    if (!cached) cached = callTrade<{ enabled: boolean }>('status').then((r) => !!(r.ok && r.data?.enabled))
    cached.then((v) => { if (!v) cached = null; if (alive) set(v ? 'allowed' : 'denied') }).catch(() => alive && set('denied'))
    return () => { alive = false }
  }, [enabledOverride, buildOn])
  return s
}

/** MetaMask na Base Sepolia: troca de rede e, se ela não existir na carteira, pede para adicionar. */
export async function ensureBaseSepolia(p: { request(a: { method: string; params?: unknown[] }): Promise<unknown> }): Promise<void> {
  const id = '0x14a34' // 84532
  const cur = String(await p.request({ method: 'eth_chainId' })).toLowerCase()
  if (cur === id) return
  try {
    await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: id }] })
  } catch (e) {
    if ((e as { code?: number })?.code !== 4902) throw e
    await p.request({ method: 'wallet_addEthereumChain', params: [{ chainId: id, chainName: 'Base Sepolia', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: ['https://sepolia.base.org'], blockExplorerUrls: ['https://sepolia.basescan.org'] }] })
  }
}

export const fmtUsd = (n: number | null | undefined, locale = 'pt-BR') =>
  n === null || n === undefined || !Number.isFinite(n) ? '—' : new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD', maximumFractionDigits: n < 1 ? 6 : 2 }).format(n)
export const fmtPct = (n: number | null | undefined, digits = 2) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : `${(n * 100).toFixed(digits)}%`)
