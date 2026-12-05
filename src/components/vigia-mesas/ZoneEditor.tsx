// Desenho das mesas sobre a imagem: arrastar = retângulo; modo polígono = tocar nos cantos e Concluir.
import { useRef, useState, type PointerEvent } from 'react'
import { Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { focusRing } from '@/components/site'
import { clamp01, isValidZone, rectToPoints, type Pt, type Zone, type ZoneKind } from '@/lib/vigiaMesas/geometry'
import type { VmTexts } from '@/lib/vigiaMesas/i18n'

export type DrawMode = 'rect' | 'poly'

export const newZoneId = () => `z-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`

export function nextZoneName(zones: Zone[], kind: ZoneKind, t: VmTexts): string {
  if (kind === 'entrada') return t.zones.entrada
  let n = zones.filter((z) => z.kind === 'mesa').length + 1
  while (zones.some((z) => z.name === t.zones.newMesa(n))) n++
  return t.zones.newMesa(n)
}

/** Camada SVG que fica por cima do palco. */
export function ZoneDrawLayer({
  zones, onAdd, mode, kind, t, draft, setDraft,
}: {
  zones: Zone[]
  onAdd: (z: Zone) => void
  mode: DrawMode
  kind: ZoneKind
  t: VmTexts
  draft: Pt[]
  setDraft: (p: Pt[]) => void
}) {
  const ref = useRef<SVGSVGElement>(null)
  const [drag, setDrag] = useState<{ a: Pt; b: Pt } | null>(null)

  const toPt = (e: PointerEvent): Pt => {
    const r = ref.current?.getBoundingClientRect()
    if (!r || !r.width || !r.height) return { x: 0, y: 0 }
    return { x: clamp01((e.clientX - r.left) / r.width), y: clamp01((e.clientY - r.top) / r.height) }
  }

  const add = (points: Pt[]) => {
    const z: Zone = { id: newZoneId(), name: nextZoneName(zones, kind, t), kind, points }
    if (isValidZone(z)) onAdd(z)
  }

  return (
    <svg
      ref={ref}
      data-testid="vm-draw-layer"
      className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
      viewBox="0 0 1 1"
      preserveAspectRatio="none"
      onPointerDown={(e) => {
        if (mode === 'rect') {
          ;(e.target as Element).setPointerCapture?.(e.pointerId)
          const p = toPt(e)
          setDrag({ a: p, b: p })
        } else {
          setDraft([...draft, toPt(e)])
        }
      }}
      onPointerMove={(e) => drag && setDrag({ ...drag, b: toPt(e) })}
      onPointerUp={() => {
        if (drag) add(rectToPoints(drag.a, drag.b))
        setDrag(null)
      }}
    >
      {drag && (
        <polygon points={rectToPoints(drag.a, drag.b).map((p) => `${p.x},${p.y}`).join(' ')} fill="rgba(227,176,58,0.15)" stroke="#e3b03a" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      )}
      {draft.length > 0 && (
        <polyline points={draft.map((p) => `${p.x},${p.y}`).join(' ')} fill="rgba(227,176,58,0.12)" stroke="#e3b03a" strokeWidth={2} vectorEffect="non-scaling-stroke" />
      )}
      {draft.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={0.006} fill="#e3b03a" />
      ))}
    </svg>
  )
}

/** Lista das zonas desenhadas, com nome editável. */
export function ZoneList({ zones, onChange, t }: { zones: Zone[]; onChange: (z: Zone[]) => void; t: VmTexts }) {
  if (!zones.length) return <p className="text-sm text-muted-foreground">{t.zones.empty}</p>
  return (
    <ul className="divide-y divide-white/[0.06]">
      {zones.map((z) => (
        <li key={z.id} className="flex items-center gap-2 py-2">
          <span className={cn('h-3 w-3 shrink-0 rounded-sm border', z.kind === 'entrada' ? 'border-dashed border-foreground/60' : 'border-[#3e9a68] bg-[#3e9a68]/30')} aria-hidden />
          <label className="sr-only" htmlFor={`vm-zone-${z.id}`}>{t.zones.name}</label>
          <input
            id={`vm-zone-${z.id}`}
            value={z.name}
            maxLength={40}
            onChange={(e) => onChange(zones.map((x) => (x.id === z.id ? { ...x, name: e.target.value } : x)))}
            className={cn('min-w-0 flex-1 rounded-md border border-white/[0.08] bg-transparent px-2 py-1.5 text-sm', focusRing)}
          />
          <span className="shrink-0 text-xs text-muted-foreground">{z.kind === 'entrada' ? t.zones.kindEntrada : t.zones.kindMesa}</span>
          <button
            type="button"
            onClick={() => onChange(zones.filter((x) => x.id !== z.id))}
            className={cn('inline-flex h-9 w-9 items-center justify-center rounded-md text-muted-foreground hover:text-foreground', focusRing)}
            aria-label={`${t.zones.remove} ${z.name}`}
          >
            <Trash2 className="h-4 w-4" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  )
}
