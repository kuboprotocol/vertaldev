import { useCallback, useEffect, useState } from 'react'
import { Pickaxe, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { supabase } from '@/integrations/supabase/client'
import { checkConversion, creditsFromVrc, formatVrc, presenceMinutes, type VrcSummary } from '@/lib/vrcMiner'

// Chamada sem tipagem gerada: as funções reward_engine_* ainda não estão no types.ts.
type RpcResult = { data: unknown; error: { message: string } | null }
const rpc = (name: string, args?: Record<string, unknown>) =>
  (supabase as unknown as { rpc: (n: string, a?: Record<string, unknown>) => Promise<RpcResult> }).rpc(name, args)

const ERROR_TEXT: Record<string, string> = {
  conversion_disabled: 'Exchange opens soon.',
  below_minimum: 'The minimum exchange is 5 credits.',
  insufficient_vrc: 'Not enough VRC for this exchange.',
}

/**
 * Painel Miner (VRC) em /recompensas. Simulador: VRC não tem valor de mercado, é só referência
 * interna e não vira dinheiro. A troca por créditos fica desligada até a fase 3 ser aprovada.
 */
export default function VrcMinerCard() {
  const [summary, setSummary] = useState<VrcSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [credits, setCredits] = useState('5')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const { data, error } = await rpc('reward_engine_summary')
      if (error) throw error
      setSummary(data as VrcSummary)
    } catch {
      setSummary(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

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
    <Card className="rounded-2xl border-white/[0.06] bg-card/50">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between">
          <CardTitle className="text-sm font-medium">Miner (VRC)</CardTitle>
          <Pickaxe className="h-4 w-4 text-primary" aria-hidden />
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <p className="text-xs leading-relaxed text-muted-foreground">
          VRC is a simulation token with no market value. It is an internal reference only (1 VRC = US$ 0.0001).
          It is not a cash balance and cannot be withdrawn as money.
        </p>

        {loading && <Loader2 className="h-5 w-5 animate-spin text-primary" aria-label="Loading" />}

        {!loading && !summary && (
          <p className="text-sm text-muted-foreground">The Miner is unavailable right now. Try again later.</p>
        )}

        {summary && (
          <>
            <div>
              <p className="text-3xl font-semibold tracking-[-0.02em] text-foreground">{formatVrc(summary.balance_vrc)} VRC</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {creditsFromVrc(summary.balance_vrc, summary.vrc_per_credit)} credits equivalent (1,000 VRC = 1 credit)
              </p>
            </div>

            <div className="rounded-xl border border-white/[0.06] p-4 text-sm">
              <p className="mb-3 font-medium text-foreground">Today (estimate)</p>
              <dl className="grid grid-cols-2 gap-y-2 text-muted-foreground">
                <dt>Tasks done</dt><dd className="text-right text-foreground">{summary.today.tasks}</dd>
                <dt>Songs</dt><dd className="text-right text-foreground">{summary.today.music}</dd>
                <dt>Videos</dt><dd className="text-right text-foreground">{summary.today.video}</dd>
                <dt>Vertal Node</dt><dd className="text-right text-foreground">{summary.today.node ? 'On (x2)' : 'Off'}</dd>
                <dt>Time in app</dt><dd className="text-right text-foreground">{presenceMinutes(summary.today.presence_seconds)} min{presenceMinutes(summary.today.presence_seconds) >= 3 ? ' (+1x)' : ' (3 min for +1x)'}</dd>
                <dt>Multiplier</dt><dd className="text-right text-foreground">x{summary.today.multiplier}</dd>
                {summary.today.violation && (<><dt>Rule violation</dt><dd className="text-right text-destructive">-{summary.today.penalty}x</dd></>)}
                <dt>VRC today</dt><dd className="text-right font-medium text-foreground">{formatVrc(summary.today.amount_vrc)}</dd>
              </dl>
              <p className="mt-3 text-xs text-muted-foreground">Past days are final once the day closes.</p>
            </div>

            {summary.history.length > 0 && (
              <div>
                <p className="mb-2 text-sm font-medium text-foreground">Last days</p>
                <ul className="space-y-1 text-sm text-muted-foreground">
                  {summary.history.map((h) => (
                    <li key={h.day} className="flex justify-between">
                      <span>{h.day}{h.global_capped ? ' (daily limit reached)' : ''}</span>
                      <span className="text-foreground">+{formatVrc(h.amount_vrc)} VRC</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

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
                <Button
                  onClick={onConvert}
                  disabled={!summary.conversion_enabled || busy}
                  className="rounded-xl"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Exchange'}
                </Button>
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
