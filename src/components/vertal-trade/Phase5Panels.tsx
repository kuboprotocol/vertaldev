// Vertal Trade AI · Fase 5 (front). Cada painel só aparece com o flag do servidor (status.phase5). Nada aqui cria,
// aprova, assina ou envia operação: tutorial, avisos (só aviso), agendamento do paper (só simulado), métricas e console de beta.
import { useCallback, useEffect, useState } from 'react'
import { callTrade, fmtPct } from '@/lib/vertalTrade/client'
import type { TradeLang } from '@/lib/vertalTrade/i18n'
import { p5Error, TRADE_P5_UI } from '@/lib/vertalTrade/i18nPhase5'

type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any

const card = 'rounded-2xl border border-border bg-card p-5'
const label = 'text-xs font-medium uppercase tracking-wide text-muted-foreground'
const btn = 'inline-flex min-h-11 items-center justify-center rounded-full px-5 text-sm font-medium transition-colors disabled:opacity-50'
const btnPrimary = `${btn} bg-foreground text-background hover:opacity-90`
const btnGhost = `${btn} border border-border hover:bg-muted`
const input = 'mt-1 w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm'
const loc = (lang: TradeLang) => (lang === 'en' ? 'en-US' : lang === 'es' ? 'es' : 'pt-BR')

function Toggle({ checked, onChange, children, disabled, testId }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode; disabled?: boolean; testId?: string }) {
  return (
    <label className={`flex min-h-11 items-center justify-between gap-4 py-2 text-sm ${disabled ? 'opacity-50' : ''}`}>
      <span>{children}</span>
      <input type="checkbox" role="switch" aria-checked={checked} data-testid={testId} disabled={disabled} checked={checked} onChange={(e) => onChange(e.target.checked)}
        className="h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full bg-muted transition-colors checked:bg-foreground before:block before:h-5 before:w-5 before:translate-x-0.5 before:translate-y-0.5 before:rounded-full before:bg-background before:shadow before:transition-transform checked:before:translate-x-[1.375rem]" />
    </label>
  )
}

// ─────────── Tutorial ───────────
export const ONBOARDING_STEP_KEYS = ['non_custody', 'approval', 'testnet_paper', 'risk', 'faucets'] as const
const SKIP_KEY = 'vt-onboarding-skip-v1'

export function TradeOnboarding({ lang, onClose }: { lang: TradeLang; onClose?: () => void }) {
  const t = TRADE_P5_UI[lang].onboarding
  const [data, setData] = useState<Any>(null)
  const [i, setI] = useState(0)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let alive = true
    void callTrade<Any>('onboarding_status').then((r) => {
      if (!alive || !r.ok) return
      setData(r.data)
      const skipped = typeof sessionStorage !== 'undefined' && sessionStorage.getItem(SKIP_KEY) === '1'
      setOpen(!r.data?.completed && !skipped)
    })
    return () => { alive = false }
  }, [])
  if (!open || !data) return null
  const key = ONBOARDING_STEP_KEYS[i]
  const step = t.steps[key]
  const last = i === ONBOARDING_STEP_KEYS.length - 1
  const close = () => { setOpen(false); onClose?.() }
  const finish = async () => {
    setBusy(true)
    const r = await callTrade('onboarding_complete', { version: data.version })
    setBusy(false)
    if (r.ok) close()
  }
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-sm sm:items-center" role="dialog" aria-modal="true" aria-labelledby="vt-onb-title" data-testid="trade-onboarding">
      <div className="w-full max-w-lg rounded-t-3xl bg-background p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between">
          <span className={label}>{t.title}</span>
          <span className="text-xs tabular-nums text-muted-foreground">{t.stepOf.replace('{n}', String(i + 1)).replace('{t}', String(ONBOARDING_STEP_KEYS.length))}</span>
        </div>
        <div className="mt-3 flex gap-1" aria-hidden>{ONBOARDING_STEP_KEYS.map((k, n) => <span key={k} className={`h-1 flex-1 rounded-full ${n <= i ? 'bg-foreground' : 'bg-muted'}`} />)}</div>
        <h2 id="vt-onb-title" className="mt-6 text-xl font-semibold tracking-tight">{step.h}</h2>
        <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{step.p}</p>
        {key === 'faucets' ? (
          <ul className="mt-4 divide-y divide-border rounded-2xl border border-border text-sm" data-testid="trade-faucets">
            {(data.faucets as Array<{ chain: string; name: string; url: string }>).map((f) => (
              <li key={f.url}><a href={f.url} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center justify-between gap-3 px-4 py-2.5 hover:bg-muted"><span>{f.name}</span><span className="text-xs text-muted-foreground">{f.chain}</span></a></li>
            ))}
          </ul>
        ) : null}
        <div className="mt-6 flex flex-wrap items-center justify-between gap-2">
          <button className="min-h-11 px-2 text-sm text-muted-foreground hover:text-foreground" onClick={() => { try { sessionStorage.setItem(SKIP_KEY, '1') } catch { /* sem storage */ } close() }}>{t.later}</button>
          <div className="flex gap-2">
            {i > 0 ? <button className={btnGhost} onClick={() => setI(i - 1)}>{t.back}</button> : null}
            {last ? <button className={btnPrimary} disabled={busy} onClick={finish}>{busy ? t.saving : t.done}</button> : <button className={btnPrimary} onClick={() => setI(i + 1)}>{t.next}</button>}
          </div>
        </div>
      </div>
    </div>
  )
}

