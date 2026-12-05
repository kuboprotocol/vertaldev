// Motor do Vigia de Mesas: recebe as detecções de cada quadro e decide o estado de cada mesa.
// Puro (sem DOM, sem relógio próprio): o tempo vem do quadro, então os testes controlam tudo.
//
// Estados: livre (verde) → ocupada (vermelho, cronômetro) → limpeza (amarelo) → livre.
//
// Heurísticas (documentadas em docs/vigia-mesas/README.md; o dono pode corrigir à mão):
// - Cliente = pessoa "sentada" (caixa mais larga que alta) dentro da zona da mesa.
// - Garçom = pessoa "em pé" (caixa bem mais alta que larga) que fica alguns segundos na zona de uma mesa
//   ocupada, depois que os clientes já se acomodaram. É uma estimativa: o botão "Atendido" sempre vale.
// - Mesa limpa = depois que a mesa vagou, a câmera viu louça/comida e depois deixou de ver por alguns segundos.
//   Se a câmera nunca viu louça, espera o botão "Limpa".
import { boxOverlap, boxCenter, pointInPolygon, type Box, type Zone } from './geometry'

export interface Detection {
  label: string
  score: number
  /** Caixa normalizada (0 a 1). */
  box: Box
}

export interface Frame {
  /** Instante do quadro em ms (Date.now() ao vivo; relógio acelerado na demonstração). */
  t: number
  detections: Detection[]
  /** Largura/altura do quadro em pixels. A caixa normalizada distorce sem isso. Padrão 16/9. */
  aspect?: number
}

export interface VigiaSettings {
  /** Alerta quando o cliente está sentado há X minutos sem garçom. */
  noServiceMin: number
  /** Alerta quando a mesa vagou há X minutos e ainda não foi limpa. */
  dirtyAlertMin: number
  /** Segundos com cliente sentado até a mesa contar como ocupada. */
  enterGraceSec: number
  /** Segundos sem ninguém sentado até a mesa contar como vaga. */
  leaveGraceSec: number
  /** Segundos de pessoa em pé na mesa para contar como atendimento. */
  waiterMinSec: number
  /** Segundos depois de sentar em que pessoa em pé ainda é o próprio cliente se acomodando. */
  settleSec: number
  /** Altura/largura (em pixels) a partir da qual a pessoa conta como em pé. */
  standingRatio: number
  /** Fração mínima da caixa da pessoa dentro da zona. */
  minOverlap: number
  /** Segundos sem louça visível para a mesa contar como limpa. */
  cleanClearSec: number
  /** Marcar limpeza sozinho quando a louça some da imagem. */
  autoClean: boolean
  /** Confiança mínima da detecção. */
  minScore: number
  /** Mesas que um garçom atende bem ao mesmo tempo (usado no relatório). */
  tablesPerWaiter: number
  /** Estadia média usada antes de haver histórico. */
  defaultStayMin: number
  /** Limpeza média usada antes de haver histórico. */
  defaultCleanMin: number
}

export const DEFAULT_SETTINGS: VigiaSettings = {
  noServiceMin: 5,
  dirtyAlertMin: 3,
  enterGraceSec: 10,
  leaveGraceSec: 30,
  waiterMinSec: 3,
  settleSec: 45,
  standingRatio: 1.6,
  minOverlap: 0.35,
  cleanClearSec: 15,
  autoClean: true,
  minScore: 0.4,
  tablesPerWaiter: 4,
  defaultStayMin: 45,
  defaultCleanMin: 3,
}

export function normalizeSettings(s: Partial<VigiaSettings> | null | undefined): VigiaSettings {
  const out = { ...DEFAULT_SETTINGS }
  if (!s || typeof s !== 'object') return out
  for (const k of Object.keys(DEFAULT_SETTINGS) as Array<keyof VigiaSettings>) {
    const v = (s as Record<string, unknown>)[k]
    if (typeof DEFAULT_SETTINGS[k] === 'boolean') {
      if (typeof v === 'boolean') (out as Record<string, unknown>)[k] = v
    } else if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
      (out as Record<string, unknown>)[k] = v
    }
  }
  if (out.tablesPerWaiter < 1) out.tablesPerWaiter = 1
  return out
}

