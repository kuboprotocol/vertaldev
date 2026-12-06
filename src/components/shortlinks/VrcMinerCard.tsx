import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { Pickaxe, Loader2, ListChecks, Music2, PlayCircle, Timer, Cpu, Check, Zap, TrendingUp, Gamepad2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { supabase } from '@/integrations/supabase/client'
import {
  checkConversion,
  creditsFromVrc,
  dayFraction,
  formatVrc,
  minedSoFar,
  minerBoosts,
  ratePerHour,
  withPending,
  type MinerBoost,
  type PendingCounts,
  type VrcSummary,
} from '@/lib/vrcMiner'
import { GAMES_OFFERWALL_UI_ENABLED } from '@/lib/gamesOfferwall'
import { cn } from '@/lib/utils'

// Chamada sem tipagem gerada: as funções reward_engine_* ainda não estão no types.ts.
type RpcResult = { data: unknown; error: { message: string } | null }
const rpc = (name: string, args?: Record<string, unknown>) =>
  (supabase as unknown as { rpc: (n: string, a?: Record<string, unknown>) => Promise<RpcResult> }).rpc(name, args)

const ERROR_TEXT: Record<string, string> = {
  conversion_disabled: 'Exchange opens soon.',
  below_minimum: 'The minimum exchange is 5 credits.',
  insufficient_vrc: 'Not enough VRC for this exchange.',
}

const REFRESH_MS = 45_000

const BOOST_ICON: Record<MinerBoost['id'], typeof Music2> = {
  task: ListChecks,
  music: Music2,
  video: PlayCircle,
  presence: Timer,
  node: Cpu,
  game: Gamepad2,
}

/** Data de hoje (YYYY-MM-DD) em America/Sao_Paulo, igual ao reward_day do servidor. */
function todaySaoPaulo(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date())
}

/** Eventos de hoje ainda pendentes do checklist (RLS: o usuário só lê os próprios). */
async function loadPending(): Promise<PendingCounts> {
  const { data, error } = await supabase
    .from('reward_events' as never)
    .select('source')
    .eq('reward_day', todaySaoPaulo())
    .eq('status', 'pending')
  if (error || !Array.isArray(data)) return { music: 0, video: 0 }
  const rows = data as { source: string }[]
  return {
    music: rows.filter((r) => r.source === 'kubo_music').length,
    video: rows.filter((r) => r.source === 'rewarded_video').length,
  }
}

/** Contador que sobe sozinho: VRC minerado hoje (estimativa), recalculado a cada ~100 ms. */
function useMinedTicker(projected: number, reduceMotion: boolean): number {
  const [value, setValue] = useState(() => minedSoFar(projected, dayFraction()))
  useEffect(() => {
    setValue(minedSoFar(projected, dayFraction()))
    if (projected <= 0) return
    const id = window.setInterval(() => setValue(minedSoFar(projected, dayFraction())), reduceMotion ? 1000 : 100)
    return () => window.clearInterval(id)
  }, [projected, reduceMotion])
  return value
}

function PowerRing({ power, mining, reduceMotion }: { power: number; mining: boolean; reduceMotion: boolean }) {
  const r = 52
  const c = 2 * Math.PI * r
  const pct = Math.min(1, Math.max(0, power))
  return (
    <div className="relative h-36 w-36 shrink-0">
      {mining && !reduceMotion && (
        <motion.div
          className="absolute inset-3 rounded-full bg-primary/20 blur-2xl"
          animate={{ opacity: [0.35, 0.8, 0.35], scale: [0.95, 1.05, 0.95] }}
          transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
        />
      )}
      <svg viewBox="0 0 120 120" className="relative h-full w-full -rotate-90">
        <circle cx="60" cy="60" r={r} fill="none" strokeWidth="8" className="stroke-white/[0.06]" />
        <motion.circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          strokeWidth="8"
          strokeLinecap="round"
          className="stroke-primary"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - pct) }}
          transition={{ duration: reduceMotion ? 0 : 1.2, ease: 'easeOut' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <motion.span
          className={cn('flex h-12 w-12 items-center justify-center rounded-2xl', mining ? 'bg-primary/15 text-primary' : 'bg-white/[0.04] text-muted-foreground')}
          animate={mining && !reduceMotion ? { rotate: [0, -18, 0] } : { rotate: 0 }}
          transition={mining ? { duration: 0.9, repeat: Infinity, ease: 'easeInOut', repeatDelay: 0.3 } : undefined}
        >
          <Pickaxe className="h-6 w-6" aria-hidden />
        </motion.span>
        <span className="mt-1.5 text-[11px] font-medium tabular-nums text-muted-foreground">{Math.round(pct * 100)}% power</span>
      </div>
    </div>
  )
}