// ─────────── Avisos (no app, navegador e e-mail opcional) ───────────
export function NotifySettings({ lang, onPrefs }: { lang: TradeLang; onPrefs?: (p: Any) => void }) {
  const t = TRADE_P5_UI[lang].notify
  const [p, setP] = useState<Any>(null)
  const [meta, setMeta] = useState<Any>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void callTrade<Any>('notify_prefs_get').then((r) => { if (r.ok) { setP(r.data.prefs); setMeta(r.data); onPrefs?.(r.data.prefs) } else setMsg(p5Error(lang, r.error)) })
  }, [lang]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!p) return msg ? <p className="text-sm text-rose-600">{msg}</p> : null
  const setBrowser = async (v: boolean) => {
    if (v && typeof window !== 'undefined' && 'Notification' in window && Notification.permission !== 'granted') {
      const perm = await Notification.requestPermission().catch(() => 'denied')
      if (perm !== 'granted') { setMsg(t.denied); return }
    }
    setP({ ...p, browser: v })
  }
  const save = async () => {
    setBusy(true); setMsg(null)
    const r = await callTrade<Any>('notify_prefs_save', { inApp: p.in_app, browser: p.browser, email: p.email, emailDailyMax: p.email_daily_max })
    setBusy(false)
    if (r.ok) { setP(r.data.prefs); onPrefs?.(r.data.prefs); setMsg(t.saved) } else setMsg(p5Error(lang, r.error))
  }
  return (
    <section className={card} data-testid="trade-notify">
      <div className={label}>{t.title}</div>
      <p className="mt-1 text-xs text-muted-foreground">{t.note}</p>
      <div className="mt-3 divide-y divide-border">
        <Toggle checked={!!p.in_app} onChange={(v) => setP({ ...p, in_app: v })}>{t.inApp}</Toggle>
        <Toggle checked={!!p.browser} onChange={setBrowser}>{t.browser}</Toggle>
        <Toggle checked={!!p.email} disabled={!meta?.emailAvailable} onChange={(v) => setP({ ...p, email: v })} testId="notify-email">{t.email}</Toggle>
        {!meta?.emailAvailable ? <p className="py-2 text-xs text-muted-foreground">{t.emailUnavailable}</p> : p.email ? (
          <label className="block py-2 text-sm">{t.dailyMax}
            <select className={input} value={p.email_daily_max} onChange={(e) => setP({ ...p, email_daily_max: Number(e.target.value) })}>
              {Array.from({ length: meta?.emailDailyMax ?? 5 }, (_, n) => n + 1).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        ) : null}
      </div>
      <div className="mt-4 flex items-center gap-3"><button className={btnPrimary} disabled={busy} onClick={save}>{t.save}</button>{msg ? <span className="text-xs text-muted-foreground">{msg}</span> : null}</div>
    </section>
  )
}

