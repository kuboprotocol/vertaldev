// Picucho · peças pequenas reutilizadas na página e no Vertal Chat (marca, cartões de escolha, quadro do enxame,
// botão de entrada). Sem emoji, sem gradiente: só a cor de destaque do sistema.
import { useNavigate } from 'react-router-dom'
import { Check, Loader2, RotateCcw, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePicuchoAccess } from '@/lib/picucho/client'
import { PICUCHO_ROUTE } from '@/lib/picucho/config'
import { AGENT_STATE_LABEL, type SwarmBoard as SwarmBoardState } from '@/lib/picucho/swarm'

/**
 * Logo oficial do Picucho (escolhido pelo Laércio em 09/12/2026: pássaro geométrico violeta com olho coral).
 * Arquivos em public/picucho/. VITE_PICUCHO_LOGO_URL troca o arquivo do tema claro; no tema escuro usa a versão branca
 * (VITE_PICUCHO_LOGO_DARK_URL, padrão /picucho/picucho-logo-white.svg). Sem URL nenhuma: marca em texto.
 */
export const PICUCHO_APP_URL = String((import.meta.env as Record<string, unknown>).VITE_PICUCHO_APP_URL ?? 'https://picucho.vertal.dev').trim()

export function PicuchoLogo({ className, size = 'md', mark = false }: { className?: string; size?: 'sm' | 'md' | 'lg'; mark?: boolean }) {
  const env = import.meta.env as Record<string, unknown>
  const url = String(env.VITE_PICUCHO_LOGO_URL ?? '').trim()
  const dark = String(env.VITE_PICUCHO_LOGO_DARK_URL ?? '/picucho/picucho-logo-white.svg').trim()
  const h = size === 'lg' ? 'h-9' : size === 'sm' ? 'h-5' : 'h-6'
  if (url) {
    const light = mark ? '/picucho/picucho-mark.svg' : url
    const darkSrc = mark ? '/picucho/picucho-mark-white.svg' : dark
    return (
      <span data-logo-slot="picucho" className={cn('inline-flex items-center', className)}>
        <img src={light} alt="Picucho" className={cn(h, 'w-auto', darkSrc && 'dark:hidden')} />
        {darkSrc && <img src={darkSrc} alt="" aria-hidden className={cn(h, 'hidden w-auto dark:block')} />}
      </span>
    )
  }
  return (
    <span data-logo-slot="picucho" translate="no" className={cn('font-medium tracking-[-0.03em] text-foreground', size === 'lg' ? 'text-3xl' : size === 'sm' ? 'text-base' : 'text-lg', className)}>
      picucho
    </span>
  )
}

export interface ChoiceCardData { question: string; choices: Array<{ label: string; recommended: boolean }> }