export type TableStatus = 'livre' | 'ocupada' | 'limpeza'

export interface TableState {
  zoneId: string
  status: TableStatus
  /** Pessoas sentadas na zona neste quadro. */
  seated: number
  /** Pessoas em pé na zona neste quadro. */
  standing: number
  /** Desde quando há cliente sentado sem interrupção (para entrar em "ocupada"). */
  presentSince: number | null
  /** Desde quando não há cliente sentado (para sair de "ocupada"). */
  absentSince: number | null
  /** Início da estadia atual. */
  seatedSince: number | null
  /** Primeiro atendimento da estadia atual. */
  servedAt: number | null
  waiterSince: number | null
  /** Quando a mesa vagou (início da espera por limpeza). */
  vacatedAt: number | null
  clutterSeen: boolean
  clearSince: number | null
  alertedNoService: boolean
  alertedDirty: boolean
}

export type EventType =
  | 'chegada'
  | 'atendimento'
  | 'saida'
  | 'limpa'
  | 'alerta_sem_atendimento'
  | 'alerta_limpeza'
  | 'fila'

export interface VigiaEvent {
  t: number
  type: EventType
  zoneId?: string
  /** chegada: pessoas; atendimento: ms até o 1º atendimento; saida: ms de estadia; limpa: ms de espera; fila: pessoas. */
  value?: number
  source?: 'auto' | 'manual'
}

export interface EngineState {
  tables: Record<string, TableState>
  /** Pessoas na zona de entrada neste quadro. */
  queue: number
  queueSince: number | null
  queueLogged: boolean
  lastT: number | null
}

export const PERSON = 'person'
/** Louça e comida do COCO: indicam mesa por limpar. */
export const CLUTTER_LABELS = new Set([
  'cup', 'bottle', 'wine glass', 'bowl', 'fork', 'knife', 'spoon',
  'sandwich', 'pizza', 'cake', 'donut', 'hot dog', 'banana', 'apple', 'orange', 'broccoli', 'carrot',
])

export function emptyTable(zoneId: string): TableState {
  return {
    zoneId, status: 'livre', seated: 0, standing: 0,
    presentSince: null, absentSince: null, seatedSince: null, servedAt: null, waiterSince: null,
    vacatedAt: null, clutterSeen: false, clearSince: null, alertedNoService: false, alertedDirty: false,
  }
}

export function initialState(): EngineState {
  return { tables: {}, queue: 0, queueSince: null, queueLogged: false, lastT: null }
}

/** Em pé ou sentado, pela proporção da caixa em pixels. Heurística (ver cabeçalho). */
export function isStanding(box: Box, aspect = 16 / 9, ratio = DEFAULT_SETTINGS.standingRatio): boolean {
  if (box.w <= 0) return false
  return box.h / box.w / aspect >= ratio
}

interface Assigned { seated: number; standing: number; clutter: boolean }

/** Cada pessoa conta só na zona em que mais se sobrepõe (mesas vizinhas não dividem o mesmo cliente). */
export function assignDetections(frame: Frame, zones: Zone[], s: VigiaSettings): { tables: Record<string, Assigned>; queue: number } {
  const tables: Record<string, Assigned> = {}
  const mesas = zones.filter((z) => z.kind === 'mesa')
  const entradas = zones.filter((z) => z.kind === 'entrada')
  for (const z of mesas) tables[z.id] = { seated: 0, standing: 0, clutter: false }
  let queue = 0
  const aspect = frame.aspect && frame.aspect > 0 ? frame.aspect : 16 / 9
  for (const d of frame.detections) {
    if (!(d.score >= s.minScore)) continue
    if (d.label === PERSON) {
      let best: Zone | null = null
      let bestOv = 0
      for (const z of [...mesas, ...entradas]) {
        const ov = boxOverlap(d.box, z.points)
        if (ov > bestOv) { bestOv = ov; best = z }
      }
      if (!best || bestOv < s.minOverlap) continue
      if (best.kind === 'entrada') { queue++; continue }
      if (isStanding(d.box, aspect, s.standingRatio)) tables[best.id].standing++
      else tables[best.id].seated++
    } else if (CLUTTER_LABELS.has(d.label)) {
      const c = boxCenter(d.box)
      for (const z of mesas) if (pointInPolygon(c, z.points)) { tables[z.id].clutter = true; break }
    }
  }
  return { tables, queue }
}

