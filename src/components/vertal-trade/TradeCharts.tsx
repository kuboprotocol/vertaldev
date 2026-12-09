// Gráficos do Vertal Trade AI em SVG puro (sem biblioteca nova): velas, livro de ofertas com profundidade e
// curva de patrimônio do backtest. Visual contido: sem gradiente decorativo, números tabulares.
import { useMemo } from 'react'

export interface CandleView { t: number; o: number; h: number; l: number; c: number }

export function CandleChart({ candles, height = 260 }: { candles: CandleView[]; height?: number }) {
  const W = 720
  const data = candles.slice(-120)
  const { min, max } = useMemo(() => {
    let mn = Infinity, mx = -Infinity
    for (const c of data) { mn = Math.min(mn, c.l); mx = Math.max(mx, c.h) }
    return { min: mn, max: mx }
  }, [data])
  if (!data.length || !Number.isFinite(min)) return <div className="flex h-[260px] items-center justify-center text-sm text-muted-foreground">—</div>
  const pad = (max - min) * 0.06 || 1
  const y = (v: number) => height - ((v - (min - pad)) / (max - min + 2 * pad)) * height
  const step = W / data.length
  const bw = Math.max(1, step * 0.6)
  return (
    <svg viewBox={`0 0 ${W} ${height}`} className="h-[260px] w-full" role="img" aria-label="candles">
      {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={0} x2={W} y1={height * f} y2={height * f} className="stroke-border" strokeWidth={0.5} />)}
      {data.map((c, i) => {
        const up = c.c >= c.o
        const x = i * step + step / 2
        return (
          <g key={c.t} className={up ? 'text-emerald-500' : 'text-rose-500'}>
            <line x1={x} x2={x} y1={y(c.h)} y2={y(c.l)} stroke="currentColor" strokeWidth={1} />
            <rect x={x - bw / 2} y={y(Math.max(c.o, c.c))} width={bw} height={Math.max(1, Math.abs(y(c.o) - y(c.c)))} fill="currentColor" />
          </g>
        )
      })}
      <text x={W - 4} y={12} textAnchor="end" className="fill-muted-foreground text-[10px] tabular-nums">{max.toPrecision(6)}</text>
      <text x={W - 4} y={height - 4} textAnchor="end" className="fill-muted-foreground text-[10px] tabular-nums">{min.toPrecision(6)}</text>
    </svg>
  )
}

export function OrderBookView({ bids, asks, rows = 12 }: { bids: Array<{ price: number; size: number }>; asks: Array<{ price: number; size: number }>; rows?: number }) {
  const b = [...bids].sort((x, y) => y.price - x.price).slice(0, rows)
  const a = [...asks].sort((x, y) => x.price - y.price).slice(0, rows)
  const cum = (l: typeof b) => l.reduce<number[]>((acc, x, i) => [...acc, (acc[i - 1] ?? 0) + x.size], [])
  const cb = cum(b), ca = cum(a)
  const maxC = Math.max(cb[cb.length - 1] ?? 0, ca[ca.length - 1] ?? 0) || 1
  const Row = ({ p, s, c, side }: { p: number; s: number; c: number; side: 'bid' | 'ask' }) => (
    <div className="relative grid grid-cols-2 px-2 py-0.5 text-xs tabular-nums">
      <div className={`absolute inset-y-0 ${side === 'bid' ? 'right-0 bg-emerald-500/10' : 'left-0 bg-rose-500/10'}`} style={{ width: `${(c / maxC) * 100}%` }} />
      <span className={`relative ${side === 'bid' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>{p.toPrecision(6)}</span>
      <span className="relative text-right text-muted-foreground">{s.toPrecision(4)}</span>
    </div>
  )
  return (
    <div className="grid grid-cols-2 gap-2">
      <div>{b.map((l, i) => <Row key={`b${l.price}`} p={l.price} s={l.size} c={cb[i]} side="bid" />)}</div>
      <div>{a.map((l, i) => <Row key={`a${l.price}`} p={l.price} s={l.size} c={ca[i]} side="ask" />)}</div>
    </div>
  )
}

export function Sparkline({ values, height = 36 }: { values: number[]; height?: number }) {
  const W = 120
  if (values.length < 2) return null
  const mn = Math.min(...values), mx = Math.max(...values)
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * W},${height - ((v - mn) / (mx - mn || 1)) * height}`).join(' ')
  const up = values[values.length - 1] >= values[0]
  return (
    <svg viewBox={`0 0 ${W} ${height}`} className={`h-9 w-[120px] ${up ? 'text-emerald-500' : 'text-rose-500'}`} aria-hidden>
      <polyline points={pts} fill="none" stroke="currentColor" strokeWidth={1.25} />
    </svg>
  )
}
