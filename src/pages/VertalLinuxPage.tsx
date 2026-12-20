// Vertal Linux · /linux. Projetos com agente de código + terminal. A pessoa escolhe por projeto: Nuvem (Linux nos servidores do
// Vertal, site e app) ou Local (Linux dentro do celular, só no app Android). Preço sempre na tela antes de começar; sem saldo
// = aviso com link de recarga. Liberação só pelo servidor (VERTAL_LINUX_AGENT_* no VERTAL_GPU_CONFIG); fora dela → 404.
import { useEffect, useRef, useState } from 'react'
import { Cloud, Loader2, Play, Plus, Send, Smartphone, Sparkles, Square, SquareTerminal, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { AppShell, AppTopBar, PanelHeader, focusRing, primaryButton, secondaryButton, smallButton, surface } from '@/components/site'
import { cn } from '@/lib/utils'
import { useAuth } from '@/hooks/useAuth'
import { useSchedulerUiLang } from '@/lib/chatScheduler/client'
import {
  type Action, type ActResult, agentCancel, agentStart, agentStep, checkCommand, cloudExec, cloudStart, cloudStop, createProject, deleteProject,
  type Ev, getProject, linuxState, localAvailable, localCall, localExec, localInstall, type LocalStatus, localStatus, type LProject, type LSession,
  type LState, type Mode, type NoCredit, runLocalAction,
} from '@/lib/vertalLinux/client'
import { fill, LINUX_UI, uiLangOf } from '@/lib/vertalLinux/ui'
import NotFound from './NotFound'

const RECHARGE = 'https://vertal.dev/pricing#topup-title'
type T = (typeof LINUX_UI)['pt']
const fmtTime = (t: number) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const field = cn('w-full rounded-md border border-foreground/15 bg-background px-3 py-2 text-[15px] text-foreground placeholder:text-muted-foreground/60', focusRing)
const tabBtn = (on: boolean) => cn('inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[13px] font-medium', on ? 'bg-primary text-primary-foreground' : 'border border-foreground/20 text-foreground', focusRing)

function CreditBanner({ t, info, onClose }: { t: T; info: NoCredit; onClose: () => void }) {
  return (
    <div role="alert" className={cn(surface.panel, 'mb-4 flex flex-wrap items-center gap-3 border-destructive/40 p-4 text-[14px]')}>
      <div className="min-w-0 flex-1">{info.line ?? t.generic}</div>
      <a className={smallButton} href={info.recharge_url ?? RECHARGE} target="_blank" rel="noreferrer">{t.topup}</a>
      <button className={cn('text-[13px] text-muted-foreground underline-offset-4 hover:underline', focusRing)} onClick={onClose}>{t.back}</button>
    </div>
  )
}

export default function VertalLinuxPage() {
  const { user } = useAuth()
  const t = LINUX_UI[uiLangOf(useSchedulerUiLang())]
  const [access, setAccess] = useState<'loading' | 'ok' | 'denied' | 'error'>('loading')
  const [st, setSt] = useState<LState | null>(null)
  const [open, setOpen] = useState<LProject | null>(null)
  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [mode, setMode] = useState<Mode | null>(null)

  const load = async () => {
    const r = await linuxState()
    if (r.ok && r.data) { setSt(r.data); setAccess('ok') } else setAccess(r.status === 404 || r.error === 'not_found' ? 'denied' : 'error')
  }
  useEffect(() => { if (user?.id) void load() }, [user?.id])

  if (access === 'denied') return <NotFound />
  if (open && st) return <ProjectView t={t} p={open} st={st} onBack={() => { setOpen(null); void load() }} />

  return (
    <AppShell width="narrow" topBar={<AppTopBar back={{ to: '/dashboard', label: t.back }} title={t.title} />}>
      <PanelHeader title={t.title} description={t.lead} icon={<SquareTerminal className="h-7 w-7" aria-hidden />} />
      {access === 'loading' || !st ? (
        access === 'error'
          ? <p className={cn(surface.panel, 'p-4 text-[14px] text-muted-foreground')}>{t.generic}</p>
          : <div className="flex items-center gap-2 py-16 text-[14px] text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />{t.checking}</div>
      ) : (
        <>
          <section className={cn(surface.panel, 'space-y-2 p-5 text-[14px] leading-relaxed text-muted-foreground')}>
            <h2 className="text-[15px] font-medium text-foreground">{t.prices}</h2>
            <p>{st.admin ? t.admin : fill(t.balance, { b: st.balance ?? 0 })}</p>
            <p>{fill(t.pAgent, { h: st.prices.agentHold, m: st.prices.agentMin })}</p>
            <p>{fill(t.pCloud, { s: st.prices.cloudStart + st.prices.cloudBlock, b: st.prices.cloudBlock, min: st.prices.cloudBlockMin })}</p>
            <p>{t.pLocal}</p>
          </section>
          <h2 className="mb-3 mt-8 text-[15px] font-medium">{t.projects}</h2>
          {creating ? (
            <div className={cn(surface.panel, 'space-y-3 p-5')}>
              <input className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder={t.projectName} maxLength={60} aria-label={t.projectName} />
              <p className="text-[13px] text-muted-foreground">{t.chooseMode}</p>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t.where}>
                <button role="radio" aria-checked={mode === 'cloud'} className={tabBtn(mode === 'cloud')} onClick={() => setMode('cloud')}><Cloud className="h-4 w-4" aria-hidden /> {t.cloud}</button>
                <button role="radio" aria-checked={mode === 'local'} className={tabBtn(mode === 'local')} onClick={() => setMode('local')}><Smartphone className="h-4 w-4" aria-hidden /> {t.local}</button>
              </div>
              {mode && <p className="text-[13px] text-muted-foreground">{mode === 'cloud' ? t.cloudNote : localAvailable() ? t.localNote : t.localOnlyApp}</p>}
              <div className="flex gap-2">
                <button className={primaryButton} disabled={!mode || (mode === 'local' && !localAvailable())} onClick={async () => {
                  if (!mode) return
                  const r = await createProject(name.trim() || t.projectName, mode)
                  if (!r.ok || !r.data?.project) { toast.error(t.generic); return }
                  setCreating(false); setName(''); setMode(null); setOpen(r.data.project)
                }}>{t.create}</button>
                <button className={secondaryButton} onClick={() => { setCreating(false); setMode(null) }}>{t.cancel}</button>
              </div>
            </div>
          ) : (
            <button className={primaryButton} onClick={() => setCreating(true)}><Plus className="h-4 w-4" aria-hidden /> {t.newProject}</button>
          )}
          {st.projects.length > 0 && (
            <ul className="mt-4 space-y-2">
              {st.projects.map((p) => (
                <li key={p.id}>
                  <button className={cn(surface.cardInteractive, 'flex w-full items-center gap-3 p-4 text-left', focusRing)} onClick={() => setOpen(p)}>
                    {p.mode === 'cloud' ? <Cloud className="h-5 w-5 text-primary" aria-hidden /> : <Smartphone className="h-5 w-5 text-primary" aria-hidden />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium">{p.name}</span>
                      <span className="block text-[13px] text-muted-foreground">{p.mode === 'cloud' ? t.cloud : t.local} · {new Date(p.updated_at).toLocaleDateString()}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </AppShell>
  )
}

type Line = { k: 'cmd' | 'out' | 'err' | 'info'; t: string }

function ProjectView({ t, p, st, onBack }: { t: T; p: LProject; st: LState; onBack: () => void }) {
  const [tab, setTab] = useState<'agent' | 'term'>('agent')
  const [session, setSession] = useState<LSession | null>(null)
  const [loc, setLoc] = useState<LocalStatus | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [credit, setCredit] = useState<NoCredit | null>(null)
  const isCloud = p.mode === 'cloud'
  const startCost = st.prices.cloudStart + st.prices.cloudBlock

  const refresh = async () => {
    const r = await getProject(p.id)
    if (r.ok && r.data) setSession(r.data.session)
    if (!isCloud && localAvailable()) { const s = await localStatus(); if (s.ok) setLoc(s) }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void refresh() }, [p.id])

  const start = async () => {
    setBusy(t.starting); setCredit(null)
    const r = await cloudStart(p.id)
    setBusy(null)
    if (r.status === 402) { setCredit(r.data ?? {}); return }
    if (!r.ok || !r.data?.session) { toast.error(r.error === 'linux_unavailable' ? t.unavailable : r.error === 'linux_start_failed' ? t.startFailed : t.generic); return }
    setSession(r.data.session)
  }
  const install = async () => {
    setBusy(t.installing)
    const r = await localInstall()
    setBusy(null)
    if (!r.ok) { toast.error(fill(t.installFailed, { e: r.error ?? '?' })); return }
    await refresh()
  }
  const ready = isCloud ? !!session?.on : !!loc?.installed

  return (
    <AppShell width="narrow" topBar={<AppTopBar title={p.name} actions={
      <button className={cn('inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground', focusRing)} aria-label={t.del} onClick={async () => {
        if (!confirm(fill(t.delAsk, { n: p.name }))) return
        if (!isCloud && localAvailable()) await localCall('deleteProject', { project: p.id })
        const r = await deleteProject(p.id); if (r.ok) onBack(); else toast.error(t.generic)
      }}><Trash2 className="h-4 w-4" aria-hidden /></button>
    } />}>
      <div className="pt-6">
        <button className={cn('mb-4 text-[14px] text-primary underline-offset-4 hover:underline', focusRing)} onClick={onBack}>‹ {t.back}</button>
        <p className="mb-4 text-[13px] text-muted-foreground">{isCloud ? t.cloud : t.local}{isCloud && session?.on ? ` · ${fill(t.paidUntil, { h: fmtTime(session.paidUntil) })}` : ''}</p>
        {credit && <CreditBanner t={t} info={credit} onClose={() => setCredit(null)} />}
        {busy && <div className="flex items-center gap-2 py-8 text-[14px] text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />{busy}</div>}
        {!busy && isCloud && !session?.on && (
          <div className={cn(surface.panel, 'space-y-3 p-5 text-[14px]')}>
            <h2 className="text-[15px] font-medium">{t.off}</h2>
            <p className="text-muted-foreground">{st.admin ? t.startFree : fill(t.startCost, { n: startCost, m: st.prices.cloudBlockMin, b: st.prices.cloudBlock, s: st.balance ?? 0 })}</p>
            <button className={primaryButton} disabled={!st.cloud} onClick={() => void start()}><Play className="h-4 w-4" aria-hidden /> {st.admin ? t.start : fill(t.startN, { n: startCost })}</button>
            {!st.cloud && <p className="text-[13px] text-muted-foreground">{t.unavailable}</p>}
          </div>
        )}
        {!busy && !isCloud && !localAvailable() && <div className={cn(surface.panel, 'p-5 text-[14px]')}><h2 className="text-[15px] font-medium">{t.openApp}</h2><p className="mt-1 text-muted-foreground">{t.openAppText}</p></div>}
        {!busy && !isCloud && localAvailable() && loc && !loc.installed && (
          <div className={cn(surface.panel, 'space-y-3 p-5 text-[14px]')}>
            <h2 className="text-[15px] font-medium">{t.installTitle}</h2>
            <p className="text-muted-foreground">{t.installText}</p>
            <button className={primaryButton} onClick={() => void install()}>{t.installNow}</button>
          </div>
        )}
        {!busy && ready && (
          <>
            <div className="mb-3 flex flex-wrap gap-2" role="tablist">
              <button role="tab" aria-selected={tab === 'agent'} className={tabBtn(tab === 'agent')} onClick={() => setTab('agent')}><Sparkles className="h-4 w-4" aria-hidden /> {t.agent}</button>
              <button role="tab" aria-selected={tab === 'term'} className={tabBtn(tab === 'term')} onClick={() => setTab('term')}><SquareTerminal className="h-4 w-4" aria-hidden /> {t.terminal}</button>
              {isCloud && <button className={tabBtn(false)} onClick={async () => { await cloudStop(p.id); setSession(null); void refresh() }}><Square className="h-4 w-4" aria-hidden /> {t.stop}</button>}
            </div>
            {tab === 'agent'
              ? <AgentPane t={t} p={p} st={st} onCredit={setCredit} onOff={() => void refresh()} />
              : <Terminal t={t} p={p} onCredit={setCredit} onOff={() => void refresh()} />}
            {!isCloud && <p className="mt-4 text-[12px] text-muted-foreground">{t.notYet}</p>}
          </>
        )}
      </div>
    </AppShell>
  )
}

const mono = 'font-mono text-[12.5px]'

function Terminal({ t, p, onCredit, onOff }: { t: T; p: LProject; onCredit: (c: NoCredit) => void; onOff: () => void }) {
  const [lines, setLines] = useState<Line[]>([{ k: 'info', t: p.mode === 'cloud' ? t.termCloud : t.termLocal }])
  const [cmd, setCmd] = useState('')
  const [run, setRun] = useState(false)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [lines])
  const send = async () => {
    const c = cmd.trim(); if (!c || run) return
    const v = checkCommand(c, p.mode)
    if (v.kind === 'blocked') { setLines((l) => [...l, { k: 'cmd', t: `$ ${c}` }, { k: 'err', t: t.blocked }]); setCmd(''); return }
    let confirmFlag = false
    if (v.kind === 'danger') { if (!confirm(fill(t.danger, { c }))) return; confirmFlag = true }
    setRun(true); setCmd(''); setLines((l) => [...l, { k: 'cmd', t: `$ ${c}` }])
    if (p.mode === 'cloud') {
      const r = await cloudExec(p.id, c, confirmFlag)
      if (r.status === 402) onCredit(r.data ?? {})
      else if (r.error === 'linux_off') { setLines((l) => [...l, { k: 'err', t: t.linuxOff }]); onOff() }
      else if (!r.ok || !r.data) setLines((l) => [...l, { k: 'err', t: r.error === 'blocked' ? t.blocked : t.generic }])
      else {
        const d = r.data
        setLines((l) => [...l, ...(d.out ? [{ k: 'out' as const, t: d.out }] : []), ...(d.err ? [{ k: 'err' as const, t: d.err }] : []), ...(d.code ? [{ k: 'info' as const, t: `[exit ${d.code}]` }] : []), ...(d.charged ? [{ k: 'info' as const, t: fill(t.more, { n: d.charged, m: 5 }) }] : [])])
      }
    } else {
      const r = await localExec(p.id, c)
      if (!r.ok) setLines((l) => [...l, { k: 'err', t: r.error ?? 'erro' }])
      else setLines((l) => [...l, ...(r.out ? [{ k: 'out' as const, t: r.out }] : []), ...(r.err ? [{ k: 'err' as const, t: r.err }] : []), ...(r.code ? [{ k: 'info' as const, t: `[exit ${r.code}]` }] : [])])
    }
    setRun(false)
  }
  return (
    <div className={cn(surface.panel, 'overflow-hidden')}>
      <div className={cn(mono, 'max-h-[55vh] overflow-y-auto whitespace-pre-wrap break-words bg-black/60 p-3')} aria-live="polite">
        {lines.map((x, i) => <div key={i} className={x.k === 'cmd' ? 'text-primary' : x.k === 'err' ? 'text-red-300' : x.k === 'info' ? 'text-muted-foreground' : 'text-foreground'}>{x.t}</div>)}
        {run && <div className="text-muted-foreground">…</div>}
        <div ref={end} />
      </div>
      <div className="flex gap-2 p-2">
        <input className={cn(field, mono)} value={cmd} onChange={(e) => setCmd(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void send() }} placeholder="ls -la" autoCapitalize="off" autoCorrect="off" spellCheck={false} aria-label={t.cmd} />
        <button className={smallButton} disabled={run || !cmd.trim()} onClick={() => void send()} aria-label={t.run}><Send className="h-4 w-4" aria-hidden /></button>
      </div>
    </div>
  )
}

function ActionView({ a, r }: { a: Action; r?: ActResult }) {
  const [openOut, setOpenOut] = useState(false)
  const head = a.tool === 'run' ? `$ ${a.cmd}` : a.tool === 'write' ? `✎ ${a.path}` : a.tool === 'read' ? `▸ ${a.path}` : `☰ ${a.path ?? '.'}`
  const out = r ? (r.skipped ? `[${r.skipped}]` : `${r.out ?? ''}${r.err ? `\n${r.err}` : ''}`.trim()) : ''
  return (
    <div className={cn(mono, 'my-1.5 rounded-md bg-black/50 px-3 py-2')}>
      <button className={cn('w-full whitespace-pre-wrap break-all text-left', r?.skipped ? 'text-amber-300' : r && r.code ? 'text-red-300' : 'text-primary', focusRing)} onClick={() => setOpenOut((o) => !o)}>{head.length > 300 ? `${head.slice(0, 300)}…` : head}</button>
      {openOut && out && <div className="mt-1.5 max-h-64 overflow-y-auto whitespace-pre-wrap break-words text-muted-foreground">{out}</div>}
    </div>
  )
}

function AgentPane({ t, p, st, onCredit, onOff }: { t: T; p: LProject; st: LState; onCredit: (c: NoCredit) => void; onOff: () => void }) {
  const [prompt, setPrompt] = useState('')
  const [events, setEvents] = useState<Ev[]>([])
  const [run, setRun] = useState<string | null>(null)
  const [state, setState] = useState<'idle' | 'working' | 'confirm' | 'done'>('idle')
  const [pending, setPending] = useState<Action[]>([])
  const [bill, setBill] = useState<string | null>(null)
  const alive = useRef(true)
  useEffect(() => () => { alive.current = false }, [])
  const DEADLINE = 6 * 60 * 60_000 // LONG_RUN (2026-12-20): era 15 min; tarefa de até 2000 passos segue enquanto a aba estiver aberta

  const finish = (d: { charged?: number; refunded?: number }) => {
    setState('done'); setRun(null)
    if (!st.admin) setBill(fill(t.bill, { c: d.charged ?? 0, r: d.refunded ?? 0 }))
  }
  const loop = async (id: string, first: { results?: Array<{ id: string } & ActResult>; approve?: boolean } = {}) => {
    const t0 = Date.now()
    let extra = first
    while (alive.current && Date.now() - t0 < DEADLINE) {
      const r = await agentStep(id, extra); extra = {}
      const evs = r.data?.events
      if (evs?.length) setEvents((e) => [...e, ...evs].slice(-300)) // LONG_RUN: tela guarda os últimos 300 eventos
      if (r.status === 402) { onCredit(r.data ?? {}); finish(r.data ?? {}); return }
      if (!r.ok || !r.data) { toast.error(r.error?.startsWith('ai_') ? t.slow : t.generic); finish(r.data ?? {}); return }
      const s = r.data.status
      if (s === 'done' || s === 'failed' || s === 'cancelled') { finish(r.data); return }
      if (s === 'linux_off') { toast.error(t.offContinue); onOff(); setState('idle'); return }
      if (s === 'confirm') { setPending(r.data.pending ?? []); setState('confirm'); return }
      if (s === 'local') {
        const results: Array<{ id: string } & ActResult> = []
        for (const a of r.data.pending ?? []) {
          if (a.verdict?.kind === 'danger') continue
          const rr = await runLocalAction(p.id, a)
          results.push({ id: a.id, ...rr }); setEvents((e) => [...e, { type: 'action', action: a, result: rr }])
        }
        extra = { results }
      }
    }
    if (alive.current) { toast(t.deadline); setState('idle') }
  }
  const go = async () => {
    const text = prompt.trim(); if (text.length < 2) return
    setBill(null); setState('working'); setEvents([{ type: 'say', text: `› ${text}` }])
    const r = await agentStart(p.id, text)
    if (r.status === 402) { onCredit(r.data ?? {}); setState('idle'); return }
    if (!r.ok || !r.data?.run) { toast.error(r.error === 'linux_off' ? t.firstLinux : r.error === 'agent_busy' ? t.busy : t.generic); setState('idle'); return }
    setPrompt(''); setRun(r.data.run)
    await loop(r.data.run)
  }
  const decide = async (yes: boolean) => {
    if (!run) return
    setState('working')
    if (p.mode === 'local') {
      const results: Array<{ id: string } & ActResult> = []
      for (const a of pending) {
        if (a.verdict?.kind === 'danger' && !yes) continue
        const rr = await runLocalAction(p.id, a); results.push({ id: a.id, ...rr }); setEvents((e) => [...e, { type: 'action', action: a, result: rr }])
      }
      setPending([]); await loop(run, { results, approve: yes })
    } else { setPending([]); await loop(run, { approve: yes }) }
  }
  const locked = state === 'working' || state === 'confirm'

  return (
    <div>
      {events.length > 0 && (
        <div className={cn(surface.panel, 'mb-3 p-4 text-[14px]')} aria-live="polite">
          {events.map((e, i) => e.type === 'say'
            ? <p key={i} className="my-1.5 whitespace-pre-wrap">{e.text}</p>
            : <ActionView key={i} a={e.action} r={e.result} />)}
          {state === 'working' && <Loader2 className="mt-2 h-4 w-4 animate-spin text-muted-foreground" aria-hidden />}
          {state === 'confirm' && (
            <div className="mt-3 rounded-md border border-amber-400/40 p-3">
              <p className="font-medium">{t.confirmQ}</p>
              {pending.filter((a) => a.verdict?.kind === 'danger').map((a) => <div key={a.id} className={cn(mono, 'mt-1')}>{a.cmd}</div>)}
              <div className="mt-3 flex gap-2">
                <button className={smallButton} onClick={() => void decide(true)}>{t.yes}</button>
                <button className={secondaryButton} onClick={() => void decide(false)}>{t.no}</button>
              </div>
            </div>
          )}
          {bill && <p className="mt-2 text-[13px] text-muted-foreground">{bill}</p>}
        </div>
      )}
      <div className={cn(surface.panel, 'space-y-2 p-3')}>
        <textarea className={cn(field, 'min-h-[96px]')} value={prompt} onChange={(e) => setPrompt(e.target.value)} disabled={locked} maxLength={4000} placeholder={t.placeholder} aria-label={t.agent} />
        <div className="flex gap-2">
          <button className={primaryButton} disabled={locked || prompt.trim().length < 2} onClick={() => void go()}>
            <Send className="h-4 w-4" aria-hidden /> {st.admin ? t.ask : fill(t.askN, { n: st.prices.agentHold })}
          </button>
          {run && state !== 'idle' && <button className={secondaryButton} onClick={async () => { const r = await agentCancel(run); alive.current = false; finish(r.data ?? {}); alive.current = true }}>{t.stopRun}</button>}
        </div>
        {!st.admin && <p className="text-[12px] text-muted-foreground">{fill(t.holdNote, { h: st.prices.agentHold, m: st.prices.agentMin })}</p>}
      </div>
    </div>
  )
}