/** Falha curta do detector que não interrompe a presença de quem está chegando. */
export const FLICKER_MS = 3000
const sec = (n: number) => n * 1000
const min = (n: number) => n * 60_000

/** Avança um quadro. Devolve o novo estado e os eventos que aconteceram nele. */
export function step(prev: EngineState, frame: Frame, zones: Zone[], settings: VigiaSettings): { state: EngineState; events: VigiaEvent[] } {
  const s = settings
  const t = frame.t
  const events: VigiaEvent[] = []
  const seen = assignDetections(frame, zones, s)
  const tables: Record<string, TableState> = {}

  for (const z of zones) {
    if (z.kind !== 'mesa') continue
    const tb: TableState = { ...(prev.tables[z.id] ?? emptyTable(z.id)) }
    const a = seen.tables[z.id]
    tb.seated = a.seated
    tb.standing = a.standing
    if (a.clutter) tb.clutterSeen = tb.status !== 'livre' ? true : tb.clutterSeen

    // Presença de cliente (com tolerância para piscadas do detector).
    if (a.seated > 0) {
      tb.absentSince = null
      if (tb.presentSince === null) tb.presentSince = t
    } else {
      if (tb.absentSince === null) tb.absentSince = t
      if (tb.status !== 'ocupada' && tb.presentSince !== null && t - tb.absentSince >= FLICKER_MS) {
        // Sumiu antes de virar ocupada: não era chegada (piscadas curtas do detector são toleradas).
        tb.presentSince = null
      }
    }

    if (tb.status !== 'ocupada') {
      if (tb.presentSince !== null && a.seated > 0 && t - tb.presentSince >= sec(s.enterGraceSec)) {
        // Mesa em limpeza recebeu cliente: se a louça já tinha sumido antes de sentarem, a limpeza
        // aconteceu nesse instante; se não, fica sem registro de tempo.
        if (tb.status === 'limpeza' && tb.vacatedAt !== null && s.autoClean && tb.clutterSeen && tb.clearSince !== null && tb.clearSince <= tb.presentSince) {
          events.push({ t: tb.clearSince, type: 'limpa', zoneId: z.id, value: Math.max(0, tb.clearSince - tb.vacatedAt), source: 'auto' })
        }
        tb.status = 'ocupada'
        tb.seatedSince = tb.presentSince
        tb.servedAt = null
        tb.waiterSince = null
        tb.vacatedAt = null
        tb.clearSince = null
        tb.clutterSeen = a.clutter
        tb.alertedNoService = false
        tb.alertedDirty = false
        events.push({ t: tb.seatedSince, type: 'chegada', zoneId: z.id, value: a.seated, source: 'auto' })
      }
    }

    if (tb.status === 'ocupada' && tb.seatedSince !== null) {
      // Garçom (heurística): pessoa em pé por alguns segundos, depois do tempo de acomodação.
      if (tb.servedAt === null) {
        const settled = t - tb.seatedSince >= sec(s.settleSec)
        if (a.standing > 0 && settled) {
          if (tb.waiterSince === null) tb.waiterSince = t
          if (t - tb.waiterSince >= sec(s.waiterMinSec)) {
            tb.servedAt = tb.waiterSince
            events.push({ t: tb.servedAt, type: 'atendimento', zoneId: z.id, value: tb.servedAt - tb.seatedSince, source: 'auto' })
          }
        } else {
          tb.waiterSince = null
        }
      }
      if (tb.servedAt === null && !tb.alertedNoService && t - tb.seatedSince >= min(s.noServiceMin)) {
        tb.alertedNoService = true
        events.push({ t, type: 'alerta_sem_atendimento', zoneId: z.id, value: t - tb.seatedSince, source: 'auto' })
      }
      // Saída: ninguém sentado durante a carência.
      if (a.seated === 0 && tb.absentSince !== null && t - tb.absentSince >= sec(s.leaveGraceSec)) {
        const left = tb.absentSince
        events.push({ t: left, type: 'saida', zoneId: z.id, value: Math.max(0, left - tb.seatedSince), source: 'auto' })
        tb.status = 'limpeza'
        tb.vacatedAt = left
        tb.seatedSince = null
        tb.presentSince = null
        tb.waiterSince = null
        tb.clearSince = a.clutter ? null : t
        tb.alertedDirty = false
      }
    } else if (tb.status === 'limpeza' && tb.vacatedAt !== null) {
      if (a.clutter) tb.clearSince = null
      else if (tb.clearSince === null) tb.clearSince = t
      if (s.autoClean && tb.clutterSeen && tb.clearSince !== null && t - tb.clearSince >= sec(s.cleanClearSec)) {
        events.push({ t: tb.clearSince, type: 'limpa', zoneId: z.id, value: Math.max(0, tb.clearSince - tb.vacatedAt), source: 'auto' })
        resetToFree(tb)
      } else if (!tb.alertedDirty && t - tb.vacatedAt >= min(s.dirtyAlertMin)) {
        tb.alertedDirty = true
        events.push({ t, type: 'alerta_limpeza', zoneId: z.id, value: t - tb.vacatedAt, source: 'auto' })
      }
    }
    tables[z.id] = tb
  }

  // Fila na entrada: registra quando se forma e dura a carência de chegada.
  let { queueSince, queueLogged } = prev
  const queue = seen.queue
  if (queue > 0) {
    if (queueSince === null) queueSince = t
    if (!queueLogged && t - queueSince >= sec(s.enterGraceSec)) {
      queueLogged = true
      events.push({ t: queueSince, type: 'fila', value: queue, source: 'auto' })
    }
  } else {
    queueSince = null
    queueLogged = false
  }

  return { state: { tables, queue, queueSince, queueLogged, lastT: t }, events }
}

