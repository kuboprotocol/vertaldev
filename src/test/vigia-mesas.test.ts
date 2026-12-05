import { describe, expect, it } from 'vitest'
import { boxOverlap, isValidZone, pointInPolygon, rectToPoints, type Zone } from '@/lib/vigiaMesas/geometry'
import {
  DEFAULT_SETTINGS,
  activeAlerts,
  applyManual,
  assignDetections,
  initialState,
  isStanding,
  normalizeSettings,
  predictNextFree,
  recentAverages,
  step,
  type Detection,
  type EngineState,
  type VigiaEvent,
} from '@/lib/vigiaMesas/engine'
import { buildReport, eventsToCsv, reportToCsv, suggestWaiters } from '@/lib/vigiaMesas/report'
import { isVigiaMesasEnabled, vigiaMesasAllowed, VIGIA_MESAS_OWNER_IDS } from '@/lib/vigiaMesas/flags'
import { loadSaved, saveSaved, storageKey } from '@/lib/vigiaMesas/storage'
import { createDemoSim, demoZones, DEMO_ASPECT } from '@/lib/vigiaMesas/demo'
import { normalizeMediapipe } from '@/lib/vigiaMesas/detector'

const S = DEFAULT_SETTINGS
const A = 16 / 9
const T0 = new Date(2026, 11, 4, 20, 0, 0).getTime() // sexta 20h, relógio local
const sec = (n: number) => n * 1000
const min = (n: number) => n * 60_000

const mesa1: Zone = { id: 'm1', name: 'Mesa 1', kind: 'mesa', points: rectToPoints({ x: 0.1, y: 0.1 }, { x: 0.4, y: 0.5 }) }
const mesa2: Zone = { id: 'm2', name: 'Mesa 2', kind: 'mesa', points: rectToPoints({ x: 0.5, y: 0.1 }, { x: 0.8, y: 0.5 }) }
const entrada: Zone = { id: 'e', name: 'Entrada', kind: 'entrada', points: rectToPoints({ x: 0, y: 0.7 }, { x: 0.3, y: 1 }) }
const ZONES = [mesa1, mesa2, entrada]

// Sentado: caixa larga (0,1 x 0,1 num quadro 16:9 → proporção 0,56). Em pé: 0,04 x 0,2 → 2,8.
const seated = (cx: number, cy: number): Detection => ({ label: 'person', score: 0.9, box: { x: cx - 0.05, y: cy - 0.05, w: 0.1, h: 0.1 } })
const standing = (cx: number, cy: number): Detection => ({ label: 'person', score: 0.9, box: { x: cx - 0.02, y: cy - 0.1, w: 0.04, h: 0.2 } })
const cup = (cx: number, cy: number): Detection => ({ label: 'cup', score: 0.8, box: { x: cx - 0.01, y: cy - 0.01, w: 0.02, h: 0.02 } })

/** Roda quadros de `every` ms de `from` até `to` (inclusive) com as mesmas detecções. */
function run(state: EngineState, from: number, to: number, dets: Detection[], every = 1000, zones = ZONES) {
  const events: VigiaEvent[] = []
  for (let t = from; t <= to; t += every) {
    const r = step(state, { t, detections: dets, aspect: A }, zones, S)
    state = r.state
    events.push(...r.events)
  }
  return { state, events }
}

