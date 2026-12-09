// Vertal Trade AI · Fase 6 (front). Cada painel só aparece com o flag do servidor (status.phase6). Pesquisa, risco e ranking
// só leem; a troca na devnet monta a transação no servidor e QUEM ASSINA É A CARTEIRA do usuário (nada de chave aqui).
import { useState } from 'react'
import { callTrade, fmtPct, fmtUsd } from '@/lib/vertalTrade/client'
import { feeLegText, TRADE_UI, type TradeLang } from '@/lib/vertalTrade/i18n'
import { TRADE_P6_UI } from '@/lib/vertalTrade/i18nPhase6'
import { connectWallet, discoverSolanaWallets, signAndSend, type StdWallet } from '@/lib/vertalTrade/solanaWallets'

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any

const card = 'rounded-2xl border border-border bg-card p-5'
const label = 'text-xs font-medium uppercase tracking-wide text-muted-foreground'
const btn = 'inline-flex min-h-11 items-center justify-center rounded-full px-5 text-sm font-medium transition-colors disabled:opacity-50'
const btnPrimary = `${btn} bg-foreground text-background hover:opacity-90`
const btnGhost = `${btn} border border-border hover:bg-muted`
const select = 'mt-1 rounded-xl border border-border bg-background px-3 py-2.5 text-sm'
const loc = (lang: TradeLang) => (lang === 'en' ? 'en-US' : lang === 'es' ? 'es' : 'pt-BR')