function resetToFree(tb: TableState) {
  tb.status = 'livre'
  tb.vacatedAt = null
  tb.clearSince = null
  tb.clutterSeen = false
  tb.alertedDirty = false
  tb.alertedNoService = false
  tb.servedAt = null
  tb.seatedSince = null
  tb.presentSince = null
  tb.waiterSince = null
}

export type ManualAction = 'atendido' | 'limpa' | 'liberar'

/** Toques do dono: corrigem a câmera e entram no histórico como "manual". */
export function applyManual(prev: EngineState, zoneId: string, action: ManualAction, t: number): { state: EngineState; events: VigiaEvent[] } {
  const cur = prev.tables[zoneId] ?? emptyTable(zoneId)
  const tb: TableState = { ...cur }
  const events: VigiaEvent[] = []
  if (action === 'atendido' && tb.status === 'ocupada' && tb.seatedSince !== null && tb.servedAt === null) {
    tb.servedAt = t
    events.push({ t, type: 'atendimento', zoneId, value: t - tb.seatedSince, source: 'manual' })
  } else if (action === 'liberar' && tb.status === 'ocupada' && tb.seatedSince !== null) {
    events.push({ t, type: 'saida', zoneId, value: Math.max(0, t - tb.seatedSince), source: 'manual' })
    tb.status = 'limpeza'
    tb.vacatedAt = t
    tb.seatedSince = null
    tb.presentSince = null
    tb.absentSince = t
    tb.clearSince = null
    tb.alertedDirty = false
  } else if (action === 'limpa' && tb.status === 'limpeza' && tb.vacatedAt !== null) {
    events.push({ t, type: 'limpa', zoneId, value: Math.max(0, t - tb.vacatedAt), source: 'manual' })
    resetToFree(tb)
  } else {
    return { state: prev, events }
  }
  return { state: { ...prev, tables: { ...prev.tables, [zoneId]: tb } }, events }
}