describe('geometria', () => {
  it('ponto no polígono e retângulo normalizado', () => {
    const sq = rectToPoints({ x: 0.4, y: 0.5 }, { x: 0.1, y: 0.1 })
    expect(sq[0]).toEqual({ x: 0.1, y: 0.1 })
    expect(pointInPolygon({ x: 0.2, y: 0.2 }, sq)).toBe(true)
    expect(pointInPolygon({ x: 0.6, y: 0.2 }, sq)).toBe(false)
    const tri = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }]
    expect(pointInPolygon({ x: 0.2, y: 0.2 }, tri)).toBe(true)
    expect(pointInPolygon({ x: 0.8, y: 0.8 }, tri)).toBe(false)
  })
  it('sobreposição da caixa com a zona', () => {
    expect(boxOverlap({ x: 0.2, y: 0.2, w: 0.1, h: 0.1 }, mesa1.points)).toBe(1)
    expect(boxOverlap({ x: 0.35, y: 0.2, w: 0.1, h: 0.1 }, mesa1.points)).toBeCloseTo(0.6, 1)
    expect(boxOverlap({ x: 0.9, y: 0.9, w: 0.05, h: 0.05 }, mesa1.points)).toBe(0)
  })
  it('zona válida precisa de 3 pontos e área', () => {
    expect(isValidZone(mesa1)).toBe(true)
    expect(isValidZone({ points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] })).toBe(false)
    expect(isValidZone({ points: rectToPoints({ x: 0.1, y: 0.1 }, { x: 0.105, y: 0.105 }) })).toBe(false)
  })
})

describe('ocupação da mesa', () => {
  it('em pé x sentado pela proporção em pixels', () => {
    expect(isStanding(seated(0.2, 0.2).box, A)).toBe(false)
    expect(isStanding(standing(0.2, 0.2).box, A)).toBe(true)
  })
  it('cada pessoa conta só na mesa em que mais se sobrepõe; entrada vira fila', () => {
    const r = assignDetections({ t: 0, aspect: A, detections: [seated(0.25, 0.3), seated(0.42, 0.3), standing(0.15, 0.85), { ...seated(0.6, 0.3), score: 0.1 }] }, ZONES, S)
    expect(r.tables.m1.seated).toBe(1) // a pessoa em 0,42 quase não toca a mesa 1 (abaixo de minOverlap)
    expect(r.tables.m2.seated).toBe(0) // confiança baixa é ignorada
    expect(r.queue).toBe(1)
  })
  it('verde → vermelho só depois da carência de chegada', () => {
    let st = initialState()
    let r = run(st, T0, T0 + sec(9), [seated(0.25, 0.3)])
    expect(r.state.tables.m1.status).toBe('livre')
    r = run(r.state, T0 + sec(10), T0 + sec(10), [seated(0.25, 0.3)])
    expect(r.state.tables.m1.status).toBe('ocupada')
    expect(r.state.tables.m1.seatedSince).toBe(T0)
    expect(r.events).toEqual([{ t: T0, type: 'chegada', zoneId: 'm1', value: 1, source: 'auto' }])
    st = r.state
    expect(st.tables.m2.status).toBe('livre')
  })
  it('piscada curta do detector não zera a chegada; ausência longa zera', () => {
    let r = run(initialState(), T0, T0 + sec(4), [seated(0.25, 0.3)])
    r = run(r.state, T0 + sec(5), T0 + sec(6), []) // 2 s sem detecção
    r = run(r.state, T0 + sec(7), T0 + sec(10), [seated(0.25, 0.3)])
    expect(r.state.tables.m1.status).toBe('ocupada')
    let q = run(initialState(), T0, T0 + sec(4), [seated(0.25, 0.3)])
    q = run(q.state, T0 + sec(5), T0 + sec(9), [])
    q = run(q.state, T0 + sec(10), T0 + sec(12), [seated(0.25, 0.3)])
    expect(q.state.tables.m1.status).toBe('livre')
  })
  it('garçom limpando mesa (em pé) não ocupa a mesa', () => {
    const r = run(initialState(), T0, T0 + sec(60), [standing(0.25, 0.3)])
    expect(r.state.tables.m1.status).toBe('livre')
    expect(r.events).toEqual([])
  })
})

