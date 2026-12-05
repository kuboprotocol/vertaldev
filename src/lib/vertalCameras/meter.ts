// Vertal Câmeras · medidor da sessão no navegador: soma minutos por tipo e manda o acumulado ao servidor a cada
// minuto. O servidor debita 1 crédito inteiro por vez (idempotente). Saldo baixo → para com aviso.
import type { MeterKind, MeterUsage } from '../../../supabase/functions/_shared/vertalCameras/metering'
import type { CallCameras } from './client'

export type StopReason = 'low_balance' | 'insufficient_credits' | 'not_allowed'

export class SessionMeter {
  readonly sessionId: string
  usage: MeterUsage = {}
  charged = 0
  owedCredits = 0
  balance: number | null = null
  lowBalance = false
  charging = false
  private last: number
  private timer: ReturnType<typeof setInterval> | null = null

  constructor(
    private opts: {
      call: CallCameras
      /** Quantas câmeras estão em cada tipo agora (ex.: {record_both: 1, map: 2}). */
      active: () => Partial<Record<MeterKind, number>>
      onStop: (reason: StopReason) => void
      onUpdate?: (m: SessionMeter) => void
      now?: () => number
      intervalMs?: number
      sessionId?: string
    },
  ) {
    this.sessionId = opts.sessionId ?? crypto.randomUUID()
    this.last = (opts.now ?? Date.now)()
  }

  /** Soma os minutos desde o último passo, conforme o que está ligado agora. */
  accrue(): void {
    const now = (this.opts.now ?? Date.now)()
    const minutes = Math.max(0, now - this.last) / 60_000
    this.last = now
    for (const [k, n] of Object.entries(this.opts.active()) as Array<[MeterKind, number]>) {
      if (n > 0) this.usage[k] = (this.usage[k] ?? 0) + minutes * n
    }
  }

  async tick(): Promise<void> {
    this.accrue()
    const r = await this.opts.call('meter', { sessionId: this.sessionId, usage: this.usage, charged: this.charged })
    if (!r.ok) {
      if (r.error === 'cameras_off') { this.stop(); this.opts.onStop('not_allowed') }
      return // rede/429: tenta de novo no próximo minuto, com o acumulado (nada se perde)
    }
    this.charging = r.charging === true
    this.owedCredits = Number(r.owedCredits ?? 0)
    if (this.charging) this.charged = Number(r.chargedWhole ?? this.charged)
    this.balance = typeof r.balance === 'number' ? r.balance : null
    const d = (r.decision ?? {}) as { action?: string; reason?: StopReason; lowBalance?: boolean }
    this.lowBalance = d.lowBalance === true
    this.opts.onUpdate?.(this)
    if (d.action === 'stop') { this.stop(); this.opts.onStop(d.reason ?? 'low_balance') }
  }

  start(): void {
    if (this.timer) return
    this.timer = setInterval(() => { void this.tick() }, this.opts.intervalMs ?? 60_000)
  }

  /** Para o relógio e manda o último acumulado. */
  async finish(): Promise<void> {
    this.stop()
    await this.tick().catch(() => undefined)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }
}
