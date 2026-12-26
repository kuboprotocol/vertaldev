// "Voltar pra LOUCA" no Vibe Code: aparece só quando o dono chegou pela LOUCA (/vibe-code?…&from=louca) e a rota
// /louca existe neste build. Mesma aba (o APK da LOUCA é uma WebView, sem pop-up). Fica até ele voltar ou fechar a aba.
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { isLoucaEnabled, LOUCA_ROUTE } from '@/lib/louca/config'
import { LOUCA_FROM_PARAM, LOUCA_FROM_VALUE } from '@/lib/louca/vibe'
import { loucaVibeUi } from '../../../supabase/functions/_shared/louca/vibe'

const KEY = 'vertal.louca.back'

export function cameFromLouca(search: string, stored: string | null): boolean {
  return new URLSearchParams(search).get(LOUCA_FROM_PARAM) === LOUCA_FROM_VALUE || stored === '1'
}

export function LoucaBackBar({ enabled = isLoucaEnabled() }: { enabled?: boolean }) {
  const { search } = useLocation()
  const [show, setShow] = useState(false)
  useEffect(() => {
    if (!enabled) return
    let stored: string | null = null
    try { stored = sessionStorage.getItem(KEY) } catch { /* sem storage */ }
    const yes = cameFromLouca(search, stored)
    if (yes) { try { sessionStorage.setItem(KEY, '1') } catch { /* sem storage */ } }
    setShow(yes)
  }, [enabled, search])
  if (!enabled || !show) return null
  const lang = typeof navigator !== 'undefined' ? navigator.language : 'pt-BR'
  return (
    <Link
      to={LOUCA_ROUTE}
      data-testid="louca-back"
      onClick={() => { try { sessionStorage.removeItem(KEY) } catch { /* sem storage */ } }}
      className="fixed bottom-20 left-3 z-[60] inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-card/90 px-3 py-2 text-sm font-medium text-foreground shadow-lg backdrop-blur md:bottom-4 md:left-20"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      <img src="/louca/mode-crazy-woman.webp" alt="" width={20} height={20} className="h-5 w-5 rounded-full object-cover" />
      {loucaVibeUi(lang).back}
    </Link>
  )
}