describe('cronômetro e alertas', () => {
  const sit = () => run(initialState(), T0, T0 + sec(10), [seated(0.25, 0.3)]).state

  it('alerta de 5 min sem garçom, uma vez só', () => {
    let r = run(sit(), T0 + sec(11), T0 + min(5) - sec(1), [seated(0.25, 0.3)], 5000)
    expect(r.events.filter((e) => e.type === 'alerta_sem_atendimento')).toHaveLength(0)
    r = run(r.state, T0 + min(5), T0 + min(7), [seated(0.25, 0.3)], 5000)
    const alerts = r.events.filter((e) => e.type === 'alerta_sem_atendimento')
    expect(alerts).toHaveLength(1)
    expect(alerts[0].t).toBe(T0 + min(5))
    expect(activeAlerts(r.state, ZONES, S, T0 + min(7))).toEqual([{ zoneId: 'm1', kind: 'sem_atendimento', sinceMs: min(7) }])
  })
  it('limite configurável (2 min)', () => {
    const s2 = { ...S, noServiceMin: 2 }
    let st = sit()
    const evs: VigiaEvent[] = []
    for (let t = T0 + sec(15); t <= T0 + min(2); t += 5000) {
      const r = step(st, { t, detections: [seated(0.25, 0.3)], aspect: A }, ZONES, s2)
      st = r.state
      evs.push(...r.events)
    }
    expect(evs.map((e) => e.type)).toEqual(['alerta_sem_atendimento'])
  })
  it('pessoa em pé depois da acomodação conta como atendimento e cancela o alerta', () => {
    let r = run(sit(), T0 + sec(11), T0 + min(2), [seated(0.25, 0.3)], 5000)
    r = run(r.state, T0 + min(2) + sec(1), T0 + min(2) + sec(5), [seated(0.25, 0.3), standing(0.35, 0.3)])
    const served = r.events.find((e) => e.type === 'atendimento')
    expect(served).toMatchObject({ zoneId: 'm1', source: 'auto', value: min(2) + sec(1) })
    r = run(r.state, T0 + min(3), T0 + min(8), [seated(0.25, 0.3)], 5000)
    expect(r.events.some((e) => e.type === 'alerta_sem_atendimento')).toBe(false)
  })
  it('cliente em pé se acomodando não conta como garçom', () => {
    const r = run(sit(), T0 + sec(11), T0 + sec(40), [seated(0.25, 0.3), standing(0.35, 0.3)])
    expect(r.events.some((e) => e.type === 'atendimento')).toBe(false)
  })
  it('toque "Atendido" registra atendimento manual', () => {
    const st = sit()
    const r = applyManual(st, 'm1', 'atendido', T0 + min(1))
    expect(r.events).toEqual([{ t: T0 + min(1), type: 'atendimento', zoneId: 'm1', value: min(1), source: 'manual' }])
    expect(applyManual(r.state, 'm1', 'atendido', T0 + min(2)).events).toEqual([]) // só o primeiro conta
  })
})

