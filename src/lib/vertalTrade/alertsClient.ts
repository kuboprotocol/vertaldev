// Avisos do Vertal Trade AI no Vertal Chat (Fase 3, flag VERTAL_TRADE_ALERTS no servidor).
// SÓ AVISO: este cliente só chama "alerts_check" (leitura + aviso). Nunca chama propose/approve/report.
import { useEffect, useState } from 'react'
import { callTrade } from './client'

export interface TradeNotice { alert_id: string; asset: string; message: string; created_at: string; action: 'notify_only' }

/** Ops que este cliente pode chamar — conferido em teste (nenhuma executa nada). */
export const ALERTS_CLIENT_OPS = ['status', 'alerts_check'] as const
export const ALERTS_POLL_MS = 10 * 60_000
const SEEN_KEY = 'vertal-trade-notices-seen'

let flagCache: Promise<boolean> | null = null
export function resetTradeAlertsCache(): void { flagCache = null }

export function useTradeAlertNotices(enabled: boolean, lang: 'pt' | 'en' | 'es' = 'pt') {
  const [notices, setNotices] = useState<TradeNotice[]>([])
  const [seenAt, setSeenAt] = useState<string>(() => { try { return localStorage.getItem(SEEN_KEY) ?? '' } catch { return '' } })
  useEffect(() => {
    if (!enabled) return
    let alive = true
    let timer: ReturnType<typeof setInterval> | null = null
    if (!flagCache) flagCache = callTrade<{ phase3?: { alerts?: boolean } }>('status').then((r) => !!(r.ok && r.data?.phase3?.alerts))
    const tick = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      const r = await callTrade<{ notifications?: TradeNotice[] }>('alerts_check', { lang })
      if (!alive || !r.ok) return
      const fresh = (r.data?.notifications ?? []).filter((n) => n.action === 'notify_only')
      if (fresh.length) setNotices((prev) => [...fresh, ...prev].slice(0, 20))
    }
    void flagCache.then((on) => {
      if (!on || !alive) return
      void tick()
      timer = setInterval(() => void tick(), ALERTS_POLL_MS)
    })
    return () => { alive = false; if (timer) clearInterval(timer) }
  }, [enabled, lang])
  const unread = notices.filter((n) => !seenAt || n.created_at > seenAt)
  const markSeen = () => {
    const now = new Date().toISOString()
    setSeenAt(now)
    try { localStorage.setItem(SEEN_KEY, now) } catch { /* sem armazenamento: só nesta sessão */ }
  }
  return { notices, unread, markSeen }
}