// ─────────── Pesquisa: analista com fontes + laboratório v2 ───────────
export function ResearchTab({ lang, flags }: { lang: TradeLang; flags: { aiAnalystV2?: boolean; labV2?: boolean } }) {
  const t = TRADE_P6_UI[lang]
  const [asset, setAsset] = useState('BTC')
  const [interval, setIv] = useState(1440)
  const [an, setAn] = useState<Any>(null)
  const [lab, setLab] = useState<Any>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const run = async (op: 'analyst_v2' | 'lab_v2') => {
    setBusy(op); setErr(null)
    const r = op === 'analyst_v2' ? await callTrade<Any>(op, { asset, interval, lang }) : await callTrade<Any>(op, { assets: [asset], intervals: [interval] })
    setBusy(null)
    if (!r.ok) { setErr(t.errors.generic); return }
    if (op === 'analyst_v2') setAn(r.data); else setLab(r.data)
  }
  return (
    <div className="space-y-4" data-testid="vt-p6-research">
      <div className={`${card} flex flex-wrap items-end gap-3`}>
        <label className="text-sm"><span className={label}>Asset</span><br />
          <select className={select} value={asset} onChange={(e) => setAsset(e.target.value)}>{['BTC', 'ETH', 'SOL', 'XLM', 'CKB'].map((a) => <option key={a}>{a}</option>)}</select>
        </label>
        <label className="text-sm"><span className={label}>⏱</span><br />
          <select className={select} value={interval} onChange={(e) => setIv(Number(e.target.value))}>{[[60, '1h'], [240, '4h'], [1440, '1d']].map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>
        </label>
        {flags.aiAnalystV2 && <button className={btnGhost} disabled={!!busy} onClick={() => void run('analyst_v2')}>{t.analyst.run}</button>}
        {flags.labV2 && <button className={btnPrimary} disabled={!!busy} onClick={() => void run('lab_v2')}>{t.lab.run}</button>}
      </div>
      {err && <p className="text-sm text-destructive">{err}</p>}
      {an && (
        <div className={card} data-testid="vt-p6-analyst">
          <div className="mb-2 flex items-center gap-2"><span className={label}>{t.analyst.title}</span>
            <span className={`rounded-full px-2 py-0.5 text-xs ${an.fallback ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300' : 'bg-muted'}`}>{an.fallback ? t.analyst.fallback : t.analyst.ai}</span></div>
          {an.fallback && an.fallbackLabel && <p className="mb-2 text-xs text-muted-foreground" data-testid="vt-p6-fallback">{an.fallbackLabel}</p>}
          <p className="whitespace-pre-line text-sm leading-relaxed">{an.text}</p>
          {an.sources?.length > 0 && (
            <ol className="mt-3 space-y-1 text-xs text-muted-foreground"><li className={label}>{t.analyst.sources}</li>
              {an.sources.map((s: Any) => <li key={s.id}>[{s.id}] {s.url ? <a className="underline" href={s.url} target="_blank" rel="noreferrer">{s.name}</a> : s.name} · {s.what}</li>)}
            </ol>)}
        </div>)}
      {lab && (
        <div className={card} data-testid="vt-p6-lab">
          <div className={label}>{t.lab.title}</div>
          <p className="mt-2 text-sm font-medium">{lab.verdict === 'signal' ? t.lab.signal : lab.verdict === 'no_data' ? t.lab.noData : t.lab.noSignal}</p>
          {lab.cells?.map((c: Any) => (
            <div key={`${c.asset}-${c.interval}`} className="mt-3 overflow-x-auto">
              <p className="text-xs text-muted-foreground">{c.asset} · {c.interval}m · {t.lab.source}: {c.source ?? '—'} · {c.bars}</p>
              <table className="mt-1 w-full text-left text-xs">
                <thead><tr className="text-muted-foreground"><th className="py-1">{t.lab.strategy}</th><th>{t.lab.wf}</th><th>{t.lab.bh}</th><th>{t.lab.holdout}</th><th>t</th><th>{t.lab.why}</th></tr></thead>
                <tbody>{c.reports.map((r: Any) => (
                  <tr key={r.strategy} className="border-t border-border">
                    <td className="py-1">{r.passed ? '✓ ' : ''}{r.strategy}</td><td>{fmtPct(r.walkForward.compounded)}</td><td>{fmtPct(r.walkForward.buyHoldCompounded)}</td>
                    <td>{fmtPct(r.holdout.return)} / {fmtPct(r.holdout.buyHold)}</td><td>{r.excess?.tStat ?? '—'}</td><td className="text-muted-foreground">{r.rejectReasons.join(', ') || '—'}</td>
                  </tr>))}</tbody>
              </table>
            </div>))}
        </div>)}
    </div>
  )
}

// ─────────── Risco ───────────
export function RiskTab({ lang }: { lang: TradeLang }) {
  const t = TRADE_P6_UI[lang].risk
  const [d, setD] = useState<Any>(null)
  const [busy, setBusy] = useState(false)
  const run = async () => { setBusy(true); const r = await callTrade<Any>('risk_analytics'); setBusy(false); if (r.ok) setD(r.data.report) }
  return (
    <div className={card} data-testid="vt-p6-risk">
      <div className="flex items-center justify-between"><span className={label}>{t.title}</span><button className={btnGhost} disabled={busy} onClick={() => void run()}>{t.run}</button></div>
      <p className="mt-1 text-xs text-muted-foreground">{t.past}</p>
      {d && (d.weights.length === 0 ? <p className="mt-3 text-sm">{t.empty}</p> : (
        <div className="mt-3 space-y-3 text-sm">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[[t.vol, d.volAnnual], [t.var95, d.var95], [t.var99, d.var99], [t.cvar, d.cvar95], [t.dd, d.maxDrawdown]].map(([k, v]) => (
              <div key={String(k)}><div className="text-xs text-muted-foreground">{k}</div><div className="font-medium">{fmtPct(v as number | null)}</div></div>))}
          </div>
          <div><div className={label}>{t.weights}</div>
            <ul>{d.weights.map((w: Any) => <li key={w.asset}>{w.asset} · {fmtUsd(w.usd, loc(lang))} · {fmtPct(w.weight)} · {w.origins.join('+')}</li>)}</ul></div>
          {d.warnings.length > 0 && <div><div className={label}>{t.warn}</div><ul className="text-amber-700 dark:text-amber-300">{d.warnings.map((w: Any, i: number) => <li key={i}>{w.kind}: {JSON.stringify(w.detail)}</li>)}</ul></div>}
          {d.correlation.assets.length > 1 && (
            <div className="overflow-x-auto"><div className={label}>{t.corr}</div>
              <table className="text-xs"><tbody>{d.correlation.matrix.map((row: number[], i: number) => (
                <tr key={i}><th className="pr-2 text-left">{d.correlation.assets[i]}</th>{row.map((v, k) => <td key={k} className="px-2">{Number.isFinite(v) ? v.toFixed(2) : '—'}</td>)}</tr>))}</tbody></table></div>)}
        </div>))}
    </div>
  )
}

