// Vertal Trade AI · Fase 5 · avisos do navegador (opt-in). Só aviso: nunca cria, aprova, assina ou envia operação.
import { useEffect } from 'react'
import { callTrade } from './client'
import type { TradeLang } from './i18n'

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any

const SEEN_KEY = 'vt-notices-seen'

/** Enquanto o /trade estiver aberto: busca os avisos a cada 5 min e mostra os novos como notificação do navegador. */
export function useBrowserNotices(lang: TradeLang, enabled: boolean) {
  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') return
    let alive = true
    const tick = async () => {
      const r = await callTrade<Any>('alerts_list', { lang })
      if (!alive || !r.ok) return
      const seen = Number(localStorage.getItem(SEEN_KEY) ?? 0)
      const fresh = ((r.data?.notifications ?? []) as Array<{ message: string; created_at: string }>).filter((n) => Date.parse(n.created_at) > seen)
      for (const n of fresh.slice(0, 3)) new Notification('Vertal Trade AI', { body: n.message, tag: `vt-${n.created_at}` })
      if (fresh.length) localStorage.setItem(SEEN_KEY, String(Math.max(...fresh.map((n) => Date.parse(n.created_at)))))
    }
    void tick()
    const id = window.setInterval(tick, 5 * 60_000)
    return () => { alive = false; window.clearInterval(id) }
  }, [lang, enabled])
}