// ─────────── Agentes do paper agendados ───────────
const SCHEDULE_ASSETS = ['SOL', 'ETH', 'JUP', 'BONK']

export function PaperScheduleCard({ lang }: { lang: TradeLang }) {
  const t = TRADE_P5_UI[lang].schedule
  const [s, setS] = useState<Any>(null)
  const [intervals, setIntervals] = useState<number[]>([60, 240, 720, 1440])
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => { void callTrade<Any>('paper_schedule_get').then((r) => { if (r.ok) { setS(r.data.schedule); setIntervals(r.data.intervals ?? intervals) } else setMsg(p5Error(lang, r.error)) }) }, [lang]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!s) return msg ? <p className="text-sm text-rose-600">{msg}</p> : null
  const toggleAsset = (a: string) => {
    const has = s.assets.includes(a)
    const next = has ? s.assets.filter((x: string) => x !== a) : [...s.assets, a].slice(0, 3)
    if (next.length) setS({ ...s, assets: next })
  }
  const save = async () => {
    setBusy(true); setMsg(null)
    const r = await callTrade<Any>('paper_schedule_save', { enabled: !!s.enabled, intervalMin: s.interval_min, assets: s.assets })
    setBusy(false)
    if (r.ok) { setS(r.data.schedule); setMsg(t.saved) } else setMsg(p5Error(lang, r.error))
  }
  const when = (v: string | null) => (v ? new Date(v).toLocaleString(loc(lang)) : t.never)
  return (
    <section className={card} data-testid="trade-schedule">
      <div className={label}>{t.title}</div>
      <p className="mt-1 text-xs text-muted-foreground">{t.note}</p>
      <div className="mt-3 divide-y divide-border">
        <Toggle checked={!!s.enabled} onChange={(v) => setS({ ...s, enabled: v })} testId="schedule-enabled">{t.enabled}</Toggle>
        <label className="block py-2 text-sm">{t.every}
          <select className={input} value={s.interval_min} onChange={(e) => setS({ ...s, interval_min: Number(e.target.value) })}>
            {intervals.map((n) => <option key={n} value={n}>{(t.intervals as Record<number, string>)[n] ?? `${n} min`}</option>)}
          </select>
        </label>
        <div className="py-2 text-sm">{t.assets}
          <div className="mt-2 flex flex-wrap gap-2">{SCHEDULE_ASSETS.map((a) => (
            <button key={a} type="button" aria-pressed={s.assets.includes(a)} onClick={() => toggleAsset(a)} className={`min-h-11 rounded-full border px-4 text-sm ${s.assets.includes(a) ? 'border-foreground bg-foreground text-background' : 'border-border'}`}>{a}</button>
          ))}</div>
        </div>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-muted-foreground">
        <div><dt>{t.last}</dt><dd className="tabular-nums text-foreground">{when(s.last_run_at)}{s.last_status ? ` · ${s.last_status}` : ''}</dd></div>
        <div><dt>{t.next}</dt><dd className="tabular-nums text-foreground">{s.enabled ? when(s.next_run_at) : '—'}</dd></div>
      </dl>
      <div className="mt-4 flex items-center gap-3"><button className={btnPrimary} disabled={busy} onClick={save}>{t.save}</button>{msg ? <span className="text-xs text-muted-foreground">{msg}</span> : null}</div>
    </section>
  )
}

