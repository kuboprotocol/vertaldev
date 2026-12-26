// Vertal Trade AI · Fase 3: Simulado (paper), Backtest Lab, Portfólio, Alertas e Monitoramento.
// Visual contido (mesma linguagem das outras abas): cartões simples, números tabulares, uma cor de destaque, sem
// gradiente. Tudo aqui é simulado ou só leitura; nenhuma ação desta tela assina ou envia transação.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { callTrade, fmtPct, fmtUsd } from '@/lib/vertalTrade/client'
import type { TradeLang } from '@/lib/vertalTrade/i18n'
import { p3Error, TRADE_P3_UI } from '@/lib/vertalTrade/i18nPhase3'
import { downloadCsv, HISTORY_COLUMNS, toCsv, type HistoryRowView } from '@/lib/vertalTrade/csv'

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any

const card = 'rounded-2xl border border-border bg-card p-5'
const label = 'text-xs font-medium uppercase tracking-wide text-muted-foreground'
const btn = 'inline-flex items-center justify-center rounded-full px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50'
const btnPrimary = `${btn} bg-foreground text-background hover:opacity-90`
const btnGhost = `${btn} border border-border hover:bg-muted`
const input = 'rounded-lg border border-border bg-background px-3 py-2 text-sm tabular-nums'
const loc = (l: TradeLang) => (l === 'en' ? 'en-US' : l === 'es' ? 'es' : 'pt-BR')
const signed = (n: number | null | undefined, l: TradeLang) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : `${n > 0 ? '+' : ''}${fmtUsd(n, loc(l))}`)
const tone = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) || n === 0 ? '' : n > 0 ? 'text-emerald-600' : 'text-rose-600')

function SimBadge({ lang }: { lang: TradeLang }) {
  return <span className="rounded-full border border-border px-2 py-0.5 text-[11px] font-medium uppercase tracking-wide text-muted-foreground" data-testid="sim-badge">{TRADE_P3_UI[lang].simulated}</span>
}
function Stat({ k, v, cls = '' }: { k: string; v: string; cls?: string }) {
  return <div><div className={label}>{k}</div><div className={`mt-1 text-lg font-semibold tabular-nums ${cls}`}>{v}</div></div>
}
function Note({ children }: { children: React.ReactNode }) {
  return <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{children}</p>
}
function Err({ text }: { text: string | null }) {
  return text ? <p role="alert" className="mt-3 text-sm text-rose-600">{text}</p> : null
}