/** Pergunta com opções clicáveis e a recomendada marcada (estilo /grillme). */
export function ChoiceCards({ cards, onPick, disabled, onOther }: {
  cards: ChoiceCardData[]
  onPick: (cardIndex: number, choiceIndex: number) => void
  disabled?: boolean
  onOther?: () => void
}) {
  if (!cards.length) return null
  return (
    <div className="space-y-3" data-testid="picucho-choice-cards">
      {cards.map((c, ci) => (
        <div key={ci} className="rounded-[10px] border border-border/70 bg-card/40 p-3">
          <p className="mb-2 text-sm font-medium text-foreground">{c.question}</p>
          <div className="flex flex-wrap gap-2">
            {c.choices.map((ch, k) => (
              <button
                key={k}
                type="button"
                disabled={disabled}
                onClick={() => onPick(ci, k)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-left text-[13px] transition-colors disabled:opacity-50',
                  ch.recommended ? 'border-primary/70 text-foreground hover:bg-primary/10' : 'border-border/70 text-foreground/85 hover:border-foreground/40',
                )}
              >
                {ch.label}
                {ch.recommended && <span className="text-[11px] font-medium text-primary">recomendado</span>}
              </button>
            ))}
            {onOther && (
              <button type="button" disabled={disabled} onClick={onOther} className="rounded-md px-3 py-1.5 text-[13px] text-muted-foreground underline-offset-4 hover:underline disabled:opacity-50">
                Outra resposta
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

/** Quadro ao vivo do enxame: membros por grupo de verificação, estado de cada um e o resultado final. */
export function SwarmBoardView({ board, compact = false }: { board: SwarmBoardState; compact?: boolean }) {
  const phase = board.phase === 'planning' ? 'Dividindo a tarefa' : board.phase === 'running' ? 'Agentes trabalhando' : board.phase === 'merging' ? 'Juntando o resultado' : board.phase === 'done' ? 'Pronto' : 'Não deu certo'
  const done = board.agents.filter((a) => a.state === 'done').length
  return (
    <div className="space-y-3" data-testid="picucho-swarm-board">
      <div className="flex items-center gap-2 text-sm">
        {board.phase !== 'done' && board.phase !== 'error' ? <Loader2 className="h-4 w-4 animate-spin text-primary" aria-hidden /> : board.phase === 'done' ? <Check className="h-4 w-4 text-primary" aria-hidden /> : <X className="h-4 w-4 text-destructive" aria-hidden />}
        <span className="font-medium">{phase}</span>
        {board.agents.length > 0 && <span className="hm-measured text-muted-foreground">{done}/{board.agents.length} aprovados · {board.groups.length} verificador{board.groups.length === 1 ? '' : 'es'}</span>}
      </div>
      {board.groups.map((g, gi) => (
        <div key={gi} className="rounded-[10px] border border-border/70 p-3">
          <p className="mb-2 text-[12px] text-muted-foreground">Grupo {gi + 1} · verificador {gi + 1}</p>
          <ul className={cn('grid gap-2', compact ? 'grid-cols-1' : 'sm:grid-cols-2')}>
            {g.map((i) => {
              const a = board.agents[i]
              if (!a) return null
              return (
                <li key={i} className="rounded-md border border-border/60 bg-card/30 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[13px] font-medium">{a.title}</span>
                    <span className={cn('shrink-0 text-[11px]', a.state === 'done' ? 'text-primary' : a.state === 'failed' ? 'text-destructive' : 'text-muted-foreground')}>
                      {a.state === 'redo' && <RotateCcw className="mr-1 inline h-3 w-3" aria-hidden />}
                      {AGENT_STATE_LABEL[a.state]}
                    </span>
                  </div>
                  {a.note && <p className="mt-1 text-[12px] text-muted-foreground">{a.note}</p>}
                  {!compact && a.output && <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-[12px] text-foreground/70">{a.output}</p>}
                </li>
              )
            })}
          </ul>
        </div>
      ))}
      {board.result && (
        <div className="rounded-[10px] border border-border/70 p-3">
          <p className="mb-1 text-[12px] text-muted-foreground">Resultado</p>
          <div className="whitespace-pre-wrap text-sm leading-relaxed">{board.result}</div>
        </div>
      )}
      {board.error && <p className="text-sm text-destructive">O enxame parou: {board.error === 'no_agent_done' ? 'nenhum agente foi aprovado.' : 'não consegui dividir a tarefa agora.'}</p>}
    </div>
  )
}

/** Botão "Picucho" (VERTAL Code AI e Vertal Chat). Com VITE_VERTAL_PICUCHO desligado não renderiza nada. */
export function PicuchoEntryButton({ enabledOverride }: { enabledOverride?: boolean }) {
  const navigate = useNavigate()
  const access = usePicuchoAccess(enabledOverride)
  if (access !== 'allowed') return null
  return (
    <button
      type="button"
      data-testid="picucho-entry"
      onClick={() => navigate(PICUCHO_ROUTE)}
      title="Picucho: agente pessoal e Vibe Design"
      className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
    >
      <img src="/picucho/picucho-mark.svg" alt="" aria-hidden className="h-3.5 w-3.5 dark:hidden" />
      <img src="/picucho/picucho-mark-white.svg" alt="" aria-hidden className="hidden h-3.5 w-3.5 dark:block" />
      <span translate="no">Picucho</span>
    </button>
  )
}