// ─────────── Métricas (aba Monitoramento) ───────────
export function MetricsPanel({ lang, metrics }: { lang: TradeLang; metrics: Any }) {
  const t = TRADE_P5_UI[lang].metrics
  if (!metrics) return null
  const ops = Object.entries((metrics.byOp ?? {}) as Record<string, Any>).sort((a, b) => b[1].count - a[1].count).slice(0, 12)
  return (
    <section className={card} data-testid="trade-metrics">
      <div className={label}>{t.title}</div>
      <div className="mt-3 grid grid-cols-3 gap-3">
        <div><div className="text-2xl font-semibold tabular-nums">{metrics.requests}</div><div className="text-xs text-muted-foreground">{t.requests}</div></div>
        <div><div className="text-2xl font-semibold tabular-nums">{fmtPct(metrics.errorRate, 1)}</div><div className="text-xs text-muted-foreground">{t.errorRate}</div></div>
        <div><div className="text-2xl font-semibold tabular-nums">{metrics.approvals?.last24h ?? 0}<span className="text-sm font-normal text-muted-foreground"> / {metrics.approvals?.last7d ?? 0}</span></div><div className="text-xs text-muted-foreground">{t.approvals} ({t.last24} / {t.last7})</div></div>
      </div>
      {ops.length ? (
        <div className="-mx-5 mt-4 overflow-x-auto px-5">
          <table className="w-full min-w-[28rem] text-sm tabular-nums">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1.5 font-normal">{t.op}</th><th className="font-normal">{t.count}</th><th className="font-normal">{t.p50}</th><th className="font-normal">{t.p95}</th><th className="font-normal">{t.errors}</th><th className="font-normal">{t.limited}</th></tr></thead>
            <tbody className="divide-y divide-border">{ops.map(([op, m]) => <tr key={op}><td className="py-1.5">{op}</td><td>{m.count}</td><td>{m.p50 ?? '—'} ms</td><td>{m.p95 ?? '—'} ms</td><td>{m.errors}</td><td>{m.rateLimited}</td></tr>)}</tbody>
          </table>
        </div>
      ) : <p className="mt-3 text-sm text-muted-foreground">{t.none}</p>}
      {metrics.sourceFailures?.length ? (
        <div className="mt-4"><div className={label}>{t.sources}</div>
          <ul className="mt-2 flex flex-wrap gap-2 text-xs">{metrics.sourceFailures.map((s: Any) => <li key={s.source} className="rounded-full border border-border px-3 py-1 tabular-nums">{s.source} · {s.count}</li>)}</ul>
        </div>
      ) : null}
    </section>
  )
}

/** Busca as métricas pela op própria (com o flag) — usado na aba Monitoramento. */
export function MetricsTabSection({ lang }: { lang: TradeLang }) {
  const [m, setM] = useState<Any>(null)
  useEffect(() => { void callTrade<Any>('metrics_overview').then((r) => r.ok && setM(r.data.metrics)) }, [])
  return <MetricsPanel lang={lang} metrics={m} />
}

// ─────────── Console de beta (só admin) ───────────
const LIMIT_FIELDS = ['maxTradeUsd', 'dailyUsd', 'dailyCount', 'maxSlippageBps'] as const