describe('saída e limpeza', () => {
  const occupiedWithCups = () => {
    let r = run(initialState(), T0, T0 + sec(10), [seated(0.25, 0.3)])
    r = run(r.state, T0 + sec(11), T0 + min(30), [seated(0.25, 0.3), cup(0.2, 0.2)], 10_000)
    return r.state
  }
  it('mesa vaga vira amarela; estadia medida até a saída real', () => {
    const r = run(occupiedWithCups(), T0 + min(30) + sec(1), T0 + min(30) + sec(31), [cup(0.2, 0.2)])
    expect(r.state.tables.m1.status).toBe('limpeza')
    const out = r.events.find((e) => e.type === 'saida')
    expect(out).toMatchObject({ t: T0 + min(30) + sec(1), value: min(30) + sec(1) })
  })
  it('alerta de mesa suja e limpeza automática quando a louça some', () => {
    let r = run(occupiedWithCups(), T0 + min(30) + sec(1), T0 + min(34), [cup(0.2, 0.2)], 1000)
    expect(r.events.filter((e) => e.type === 'alerta_limpeza')).toHaveLength(1)
    r = run(r.state, T0 + min(34) + sec(1), T0 + min(34) + sec(16), [])
    expect(r.state.tables.m1.status).toBe('livre')
    const clean = r.events.find((e) => e.type === 'limpa')
    expect(clean).toMatchObject({ source: 'auto', value: min(4) })
  })
  it('sem louça vista, espera o toque "Limpa"', () => {
    let r = run(initialState(), T0, T0 + sec(10), [seated(0.25, 0.3)])
    r = run(r.state, T0 + sec(11), T0 + min(2), [], 1000)
    expect(r.state.tables.m1.status).toBe('limpeza')
    expect(r.events.some((e) => e.type === 'limpa')).toBe(false)
    const m = applyManual(r.state, 'm1', 'limpa', T0 + min(3))
    expect(m.state.tables.m1.status).toBe('livre')
    expect(m.events[0]).toMatchObject({ type: 'limpa', source: 'manual' })
  })
  it('louça some e um novo cliente senta logo em seguida: a limpeza conta no instante em que a louça sumiu', () => {
    let r = run(occupiedWithCups(), T0 + min(30) + sec(1), T0 + min(32), [cup(0.2, 0.2)])
    r = run(r.state, T0 + min(32) + sec(1), T0 + min(32) + sec(12), [seated(0.25, 0.3)])
    expect(r.state.tables.m1.status).toBe('ocupada')
    expect(r.events.map((e) => e.type)).toEqual(['limpa', 'chegada'])
    expect(r.events[0]).toMatchObject({ t: T0 + min(32) + sec(1), value: min(2) })
  })
  it('autoClean desligado: só o toque limpa', () => {
    const s = { ...S, autoClean: false }
    let st = occupiedWithCups()
    for (let t = T0 + min(30) + sec(1); t <= T0 + min(32); t += 1000) st = step(st, { t, detections: [], aspect: A }, ZONES, s).state
    expect(st.tables.m1.status).toBe('limpeza')
  })
  it('"Liberar" fecha a estadia à mão', () => {
    const r = applyManual(occupiedWithCups(), 'm1', 'liberar', T0 + min(31))
    expect(r.state.tables.m1.status).toBe('limpeza')
    expect(r.events[0]).toMatchObject({ type: 'saida', value: min(31), source: 'manual' })
  })
})

describe('fila e próxima mesa', () => {
  it('registra a fila depois da carência', () => {
    const r = run(initialState(), T0, T0 + sec(12), [standing(0.1, 0.85), standing(0.2, 0.85)])
    expect(r.state.queue).toBe(2)
    expect(r.events).toEqual([{ t: T0, type: 'fila', value: 2, source: 'auto' }])
  })
  it('previsão: livre primeiro, depois quem está há mais tempo', () => {
    const events: VigiaEvent[] = [
      { t: 0, type: 'saida', zoneId: 'm1', value: min(40) },
      { t: 0, type: 'saida', zoneId: 'm2', value: min(60) },
      { t: 0, type: 'limpa', zoneId: 'm2', value: min(2) },
    ]
    expect(recentAverages(events, S).stayMs).toBe(min(50))
    expect(recentAverages([], S)).toMatchObject({ stayMs: min(45), cleanMs: min(3), fromHistory: { stay: false, clean: false } })
    const st = initialState()
    st.tables.m1 = { ...run(initialState(), T0, T0 + sec(10), [seated(0.25, 0.3)]).state.tables.m1 }
    st.tables.m2 = { ...st.tables.m1, zoneId: 'm2', seatedSince: T0 - min(45) }
    const p = predictNextFree(st, ZONES, events, S, T0 + min(10))
    expect(p.map((x) => x.zoneId)).toEqual(['m2', 'm1'])
    expect(p[0].etaMs).toBe(min(2)) // já passou da estadia média: só falta a limpeza
    expect(p[1].etaMs).toBe(min(40) + min(2))
    const withFree = predictNextFree(initialState(), ZONES, events, S, T0)
    expect(withFree.every((x) => x.etaMs === 0 && x.status === 'livre')).toBe(true)
  })
})