// ───────────────────────── Simulado (paper) ─────────────────────────
export function PaperTab({ lang }: { lang: TradeLang }) {
  const t = TRADE_P3_UI[lang].paper
  const [s, setS] = useState<Any>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [asset, setAsset] = useState('SOL')
  const [usd, setUsd] = useState('50')
  const [decisions, setDecisions] = useState<Any[] | null>(null)
  const load = useCallback(async () => {
    const r = await callTrade<Any>('paper_status')
    if (r.ok) setS(r.data); else setError(p3Error(lang, r.error))
  }, [lang])
  useEffect(() => { void load() }, [load])
  const act = async (op: string, payload: Record<string, unknown> = {}) => {
    setBusy(op); setError(null)
    const r = await callTrade<Any>(op, payload)
    setBusy(null)
    if (!r.ok) { setError(p3Error(lang, r.error)); return }
    if (op === 'paper_tick') setDecisions(r.data?.decisions ?? [])
    await load()
  }
  const a = s?.account
  return (
    <div className="grid gap-4" data-testid="trade-paper">
      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2"><div className={label}>{t.title}</div><SimBadge lang={lang} /></div>
        <Note>{t.note}</Note>
        <div className="mt-5 grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-6">
          <Stat k={t.equity} v={fmtUsd(a?.equityUsd, loc(lang))} />
          <Stat k={t.cash} v={fmtUsd(a?.cashUsd, loc(lang))} />
          <Stat k={t.pnl} v={`${signed(a?.pnlUsd, lang)}${a ? ` · ${fmtPct(a.pnlPct)}` : ''}`} cls={tone(a?.pnlUsd)} />
          <Stat k={t.realized} v={signed(a?.realizedPnlUsd, lang)} cls={tone(a?.realizedPnlUsd)} />
          <Stat k={t.fees} v={fmtUsd(a?.feesPaidUsd, loc(lang))} />
          <Stat k={t.gas} v={fmtUsd(a?.gasPaidUsd, loc(lang))} />
        </div>
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className={card}>
          <div className={label}>{t.order}</div>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <select aria-label="asset" className={input} value={asset} onChange={(e) => setAsset(e.target.value)}>
              {(s?.assets ?? ['SOL', 'JUP', 'BONK', 'ETH', 'BTC', 'LINK']).map((x: string) => <option key={x}>{x}</option>)}
            </select>
            <input aria-label={t.buyUsd} className={`${input} w-28`} inputMode="decimal" value={usd} onChange={(e) => setUsd(e.target.value.replace(',', '.'))} />
            <button type="button" className={btnPrimary} disabled={!!busy} onClick={() => act('paper_order', { asset, side: 'buy', usd: Number(usd) })}>{t.buy}</button>
            <button type="button" className={btnGhost} disabled={!!busy} onClick={() => act('paper_order', { asset, side: 'sell', qty: 'all' })}>{t.sellAll}</button>
          </div>
          <div className="mt-6 border-t border-border pt-4">
            <button type="button" className={btnGhost} disabled={!!busy} onClick={() => act('paper_tick', { assets: [asset] })} data-testid="paper-tick">{busy === 'paper_tick' ? t.running : t.run}</button>
            <Note>{t.runNote}</Note>
            {decisions ? (
              <ul className="mt-3 space-y-1 text-sm">
                <li className={label}>{t.decisions}</li>
                {decisions.map((d, i) => <li key={i} className="tabular-nums"><span className="font-medium">{d.asset}</span> · {d.action} <span className="text-muted-foreground">({d.reason})</span></li>)}
              </ul>
            ) : null}
          </div>
          <Err text={error} />
        </section>
        <section className={card}>
          <div className={label}>{t.positions}</div>
          {a?.positions?.length ? (
            <table className="mt-3 w-full text-sm tabular-nums">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1 font-normal" /><th className="font-normal">{t.qty}</th><th className="font-normal">{t.avg}</th><th className="font-normal">{t.mark}</th><th className="font-normal">{t.unrealized}</th></tr></thead>
              <tbody>{a.positions.map((p: Any) => (
                <tr key={p.asset} className="border-t border-border"><td className="py-2 font-medium">{p.asset}</td><td>{Number(p.qty).toPrecision(6)}</td><td>{fmtUsd(p.avgCostUsd, loc(lang))}</td><td>{fmtUsd(p.markUsd, loc(lang))}</td><td className={tone(p.unrealizedPnlUsd)}>{signed(p.unrealizedPnlUsd, lang)}</td></tr>
              ))}</tbody>
            </table>
          ) : <p className="mt-3 text-sm text-muted-foreground">{t.noPositions}</p>}
          <button type="button" className={`${btnGhost} mt-6`} disabled={!!busy} onClick={() => { if (window.confirm(t.resetConfirm)) void act('paper_reset') }}>{t.reset}</button>
        </section>
      </div>
      <section className={card}>
        <div className={label}>{t.fills}</div>
        {s?.fills?.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <tbody>{s.fills.map((f: Any) => (
                <tr key={f.id} className="border-t border-border first:border-t-0">
                  <td className="py-2 pr-3 text-muted-foreground">{new Date(f.created_at).toLocaleString(loc(lang))}</td>
                  <td className="pr-3">{f.side} <span className="font-medium">{f.asset}</span></td>
                  <td className="pr-3">{fmtUsd(f.notional_usd, loc(lang))}</td>
                  <td className="pr-3">@ {fmtUsd(f.fill_price_usd, loc(lang))}</td>
                  <td className="pr-3 text-muted-foreground">{t.slip} {Number(f.slippage_bps).toFixed(1)} bps · {t.model[f.slippage_model as 'jupiter' | 'orderbook' | 'fallback']}</td>
                  <td className="pr-3 text-muted-foreground">{t.fee} {fmtUsd(f.fee_usd, loc(lang))}</td>
                  <td className="text-muted-foreground">{f.source === 'agent' ? `${t.agent} · ${f.strategy ?? ''}` : t.manual}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="mt-3 text-sm text-muted-foreground">{t.noFills}</p>}
      </section>
    </div>
  )
}

// ───────────────────────── Backtest Lab ─────────────────────────
export function EquityChart({ a, b, height = 160 }: { a: number[]; b: number[]; height?: number }) {
  const all = [...a, ...b].filter(Number.isFinite)
  if (all.length < 2) return null
  const lo = Math.min(...all), hi = Math.max(...all), w = 600
  const path = (x: number[]) => x.map((v, i) => `${i ? 'L' : 'M'}${((i / Math.max(x.length - 1, 1)) * w).toFixed(1)},${(height - ((v - lo) / (hi - lo || 1)) * (height - 8) - 4).toFixed(1)}`).join(' ')
  return (
    <svg viewBox={`0 0 ${w} ${height}`} className="h-40 w-full" role="img" aria-label="equity">
      <path d={path(b)} fill="none" stroke="currentColor" strokeOpacity={0.35} strokeWidth={1.5} strokeDasharray="4 4" />
      <path d={path(a)} fill="none" stroke="currentColor" strokeWidth={1.75} />
    </svg>
  )
}

export function LabTab({ lang }: { lang: TradeLang }) {
  const t = TRADE_P3_UI[lang].lab
  const [asset, setAsset] = useState('SOL')
  const [interval, setInterval_] = useState(1440)
  const [split, setSplit] = useState(0.7)
  const [slip, setSlip] = useState(20)
  const [venue, setVenue] = useState(30)
  const [r, setR] = useState<Any>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pick, setPick] = useState<string | null>(null)
  const run = async () => {
    setBusy(true); setError(null)
    const x = await callTrade<Any>('backtest_lab', { asset, interval, splitRatio: split, slippageBps: slip, venueFeeBps: venue })
    setBusy(false)
    if (!x.ok) { setError(p3Error(lang, x.error)); return }
    setR(x.data); setPick(x.data?.bestPassed ?? x.data?.reports?.[0]?.strategy ?? null)
  }
  const curve = pick && r?.curves?.[pick]
  return (
    <div className="grid gap-4" data-testid="trade-lab">
      <section className={card}>
        <div className={label}>{t.title}</div>
        <Note>{t.note}</Note>
        <div className="mt-4 flex flex-wrap items-end gap-3 text-sm">
          <label className="grid gap-1"><span className="text-xs text-muted-foreground">{t.asset}</span>
            <select className={input} value={asset} onChange={(e) => setAsset(e.target.value)}>{['BTC', 'ETH', 'SOL', 'JUP', 'BONK', 'LINK', 'DOGE', 'XLM', 'SHIB'].map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className="grid gap-1"><span className="text-xs text-muted-foreground">{t.interval}</span>
            <select className={input} value={interval} onChange={(e) => setInterval_(Number(e.target.value))}>{[60, 240, 1440].map((x) => <option key={x} value={x}>{t.intervals[x as 60 | 240 | 1440]}</option>)}</select></label>
          <label className="grid gap-1"><span className="text-xs text-muted-foreground">{t.split} {Math.round(split * 100)}%</span>
            <input type="range" min={0.5} max={0.8} step={0.05} value={split} onChange={(e) => setSplit(Number(e.target.value))} /></label>
          <label className="grid gap-1"><span className="text-xs text-muted-foreground">{t.slippage}</span>
            <input className={`${input} w-24`} type="number" min={20} max={300} value={slip} onChange={(e) => setSlip(Number(e.target.value))} /></label>
          <label className="grid gap-1"><span className="text-xs text-muted-foreground">{t.venueFee}</span>
            <input className={`${input} w-24`} type="number" min={0} max={100} value={venue} onChange={(e) => setVenue(Number(e.target.value))} /></label>
          <button type="button" className={btnPrimary} disabled={busy} onClick={run}>{busy ? t.running : t.run}</button>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">{t.gate}</p>
        <Err text={error} />
      </section>
      {r ? (
        <section className={card}>
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-muted-foreground">
            <span>{t.source}: {r.source} · {r.bars} {t.bars} · {t.period}: {r.range?.from?.slice(0, 10)} → {r.range?.to?.slice(0, 10)}</span>
            <span>{t.costs}: Vertal {r.costs.vertalFeeBps} + pool {r.costs.venueFeeBps} + {r.costs.slippageBps} bps</span>
          </div>
          {!r.passedCount ? <p className="mt-3 text-sm">{t.none}</p> : null}
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <thead className="text-left text-xs text-muted-foreground"><tr>
                <th className="py-1 font-normal">{t.strategy}</th><th className="font-normal">{t.ret}</th><th className="font-normal">{t.bh}</th><th className="font-normal">{t.edge}</th><th className="font-normal">{t.dd}</th><th className="font-normal">{t.win}</th><th className="font-normal">{t.sharpe}</th><th className="font-normal">{t.trades}</th><th className="font-normal" />
              </tr></thead>
              <tbody>{r.reports.map((x: Any) => (
                <tr key={x.strategy} className={`cursor-pointer border-t border-border ${pick === x.strategy ? 'bg-muted/60' : ''}`} onClick={() => setPick(x.strategy)}>
                  <td className="py-2 pr-2 font-medium">{t.names[x.strategy as keyof typeof t.names] ?? x.strategy}</td>
                  <td className={tone(x.outOfSample.totalReturn)}>{fmtPct(x.outOfSample.totalReturn)}</td>
                  <td>{fmtPct(x.buyHoldOutOfSample.totalReturn)}</td>
                  <td className={tone(x.edgeVsBuyHold)}>{fmtPct(x.edgeVsBuyHold)}</td>
                  <td>{fmtPct(-x.outOfSample.maxDrawdown)}</td>
                  <td>{fmtPct(x.outOfSample.winRate, 0)}</td>
                  <td>{Number(x.outOfSample.sharpe).toFixed(2)}</td>
                  <td>{x.outOfSample.trades}</td>
                  <td className="text-xs">{x.passed ? <span className="text-emerald-600">{t.passed}</span> : <span className="text-muted-foreground" title={x.rejectReasons.join(', ')}>{t.failed} · {x.rejectReasons.map((k: string) => t.reasons[k as keyof typeof t.reasons] ?? k).join(', ')}</span>}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {curve ? (
            <div className="mt-5">
              <div className={label}>{t.oosCurve} · <span className="normal-case">{t.names[pick as keyof typeof t.names]}</span> <span className="normal-case text-muted-foreground">— — {t.bh}</span></div>
              <EquityChart a={curve.strategy} b={curve.buyHold} />
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  )
}

// ───────────────────────── Portfólio + histórico ─────────────────────────
export function PortfolioTab({ lang }: { lang: TradeLang }) {
  const t = TRADE_P3_UI[lang].portfolio
  const tp = TRADE_P3_UI[lang].paper
  const [p, setP] = useState<Any>(null)
  const [rows, setRows] = useState<HistoryRowView[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void callTrade<Any>('portfolio').then((r) => (r.ok ? setP(r.data) : setError(p3Error(lang, r.error))))
    void callTrade<Any>('tx_history').then((r) => r.ok && setRows(r.data?.rows ?? []))
  }, [lang])
  const exportCsv = () => rows && downloadCsv(`vertal-trade-historico-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(rows, HISTORY_COLUMNS))
  const s = p?.testnet?.stats
  return (
    <div className="grid gap-4" data-testid="trade-portfolio">
      <Err text={error} />
      <div className="grid gap-4 lg:grid-cols-2">
        <section className={card}>
          <div className={label}>{t.testnet}</div>
          <Note>{t.testnetNote}</Note>
          {p?.testnet?.holdings?.length ? (
            <table className="mt-3 w-full text-sm tabular-nums">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1 font-normal">{t.network}</th><th className="font-normal">{t.asset}</th><th className="font-normal">{t.qty}</th><th className="font-normal">{t.ref}</th></tr></thead>
              <tbody>{p.testnet.holdings.map((h: Any, i: number) => <tr key={i} className="border-t border-border"><td className="py-2">{h.chainName}</td><td>{h.symbol}</td><td>{Number(h.qty).toPrecision(6)}</td><td className="text-muted-foreground">{fmtUsd(h.referenceUsd, loc(lang))}</td></tr>)}</tbody>
            </table>
          ) : <p className="mt-3 text-sm text-muted-foreground">{t.noWallets}</p>}
          {s ? (
            <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-4 text-sm tabular-nums sm:grid-cols-3">
              <div><dt className="text-xs text-muted-foreground">{t.confirmed}</dt><dd>{s.confirmed}</dd></div>
              <div><dt className="text-xs text-muted-foreground">{t.failed}</dt><dd>{s.failed}</dd></div>
              <div><dt className="text-xs text-muted-foreground">{t.cancelled}</dt><dd>{s.cancelled}</dd></div>
              <div><dt className="text-xs text-muted-foreground">{t.traded}</dt><dd>{fmtUsd(s.tradedUsd, loc(lang))}</dd></div>
              <div className="col-span-2"><dt className="text-xs text-muted-foreground">{t.feesRec}</dt><dd>{fmtUsd(s.feesRecordedUsd, loc(lang))}</dd></div>
            </dl>
          ) : null}
        </section>
        <section className={card}>
          <div className="flex items-center justify-between"><div className={label}>{t.paper}</div><SimBadge lang={lang} /></div>
          {p?.paper ? (
            <div className="mt-4 grid grid-cols-2 gap-5">
              <Stat k={tp.equity} v={fmtUsd(p.paper.equityUsd, loc(lang))} />
              <Stat k={tp.pnl} v={`${signed(p.paper.pnlUsd, lang)} · ${fmtPct(p.paper.pnlPct)}`} cls={tone(p.paper.pnlUsd)} />
              <Stat k={tp.realized} v={signed(p.paper.realizedPnlUsd, lang)} cls={tone(p.paper.realizedPnlUsd)} />
              <Stat k={tp.fees} v={fmtUsd(p.paper.feesPaidUsd, loc(lang))} />
            </div>
          ) : <p className="mt-3 text-sm text-muted-foreground">—</p>}
          <p className="mt-4 text-xs text-muted-foreground">{t.never}</p>
        </section>
      </div>
      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className={label}>{t.history}</div>
          <button type="button" className={btnGhost} disabled={!rows?.length} onClick={exportCsv} data-testid="export-csv">{t.exportCsv}</button>
        </div>
        {rows?.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <tbody>{rows.slice(0, 200).map((r) => (
                <tr key={r.id} className="border-t border-border first:border-t-0">
                  <td className="py-2 pr-3 text-muted-foreground">{new Date(r.at).toLocaleString(loc(lang))}</td>
                  <td className="pr-3">{r.label === 'simulado' ? <SimBadge lang={lang} /> : <span className="text-xs text-muted-foreground">testnet</span>}</td>
                  <td className="pr-3">{r.side} <span className="font-medium">{r.asset}</span> · {r.chain}</td>
                  <td className="pr-3">{fmtUsd(r.valueUsd, loc(lang))}</td>
                  <td className="pr-3 text-muted-foreground">{r.state}</td>
                  <td className="max-w-[10rem] truncate text-muted-foreground">{r.tx ?? ''}</td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <p className="mt-3 text-sm text-muted-foreground">{t.empty}</p>}
      </section>
    </div>
  )
}

// ───────────────────────── Alertas ─────────────────────────
export function AlertsTab({ lang }: { lang: TradeLang }) {
  const t = TRADE_P3_UI[lang].alerts
  const [d, setD] = useState<Any>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [asset, setAsset] = useState('SOL')
  const [kind, setKind] = useState<'price' | 'regime' | 'risk'>('price')
  const [dir, setDir] = useState<'above' | 'below'>('above')
  const [th, setTh] = useState('')
  const [to, setTo] = useState<'trend' | 'mean_reversion' | 'random'>('trend')
  const [metric, setMetric] = useState<'source_divergence_bps' | 'spread_bps' | 'fear_greed'>('fear_greed')
  const load = useCallback(async () => { const r = await callTrade<Any>('alerts_list'); if (r.ok) setD(r.data); else setError(p3Error(lang, r.error)) }, [lang])
  useEffect(() => { void load() }, [load])
  const rule = useMemo(() => (kind === 'price' ? { kind, direction: dir, threshold: Number(th) } : kind === 'regime' ? { kind, to } : { kind, metric, direction: dir, threshold: Number(th) }), [kind, dir, th, to, metric])
  const save = async () => { setError(null); const r = await callTrade<Any>('alerts_save', { asset, rule }); if (!r.ok) setError(p3Error(lang, r.error)); else { setTh(''); await load() } }
  const del = async (id: string) => { await callTrade('alerts_delete', { id }); await load() }
  const check = async () => { setBusy(true); const r = await callTrade<Any>('alerts_check', { lang }); setBusy(false); if (!r.ok) setError(p3Error(lang, r.error)); await load() }
  const describe = (a: Any) => a.rule.kind === 'price' ? `${t.price} ${t[a.rule.direction as 'above' | 'below']} US$ ${a.rule.threshold}`
    : a.rule.kind === 'regime' ? `${t.regime} → ${t.regimes[a.rule.to as 'trend']}` : `${t.metrics[a.rule.metric as 'fear_greed']} ${t[a.rule.direction as 'above' | 'below']} ${a.rule.threshold}`
  return (
    <div className="grid gap-4 lg:grid-cols-2" data-testid="trade-alerts">
      <section className={card}>
        <div className={label}>{t.title}</div>
        <Note>{t.note}</Note>
        <div className="mt-4 flex flex-wrap items-end gap-2 text-sm">
          <select aria-label="asset" className={input} value={asset} onChange={(e) => setAsset(e.target.value)}>{['SOL', 'ETH', 'BTC', 'JUP', 'BONK', 'LINK', 'XLM', 'DOGE'].map((x) => <option key={x}>{x}</option>)}</select>
          <select aria-label={t.kind} className={input} value={kind} onChange={(e) => setKind(e.target.value as 'price')}>
            <option value="price">{t.price}</option><option value="regime">{t.regime}</option><option value="risk">{t.risk}</option>
          </select>
          {kind === 'risk' ? <select aria-label="metric" className={input} value={metric} onChange={(e) => setMetric(e.target.value as 'fear_greed')}>{Object.entries(t.metrics).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select> : null}
          {kind === 'regime'
            ? <select aria-label={t.regime} className={input} value={to} onChange={(e) => setTo(e.target.value as 'trend')}>{Object.entries(t.regimes).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            : <>
              <select aria-label="direction" className={input} value={dir} onChange={(e) => setDir(e.target.value as 'above')}><option value="above">{t.above}</option><option value="below">{t.below}</option></select>
              <input aria-label={t.threshold} placeholder={t.threshold} className={`${input} w-28`} inputMode="decimal" value={th} onChange={(e) => setTh(e.target.value.replace(',', '.'))} />
            </>}
          <button type="button" className={btnPrimary} onClick={save}>{t.add}</button>
        </div>
        <Err text={error} />
        <ul className="mt-5 divide-y divide-border text-sm">
          {d?.alerts?.length ? d.alerts.map((a: Any) => (
            <li key={a.id} className="flex items-center justify-between py-2"><span><span className="font-medium">{a.asset}</span> · {describe(a)}</span><button type="button" className="text-xs text-muted-foreground hover:text-foreground" onClick={() => del(a.id)}>{t.remove}</button></li>
          )) : <li className="py-2 text-muted-foreground">{t.empty}</li>}
        </ul>
      </section>
      <section className={card}>
        <div className="flex items-center justify-between"><div className={label}>{t.recent}</div><button type="button" className={btnGhost} disabled={busy} onClick={check}>{busy ? t.checking : t.check}</button></div>
        <ul className="mt-3 space-y-3 text-sm">
          {d?.notifications?.length ? d.notifications.map((n: Any, i: number) => (
            <li key={i}><div className="text-xs text-muted-foreground">{new Date(n.created_at).toLocaleString(loc(lang))}</div><div>{n.message}</div></li>
          )) : <li className="text-muted-foreground">{t.noRecent}</li>}
        </ul>
      </section>
    </div>
  )
}

// ───────────────────────── Monitoramento ─────────────────────────
export function MonitorTab({ lang }: { lang: TradeLang }) {
  const t = TRADE_P3_UI[lang].monitor
  const [d, setD] = useState<Any>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => { void callTrade<Any>('security_overview').then((r) => (r.ok ? setD(r.data) : setError(p3Error(lang, r.error)))) }, [lang])
  const l = d?.limits
  const c24 = d?.counts?.last24h ?? {}
  return (
    <div className="grid gap-4" data-testid="trade-monitor">
      <Err text={error} />
      <div className="grid gap-4 lg:grid-cols-3">
        <section className={card}>
          <div className={label}>{t.kill}</div>
          <div className={`mt-2 text-2xl font-semibold ${d?.killSwitch ? 'text-rose-600' : ''}`}>{d ? (d.killSwitch ? t.on : t.off) : '—'}</div>
          <div className={`${label} mt-5`}>{t.usage}</div>
          <div className="mt-1 text-sm tabular-nums">{d?.usageToday ? `${fmtUsd(d.usageToday.usd, loc(lang))} · ${d.usageToday.count}` : '—'}</div>
        </section>
        <section className={card}>
          <div className={label}>{t.limits}</div>
          <dl className="mt-3 divide-y divide-border text-sm tabular-nums">
            <div className="flex justify-between py-1.5"><dt className="text-muted-foreground">{t.perTrade}</dt><dd>{fmtUsd(l?.maxTradeUsd, loc(lang))}</dd></div>
            <div className="flex justify-between py-1.5"><dt className="text-muted-foreground">{t.daily}</dt><dd>{fmtUsd(l?.dailyUsd, loc(lang))}</dd></div>
            <div className="flex justify-between py-1.5"><dt className="text-muted-foreground">{t.count}</dt><dd>{l?.dailyCount ?? '—'}</dd></div>
          </dl>
        </section>
        <section className={card}>
          <div className={label}>{t.last24}</div>
          <div className="mt-2 text-2xl font-semibold tabular-nums">{Object.values(c24 as Record<string, number>).reduce((a, b) => a + b, 0)}</div>
          <div className="text-xs text-muted-foreground">{d?.counts?.critical24h ?? 0} {t.critical}</div>
        </section>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className={card}>
          <div className={label}>{t.events}</div>
          <ul className="mt-3 divide-y divide-border text-sm">
            {d?.securityEvents?.length ? d.securityEvents.map((e: Any, i: number) => (
              <li key={i} className="flex justify-between gap-3 py-2"><span className={e.severity === 'critical' ? 'text-rose-600' : e.severity === 'warn' ? 'text-amber-600' : ''}>{e.kind}</span><span className="text-xs text-muted-foreground tabular-nums">{new Date(e.created_at).toLocaleString(loc(lang))}</span></li>
            )) : <li className="py-2 text-muted-foreground">{t.noEvents}</li>}
          </ul>
        </section>
        <section className={card}>
          <div className={label}>{t.audit}</div>
          <ul className="mt-3 max-h-80 divide-y divide-border overflow-y-auto text-sm">
            {d?.agentAudit?.length ? d.agentAudit.map((e: Any, i: number) => (
              <li key={i} className="flex justify-between gap-3 py-2"><span>{e.step}{e.data?.asset ? ` · ${e.data.asset}` : ''}{e.data?.simulated ? ` · ${TRADE_P3_UI[lang].simulated.toLowerCase()}` : ''}</span><span className="text-xs text-muted-foreground tabular-nums">{new Date(e.created_at).toLocaleString(loc(lang))}</span></li>
            )) : <li className="py-2 text-muted-foreground">{t.noAudit}</li>}
          </ul>
        </section>
      </div>
      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2"><div className={label}>{t.mainnet}</div><span className="text-sm">{t.execution}: <span className="font-medium">{t.blocked}</span></span></div>
        <Note>{t.mainnetNote}</Note>
        <ul className="mt-4 divide-y divide-border text-sm">
          {(d?.mainnet?.items ?? []).map((i: Any) => (
            <li key={i.id} className="grid gap-1 py-3 sm:grid-cols-[1fr_auto]">
              <div><div className="font-medium">{i.requirement}</div><div className="text-xs text-muted-foreground">{i.basis}</div></div>
              <div className={`text-xs ${i.approved ? 'text-emerald-600' : 'text-muted-foreground'}`}>{i.approved ? t.approved : t.pending}</div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