function BoostRow({ boost }: { boost: MinerBoost }) {
  const Icon = BOOST_ICON[boost.id]
  const complete = boost.done >= boost.goal
  return (
    <li
      className={cn(
        'flex items-center gap-3 rounded-xl border p-3 transition-colors',
        boost.active ? 'border-primary/25 bg-primary/[0.06]' : 'border-white/[0.06] bg-white/[0.02]',
      )}
    >
      <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', boost.active ? 'bg-primary/15 text-primary' : 'bg-white/[0.04] text-muted-foreground')}>
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-sm font-medium text-foreground">{boost.label}</p>
          <span className="flex items-center gap-1 text-xs tabular-nums text-muted-foreground">
            {complete && <Check className="h-3.5 w-3.5 text-primary" aria-hidden />}
            {boost.done}/{boost.goal}
          </span>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
          <motion.div
            className="h-full rounded-full bg-primary"
            initial={{ width: 0 }}
            animate={{ width: `${(boost.done / boost.goal) * 100}%` }}
            transition={{ duration: 0.8, ease: 'easeOut' }}
          />
        </div>
        <p className="mt-1 text-[11px] text-muted-foreground">{boost.detail}</p>
      </div>
    </li>
  )
}

/**
 * Painel Miner (VRC) em /recompensas: simulador ao vivo. Cada tarefa (checklist, músicas, vídeos,
 * tempo no app, Vertal Node) aumenta a velocidade e o contador sobe ao longo do dia.
 * VRC não tem valor de mercado, é só referência interna e não vira dinheiro. O valor oficial do dia é
 * calculado pelo servidor quando o dia fecha; a troca por créditos fica desligada até a fase 3.
 */
