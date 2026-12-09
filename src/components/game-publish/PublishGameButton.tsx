// Botão "Publicar jogo" na vista do projeto do Vibe Code. Some por completo fora da flag/allowlist.
import { Gamepad2 } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '@/hooks/useAuth'
import { cn } from '@/lib/utils'
import { gamePublishAllowed, gamePublishUrl } from '@/lib/gamePublish/flags'
import { gpLang } from '@/lib/gamePublish/i18n'
import { useSchedulerUiLang } from '@/lib/chatScheduler/client'

const LABEL = { pt: 'Publicar jogo', en: 'Publish game', es: 'Publicar juego' } as const

export function PublishGameButton({ projectId, className }: { projectId: string | null | undefined; className?: string }) {
  const { user } = useAuth()
  const lang = gpLang(useSchedulerUiLang())
  if (!gamePublishAllowed(user?.id)) return null
  return (
    <Link
      to={gamePublishUrl({ project: projectId ?? null })}
      className={cn('inline-flex h-9 items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-3 text-[13px] font-medium text-foreground transition-colors hover:border-white/25', className)}
    >
      <Gamepad2 className="h-4 w-4" aria-hidden />
      {LABEL[lang]}
    </Link>
  )
}
