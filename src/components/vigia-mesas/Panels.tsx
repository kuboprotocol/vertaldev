// Painéis do Vigia de Mesas: ao vivo (alertas, mesas, entrada, registro), relatório e ajustes.
import { useMemo, useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { focusRing, secondaryButton, surface, type as typeScale } from '@/components/site'
import type { Zone } from '@/lib/vigiaMesas/geometry'
import {
  DEFAULT_SETTINGS,
  activeAlerts,
  predictNextFree,
  recentAverages,
  type EngineState,
  type ManualAction,
  type VigiaEvent,
  type VigiaSettings,
} from '@/lib/vigiaMesas/engine'
import { buildReport, eventsToCsv, reportToCsv } from '@/lib/vigiaMesas/report'
import type { VmTexts } from '@/lib/vigiaMesas/i18n'
import { STATUS_COLOR } from './Stage'

export const chip = cn(
  'inline-flex min-h-[36px] items-center rounded-md border border-white/[0.1] px-3 text-[13px] font-medium transition-colors hover:border-white/[0.25] disabled:opacity-50',
  focusRing,
)

export function downloadText(name: string, text: string) {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Block({ title, children, className }: { title: string; children: ReactNode; className?: string }) {
  return (
    <section className={cn(surface.panel, 'p-4', className)} aria-label={title}>
      <h2 className="mb-3 text-[15px] font-medium">{title}</h2>
      {children}
    </section>
  )
}

export function AlertsBlock({ t, zones, engine, settings, now, zoneName }: {
  t: VmTexts; zones: Zone[]; engine: EngineState; settings: VigiaSettings; now: number; zoneName: (id?: string) => string
}) {
  const alerts = activeAlerts(engine, zones, settings, now)
  return (
    <Block title={t.alerts.title}>
      {alerts.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t.alerts.none}</p>
      ) : (
        <ul className="space-y-2" role="alert" data-testid="vm-alerts">
          {alerts.map((a) => (
            <li key={`${a.zoneId}-${a.kind}`} className="flex items-start gap-2 text-sm">
              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ background: a.kind === 'limpeza' ? STATUS_COLOR.limpeza : STATUS_COLOR.ocupada }} aria-hidden />
              <span>
                {a.kind === 'sem_atendimento'
                  ? t.alerts.noService(zoneName(a.zoneId), t.minutes(a.sinceMs))
                  : t.alerts.dirty(zoneName(a.zoneId), t.minutes(a.sinceMs))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Block>
  )
}

export function TablesBlock({ t, zones, engine, now, onManual }: {
  t: VmTexts; zones: Zone[]; engine: EngineState; now: number; onManual: (id: string, a: ManualAction) => void
}) {
  const mesas = zones.filter((z) => z.kind === 'mesa')
  return (
    <Block title={t.tablesTitle}>
      <ul className="divide-y divide-white/[0.06]" data-testid="vm-tables">
        {mesas.map((z) => {
          const tb = engine.tables[z.id]
          const st = tb?.status ?? 'livre'
          const since = st === 'ocupada' ? tb?.seatedSince : st === 'limpeza' ? tb?.vacatedAt : null
          return (
            <li key={z.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
              <span className="h-3 w-3 shrink-0 rounded-sm" style={{ background: STATUS_COLOR[st] }} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{z.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {t.status[st]}
                  {since != null && <span className="hm-measured"> {t.clock(now - since)}</span>}
                  {st === 'ocupada' && (tb?.servedAt != null ? `, ${t.served.toLowerCase()}` : `, ${t.waiting.toLowerCase()}`)}
                </span>
              </span>
              {st === 'ocupada' && tb?.servedAt == null && (
                <button type="button" className={chip} onClick={() => onManual(z.id, 'atendido')}>{t.actions.atendido}</button>
              )}
              {st === 'ocupada' && (
                <button type="button" className={chip} onClick={() => onManual(z.id, 'liberar')}>{t.actions.liberar}</button>
              )}
              {st === 'limpeza' && (
                <button type="button" className={chip} onClick={() => onManual(z.id, 'limpa')}>{t.actions.limpa}</button>
              )}
            </li>
          )
        })}
      </ul>
    </Block>
  )
}

export function QueueBlock({ t, zones, engine, events, settings, now, zoneName }: {
  t: VmTexts; zones: Zone[]; engine: EngineState; events: VigiaEvent[]; settings: VigiaSettings; now: number; zoneName: (id?: string) => string
}) {
  const hasEntrance = zones.some((z) => z.kind === 'entrada')
  const next = predictNextFree(engine, zones, events, settings, now)[0]
  const avg = recentAverages(events, settings)
  return (
    <Block title={t.queue.title}>
      {!hasEntrance ? (
        <p className="text-sm text-muted-foreground">{t.queue.noZone}</p>
      ) : (
        <div className="space-y-1.5 text-sm" data-testid="vm-queue">
          <p className="font-medium">{engine.queue > 0 ? t.queue.people(engine.queue) : t.queue.empty}</p>
          {next && (
            <p className="text-muted-foreground">
              {next.status === 'livre' ? t.queue.freeNow(zoneName(next.zoneId)) : t.queue.next(zoneName(next.zoneId), t.minutes(next.etaMs))}
            </p>
          )}
          {next && next.status !== 'livre' && (
            <p className="text-xs text-muted-foreground">{avg.fromHistory.stay ? t.queue.basis : t.queue.basisDefault}</p>
          )}
        </div>
      )}
    </Block>
  )
}

export function LogBlock({ t, events, zoneName }: { t: VmTexts; events: VigiaEvent[]; zoneName: (id?: string) => string }) {
  const last = events.slice(-30).reverse()
  return (
    <Block title={t.log.title}>
      {last.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t.log.empty}</p>
      ) : (
        <ol className="max-h-72 space-y-1 overflow-y-auto pr-1 text-[13px]">
          {last.map((e, i) => (
            <li key={`${e.t}-${i}`} className="flex gap-2">
              <span className="hm-measured shrink-0 text-muted-foreground">
                {new Date(e.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
              <span className="min-w-0">
                {t.event[e.type]}
                {e.zoneId ? `, ${zoneName(e.zoneId)}` : ''}
                {e.type === 'fila' && typeof e.value === 'number' ? `, ${e.value}` : ''}
                {(e.type === 'atendimento' || e.type === 'saida' || e.type === 'limpa') && typeof e.value === 'number' ? `, ${t.minutes(e.value)}` : ''}
                {e.source === 'manual' ? ` (${t.event.manual})` : ''}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Block>
  )
}

export function ReportPanel({ t, events, demoEvents, settings, zoneName, onClear }: {
  t: VmTexts; events: VigiaEvent[]; demoEvents: VigiaEvent[]; settings: VigiaSettings; zoneName: (id?: string) => string; onClear: () => void
}) {
  const [useDemo, setUseDemo] = useState(events.length === 0 && demoEvents.length > 0)
  const data = useDemo ? demoEvents : events
  const report = useMemo(() => buildReport(data, settings), [data, settings])
  const days = [...new Set(report.rows.map((r) => r.day))]
  const [day, setDay] = useState<number | null>(null)
  const shownDay = day !== null && days.includes(day) ? day : days[days.length - 1] ?? null
  const rows = report.rows.filter((r) => r.day === shownDay)
  const stat = (label: string, value: string) => (
    <div className="min-w-0">
      <p className="text-[13px] text-muted-foreground">{label}</p>
      <p className="hm-measured text-xl font-medium">{value}</p>
    </div>
  )
  return (
    <div className="space-y-4" data-testid="vm-report">
      <div className="flex flex-wrap items-center gap-2">
        <span className={typeScale.label}>{t.report.source}:</span>
        <button type="button" aria-pressed={!useDemo} className={cn(chip, !useDemo && 'border-primary text-primary')} onClick={() => setUseDemo(false)}>{t.report.real}</button>
        <button type="button" aria-pressed={useDemo} className={cn(chip, useDemo && 'border-primary text-primary')} onClick={() => setUseDemo(true)}>{t.report.demo}</button>
      </div>
      {data.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t.report.empty}</p>
      ) : (
        <>
          <div className={cn(surface.panel, 'grid grid-cols-2 gap-4 p-4 md:grid-cols-5')}>
            {stat(t.report.arrivals, String(report.arrivals))}
            {stat(t.report.avgStay, t.report.min(report.avgStayMin))}
            {stat(t.report.avgService, t.report.min(report.avgFirstServiceMin))}
            {stat(t.report.avgClean, t.report.min(report.avgCleanMin))}
            {stat(t.report.alerts, String(report.noServiceAlerts))}
          </div>
          {days.length > 0 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label={t.report.day}>
              {days.map((d) => (
                <button key={d} type="button" aria-pressed={d === shownDay} className={cn(chip, d === shownDay && 'border-primary text-primary')} onClick={() => setDay(d)}>
                  {t.report.days[d]}
                </button>
              ))}
            </div>
          )}
          <div className={cn(surface.panel, 'overflow-x-auto')}>
            <table className="w-full min-w-[420px] text-sm">
              <thead>
                <tr className="border-b border-white/[0.06] text-left text-[13px] text-muted-foreground">
                  <th className="px-4 py-2 font-medium">{t.report.hour}</th>
                  <th className="px-4 py-2 font-medium">{t.report.arrivalsPerDay}</th>
                  <th className="px-4 py-2 font-medium">{t.report.occupied}</th>
                  <th className="px-4 py-2 font-medium">{t.report.waiters}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.hour} className="border-b border-white/[0.04] last:border-0">
                    <td className="hm-measured px-4 py-2">{String(r.hour).padStart(2, '0')}:00</td>
                    <td className="hm-measured px-4 py-2">{String(r.arrivalsPerDay).replace('.', ',')}</td>
                    <td className="hm-measured px-4 py-2">{String(r.avgOccupiedTables).replace('.', ',')}</td>
                    <td className="hm-measured px-4 py-2 font-medium">{r.suggestedWaiters}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="max-w-2xl text-[13px] leading-relaxed text-muted-foreground">{t.report.formula(settings.tablesPerWaiter)}</p>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={!data.length} className={secondaryButton} onClick={() => downloadText('vigia-mesas-relatorio.csv', reportToCsv(report, t.report.daysShort))}>
          {t.report.exportReport}
        </button>
        <button type="button" disabled={!data.length} className={secondaryButton} onClick={() => downloadText('vigia-mesas-eventos.csv', eventsToCsv(data, zoneName))}>
          {t.report.exportEvents}
        </button>
        {!useDemo && events.length > 0 && (
          <button type="button" className={cn(chip, 'ml-auto')} onClick={() => { if (window.confirm(t.report.confirmClear)) onClear() }}>
            {t.report.clear}
          </button>
        )}
      </div>
    </div>
  )
}

const NUM_FIELDS: Array<{ key: keyof VigiaSettings; step: number; max: number }> = [
  { key: 'noServiceMin', step: 1, max: 60 },
  { key: 'dirtyAlertMin', step: 1, max: 60 },
  { key: 'tablesPerWaiter', step: 1, max: 20 },
  { key: 'defaultStayMin', step: 5, max: 240 },
  { key: 'enterGraceSec', step: 1, max: 120 },
  { key: 'leaveGraceSec', step: 5, max: 600 },
  { key: 'settleSec', step: 5, max: 300 },
  { key: 'waiterMinSec', step: 1, max: 60 },
  { key: 'cleanClearSec', step: 1, max: 120 },
  { key: 'minScore', step: 0.05, max: 1 },
]

export function SettingsPanel({ t, settings, onChange }: { t: VmTexts; settings: VigiaSettings; onChange: (s: VigiaSettings) => void }) {
  const labels = t.settings as unknown as Record<string, string>
  return (
    <div className="space-y-4" data-testid="vm-settings">
      <div className={cn(surface.panel, 'grid gap-4 p-4 sm:grid-cols-2')}>
        {NUM_FIELDS.map(({ key, step, max }) => (
          <label key={key} className="flex flex-col gap-1.5 text-sm">
            <span className="text-muted-foreground">{labels[key]}</span>
            <input
              type="number"
              min={key === 'tablesPerWaiter' ? 1 : 0}
              max={max}
              step={step}
              value={settings[key] as number}
              onChange={(e) => {
                const v = Number(e.target.value)
                if (Number.isFinite(v) && v >= 0 && v <= max) onChange({ ...settings, [key]: key === 'tablesPerWaiter' ? Math.max(1, v) : v })
              }}
              className={cn('hm-measured rounded-md border border-white/[0.1] bg-transparent px-3 py-2', focusRing)}
            />
          </label>
        ))}
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" checked={settings.autoClean} onChange={(e) => onChange({ ...settings, autoClean: e.target.checked })} className="h-4 w-4 accent-[hsl(43_80%_55%)]" />
          {t.settings.autoClean}
        </label>
      </div>
      <p className="max-w-2xl text-[13px] leading-relaxed text-muted-foreground">{t.settings.heuristic}</p>
      <button type="button" className={chip} onClick={() => onChange({ ...DEFAULT_SETTINGS })}>{t.settings.reset}</button>
    </div>
  )
}
