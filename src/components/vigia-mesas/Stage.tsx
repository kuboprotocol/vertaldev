// Palco do Vigia de Mesas: a imagem (demonstração, câmera, arquivo ou câmera IP) com as mesas pintadas por cima.
// Verde = livre, vermelho = ocupada (com cronômetro), amarelo = falta limpar. As caixas de detecção aparecem
// só na tela, nada é gravado.
import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { cn } from '@/lib/utils'
import { polygonCentroid, type Zone } from '@/lib/vigiaMesas/geometry'
import type { Detection, EngineState, TableStatus } from '@/lib/vigiaMesas/engine'
import type { DemoSim } from '@/lib/vigiaMesas/demo'
import type { VmTexts } from '@/lib/vigiaMesas/i18n'
import type { SourceKind } from './useVigiaMesas'

export const STATUS_COLOR: Record<TableStatus, string> = {
  livre: '#3e9a68',
  ocupada: '#d2543f',
  limpeza: '#dcab33',
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function drawDemo(ctx: CanvasRenderingContext2D, sim: DemoSim, W: number, H: number) {
  ctx.fillStyle = '#1b1b1d'
  ctx.fillRect(0, 0, W, H)
  // Piso em tábuas, para parecer um salão e não um gráfico.
  ctx.strokeStyle = 'rgba(255,255,255,0.035)'
  ctx.lineWidth = 1
  for (let y = 0; y < H; y += 27) {
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(W, y)
    ctx.stroke()
  }
  for (const e of sim.entities()) {
    const x = e.box.x * W
    const y = e.box.y * H
    const w = e.box.w * W
    const h = e.box.h * H
    if (e.kind === 'mesa') {
      ctx.fillStyle = '#3a3a3d'
      roundRect(ctx, x, y, w, h, 8)
      ctx.fill()
    } else if (e.kind === 'sentado') {
      ctx.fillStyle = '#b9a48c'
      ctx.beginPath()
      ctx.ellipse(x + w / 2, y + h / 2, w / 2.2, h / 2.6, 0, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#4a3a2c'
      ctx.beginPath()
      ctx.arc(x + w / 2, y + h / 2, Math.min(w, h) / 4.5, 0, Math.PI * 2)
      ctx.fill()
    } else if (e.kind === 'em_pe') {
      ctx.fillStyle = '#e4e1da'
      roundRect(ctx, x, y, w, h, w / 2)
      ctx.fill()
      ctx.fillStyle = '#2b2b2e'
      ctx.beginPath()
      ctx.arc(x + w / 2, y + w / 2 + 2, w / 3, 0, Math.PI * 2)
      ctx.fill()
    } else if (e.kind === 'copo') {
      ctx.fillStyle = '#f2f0ea'
      ctx.beginPath()
      ctx.arc(x + w / 2, y + h / 2, Math.max(w, h) / 2.4, 0, Math.PI * 2)
      ctx.fill()
    }
  }
}

function drawOverlay(
  ctx: CanvasRenderingContext2D, W: number, H: number,
  zones: Zone[], engine: EngineState, now: number, dets: Detection[], t: VmTexts,
) {
  ctx.clearRect(0, 0, W, H)
  ctx.lineWidth = 1
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'
  for (const d of dets) {
    if (d.label !== 'person' || d.score < 0.4) continue
    ctx.strokeRect(d.box.x * W, d.box.y * H, d.box.w * W, d.box.h * H)
  }
  ctx.font = '600 13px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif'
  ctx.textBaseline = 'middle'
  for (const z of zones) {
    const tb = engine.tables[z.id]
    const isEntrance = z.kind === 'entrada'
    const color = isEntrance ? '#d7d4cc' : STATUS_COLOR[tb?.status ?? 'livre']
    ctx.beginPath()
    z.points.forEach((p, i) => (i ? ctx.lineTo(p.x * W, p.y * H) : ctx.moveTo(p.x * W, p.y * H)))
    ctx.closePath()
    ctx.setLineDash(isEntrance ? [6, 5] : [])
    ctx.lineWidth = 2
    ctx.strokeStyle = color
    ctx.stroke()
    if (!isEntrance) {
      ctx.globalAlpha = 0.16
      ctx.fillStyle = color
      ctx.fill()
      ctx.globalAlpha = 1
    }
    ctx.setLineDash([])
    let label = z.name
    if (isEntrance) label += ` ${engine.queue}`
    else if (tb?.status === 'ocupada' && tb.seatedSince !== null) label += `  ${t.clock(now - tb.seatedSince)}`
    else if (tb?.status === 'limpeza' && tb.vacatedAt !== null) label += `  ${t.clock(now - tb.vacatedAt)}`
    const c = polygonCentroid(z.points)
    const top = Math.min(...z.points.map((p) => p.y)) * H
    const tw = ctx.measureText(label).width + 14
    const lx = Math.min(Math.max(4, c.x * W - tw / 2), W - tw - 4)
    const ly = Math.max(4, top + 6)
    ctx.fillStyle = 'rgba(17,17,19,0.82)'
    roundRect(ctx, lx, ly, tw, 22, 5)
    ctx.fill()
    ctx.fillStyle = color
    ctx.fillText(label, lx + 7, ly + 11)
  }
}

export function Stage({
  t, source, running, aspect, zones, engine, now, detections, sim, videoRef, imageRef, children, className,
}: {
  t: VmTexts
  source: SourceKind
  running: boolean
  aspect: number
  zones: Zone[]
  engine: EngineState
  now: number
  detections: Detection[]
  sim: RefObject<DemoSim | null>
  videoRef: RefObject<HTMLVideoElement>
  imageRef: RefObject<HTMLImageElement>
  children?: ReactNode
  className?: string
}) {
  const demoRef = useRef<HTMLCanvasElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const box = boxRef.current
    const W = box?.clientWidth ?? 0
    const H = box?.clientHeight ?? 0
    if (!W || !H) return
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const demo = demoRef.current
    if (source === 'demo' && sim.current && demo) {
      if (demo.width !== Math.round(W * dpr)) { demo.width = Math.round(W * dpr); demo.height = Math.round(H * dpr) }
      const ctx = demo.getContext('2d')
      if (ctx) { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); drawDemo(ctx, sim.current, W, H) }
    }
    const ov = overlayRef.current
    if (ov) {
      if (ov.width !== Math.round(W * dpr)) { ov.width = Math.round(W * dpr); ov.height = Math.round(H * dpr) }
      const ctx = ov.getContext('2d')
      if (ctx) { ctx.setTransform(dpr, 0, 0, dpr, 0, 0); drawOverlay(ctx, W, H, zones, engine, now, running ? detections : [], t) }
    }
  }, [source, sim, zones, engine, now, detections, running, t])

  return (
    <div
      ref={boxRef}
      data-testid="vm-stage"
      className={cn('relative w-full overflow-hidden rounded-[10px] border border-white/[0.08] bg-[#111113]', className)}
      style={{ aspectRatio: String(aspect || 16 / 9) }}
    >
      <canvas ref={demoRef} className={cn('absolute inset-0 h-full w-full', source !== 'demo' && 'hidden')} aria-hidden />
      <video ref={videoRef} muted playsInline className={cn('absolute inset-0 h-full w-full object-fill', !(source === 'webcam' || source === 'file') && 'hidden')} />
      <img ref={imageRef} alt="" className={cn('absolute inset-0 h-full w-full object-fill', source !== 'ip' && 'hidden')} />
      <canvas ref={overlayRef} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden />
      {!running && !children && (
        <p className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-muted-foreground">{t.source.off}</p>
      )}
      {children}
    </div>
  )
}
