// Geometria das zonas do Vigia de Mesas. Coordenadas sempre normalizadas (0 a 1) em relação ao quadro,
// para o desenho valer em qualquer resolução de câmera.

export interface Pt { x: number; y: number }
export interface Box { x: number; y: number; w: number; h: number }

export type ZoneKind = 'mesa' | 'entrada'

export interface Zone {
  id: string
  name: string
  kind: ZoneKind
  /** Polígono (retângulo = 4 pontos). Pelo menos 3 pontos. */
  points: Pt[]
}

export const clamp01 = (n: number) => (n < 0 ? 0 : n > 1 ? 1 : n)

export function rectToPoints(a: Pt, b: Pt): Pt[] {
  const x0 = clamp01(Math.min(a.x, b.x))
  const x1 = clamp01(Math.max(a.x, b.x))
  const y0 = clamp01(Math.min(a.y, b.y))
  const y1 = clamp01(Math.max(a.y, b.y))
  return [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }]
}

/** Ponto dentro do polígono (ray casting). Borda conta como dentro na maioria dos casos; não importa aqui. */
export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  if (poly.length < 3) return false
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]
    const b = poly[j]
    const crosses = (a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
    if (crosses) inside = !inside
  }
  return inside
}

/**
 * Fração da caixa que cai dentro do polígono, por amostragem numa grade 5x5.
 * Barato, sem dependência e bom o bastante para decidir "esta pessoa está nesta mesa".
 */
export function boxOverlap(box: Box, poly: Pt[], grid = 5): number {
  let hit = 0
  for (let i = 0; i < grid; i++) {
    for (let j = 0; j < grid; j++) {
      const p = { x: box.x + ((i + 0.5) / grid) * box.w, y: box.y + ((j + 0.5) / grid) * box.h }
      if (pointInPolygon(p, poly)) hit++
    }
  }
  return hit / (grid * grid)
}

export function boxCenter(b: Box): Pt {
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 }
}

export function polygonArea(poly: Pt[]): number {
  let s = 0
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) s += (poly[j].x + poly[i].x) * (poly[j].y - poly[i].y)
  return Math.abs(s / 2)
}

export function polygonCentroid(poly: Pt[]): Pt {
  const n = poly.length || 1
  return { x: poly.reduce((a, p) => a + p.x, 0) / n, y: poly.reduce((a, p) => a + p.y, 0) / n }
}

/** Zona válida: 3+ pontos e área mínima (evita clique acidental virar mesa). */
export function isValidZone(z: Pick<Zone, 'points'>): boolean {
  return z.points.length >= 3 && polygonArea(z.points) >= 0.0004
}