// ─────────── Ranking ───────────
export function LeaderboardTab({ lang }: { lang: TradeLang }) {
  const t = TRADE_P6_UI[lang].leaders
  const [d, setD] = useState<Any>(null)
  const [busy, setBusy] = useState(false)
  const run = async () => { setBusy(true); const r = await callTrade<Any>('agent_leaderboard'); setBusy(false); if (r.ok) setD(r.data.leaderboard) }
  const row = (a: Any) => (
    <tr key={a.agent} className="border-t border-border"><td className="py-1">{a.rank ?? '—'}</td><td>{a.agent}{a.smallSample ? ` (${t.small})` : ''}</td><td>{a.closedTrades}</td><td>{fmtPct(a.winRate)}</td><td>{fmtUsd(a.netPnlUsd, loc(lang))}</td></tr>)
  return (
    <div className={card} data-testid="vt-p6-leaders">
      <div className="flex items-center justify-between"><span className={label}>{t.title}</span><button className={btnGhost} disabled={busy} onClick={() => void run()}>{t.run}</button></div>
      <p className="mt-1 text-xs text-muted-foreground">{t.past}</p>
      {d && (<>
        <p className={`mt-2 text-sm ${d.verified ? '' : 'text-destructive'}`}>{d.verified ? t.verified : t.broken} · {d.checked} · <code className="text-xs">{String(d.head).slice(0, 16)}…</code></p>
        <div className="overflow-x-auto"><table className="mt-2 w-full text-left text-sm">
          <thead><tr className="text-xs text-muted-foreground"><th>#</th><th>{t.agent}</th><th>{t.closed}</th><th>{t.win}</th><th>{t.net}</th></tr></thead>
          <tbody>{d.agents.map(row)}</tbody></table></div>
        {d.manual && <p className="mt-3 text-xs text-muted-foreground">{t.manual}: {d.manual.closedTrades} · {fmtUsd(d.manual.netPnlUsd, loc(lang))}</p>}
      </>)}
    </div>
  )
}