export function AdminBetaConsole({ lang, confirmFn }: { lang: TradeLang; confirmFn?: (q: string) => boolean }) {
  const t = TRADE_P5_UI[lang].admin
  const [d, setD] = useState<Any>(null)
  const [audit, setAudit] = useState<Any[]>([])
  const [form, setForm] = useState<Any>({ userId: '', status: 'revoked', note: '', limits: {} })
  const [msg, setMsg] = useState<string | null>(null)
  const load = useCallback(async () => {
    const [a, b] = await Promise.all([callTrade<Any>('admin_beta_list'), callTrade<Any>('admin_audit_list')])
    if (a.ok) setD(a.data); else setMsg(p5Error(lang, a.error))
    if (b.ok) setAudit(b.data.rows ?? [])
  }, [lang])
  useEffect(() => { void load() }, [load])
  const save = async () => {
    setMsg(null)
    if (form.status === 'allowed' && !(confirmFn ?? ((q: string) => window.confirm(q)))(t.confirmAllow)) return
    const limits = Object.fromEntries(Object.entries(form.limits).filter(([, v]) => v !== '' && v !== undefined).map(([k, v]) => [k, Number(v)]))
    const r = await callTrade<Any>('admin_beta_save', { userId: form.userId.trim(), status: form.status, note: form.note, limits })
    if (r.ok) { setMsg(t.saved); void load() } else setMsg(p5Error(lang, r.error))
  }
  const g = d?.globalLimits ?? {}
  return (
    <div className="grid gap-4 lg:grid-cols-2" data-testid="trade-admin">
      <section className={card}>
        <div className={label}>{t.title}</div>
        <p className="mt-1 text-xs text-muted-foreground">{t.note}</p>
        <div className={`${label} mt-5`}>{t.root}</div>
        <ul className="mt-2 space-y-1 text-xs tabular-nums">{(d?.rootAllowlist ?? []).map((r: Any) => <li key={r.user_id} className="truncate">{r.user_id}</li>)}</ul>
        <div className={`${label} mt-5`}>{t.added}</div>
        {d?.rows?.length ? (
          <ul className="mt-2 divide-y divide-border text-sm">{d.rows.map((r: Any) => (
            <li key={r.user_id} className="flex items-center justify-between gap-3 py-2">
              <button className="truncate text-left text-xs tabular-nums hover:underline" onClick={() => setForm({ userId: r.user_id, status: r.status, note: r.note ?? '', limits: r.limits ?? {} })}>{r.user_id}</button>
              <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs ${r.status === 'allowed' ? 'bg-emerald-500/10 text-emerald-700' : 'bg-muted text-muted-foreground'}`}>{r.status === 'allowed' ? t.allowed : t.revoked}</span>
            </li>
          ))}</ul>
        ) : <p className="mt-2 text-sm text-muted-foreground">{t.none}</p>}
      </section>
      <section className={card}>
        <label className="block text-sm">{t.userId}<input className={input} value={form.userId} onChange={(e) => setForm({ ...form, userId: e.target.value })} placeholder="00000000-0000-0000-0000-000000000000" /></label>
        <label className="mt-3 block text-sm">{t.status}
          <select className={input} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}><option value="revoked">{t.revoked}</option><option value="allowed">{t.allowed}</option></select>
        </label>
        <div className={`${label} mt-4`}>{t.limits}</div>
        <div className="mt-1 grid grid-cols-2 gap-3">{LIMIT_FIELDS.map((k) => (
          <label key={k} className="block text-xs text-muted-foreground">{t[k]}
            <input inputMode="decimal" className={input} value={form.limits[k] ?? ''} placeholder={`${t.global}: ${g[k] ?? '—'}`} onChange={(e) => setForm({ ...form, limits: { ...form.limits, [k]: e.target.value.replace(',', '.') } })} />
          </label>
        ))}</div>
        <label className="mt-3 block text-sm">{t.noteLabel}<input className={input} maxLength={200} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></label>
        <div className="mt-4 flex items-center gap-3"><button className={btnPrimary} onClick={save} disabled={!form.userId.trim()}>{t.save}</button>{msg ? <span className="text-xs text-muted-foreground">{msg}</span> : null}</div>
      </section>
      <section className={`${card} lg:col-span-2`}>
        <div className={label}>{t.audit}</div>
        <ul className="mt-2 divide-y divide-border text-sm">{audit.length ? audit.map((a: Any) => (
          <li key={a.id} className="flex flex-wrap justify-between gap-2 py-2"><span><span className="tabular-nums text-xs">{String(a.admin_id).slice(0, 8)}</span> {(t.actions as Record<string, string>)[a.action] ?? a.action} <span className="tabular-nums text-xs">{String(a.target_user_id).slice(0, 8)}</span></span><span className="text-xs text-muted-foreground tabular-nums">{new Date(a.created_at).toLocaleString(loc(lang))}</span></li>
        )) : <li className="py-2 text-muted-foreground">—</li>}</ul>
      </section>
    </div>
  )
}
