// Relatório do Vigia de Mesas: movimento por hora e dia da semana, médias e garçons sugeridos.
// Só usa o histórico de eventos (contagens e horários). Nenhuma imagem.
import type { VigiaEvent, VigiaSettings } from './engine'

export interface LocalSlot { day: number; hour: number; dateKey: string }

/** Dia da semana (0 = domingo) e hora no relógio do aparelho do restaurante. */
export function localSlot(t: number): LocalSlot {
  const d = new Date(t)
  return {
    day: d.getDay(),
    hour: d.getHours(),
    dateKey: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`,
  }
}

export interface HourRow {
  day: number
  hour: number
  /** Chegadas por dia observado, em média. */
  arrivalsPerDay: number
  /** Mesas ocupadas ao mesmo tempo, em média, nessa hora. */
  avgOccupiedTables: number
  /** Garçons sugeridos = arredondar para cima(mesas ocupadas em média / mesas por garçom). Mínimo 1 se houve movimento. */
  suggestedWaiters: number
}

export interface Report {
  daysObserved: Record<number, number>
  rows: HourRow[]
  avgStayMin: number | null
  avgFirstServiceMin: number | null
  avgCleanMin: number | null
  arrivals: number
  noServiceAlerts: number
  dirtyAlerts: number
  queues: number
  tablesPerWaiter: number
}

const avgMin = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length / 60_000 : null)
const round1 = (n: number) => Math.round(n * 10) / 10

export function suggestWaiters(avgOccupiedTables: number, tablesPerWaiter: number, hadMovement: boolean): number {
  if (!hadMovement && avgOccupiedTables <= 0) return 0
  return Math.max(1, Math.ceil(avgOccupiedTables / Math.max(1, tablesPerWaiter) - 1e-9))
}

/**
 * Monta o relatório. As estadias completas (evento "saida", que traz a duração) viram intervalos
 * [saída - duração, saída] e são distribuídas minuto a minuto nas horas que cobrem.
 */
export function buildReport(events: VigiaEvent[], s: Pick<VigiaSettings, 'tablesPerWaiter'>, slot: (t: number) => LocalSlot = localSlot): Report {
  const days: Record<number, Set<string>> = {}
  const arrivals = new Map<string, number>()
  const occMinutes = new Map<string, number>()
  const key = (d: number, h: number) => `${d}:${h}`
  const stays: number[] = []
  const firstService: number[] = []
  const cleans: number[] = []
  let arrivalsTotal = 0
  let noService = 0
  let dirty = 0
  let queues = 0

  const markDay = (t: number) => {
    const sl = slot(t)
    ;(days[sl.day] ??= new Set()).add(sl.dateKey)
    return sl
  }

  for (const e of events) {
    if (e.type === 'chegada') {
      const sl = markDay(e.t)
      arrivalsTotal++
      arrivals.set(key(sl.day, sl.hour), (arrivals.get(key(sl.day, sl.hour)) ?? 0) + 1)
    } else if (e.type === 'saida' && typeof e.value === 'number') {
      stays.push(e.value)
      // Espalha a estadia nas horas (passo de 1 minuto; estadia limitada a 12 h para dado ruim não travar).
      const end = e.t
      const start = end - Math.min(e.value, 12 * 3_600_000)
      for (let m = start; m < end; m += 60_000) {
        const sl = markDay(m)
        const k = key(sl.day, sl.hour)
        occMinutes.set(k, (occMinutes.get(k) ?? 0) + Math.min(1, (end - m) / 60_000))
      }
    } else if (e.type === 'atendimento' && typeof e.value === 'number') {
      firstService.push(e.value)
    } else if (e.type === 'limpa' && typeof e.value === 'number') {
      cleans.push(e.value)
    } else if (e.type === 'alerta_sem_atendimento') noService++
    else if (e.type === 'alerta_limpeza') dirty++
    else if (e.type === 'fila') queues++
  }

  const daysObserved: Record<number, number> = {}
  for (const [d, set] of Object.entries(days)) daysObserved[Number(d)] = set.size

  const keys = new Set([...arrivals.keys(), ...occMinutes.keys()])
  const rows: HourRow[] = [...keys]
    .map((k) => {
      const [day, hour] = k.split(':').map(Number)
      const n = Math.max(1, daysObserved[day] ?? 1)
      const arr = (arrivals.get(k) ?? 0) / n
      const occ = (occMinutes.get(k) ?? 0) / 60 / n
      return {
        day,
        hour,
        arrivalsPerDay: round1(arr),
        avgOccupiedTables: round1(occ),
        suggestedWaiters: suggestWaiters(occ, s.tablesPerWaiter, arr > 0),
      }
    })
    .sort((a, b) => a.day - b.day || a.hour - b.hour)

  const r1 = (n: number | null) => (n === null ? null : round1(n))
  return {
    daysObserved,
    rows,
    avgStayMin: r1(avgMin(stays)),
    avgFirstServiceMin: r1(avgMin(firstService)),
    avgCleanMin: r1(avgMin(cleans)),
    arrivals: arrivalsTotal,
    noServiceAlerts: noService,
    dirtyAlerts: dirty,
    queues,
    tablesPerWaiter: s.tablesPerWaiter,
  }
}

/* ------------------------------------------------------------------ CSV */

/** CSV no padrão do Excel brasileiro: ";" entre colunas, vírgula decimal, BOM para acentos. */
const cell = (v: unknown): string => {
  if (v === null || v === undefined) return ''
  const s = typeof v === 'number' ? String(v).replace('.', ',') : String(v)
  return /[";\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
export const toCsv = (rows: unknown[][]): string => '\uFEFF' + rows.map((r) => r.map(cell).join(';')).join('\r\n') + '\r\n'

export function reportToCsv(r: Report, dayNames: string[]): string {
  const rows: unknown[][] = [['dia', 'hora', 'chegadas_por_dia', 'mesas_ocupadas_media', 'garcons_sugeridos']]
  for (const row of r.rows) rows.push([dayNames[row.day], `${String(row.hour).padStart(2, '0')}:00`, row.arrivalsPerDay, row.avgOccupiedTables, row.suggestedWaiters])
  rows.push([])
  rows.push(['estadia_media_min', r.avgStayMin])
  rows.push(['tempo_ate_atendimento_min', r.avgFirstServiceMin])
  rows.push(['tempo_de_limpeza_min', r.avgCleanMin])
  rows.push(['mesas_por_garcom', r.tablesPerWaiter])
  return toCsv(rows)
}

export function eventsToCsv(events: VigiaEvent[], zoneName: (id?: string) => string): string {
  const rows: unknown[][] = [['data_hora', 'evento', 'mesa', 'valor', 'origem']]
  for (const e of events) {
    const d = new Date(e.t)
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`
    const value = e.type === 'chegada' || e.type === 'fila' ? e.value : typeof e.value === 'number' ? round1(e.value / 60_000) : ''
    rows.push([iso, e.type, e.zoneId ? zoneName(e.zoneId) : '', value, e.source ?? ''])
  }
  return toCsv(rows)
}