/** Alertas que ainda valem agora (para a faixa de alertas da tela). */
export function activeAlerts(state: EngineState, zones: Zone[], s: VigiaSettings, t: number): Array<{ zoneId: string; kind: 'sem_atendimento' | 'limpeza'; sinceMs: number }> {
  const out: Array<{ zoneId: string; kind: 'sem_atendimento' | 'limpeza'; sinceMs: number }> = []
  for (const z of zones) {
    const tb = state.tables[z.id]
    if (!tb) continue
    if (tb.status === 'ocupada' && tb.seatedSince !== null && tb.servedAt === null && t - tb.seatedSince >= min(s.noServiceMin)) {
      out.push({ zoneId: z.id, kind: 'sem_atendimento', sinceMs: t - tb.seatedSince })
    }
    if (tb.status === 'limpeza' && tb.vacatedAt !== null && t - tb.vacatedAt >= min(s.dirtyAlertMin)) {
      out.push({ zoneId: z.id, kind: 'limpeza', sinceMs: t - tb.vacatedAt })
    }
  }
  return out.sort((a, b) => b.sinceMs - a.sinceMs)
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)

/** Médias recentes do histórico (últimas N ocorrências), com o padrão dos ajustes quando não há dados. */
export function recentAverages(events: VigiaEvent[], s: VigiaSettings, lastN = 50): { stayMs: number; cleanMs: number; fromHistory: { stay: boolean; clean: boolean } } {
  const stays: number[] = []
  const cleans: number[] = []
  for (let i = events.length - 1; i >= 0 && (stays.length < lastN || cleans.length < lastN); i--) {
    const e = events[i]
    if (e.type === 'saida' && typeof e.value === 'number' && stays.length < lastN) stays.push(e.value)
    if (e.type === 'limpa' && typeof e.value === 'number' && cleans.length < lastN) cleans.push(e.value)
  }
  const st = mean(stays)
  const cl = mean(cleans)
  return {
    stayMs: st ?? min(s.defaultStayMin),
    cleanMs: cl ?? min(s.defaultCleanMin),
    fromHistory: { stay: st !== null, clean: cl !== null },
  }
}

export interface NextFree { zoneId: string; status: TableStatus; etaMs: number }

/**
 * Qual mesa deve vagar primeiro. Livre = 0. Em limpeza = limpeza média menos o tempo já esperando.
 * Ocupada = estadia média menos o tempo já sentado, mais a limpeza média. Ordenado do mais cedo.
 */
export function predictNextFree(state: EngineState, zones: Zone[], events: VigiaEvent[], s: VigiaSettings, t: number): NextFree[] {
  const avg = recentAverages(events, s)
  const out: NextFree[] = []
  for (const z of zones) {
    if (z.kind !== 'mesa') continue
    const tb = state.tables[z.id] ?? emptyTable(z.id)
    let eta = 0
    if (tb.status === 'limpeza' && tb.vacatedAt !== null) eta = Math.max(0, avg.cleanMs - (t - tb.vacatedAt))
    else if (tb.status === 'ocupada' && tb.seatedSince !== null) eta = Math.max(0, avg.stayMs - (t - tb.seatedSince)) + avg.cleanMs
    out.push({ zoneId: z.id, status: tb.status, etaMs: eta })
  }
  const rank: Record<TableStatus, number> = { livre: 0, limpeza: 1, ocupada: 2 }
  return out.sort((a, b) => a.etaMs - b.etaMs || rank[a.status] - rank[b.status])
}