export default function VrcMinerCard() {
  const reduceMotion = useReducedMotion() ?? false
  const [summary, setSummary] = useState<VrcSummary | null>(null)
  const [pending, setPending] = useState<PendingCounts>({ music: 0, video: 0 })
  const [loading, setLoading] = useState(true)
  const [credits, setCredits] = useState('5')
  const [busy, setBusy] = useState(false)
  const [boostFlash, setBoostFlash] = useState<number | null>(null)
  const lastProjected = useRef<number | null>(null)

  const load = useCallback(async () => {
    try {
      const [{ data, error }, pend] = await Promise.all([rpc('reward_engine_summary'), loadPending()])
      if (error) throw error
      setSummary(data as VrcSummary)
      setPending(pend)
    } catch {
      setSummary(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
    const id = window.setInterval(load, REFRESH_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [load])

  const today = useMemo(() => (summary ? withPending(summary.today, pending) : null), [summary, pending])
  const projected = today?.amount_vrc ?? 0
  const mined = useMinedTicker(projected, reduceMotion)
  const mining = projected > 0
  const boosts = useMemo(() => (today ? minerBoosts(today, { games: GAMES_OFFERWALL_UI_ENABLED }) : []), [today])
  // Potência do rig: quanto dos impulsos do dia já foi feito (cada tarefa enche o anel).
  const boostPower = boosts.length ? boosts.reduce((acc, b) => acc + Math.min(1, b.done / b.goal), 0) / boosts.length : 0

  // Quando uma tarefa nova aumenta a projeção do dia, mostra o ganho por alguns segundos.
  useEffect(() => {
    if (!today) return
    const prev = lastProjected.current
    lastProjected.current = projected
    if (prev !== null && projected > prev) {
      setBoostFlash(projected - prev)
      const t = window.setTimeout(() => setBoostFlash(null), 4000)
      return () => window.clearTimeout(t)
    }
  }, [projected, today])

  const onConvert = async () => {
    if (!summary) return
    const n = Number(credits)
    const check = checkConversion(summary, n)
    if (check.ok === false) {
      const reasonText: Record<typeof check.reason, string> = {
        disabled: ERROR_TEXT.conversion_disabled,
        below_minimum: ERROR_TEXT.below_minimum,
        insufficient: ERROR_TEXT.insufficient_vrc,
      }
      toast.error(reasonText[check.reason])
      return
    }
    setBusy(true)
    try {
      const { error } = await rpc('reward_engine_convert', { _credits: n })
      if (error) throw error
      toast.success(`${n} credits added to your balance.`)
      await load()
    } catch (e: unknown) {
      const code = e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? '')
      toast.error(ERROR_TEXT[code] ?? 'We could not complete the exchange. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="overflow-hidden rounded-2xl border-white/[0.06] bg-card/50">
      <CardContent className="space-y-6 p-5 md:p-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-primary">Miner (VRC)</p>
            <h2 className="mt-1 text-lg font-medium text-foreground">Every task speeds up your mining.</h2>
          </div>
          {summary && (
            <span
              className={cn(
                'flex shrink-0 items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium',
                mining ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300' : 'border-white/[0.08] text-muted-foreground',
              )}
            >
              <span className="relative flex h-2 w-2">
                {mining && !reduceMotion && <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />}
                <span className={cn('relative inline-flex h-2 w-2 rounded-full', mining ? 'bg-emerald-400' : 'bg-muted-foreground/50')} />
              </span>
              {mining ? 'Mining' : 'Idle'}
            </span>
          )}
        </div>

        {loading && <Loader2 className="h-5 w-5 animate-spin text-primary" aria-label="Loading" />}

        {!loading && !summary && (
          <p className="text-sm text-muted-foreground">The Miner is unavailable right now. Try again later.</p>
        )}

        {summary && today && (
          <>
            {/* Rig: anel de potência + contador ao vivo */}
            <div className="flex flex-col items-center gap-6 rounded-2xl border border-white/[0.06] bg-gradient-to-br from-primary/[0.07] via-transparent to-transparent p-5 sm:flex-row sm:items-center">
              <PowerRing power={boostPower} mining={mining} reduceMotion={reduceMotion} />
              <div className="min-w-0 flex-1 text-center sm:text-left">
                <p className="text-xs text-muted-foreground">Mined today (live estimate)</p>
                <div className="relative mt-1">
                  <p className="text-4xl font-semibold tabular-nums tracking-[-0.02em] text-foreground md:text-5xl" aria-live="off">
                    {mined.toLocaleString('en-US', { minimumFractionDigits: 4, maximumFractionDigits: 4 })}
                    <span className="ml-2 text-lg font-medium text-muted-foreground">VRC</span>
                  </p>
                  <AnimatePresence>
                    {boostFlash !== null && (
                      <motion.span
                        key={boostFlash}
                        initial={{ opacity: 0, y: 8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -8 }}
                        className="mt-2 inline-flex items-center gap-1 rounded-full bg-primary/15 px-2.5 py-1 text-xs font-medium text-primary"
                      >
                        <Zap className="h-3.5 w-3.5" aria-hidden /> Boost! +{formatVrc(boostFlash)} VRC today
                      </motion.span>
                    )}
                  </AnimatePresence>
                </div>
                <dl className="mt-4 grid grid-cols-3 gap-3 text-left">
                  <div className="rounded-xl bg-white/[0.03] p-3">
                    <dt className="text-[11px] text-muted-foreground">Speed</dt>
                    <dd className="mt-0.5 text-sm font-medium tabular-nums text-foreground">{ratePerHour(projected).toFixed(2)} VRC/h</dd>
                  </div>
                  <div className="rounded-xl bg-white/[0.03] p-3">
                    <dt className="text-[11px] text-muted-foreground">Multiplier</dt>
                    <dd className="mt-0.5 text-sm font-medium tabular-nums text-foreground">x{today.multiplier}</dd>
                  </div>
                  <div className="rounded-xl bg-white/[0.03] p-3">
                    <dt className="text-[11px] text-muted-foreground">Day projection</dt>
                    <dd className="mt-0.5 text-sm font-medium tabular-nums text-foreground">{formatVrc(projected)} / {formatVrc(today.user_cap_vrc)}</dd>
                  </div>
                </dl>
              </div>
            </div>

            {!mining && (
              <p className="rounded-xl border border-primary/20 bg-primary/[0.06] p-3 text-sm text-foreground">
                Your miner is idle. Watch a reward video or listen to a Kubo song to start mining.
                {today.multiplier > 1 && ` Your x${today.multiplier} multiplier is already waiting.`}
              </p>
            )}

            {(today.pending ?? 0) > 0 && (
              <p className="text-xs text-primary">
                {today.pending} {today.pending === 1 ? 'activity is' : 'activities are'} waiting for today&apos;s checklist.
                Finish the checklist so they count when the day closes.
              </p>
            )}

            {/* Impulsos: cada tarefa aumenta a mineração */}
            <div>
              <div className="mb-3 flex items-center justify-between">
                <p className="text-sm font-medium text-foreground">Boosts</p>
                <p className="flex items-center gap-1 text-xs text-muted-foreground"><TrendingUp className="h-3.5 w-3.5" aria-hidden /> Base {formatVrc(today.base_vrc)} x{today.multiplier}</p>
              </div>
              <ul className="grid gap-2 sm:grid-cols-2">
                {boosts.map((b) => <BoostRow key={b.id} boost={b} />)}
              </ul>
              {today.violation && (
                <p className="mt-2 text-xs text-destructive">A rule violation today removes {today.penalty}x from the multiplier.</p>
              )}
            </div>

            {/* Saldo e últimos dias */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-white/[0.06] p-4">
                <p className="text-xs text-muted-foreground">Balance</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{formatVrc(summary.balance_vrc)} VRC</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {creditsFromVrc(summary.balance_vrc, summary.vrc_per_credit)} credits equivalent (1,000 VRC = 1 credit)
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.06] p-4">
                <p className="text-xs text-muted-foreground">Last days</p>
                {summary.history.length === 0 ? (
                  <p className="mt-2 text-xs text-muted-foreground">Your first day is settled when today closes.</p>
                ) : (
                  <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
                    {summary.history.map((h) => (
                      <li key={h.day} className="flex justify-between">
                        <span>{h.day}{h.global_capped ? ' (daily limit reached)' : ''}</span>
                        <span className="tabular-nums text-foreground">+{formatVrc(h.amount_vrc)} VRC</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="space-y-2 border-t border-white/[0.06] pt-4">
              <p className="text-sm font-medium text-foreground">Exchange for credits</p>
              <p className="text-xs text-muted-foreground">
                {summary.conversion_enabled
                  ? `Minimum ${summary.min_credits} credits. 1,000 VRC = 1 credit.`
                  : `Exchange opens soon. Minimum ${summary.min_credits} credits.`}
              </p>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  min={summary.min_credits}
                  step={1}
                  value={credits}
                  onChange={(e) => setCredits(e.target.value)}
                  className="max-w-[7rem]"
                  aria-label="Credits to receive"
                  disabled={!summary.conversion_enabled || busy}
                />
                <Button onClick={onConvert} disabled={!summary.conversion_enabled || busy} className="rounded-xl">
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Exchange'}
                </Button>
              </div>
            </div>
          </>
        )}

        <p className="text-[11px] leading-relaxed text-muted-foreground">
          VRC is a simulation token with no market value. It is an internal reference only (1 VRC = US$ 0.0001) and
          cannot be withdrawn as money. The live counter is an estimate; the official amount for each day is settled
          when the day closes and only counts activities released by the daily checklist.
        </p>
      </CardContent>
    </Card>
  )
}
