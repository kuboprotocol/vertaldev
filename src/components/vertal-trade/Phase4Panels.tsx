// Vertal Trade AI · Fase 4: Robustez, Mercado ao vivo (liquidações, sentimento, fluxos on-chain), Histórico verificável
// e Trade Chat por IA. Mesma linguagem visual contida das outras abas: cartões simples, números tabulares, sem gradiente.
// Nada aqui assina ou envia transação. O Trade Chat só cria um RASCUNHO; a proposta passa pelo pipeline de sempre.
import { useCallback, useEffect, useState } from 'react'
import { callTrade, fmtPct, fmtUsd } from '@/lib/vertalTrade/client'
import { tradeError, type TradeLang } from '@/lib/vertalTrade/i18n'
import { p4Error, TRADE_P4_UI } from '@/lib/vertalTrade/i18nPhase4'
import { downloadCsv, toCsv, type CsvColumn } from '@/lib/vertalTrade/csv'
import { newIdempotencyKey } from '@/lib/vertalTrade/config'

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any

const card = 'rounded-2xl border border-border bg-card p-5'
const label = 'text-xs font-medium uppercase tracking-wide text-muted-foreground'
const btn = 'inline-flex items-center justify-center rounded-full px-4 py-2 text-sm font-medium transition-colors disabled:opacity-50'
const btnPrimary = `${btn} bg-foreground text-background hover:opacity-90`
const btnGhost = `${btn} border border-border hover:bg-muted`
const input = 'rounded-lg border border-border bg-background px-3 py-2 text-sm tabular-nums'
const loc = (l: TradeLang) => (l === 'en' ? 'en-US' : l === 'es' ? 'es' : 'pt-BR')
const when = (ts: number | string | null | undefined, l: TradeLang) => (ts ? new Date(ts).toLocaleString(loc(l)) : '—')
const pctTone = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) || n === 0 ? '' : n > 0 ? 'text-emerald-600' : 'text-rose-600')
const short = (s: string, n = 6) => (s && s.length > 2 * n + 1 ? `${s.slice(0, n)}…${s.slice(-n)}` : s)

function Note({ children }: { children: React.ReactNode }) {
  return <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{children}</p>
}
function Err({ text }: { text: string | null }) {
  return text ? <p role="alert" className="mt-3 text-sm text-rose-600">{text}</p> : null
}
function Unavailable({ lang, reason }: { lang: TradeLang; reason?: string }) {
  return <p className="mt-3 text-sm text-muted-foreground">{TRADE_P4_UI[lang].intel.unavailable}{reason ? ` · ${reason}` : ''}</p>
}

export function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

// ───────────────────────── Robustez ─────────────────────────
const ROBUST_ASSETS = ['SOL', 'ETH', 'BTC', 'JUP', 'BONK', 'LINK', 'DOGE']
const ROBUST_INTERVALS = [1440, 240, 60]
const IV: Record<number, string> = { 60: '1h', 240: '4h', 1440: '1d' }

