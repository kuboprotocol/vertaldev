// Cartão "Dona Maria Pix" no Painel Criativo. Não renderiza nada com VITE_DONA_MARIA_PIX desligado (padrão).
import { useNavigate } from 'react-router-dom'
import { ArrowRight, QrCode } from 'lucide-react'
import { DONA_MARIA_ROUTE, isDonaMariaPixEnabled } from '@/lib/donaMariaPix/config'
import { DM_UI, dmLang } from '@/lib/donaMariaPix/i18n'

export function DonaMariaPixPromo({ env }: { env?: Record<string, unknown> } = {}) {
  const navigate = useNavigate()
  if (!isDonaMariaPixEnabled(env)) return null
  const t = DM_UI[dmLang(typeof navigator !== 'undefined' ? navigator.language : 'pt')]
  return (
    <button
      type="button"
      data-testid="dona-maria-pix-promo"
      onClick={() => navigate(DONA_MARIA_ROUTE)}
      className="group flex w-full items-center gap-4 rounded-2xl border border-white/[0.06] bg-card/50 p-4 text-left transition-colors hover:border-white/[0.14] hover:bg-card/70 sm:p-5"
    >
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
        <QrCode className="h-6 w-6" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-semibold" translate="no">{t.promoTitle}</span>
        <span className="block text-sm text-muted-foreground">{t.promoText}</span>
      </span>
      <ArrowRight className="h-5 w-5 shrink-0 text-primary transition group-hover:translate-x-0.5" aria-hidden />
    </button>
  )
}

export default DonaMariaPixPromo