// ─────────── Troca real na devnet ───────────
export function DevnetSwapTab({ lang }: { lang: TradeLang }) {
  const t = TRADE_P6_UI[lang].devswap
  const [sol, setSol] = useState('0.01')
  const [q, setQ] = useState<Any>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const lamports = () => String(Math.round(Number(sol.replace(',', '.')) * 1e9))
  const quote = async () => { setBusy(true); setMsg(null); const r = await callTrade<Any>('devnet_swap_quote', { lamports: lamports() }); setBusy(false); if (r.ok) setQ(r.data); else setMsg(r.error ?? TRADE_P6_UI[lang].errors.generic) }
  const buildAndSign = async () => {
    setBusy(true); setMsg(null)
    try {
      const b = await callTrade<Any>('devnet_swap_build', { lamports: lamports() })
      if (!b.ok) { setMsg(b.error === 'wallet_not_linked' ? t.walletNeeded : (b.error ?? TRADE_P6_UI[lang].errors.generic)); return }
      setQ(b.data)
      if (!b.data.simulation?.ok) { setMsg(`${t.sim}: ${t.fail}`); return }
      const ws: StdWallet[] = await discoverSolanaWallets()
      const w = ws.find((x) => x.accounts?.some((a) => a.address === b.data.owner)) ?? ws[0]
      if (!w) { setMsg(t.walletNeeded); return }
      const acc = await connectWallet(w)
      if (acc.address !== b.data.owner) { setMsg('account_mismatch'); return }
      const sig = await signAndSend(w, acc, b.data.txBase64, 'solana:devnet') // a carteira mostra e o usuário aprova
      const rep = await callTrade<Any>('devnet_swap_report', { signature: sig })
      setMsg(rep.ok ? `${t.done} · ${sig.slice(0, 12)}…` : (rep.error ?? TRADE_P6_UI[lang].errors.generic))
    } catch (e) {
      setMsg(e instanceof Error ? e.message : TRADE_P6_UI[lang].errors.generic)
    } finally { setBusy(false) }
  }
  return (
    <div className={card} data-testid="vt-p6-devswap">
      <div className={label}>{t.title}</div>
      <p className="mt-1 text-xs text-muted-foreground">{t.note}</p>
      <label className="mt-3 block text-sm">{t.amount}
        <input className="mt-1 w-full rounded-xl border border-border bg-background px-3 py-2.5 text-base sm:text-sm" inputMode="decimal" value={sol} onChange={(e) => setSol(e.target.value)} /></label>
      <div className="mt-3 flex flex-wrap gap-2">
        <button className={btnGhost} disabled={busy} onClick={() => void quote()}>{t.quote}</button>
        <button className={btnPrimary} disabled={busy} onClick={() => void buildAndSign()}>{t.build}</button>
      </div>
      {q?.quote && (
        <dl className="mt-3 grid grid-cols-2 gap-2 text-sm">
          <dt className="text-muted-foreground">{t.est}</dt><dd>{(Number(q.quote.estimatedOutDevUsdc) / 1e6).toFixed(6)} devUSDC</dd>
          <dt className="text-muted-foreground">{t.minOut}</dt><dd>{(Number(q.quote.minOutDevUsdc) / 1e6).toFixed(6)} devUSDC</dd>
          {q.vertalFee && (<><dt className="text-muted-foreground">{TRADE_UI[lang].costs.fee}</dt><dd data-testid="vt-p6-devswap-fee">{(Number(q.vertalFee.amountLamports) / 1e9).toFixed(9).replace(/0+$/, '').replace(/\.$/, '')} SOL · {feeLegText(lang, { vertalFeeCollected: q.vertalFee.collected, feeLeg: q.vertalFee.leg, feeOffReason: q.vertalFee.skipped })}</dd></>)}
          {q.simulation && (<><dt className="text-muted-foreground">{t.sim}</dt><dd>{q.simulation.ok ? t.ok : t.fail}</dd></>)}
        </dl>)}
      {msg && <p className="mt-3 text-sm" role="status">{msg}</p>}
    </div>
  )
}

// ─────────── Saúde das fontes (Monitoramento) ───────────
export function SourceHealthSection({ lang }: { lang: TradeLang }) {
  const title = lang === 'en' ? 'Price and candle sources' : lang === 'es' ? 'Fuentes de precio y velas' : 'Fontes de preço e velas'
  const [h, setH] = useState<Any[] | null>(null)
  const [busy, setBusy] = useState(false)
  const run = async () => { setBusy(true); const r = await callTrade<Any>('data_sources_health'); setBusy(false); if (r.ok) setH(r.data.health) }
  return (
    <div className={card} data-testid="vt-p6-sources">
      <div className="flex items-center justify-between"><span className={label}>{title}</span><button className={btnGhost} disabled={busy} onClick={() => void run()}>↻</button></div>
      {h && <ul className="mt-2 text-sm">{h.map((x) => <li key={x.source}>{x.ok ? '●' : '○'} {x.source} · {x.ms} ms · {x.bars} · {x.error ?? 'ok'}</li>)}</ul>}
    </div>
  )
}