describe('relatório e garçons sugeridos', () => {
  it('fórmula: arredondar para cima(mesas ocupadas / mesas por garçom), mínimo 1 com movimento', () => {
    expect(suggestWaiters(0, 4, false)).toBe(0)
    expect(suggestWaiters(0, 4, true)).toBe(1)
    expect(suggestWaiters(3.2, 4, true)).toBe(1)
    expect(suggestWaiters(4, 4, true)).toBe(1)
    expect(suggestWaiters(4.1, 4, true)).toBe(2)
    expect(suggestWaiters(9, 4, true)).toBe(3)
  })
  it('chegadas, ocupação por hora, médias', () => {
    const at = (h: number, m = 0) => new Date(2026, 11, 4, h, m).getTime()
    const events: VigiaEvent[] = [
      { t: at(20, 0), type: 'chegada', zoneId: 'm1', value: 2 },
      { t: at(20, 5), type: 'atendimento', zoneId: 'm1', value: min(5) },
      { t: at(20, 10), type: 'chegada', zoneId: 'm2', value: 3 },
      { t: at(20, 12), type: 'atendimento', zoneId: 'm2', value: min(2) },
      { t: at(21, 0), type: 'saida', zoneId: 'm1', value: min(60) },
      { t: at(21, 10), type: 'saida', zoneId: 'm2', value: min(60) },
      { t: at(21, 14), type: 'limpa', zoneId: 'm1', value: min(4) },
      { t: at(21, 10), type: 'alerta_sem_atendimento', zoneId: 'm1' },
    ]
    const r = buildReport(events, { tablesPerWaiter: 1 })
    expect(r.daysObserved[5]).toBe(1)
    const h20 = r.rows.find((x) => x.day === 5 && x.hour === 20)!
    expect(h20.arrivalsPerDay).toBe(2)
    expect(h20.avgOccupiedTables).toBeCloseTo(1.8, 1) // 60 + 50 min
    expect(h20.suggestedWaiters).toBe(2)
    const h21 = r.rows.find((x) => x.day === 5 && x.hour === 21)!
    expect(h21.avgOccupiedTables).toBeCloseTo(0.2, 1)
    expect(r).toMatchObject({ avgStayMin: 60, avgFirstServiceMin: 3.5, avgCleanMin: 4, arrivals: 2, noServiceAlerts: 1 })
  })
  it('média por dia: duas sextas dividem a contagem', () => {
    const fri1 = new Date(2026, 11, 4, 19).getTime()
    const fri2 = new Date(2026, 11, 11, 19).getTime()
    const r = buildReport([
      { t: fri1, type: 'chegada' }, { t: fri1 + 1, type: 'chegada' }, { t: fri2, type: 'chegada' }, { t: fri2 + 1, type: 'chegada' },
    ], { tablesPerWaiter: 4 })
    expect(r.daysObserved[5]).toBe(2)
    expect(r.rows[0]).toMatchObject({ hour: 19, arrivalsPerDay: 2, suggestedWaiters: 1 })
  })
  it('CSV no formato do Excel brasileiro', () => {
    const r = buildReport([{ t: new Date(2026, 11, 4, 19).getTime(), type: 'saida', zoneId: 'm1', value: min(90) }], { tablesPerWaiter: 4 })
    const csv = reportToCsv(r, ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'])
    expect(csv.startsWith('\uFEFFdia;hora;')).toBe(true)
    expect(csv).toContain('estadia_media_min;90')
    const ev = eventsToCsv([{ t: new Date(2026, 11, 4, 19, 5, 0).getTime(), type: 'atendimento', zoneId: 'm1', value: 90_000, source: 'manual' }], () => 'Mesa "1"; canto')
    expect(ev).toContain('2026-12-04 19:05:00;atendimento;"Mesa ""1""; canto";1,5;manual')
  })
})

describe('flag e conta liberada', () => {
  it('desligada por padrão', () => {
    expect(isVigiaMesasEnabled({})).toBe(false)
    expect(vigiaMesasAllowed(VIGIA_MESAS_OWNER_IDS[0], {})).toBe(false)
  })
  it('ligada: só o Laércio quando a lista está vazia; "*" libera todos', () => {
    const on = { VITE_VERTAL_VIGIA_MESAS: 'true' }
    expect(vigiaMesasAllowed(VIGIA_MESAS_OWNER_IDS[0], on)).toBe(true)
    expect(vigiaMesasAllowed('11111111-2222-4333-8444-555555555555', on)).toBe(false)
    expect(vigiaMesasAllowed(null, on)).toBe(false)
    expect(vigiaMesasAllowed('11111111-2222-4333-8444-555555555555', { ...on, VITE_VERTAL_VIGIA_MESAS_USER_IDS: '*' })).toBe(true)
    expect(vigiaMesasAllowed('ABC', { ...on, VITE_VERTAL_VIGIA_MESAS_USER_IDS: 'abc, def' })).toBe(true)
  })
})

describe('armazenamento local (sem imagens)', () => {
  it('salva e lê por conta, descarta lixo', () => {
    const mem = new Map<string, string>()
    const st = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) }
    saveSaved('u1', { zones: ZONES, settings: S, events: [{ t: 1, type: 'chegada', zoneId: 'm1' }], sound: false }, st)
    expect([...mem.keys()]).toEqual([storageKey('u1')])
    const back = loadSaved('u1', st)!
    expect(back.zones).toHaveLength(3)
    expect(back.sound).toBe(false)
    expect(back.events).toHaveLength(1)
    mem.set(storageKey('u2'), JSON.stringify({ zones: [{ id: 'x', points: [{ x: 0, y: 0 }] }], events: [{ t: 'x' }, { t: 2, type: 'foto' }], settings: { noServiceMin: -1, autoClean: 'sim' } }))
    const bad = loadSaved('u2', st)!
    expect(bad.zones).toEqual([])
    expect(bad.events).toEqual([])
    expect(bad.settings).toEqual(S)
    expect(loadSaved('nada', st)).toBeNull()
    expect(normalizeSettings({ noServiceMin: 8 }).noServiceMin).toBe(8)
  })
})

