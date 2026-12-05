// Onde o Vigia de Mesas guarda o que precisa: só no navegador (localStorage), por conta.
// Guarda o desenho das mesas, os ajustes e o histórico de eventos (horários e contagens).
// Nunca guarda imagem, rosto ou endereço da câmera IP (pode ter senha embutida).
import { isValidZone, type Zone } from './geometry'
import { normalizeSettings, type VigiaEvent, type VigiaSettings } from './engine'

export const STORAGE_PREFIX = 'vertal.vigiaMesas.v1:'
export const MAX_EVENTS = 20_000

export interface VigiaSaved {
  zones: Zone[]
  settings: VigiaSettings
  events: VigiaEvent[]
  sound: boolean
}

const EVENT_TYPES = new Set(['chegada', 'atendimento', 'saida', 'limpa', 'alerta_sem_atendimento', 'alerta_limpeza', 'fila'])

export function storageKey(userId: string | null | undefined): string {
  return STORAGE_PREFIX + (userId || 'anon')
}

function cleanZones(raw: unknown): Zone[] {
  if (!Array.isArray(raw)) return []
  const out: Zone[] = []
  for (const z of raw) {
    if (!z || typeof z !== 'object') continue
    const r = z as Record<string, unknown>
    if (typeof r.id !== 'string' || !Array.isArray(r.points)) continue
    const points = (r.points as unknown[])
      .filter((p): p is { x: number; y: number } => !!p && typeof (p as { x: unknown }).x === 'number' && typeof (p as { y: unknown }).y === 'number')
      .map((p) => ({ x: Math.min(1, Math.max(0, p.x)), y: Math.min(1, Math.max(0, p.y)) }))
    const zone: Zone = {
      id: r.id.slice(0, 64),
      name: typeof r.name === 'string' ? r.name.slice(0, 40) : 'Mesa',
      kind: r.kind === 'entrada' ? 'entrada' : 'mesa',
      points,
    }
    if (isValidZone(zone)) out.push(zone)
  }
  return out
}

function cleanEvents(raw: unknown): VigiaEvent[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((e): e is VigiaEvent => !!e && typeof e === 'object' && typeof (e as VigiaEvent).t === 'number' && EVENT_TYPES.has((e as VigiaEvent).type))
    .slice(-MAX_EVENTS)
}

export function loadSaved(userId: string | null | undefined, storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage): VigiaSaved | null {
  try {
    const raw = storage?.getItem(storageKey(userId))
    if (!raw) return null
    const j = JSON.parse(raw) as Record<string, unknown>
    return {
      zones: cleanZones(j.zones),
      settings: normalizeSettings(j.settings as Partial<VigiaSettings>),
      events: cleanEvents(j.events),
      sound: j.sound !== false,
    }
  } catch {
    return null
  }
}

export function saveSaved(userId: string | null | undefined, data: VigiaSaved, storage: Pick<Storage, 'setItem'> | undefined = globalThis.localStorage): boolean {
  try {
    storage?.setItem(storageKey(userId), JSON.stringify({
      zones: data.zones,
      settings: data.settings,
      events: data.events.slice(-MAX_EVENTS),
      sound: data.sound,
    }))
    return true
  } catch {
    return false
  }
}
