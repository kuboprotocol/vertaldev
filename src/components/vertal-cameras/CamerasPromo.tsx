// Cartão "Câmeras" no Painel Criativo. Só aparece com VITE_VERTAL_CAMERAS ligado E a conta liberada.
import { useNavigate } from 'react-router-dom'
import { ArrowRight, Video } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { CAMERAS_ROUTE, camerasAllowed } from '@/lib/vertalCameras/flags'
import { CAM_UI, camLang } from '@/lib/vertalCameras/i18n'

export function CamerasPromo({ env }: { env?: Record<string, string | boolean | undefined> } = {}) {
  const navigate = useNavigate()
  const { user } = useAuth()
  if (!camerasAllowed(user?.id, env)) return null
  const t = CAM_UI[camLang(typeof navigator !== 'undefined' ? navigator.language : 'pt')]
  return (
    <button
      type="button"
      data-testid="vcam-promo"
      onClick={() => navigate(CAMERAS_ROUTE)}
      className="group flex w-full items-center gap-4 rounded-2xl border border-white/[0.06] bg-card/50 p-4 text-left transition-colors hover:border-white/[0.14] hover:bg-card/70 sm:p-5"
    >
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary"><Video className="h-6 w-6" aria-hidden /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold">{t.title}</span>
        <span className="block text-sm text-muted-foreground">{t.promo}</span>
      </span>
      <ArrowRight className="h-5 w-5 shrink-0 text-primary transition group-hover:translate-x-0.5" aria-hidden />
    </button>
  )
}

export default CamerasPromo