describe('demonstração e detector', () => {
  it('o salão simulado gera chegadas, atendimentos, saídas e limpezas pelo motor', () => {
    const zones = demoZones()
    const sim = createDemoSim(T0, 7)
    let st = initialState()
    const evs: VigiaEvent[] = []
    for (let i = 0; i < 1200; i++) { // 2 h de salão em passos de 6 s
      sim.advance(6000)
      const r = step(st, { t: sim.t, detections: sim.detections(), aspect: DEMO_ASPECT }, zones, S)
      st = r.state
      evs.push(...r.events)
    }
    const kinds = new Set(evs.map((e) => e.type))
    for (const k of ['chegada', 'atendimento', 'saida', 'limpa'] as const) expect(kinds.has(k)).toBe(true)
    expect(evs.filter((e) => e.type === 'chegada').length).toBeGreaterThan(5)
  })
  it('converte a saída do MediaPipe para coordenadas normalizadas', () => {
    expect(normalizeMediapipe([{ boundingBox: { originX: 64, originY: 36, width: 128, height: 72 }, categories: [{ categoryName: 'person', score: 0.8 }] }, { categories: [] }], 640, 360))
      .toEqual([{ label: 'person', score: 0.8, box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } }])
    expect(normalizeMediapipe(undefined, 640, 360)).toEqual([])
  })
})
