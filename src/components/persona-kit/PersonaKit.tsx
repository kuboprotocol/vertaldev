// Persona Kit · peças reutilizáveis nascidas da LOUCA (dez/2026) para qualquer persona do Vertal Chat e do Vibe Code:
//   <PersonaModePicker>  troca de modo com arte (cartões com imagem, rádio acessível)
//   <ToneSlider>         controle de tom (humor, sarcasmo, formalidade… 0–100)
//   <PersonaAvatar>      arte do modo no cabeçalho/mensagens
//   <LowCreditBanner>    aviso de crédito baixo com um toque para a recarga existente (/pricing)
//   friendlyError()      texto amigável para códigos de erro comuns das edge functions
// Nada aqui cobra, chama servidor ou depende de flag: quem usa decide se mostra.
import { Link } from 'react-router-dom'
import { smallButton } from '@/components/site'
import { cn } from '@/lib/utils'

export interface PersonaModeOption<T extends string> { id: T; label: string; hint?: string; img?: string }

export function PersonaModePicker<T extends string>({ value, options, onChange, label = 'Modo', className }: {
  value: T; options: Array<PersonaModeOption<T>>; onChange: (v: T) => void; label?: string; className?: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('grid gap-2', className)} style={{ gridTemplateColumns: `repeat(${Math.min(options.length, 5)}, minmax(0, 1fr))` }}>
      {options.map((o) => {
        const on = value === o.id
        return (
          <button key={o.id} type="button" role="radio" aria-checked={on} onClick={() => onChange(o.id)} data-testid={`persona-mode-${o.id}`}
            className={cn('flex flex-col items-center gap-1 rounded-md border p-1.5 text-center transition-colors',
              on ? 'border-primary bg-primary/5' : 'border-border/60 hover:border-foreground/30')}>
            {o.img && <img src={o.img} alt="" loading="lazy" width={96} height={96} className="aspect-square w-full rounded object-cover" />}
            <span className="text-[12px] font-medium leading-tight">{o.label}</span>
            {o.hint && <span className="hidden text-[11px] leading-tight text-muted-foreground sm:block">{o.hint}</span>}
          </button>
        )
      })}
    </div>
  )
}

export function ToneSlider({ id, label, value, onChange, disabled }: { id: string; label: string; value: number; onChange: (n: number) => void; disabled?: boolean }) {
  return (
    <label htmlFor={id} className={cn('flex items-center gap-3 text-sm', disabled && 'opacity-50')}>
      <span className="w-24 shrink-0 text-muted-foreground">{label}</span>
      <input id={id} type="range" min={0} max={100} step={5} value={value} disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-[hsl(var(--primary))]" />
      <span className="w-9 text-right tabular-nums">{value}</span>
    </label>
  )
}

export function PersonaAvatar({ src, size = 36, className }: { src?: string | null; size?: number; className?: string }) {
  if (!src) return null
  return <img src={src} alt="" width={size} height={size} style={{ width: size, height: size }} className={cn('shrink-0 rounded-full object-cover', className)} />
}

export interface LowCreditInfo { level: 'low' | 'critical' | 'empty'; text: string; cta: string; url?: string }

/** Aviso de crédito baixo com um toque para a recarga. Sem aviso (null/undefined) não renderiza nada. */
export function LowCreditBanner({ credit, to = '/pricing', onTopUp, testId = 'low-credit' }: {
  credit: LowCreditInfo | null | undefined; to?: string; onTopUp?: () => void; testId?: string
}) {
  if (!credit) return null
  return (
    <div role="status" data-testid={testId} data-level={credit.level}
      className={cn('flex flex-wrap items-center gap-3 rounded-md border px-4 py-3 text-sm',
        credit.level === 'low' ? 'border-amber-500/50 bg-amber-500/10' : 'border-destructive/60 bg-destructive/10')}>
      <p className="min-w-0 flex-1">{credit.text}</p>
      <Link to={to} className={smallButton} onClick={onTopUp} data-testid={`${testId}-topup`}>{credit.cta}</Link>
    </div>
  )
}

/** Texto amigável (pt-BR) para os erros comuns das edge functions; `extra` permite frases próprias de cada persona. */
export function friendlyError(code: string | undefined, extra: Record<string, string> = {}): string {
  if (code && extra[code]) return extra[code]
  switch (code) {
    case 'not_signed_in': return 'Entre na sua conta para continuar.'
    case 'not_found': return 'Este recurso ainda não está liberado para esta conta.'
    case 'network_error': return 'Sem conexão com o servidor agora. Confira a internet e mande de novo.'
    case 'credits_exhausted':
    case 'insufficient_credits': return 'Seus créditos acabaram. Recarregue para continuar; seus projetos continuam salvos.'
    case 'rate_limited': return 'Muitos pedidos seguidos. Espere alguns segundos e mande de novo.'
    default: return 'Não deu certo desta vez. Mande de novo.'
  }
}