export function RobustnessTab({ lang }: { lang: TradeLang }) {
  const t = TRADE_P4_UI[lang].robust
  const [assets, setAssets] = useState<string[]>(['SOL', 'ETH', 'BTC'])
  const [intervals, setIntervals] = useState<number[]>([1440])
  const [r, setR] = useState<Any>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const run = async () => {
    setBusy(true); setError(null)
    const res = await callTrade<Any>('robustness_lab', { assets, intervals })
    setBusy(false)
    if (!res.ok) return setError(p4Error(lang, res.error))
    setR(res.data)
  }
  const reason = (k: string) => (t.reasons as Record<string, string>)[k] ?? k
  return (
    <div className="grid gap-4" data-testid="trade-robust">
      <section className={card}>
        <div className={label}>{t.title}</div>
        <Note>{t.note}</Note>
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">{t.assets}</span>
          {ROBUST_ASSETS.map((a) => (
            <button key={a} type="button" aria-pressed={assets.includes(a)} onClick={() => setAssets((x) => toggle(x, a))}
              className={`rounded-full border px-3 py-1 ${assets.includes(a) ? 'border-foreground text-foreground' : 'border-border text-muted-foreground'}`}>{a}</button>
          ))}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">{t.intervals}</span>
          {ROBUST_INTERVALS.map((i) => (
            <button key={i} type="button" aria-pressed={intervals.includes(i)} onClick={() => setIntervals((x) => toggle(x, i))}
              className={`rounded-full border px-3 py-1 ${intervals.includes(i) ? 'border-foreground text-foreground' : 'border-border text-muted-foreground'}`}>{IV[i]}</button>
          ))}
          <button type="button" className={`${btnPrimary} ml-auto`} disabled={busy || !assets.length || !intervals.length || assets.length * intervals.length > 6} onClick={run}>{busy ? t.running : t.run}</button>
        </div>
        <Err text={error} />
      </section>
      {r ? (
        <>
          <section className={card}>
            <div className={label}>{t.matrix}</div>
            <div className="mt-3 flex flex-wrap gap-2 text-sm">
              {r.matrix.map((m: Any) => (
                <span key={m.strategy} className={`rounded-full border px-3 py-1 ${m.robust ? 'border-emerald-600 text-emerald-700' : 'border-border text-muted-foreground'}`}>
                  {m.strategy} · {m.robust ? t.robust : t.notRobust} · {t.passedIn} {m.passedIn}/{m.tested}
                </span>
              ))}
            </div>
            {!r.matrix.some((m: Any) => m.robust) ? <Note>{t.none}</Note> : null}
          </section>
          {r.cells.map((c: Any) => (
            <section key={`${c.asset}-${c.interval}`} className={card} data-testid="robust-cell">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="font-medium">{c.asset} · {IV[c.interval]}</div>
                <div className="text-xs text-muted-foreground">{t.source}: {c.source} · {c.bars} {t.bars}</div>
              </div>
              {c.error ? <Unavailable lang={lang} reason={c.error} /> : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-sm tabular-nums">
                    <thead className="text-left text-xs text-muted-foreground"><tr>
                      <th className="py-1 font-normal">{t.strategy}</th><th className="font-normal">{t.wf}</th><th className="font-normal">{t.bh}</th><th className="font-normal">{t.share}</th>
                      <th className="font-normal">{t.dsr}</th><th className="font-normal">{t.mc}</th><th className="font-normal">{t.stability}</th><th className="font-normal" />
                    </tr></thead>
                    <tbody>{c.report.reports.map((x: Any) => (
                      <tr key={x.strategy} className="border-t border-border align-top">
                        <td className="py-2">{x.strategy}</td>
                        <td className={pctTone(x.compounded)}>{fmtPct(x.compounded, 1)}</td>
                        <td className={pctTone(x.buyHoldCompounded)}>{fmtPct(x.buyHoldCompounded, 1)}</td>
                        <td>{Math.round(x.windowWinShare * x.windows.length)}/{x.windows.length}</td>
                        <td>{fmtPct(x.deflatedSharpe.prob, 0)}</td>
                        <td>{fmtPct(x.monteCarlo.returnP5, 0)} / {fmtPct(x.monteCarlo.drawdownP95, 0)}</td>
                        <td>{fmtPct(x.paramStability, 0)}</td>
                        <td className="text-xs">{x.passed ? <span className="text-emerald-700">{t.passed}</span> : <span className="text-muted-foreground">{t.failed}: {x.rejectReasons.map(reason).join(', ')}</span>}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
            </section>
          ))}
        </>
      ) : null}
    </div>
  )
}

// ───────────────────────── Mercado ao vivo ─────────────────────────
const INTEL_ASSETS = ['SOL', 'ETH', 'BTC', 'JUP', 'BONK', 'LINK', 'DOGE']

export function IntelTab({ lang, flags }: { lang: TradeLang; flags: { liquidations?: boolean; sentiment?: boolean; onchainFlows?: boolean } }) {
  const t = TRADE_P4_UI[lang].intel
  const [asset, setAsset] = useState('SOL')
  const [liq, setLiq] = useState<Any>(null)
  const [sent, setSent] = useState<Any>(null)
  const [flows, setFlows] = useState<Any>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    setBusy(true); setError(null)
    const [a, b, c] = await Promise.all([
      flags.liquidations && ['SOL', 'ETH', 'BTC', 'DOGE', 'LINK', 'JUP'].includes(asset) ? callTrade<Any>('liquidations', { asset }) : Promise.resolve(null),
      flags.sentiment ? callTrade<Any>('sentiment', { asset }) : Promise.resolve(null),
      flags.onchainFlows ? callTrade<Any>('onchain_flows', { asset }) : Promise.resolve(null),
    ])
    setBusy(false)
    setLiq(a?.ok ? a.data.map : null)
    setSent(b?.ok ? b.data.sentiment : null)
    setFlows(c?.ok ? c.data.flows : null)
    const bad = [a, b, c].find((x) => x && !x.ok)
    if (bad) setError(p4Error(lang, bad.error))
  }, [asset, flags.liquidations, flags.sentiment, flags.onchainFlows, lang])
  useEffect(() => { void load() }, [load])
  return (
    <div className="grid gap-4" data-testid="trade-intel">
      <section className={`${card} flex flex-wrap items-center gap-2`}>
        <span className={label}>{t.asset}</span>
        <select aria-label="asset" className={input} value={asset} onChange={(e) => setAsset(e.target.value)}>
          {INTEL_ASSETS.map((x) => <option key={x}>{x}</option>)}
        </select>
        <button type="button" className={`${btnGhost} ml-auto`} disabled={busy} onClick={() => void load()}>{busy ? t.loading : t.refresh}</button>
        <Err text={error} />
      </section>
      {flags.liquidations ? <LiqCard lang={lang} m={liq} /> : null}
      {flags.sentiment ? <SentCard lang={lang} s={sent} /> : null}
      {flags.onchainFlows ? <FlowsCard lang={lang} f={flows} /> : null}
    </div>
  )
}

function LiqCard({ lang, m }: { lang: TradeLang; m: Any }) {
  const t = TRADE_P4_UI[lang].intel
  const max = m?.buckets?.length ? Math.max(...m.buckets.map((b: Any) => b.longUsd + b.shortUsd)) : 0
  return (
    <section className={card} data-testid="intel-liq">
      <div className={label}>{t.liq.title}</div>
      <Note>{t.liq.note}</Note>
      {!m || !m.available ? <Unavailable lang={lang} reason={m?.reason} /> : (
        <>
          <div className="mt-4 grid grid-cols-2 gap-5 sm:grid-cols-4 text-sm">
            <div><div className={label}>{t.liq.longs}</div><div className="mt-1 text-lg font-semibold tabular-nums">{fmtUsd(m.totals.longUsd, loc(lang))}</div></div>
            <div><div className={label}>{t.liq.shorts}</div><div className="mt-1 text-lg font-semibold tabular-nums">{fmtUsd(m.totals.shortUsd, loc(lang))}</div></div>
            <div><div className={label}>{t.liq.window}</div><div className="mt-1 tabular-nums">{when(m.from, lang)} → {when(m.to, lang)}</div></div>
            <div><div className={label}>{t.source}</div><div className="mt-1">{m.source} · {m.events} {t.liq.events}</div></div>
          </div>
          <div className="mt-4 grid gap-1" aria-label="heatmap">
            {[...m.buckets].reverse().map((b: Any, i: number) => (
              <div key={i} className="grid grid-cols-[7rem_1fr] items-center gap-2 text-xs tabular-nums">
                <span className="text-muted-foreground">{b.low.toFixed(b.low < 10 ? 4 : 2)}–{b.high.toFixed(b.high < 10 ? 4 : 2)}</span>
                <div className="flex h-3 overflow-hidden rounded bg-muted">
                  <div className="bg-rose-500/70" style={{ width: `${max ? (b.longUsd / max) * 100 : 0}%` }} title={`${t.liq.longs}: ${fmtUsd(b.longUsd)}`} />
                  <div className="bg-emerald-500/70" style={{ width: `${max ? (b.shortUsd / max) * 100 : 0}%` }} title={`${t.liq.shorts}: ${fmtUsd(b.shortUsd)}`} />
                </div>
              </div>
            ))}
          </div>
          {m.perp ? (
            <p className="mt-4 text-xs text-muted-foreground tabular-nums">
              {t.liq.perp}: {t.liq.mark} {m.perp.markPx ?? '—'} · {t.liq.oi} {fmtUsd(m.perp.openInterestUsd, loc(lang))} · {t.liq.funding} {m.perp.fundingRate !== null ? `${(m.perp.fundingRate * 100).toFixed(4)}%` : '—'}
            </p>
          ) : null}
        </>
      )}
    </section>
  )
}

function SentCard({ lang, s }: { lang: TradeLang; s: Any }) {
  const t = TRADE_P4_UI[lang].intel
  const why = (r?: string) => (r ? (t.sent.reasons as Record<string, string>)[r] ?? r : undefined)
  return (
    <section className={card} data-testid="intel-sent">
      <div className={label}>{t.sent.title}</div>
      <Note>{t.sent.note}</Note>
      {!s ? <Unavailable lang={lang} /> : (
        <>
          <div className="mt-3 text-sm">{t.sent.overall}: <span className={`font-semibold tabular-nums ${pctTone(s.overall)}`}>{s.overall === null ? '—' : s.overall.toFixed(2)}</span> · {s.mentions} {t.sent.mentions} · {t.updated} {when(s.fetchedAt, lang)}</div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {s.sources.map((x: Any) => (
              <div key={x.source} className="rounded-xl border border-border p-3 text-sm">
                <div className="flex items-baseline justify-between"><span className="font-medium capitalize">{x.source}</span><span className="text-xs text-muted-foreground">{x.channels?.slice(0, 2).join(', ')}</span></div>
                {x.status !== 'ok' ? <Unavailable lang={lang} reason={why(x.reason)} /> : (
                  <>
                    <div className="mt-1 tabular-nums">{x.mentions} {t.sent.mentions} · {x.positive} {t.sent.positive} · {x.negative} {t.sent.negative} · <span className={pctTone(x.score)}>{x.score === null ? '—' : x.score.toFixed(2)}</span></div>
                    <ul className="mt-2 grid gap-1 text-xs text-muted-foreground">
                      {x.samples.slice(0, 3).map((it: Any) => <li key={it.url} className="truncate"><a className="underline" href={it.url} target="_blank" rel="noreferrer noopener">{when(it.ts, lang)}</a> · {it.text}</li>)}
                    </ul>
                  </>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  )
}

function FlowsCard({ lang, f }: { lang: TradeLang; f: Any }) {
  const t = TRADE_P4_UI[lang].intel
  return (
    <section className={card} data-testid="intel-flows">
      <div className={label}>{t.flows.title}</div>
      <Note>{t.flows.note}</Note>
      {!f ? <Unavailable lang={lang} /> : (
        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          <div className="text-sm">
            <div className="font-medium">{t.flows.base}</div>
            {f.base.status !== 'ok' ? <Unavailable lang={lang} reason={f.base.reason} /> : (
              <>
                <div className="text-xs text-muted-foreground">{(f.base.toBlock - f.base.fromBlock)} {t.flows.blocks} · ≥ {fmtUsd(f.base.minUsd, loc(lang))}</div>
                {!f.base.transfers.length ? <p className="mt-2 text-muted-foreground">{t.flows.none}</p> : (
                  <ul className="mt-2 grid gap-1 tabular-nums">{f.base.transfers.slice(0, 8).map((x: Any) => (
                    <li key={`${x.tx}-${x.from}-${x.to}`}><a className="underline" href={`https://basescan.org/tx/${x.tx}`} target="_blank" rel="noreferrer noopener">{fmtUsd(x.usd, loc(lang))} {x.token}</a> <span className="text-xs text-muted-foreground">{short(x.from)} → {short(x.to)}</span></li>
                  ))}</ul>
                )}
              </>
            )}
          </div>
          <div className="text-sm">
            <div className="font-medium">{t.flows.solana}</div>
            {f.solana.status !== 'ok' ? <Unavailable lang={lang} reason={f.solana.reason} /> : (
              <>
                <div className="text-xs text-muted-foreground">{t.flows.net}: <span className="tabular-nums">{fmtUsd(f.solana.netIntoExchangesUsd, loc(lang))}</span></div>
                {!f.solana.moves.length ? <p className="mt-2 text-muted-foreground">{t.flows.none}</p> : (
                  <ul className="mt-2 grid gap-1 tabular-nums">{f.solana.moves.slice(0, 8).map((x: Any) => (
                    <li key={`${x.tx}-${x.asset}`}><a className="underline" href={`https://solscan.io/tx/${x.tx}`} target="_blank" rel="noreferrer noopener">{fmtUsd(x.usd, loc(lang))} {x.asset}</a> <span className="text-xs text-muted-foreground">{x.direction === 'into_exchange' ? t.flows.into : t.flows.out} · {x.label}</span></li>
                  ))}</ul>
                )}
              </>
            )}
          </div>
          {f.depth ? (
            <div className="text-sm lg:col-span-2">
              <div className="font-medium">{t.flows.depth}</div>
              {f.depth.jupiter ? (
                <table className="mt-2 w-full max-w-md text-sm tabular-nums">
                  <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1 font-normal">{t.flows.size}</th><th className="font-normal">{t.flows.impact}</th></tr></thead>
                  <tbody>{f.depth.jupiter.map((d: Any) => <tr key={d.sizeUsd} className="border-t border-border"><td className="py-1">{fmtUsd(d.sizeUsd, loc(lang))}</td><td>{d.priceImpactPct === null ? '—' : `${d.priceImpactPct.toFixed(3)}%`}</td></tr>)}</tbody>
                </table>
              ) : null}
              {f.depth.pools?.length ? (
                <ul className="mt-3 grid gap-1 text-xs text-muted-foreground">{f.depth.pools.map((p: Any) => <li key={p.url}><a className="underline" href={p.url} target="_blank" rel="noreferrer noopener">{p.dex} {p.pair}</a> · {t.flows.liquidity} {fmtUsd(p.liquidityUsd, loc(lang))}</li>)}</ul>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </section>
  )
}

// ───────────────────────── Histórico verificável ─────────────────────────
export interface TrackRowView { seq: number; kind: string; ref_id: string; at: string; payload: Record<string, unknown>; prev_hash: string; hash: string }
export const TRACK_COLUMNS: CsvColumn<TrackRowView>[] = [
  { key: 'seq', header: 'seq', get: (r) => r.seq },
  { key: 'kind', header: 'kind', get: (r) => r.kind },
  { key: 'at', header: 'at_utc', get: (r) => r.at },
  { key: 'label', header: 'label', get: (r) => r.payload.label },
  { key: 'chain', header: 'network', get: (r) => r.payload.chain ?? 'paper' },
  { key: 'side', header: 'side', get: (r) => r.payload.side },
  { key: 'asset', header: 'asset', get: (r) => r.payload.asset },
  { key: 'value', header: 'value_usd', get: (r) => r.payload.notionalUsd ?? r.payload.tradeValueUsd },
  { key: 'fee', header: 'fee_usd', get: (r) => r.payload.feeUsd ?? r.payload.vertalFeeRecordedUsd },
  { key: 'pnl', header: 'realized_pnl_usd', get: (r) => r.payload.realizedPnlUsd },
  { key: 'state', header: 'state', get: (r) => r.payload.state ?? 'filled_simulated' },
  { key: 'tx', header: 'tx_hash', get: (r) => r.payload.txHash },
  { key: 'ref', header: 'ref_id', get: (r) => r.ref_id },
  { key: 'prev', header: 'prev_hash', get: (r) => r.prev_hash },
  { key: 'hash', header: 'hash', get: (r) => r.hash },
]

export function TrackRecordTab({ lang }: { lang: TradeLang }) {
  const t = TRADE_P4_UI[lang].record
  const [d, setD] = useState<Any>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const load = useCallback(async () => {
    const r = await callTrade<Any>('track_record')
    if (r.ok) setD(r.data); else setError(p4Error(lang, r.error))
  }, [lang])
  useEffect(() => { void load() }, [load])
  const sync = async () => {
    setBusy(true); setError(null); setMsg(null)
    const r = await callTrade<Any>('track_record_sync')
    setBusy(false)
    if (!r.ok) return setError(p4Error(lang, r.error))
    setMsg(`${r.data.appended} ${t.appended}`)
    await load()
  }
  const rows: TrackRowView[] = d?.rows ?? []
  const stamp = new Date().toISOString().slice(0, 10)
  const st = d?.stats
  return (
    <div className="grid gap-4" data-testid="trade-record">
      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className={label}>{t.title}</div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnPrimary} disabled={busy} onClick={sync}>{busy ? t.syncing : t.sync}</button>
            <button type="button" className={btnGhost} disabled={!rows.length} onClick={() => downloadJson(`vertal-trade-registro-${stamp}.json`, { algorithm: d?.algorithm, verify: d?.verify, rows })}>{t.exportJson}</button>
            <button type="button" className={btnGhost} disabled={!rows.length} onClick={() => downloadCsv(`vertal-trade-registro-${stamp}.csv`, toCsv(rows, TRACK_COLUMNS))}>{t.exportCsv}</button>
          </div>
        </div>
        <Note>{t.note}</Note>
        {d ? (
          <p className="mt-3 text-sm" data-testid="record-verify">
            {d.verify.ok ? <span className="text-emerald-700">{t.verify}</span> : <span className="text-rose-600">{t.broken} {d.verify.brokenAt}</span>}
            <span className="text-muted-foreground"> · {d.verify.checked} {t.entries} · {t.head}: <code className="text-xs">{short(d.verify.head, 10)}</code></span>
          </p>
        ) : null}
        {msg ? <p className="mt-2 text-sm text-muted-foreground">{msg}</p> : null}
        <Err text={error} />
      </section>
      {st ? (
        <section className={`${card} grid grid-cols-2 gap-5 text-sm sm:grid-cols-4`}>
          <div><div className={label}>{t.paper}</div><div className="mt-1 tabular-nums">{st.paper.fills} {t.fills}</div></div>
          <div><div className={label}>{t.realized}</div><div className={`mt-1 tabular-nums ${pctTone(st.paper.realizedPnlUsd)}`}>{fmtUsd(st.paper.realizedPnlUsd, loc(lang))} · {st.paper.wins}/{st.paper.closedTrades} {t.wins}</div></div>
          <div><div className={label}>{t.fees}</div><div className="mt-1 tabular-nums">{fmtUsd(st.paper.feesUsd, loc(lang))}</div></div>
          <div><div className={label}>{t.testnet}</div><div className="mt-1 tabular-nums">{st.testnet.confirmed} {t.confirmed} · {st.testnet.failed} {t.failed}</div></div>
        </section>
      ) : null}
      <section className={card}>
        {!rows.length ? <p className="text-sm text-muted-foreground">{t.empty}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm tabular-nums">
              <tbody>{[...rows].reverse().slice(0, 100).map((r) => (
                <tr key={r.seq} className="border-t border-border">
                  <td className="py-2 pr-2 text-muted-foreground">#{r.seq}</td>
                  <td className="pr-2">{when(r.at, lang)}</td>
                  <td className="pr-2">{(t.kind as Record<string, string>)[r.kind] ?? r.kind}</td>
                  <td className="pr-2">{String(r.payload.side ?? '')} {String(r.payload.asset ?? '')}{r.payload.chain ? ` · ${String(r.payload.chain)}` : ''}</td>
                  <td className="pr-2">{fmtUsd(Number(r.payload.notionalUsd ?? r.payload.tradeValueUsd), loc(lang))}</td>
                  <td><code className="text-xs text-muted-foreground">{short(r.hash, 8)}</code></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

// ───────────────────────── Trade Chat (IA) ─────────────────────────
export function TradeChatAi({ lang, onProposal }: { lang: TradeLang; onProposal: (p: Any) => void }) {
  const t = TRADE_P4_UI[lang].chat
  const [text, setText] = useState('')
  const [draft, setDraft] = useState<Any>(null)
  const [busy, setBusy] = useState<'parse' | 'propose' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const understand = async () => {
    setBusy('parse'); setError(null); setDraft(null)
    const r = await callTrade<Any>('chat_intent', { text, lang })
    setBusy(null)
    if (!r.ok) return setError(p4Error(lang, r.error))
    setDraft(r.data)
  }
  // só aqui nasce a proposta — pelo mesmo op "propose" (risco, simulação, aprovação explícita e assinatura na carteira)
  const confirm = async () => {
    if (!draft?.intent) return
    setBusy('propose'); setError(null)
    const r = await callTrade<Any>('propose', { ...draft.intent, idempotencyKey: newIdempotencyKey() })
    setBusy(null)
    if (!r.ok) return setError(tradeError(lang, r.error))
    onProposal(r.data.proposal)
  }
  return (
    <section className={`${card} max-w-2xl`} data-testid="trade-chat-ai">
      <div className={label}>{t.title}</div>
      <Note>{t.hint}</Note>
      <div className="mt-4 flex gap-2">
        <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && text.trim() && !busy && understand()} placeholder={t.placeholder} maxLength={400}
          className="flex-1 rounded-full border border-border bg-background px-4 py-2 text-sm" aria-label={t.title} />
        <button type="button" className={btnPrimary} onClick={understand} disabled={!!busy || !text.trim()}>{busy === 'parse' ? t.thinking : t.understand}</button>
      </div>
      {draft ? (
        <div className="mt-4 rounded-xl border border-border p-4 text-sm" data-testid="chat-draft">
          <p>{draft.summary}</p>
          <p className="mt-1 text-xs text-muted-foreground">{(t.via as Record<string, string>)[draft.source] ?? draft.source}{draft.model ? ` · ${draft.model}` : ''}</p>
          <div className="mt-3 flex gap-2">
            <button type="button" className={btnPrimary} disabled={!!busy} onClick={confirm}>{t.confirm}</button>
            <button type="button" className={btnGhost} disabled={!!busy} onClick={() => setDraft(null)}>{t.edit}</button>
          </div>
        </div>
      ) : null}
      <Err text={error} />
    </section>
  )
}
