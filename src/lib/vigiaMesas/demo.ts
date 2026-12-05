// Demonstração sem câmera: um salão simulado visto de cima, com 6 mesas e a entrada.
// Gera as mesmas detecções que o modelo geraria (pessoa sentada, garçom em pé, copos), então o motor,
// os alertas, a fila e o relatório funcionam igual. Determinística (semente fixa) para dar para testar.
import { rectToPoints, type Box, type Zone } from './geometry'
import type { Detection } from './engine'

export const DEMO_ASPECT = 16 / 9
export const DEMO_SPEED = 30 // 1 segundo real = 30 segundos no salão

const TABLE_W = 0.18
const TABLE_H = 0.24
const TABLE_ORIGINS = [
  { x: 0.3, y: 0.14 }, { x: 0.53, y: 0.14 }, { x: 0.76, y: 0.14 },
  { x: 0.3, y: 0.6 }, { x: 0.53, y: 0.6 }, { x: 0.76, y: 0.6 },
]
const ENTRANCE = { x0: 0.02, y0: 0.3, x1: 0.18, y1: 0.76 }

export function demoZones(): Zone[] {
  const mesas: Zone[] = TABLE_ORIGINS.map((o, i) => ({
    id: `demo-mesa-${i + 1}`,
    name: `Mesa ${i + 1}`,
    kind: 'mesa',
    points: rectToPoints(o, { x: o.x + TABLE_W, y: o.y + TABLE_H }),
  }))
  return [
    ...mesas,
    { id: 'demo-entrada', name: 'Entrada', kind: 'entrada', points: rectToPoints({ x: ENTRANCE.x0, y: ENTRANCE.y0 }, { x: ENTRANCE.x1, y: ENTRANCE.y1 }) },
  ]
}

/** PRNG pequeno e determinístico (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const MIN = 60_000

interface SimTable {
  size: number
  seatedAt: number | null
  serviceAt: number
  leaveAt: number
  cleanAt: number
  /** Copos na mesa (aparecem depois do atendimento, somem na limpeza). */
  cups: number
}

export interface SimEntity { kind: 'sentado' | 'em_pe' | 'copo' | 'mesa'; box: Box }

export interface DemoSim {
  t: number
  advance(ms: number): void
  detections(): Detection[]
  entities(): SimEntity[]
}

export function createDemoSim(startT: number, seed = 7): DemoSim {
  const rand = rng(seed)
  const between = (a: number, b: number) => a + (b - a) * rand()
  const tables: SimTable[] = TABLE_ORIGINS.map(() => ({ size: 0, seatedAt: null, serviceAt: 0, leaveAt: 0, cleanAt: 0, cups: 0 }))
  const queue: number[] = [] // tamanho de cada grupo esperando
  let t = startT
  let nextArrival = startT + 20_000

  const free = () => tables.findIndex((tb) => tb.seatedAt === null && tb.cleanAt <= t && tb.cups === 0)
  const seat = (i: number, size: number) => {
    const tb = tables[i]
    tb.size = size
    tb.seatedAt = t
    // Alguns grupos esperam mais de 5 min pelo garçom (para o alerta aparecer na demonstração).
    tb.serviceAt = t + between(1, 8) * MIN
    tb.leaveAt = t + between(25, 70) * MIN
    tb.cleanAt = Number.POSITIVE_INFINITY
  }

  function tick(now: number) {
    t = now
    while (nextArrival <= t) {
      const size = 1 + Math.floor(rand() * 4)
      queue.push(size)
      nextArrival += between(2, 9) * MIN
    }
    for (const tb of tables) {
      if (tb.seatedAt !== null && t >= tb.serviceAt + 3 * MIN && tb.cups === 0) tb.cups = Math.min(4, tb.size + 1)
      if (tb.seatedAt !== null && t >= tb.leaveAt) {
        tb.seatedAt = null
        tb.size = 0
        if (tb.cups === 0) tb.cups = 2
        // Alguns ficam sujos por mais de 3 min (alerta de limpeza).
        tb.cleanAt = tb.leaveAt + between(1, 6) * MIN
      }
      if (tb.seatedAt === null && Number.isFinite(tb.cleanAt) && t >= tb.cleanAt) tb.cups = 0
    }
    let i = free()
    while (queue.length && i >= 0) {
      seat(i, queue.shift() as number)
      i = free()
    }
  }

  function entities(): SimEntity[] {
    const out: SimEntity[] = []
    TABLE_ORIGINS.forEach((o, idx) => {
      const tb = tables[idx]
      const cx = o.x + TABLE_W / 2
      const cy = o.y + TABLE_H / 2
      out.push({ kind: 'mesa', box: { x: cx - 0.06, y: cy - 0.06, w: 0.12, h: 0.12 } })
      const seats = [[-0.055, -0.07], [0.055, -0.07], [-0.055, 0.07], [0.055, 0.07]]
      for (let k = 0; k < tb.size && tb.seatedAt !== null; k++) {
        const [dx, dy] = seats[k]
        out.push({ kind: 'sentado', box: { x: cx + dx - 0.0275, y: cy + dy - 0.035, w: 0.055, h: 0.07 } })
      }
      const cups = [[-0.02, -0.02], [0.02, -0.02], [-0.02, 0.02], [0.02, 0.02]]
      for (let k = 0; k < tb.cups; k++) {
        const [dx, dy] = cups[k]
        out.push({ kind: 'copo', box: { x: cx + dx - 0.0075, y: cy + dy - 0.01, w: 0.015, h: 0.02 } })
      }
      // Garçom: 40 s na mesa no atendimento; quem limpa: 30 s antes de a louça sumir.
      const waiter = tb.seatedAt !== null && t >= tb.serviceAt && t < tb.serviceAt + 40_000
      const busser = tb.seatedAt === null && Number.isFinite(tb.cleanAt) && t >= tb.cleanAt - 30_000 && t < tb.cleanAt
      if (waiter || busser) out.push({ kind: 'em_pe', box: { x: cx + 0.045, y: cy - 0.055, w: 0.03, h: 0.11 } })
    })
    queue.slice(0, 6).forEach((_, k) => {
      const col = k % 2
      const row = Math.floor(k / 2)
      out.push({ kind: 'em_pe', box: { x: ENTRANCE.x0 + 0.03 + col * 0.06, y: ENTRANCE.y0 + 0.02 + row * 0.14, w: 0.03, h: 0.11 } })
    })
    return out
  }

  function detections(): Detection[] {
    return entities()
      .filter((e) => e.kind !== 'mesa')
      .map((e) => ({ label: e.kind === 'copo' ? 'cup' : 'person', score: 0.9, box: e.box }))
  }

  tick(startT)
  return {
    get t() { return t },
    advance(ms: number) { tick(t + Math.max(0, ms)) },
    detections,
    entities,
  }
}
