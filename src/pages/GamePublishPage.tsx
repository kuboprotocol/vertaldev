// Publicar jogo (itch.io + Steam + versão para PC). Rota /publicar-jogo (e /connectors/itchio/setup).
// Só aparece com VITE_GAME_PUBLISH ligado E a conta liberada (padrão: só a conta do Laércio). Ver docs/PUBLICAR-JOGO.md.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { ExternalLink, Loader2 } from 'lucide-react'
import { AppShell, AppTopBar, PanelHeader, focusRing, primaryButton, secondaryButton, surface } from '@/components/site'
import { cn } from '@/lib/utils'
import { useAuth } from '@/hooks/useAuth'
import { supabase } from '@/integrations/supabase/client'
import { useSchedulerUiLang } from '@/lib/chatScheduler/client'
import { gamePublishAllowed, isGamePublishEnabled } from '@/lib/gamePublish/flags'
import { GP_UI, gpErrorText, gpLang, type GpLang, type GpText } from '@/lib/gamePublish/i18n'
import { callGamePublish, uploadGameZip, type GpJob, type GpStatus, type ItchGame } from '@/lib/gamePublish/client'
import { buildGamePackage, zipGamePackage } from '@/lib/gamePublish/buildGame'
import { exeBaseName, steamLaunchPaths } from '../../supabase/functions/_shared/gamePublish/core'

type Store = 'itch' | 'steam' | 'desktop' | 'web' | 'android' // web = PUBLISH_WEB_VAULT (cloudflare-publish com o HTML montado aqui)
const STORES: Store[] = ['itch', 'steam', 'desktop', 'android', 'web'] // android = GAME_ANDROID (APK + AAB pelo executor)
const ACTIVE = new Set(['queued', 'running', 'needs_guard_code'])
const field = cn('w-full rounded-md border border-foreground/15 bg-background px-3 py-2 text-[15px] text-foreground placeholder:text-muted-foreground/70', focusRing)
const label = 'mb-1.5 block text-[13px] font-medium text-muted-foreground'

/** Fase 7 (absorção): o mesmo botão exporta qualquer app web do Vibe Code (não só jogo). */
const APP_EXPORT_NOTE: Record<GpLang, string> = {
  pt: 'Serve para qualquer app do Vibe Code: se o projeto não for jogo, sai como app comum (Android em pé, botão voltar do sistema; janela de app no PC).',
  en: 'Works for any Vibe Code app: a project that is not a game is wrapped as a regular app (portrait Android with system back; an app window on PC).',
  es: 'Sirve para cualquier app de Vibe Code: si el proyecto no es un juego, sale como app normal (Android vertical con botón atrás del sistema; ventana de app en PC).',
}

export default function GamePublishPage({ initialStore }: { initialStore?: Store } = {}) {
  const { user } = useAuth()
  if (!isGamePublishEnabled() || !user?.id || !gamePublishAllowed(user.id)) return <Navigate to="/connectors" replace />
  return <GamePublishView initialStore={initialStore} />
}

function GamePublishView({ initialStore }: { initialStore?: Store }) {
  const [params] = useSearchParams()
  const uiLang = useSchedulerUiLang()
  const lang: GpLang = gpLang(params.get('lang') || uiLang)
  const t = GP_UI[lang]
  const [store, setStore] = useState<Store>(() => {
    const s = params.get('store') as Store | null
    return s && STORES.includes(s) ? s : initialStore ?? 'itch'
  })
  const [projects, setProjects] = useState<Array<{ id: string; title: string }>>([])
  const [projectId, setProjectId] = useState<string>(params.get('project') ?? '')
  const [status, setStatus] = useState<GpStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [isGame, setIsGame] = useState<boolean | null>(null)

  const refresh = useCallback(async () => {
    const r = await callGamePublish('status')
    if (r.ok) setStatus(r as unknown as GpStatus)
    else setError(gpErrorText(lang, r.error))
  }, [lang])

  useEffect(() => {
    void refresh()
    void supabase.from('projects').select('id,title').order('updated_at', { ascending: false }).limit(50).then(async ({ data }) => {
      const rows = (data ?? []) as Array<{ id: string; title: string }>
      // GP_PROJECT_PARAM (11/12/2026): o projeto do link (?project=) pode estar fora dos 50 mais recentes (o updated_at
      // de projects não muda quando o Vibe Code grava arquivos no cofre) → a lista não o mostrava e o select ficava errado.
      const wanted = params.get('project')
      if (wanted && !rows.some((r) => r.id === wanted)) {
        const { data: one } = await supabase.from('projects').select('id,title').eq('id', wanted).maybeSingle()
        if (one) rows.unshift(one as { id: string; title: string })
      }
      setProjects(rows)
      setProjectId((cur) => cur || rows[0]?.id || '')
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refresh])

  // Envio em andamento → acompanha a cada 5 s.
  const active = useMemo(() => (status?.jobs ?? []).some((j) => ACTIVE.has(j.status)), [status])
  useEffect(() => {
    if (!active) return
    const id = setInterval(() => void refresh(), 5000)
    return () => clearInterval(id)
  }, [active, refresh])

  const projectTitle = projects.find((p) => p.id === projectId)?.title ?? ''
  const [webUrl, setWebUrl] = useState<string | null>(null)

  /** PUBLISH_WEB_VAULT: monta o HTML como no Preview e publica no link da Vertal (workers.dev). */
  const publishWeb = useCallback(async () => {
    if (!projectId) return setError(t.projectNone)
    setError(null); setNote(t.steps.building); setBusy('web'); setWebUrl(null)
    try {
      const pkg = await buildGamePackage(projectId, { offline: 'web' }) // GAME_OFFLINE: bibliotecas e fontes dentro do HTML
      setIsGame(pkg.isGame)
      const { data, error: err } = await supabase.functions.invoke('cloudflare-publish', { body: { project_id: projectId, html: pkg.html } })
      if (err || !data?.url) throw new Error((data as { error?: string } | null)?.error ?? 'publish_failed')
      setWebUrl(String(data.url)); setNote(null)
    } catch (e) {
      setNote(null)
      setError(gpErrorText(lang, e instanceof Error ? e.message : null))
    } finally {
      setBusy(null)
    }
  }, [projectId, t, lang])

  /** Monta o zip do projeto, sobe e cria o envio. */
  const publish = useCallback(async (provider: Store, extra: Record<string, unknown>) => {
    if (!projectId) return setError(t.projectNone)
    setError(null)
    setNote(null)
    setBusy(provider)
    try {
      setNote(t.steps.building)
      const pkg = await buildGamePackage(projectId, { offline: 'zip' }) // GAME_OFFLINE: zip roda sem internet
      setIsGame(pkg.isGame)
      const zip = await zipGamePackage(pkg)
      setNote(t.steps.uploading)
      const up = await uploadGameZip(zip)
      if (!up.ok) throw new Error(up.error)
      const r = await callGamePublish('publish', { provider, project_id: projectId, title: pkg.title, source_path: up.path, ...(pkg.isGame ? {} : { app_kind: 'app' }), ...extra }) // Fase 7: app comum → APK em pé / janela de app
      if (!r.ok) throw new Error(r.error)
      setNote(r.instant ? t.steps.queued : `${t.steps.queued} ${t.jobs.queuedSlow}`)
      await refresh()
    } catch (e) {
      setNote(null)
      setError(gpErrorText(lang, e instanceof Error ? e.message : null))
    } finally {
      setBusy(null)
    }
  }, [projectId, t, lang, refresh])

  return (
    <AppShell width="wide" topBar={<AppTopBar back={{ to: '/connectors', label: lang === 'en' ? 'Connectors' : lang === 'es' ? 'Conectores' : 'Conectores' }} title={t.title} />}>
      <PanelHeader title={t.title} description={t.lead} />

      <div className="mb-6 max-w-xl">
        <label className={label} htmlFor="gp-project">{t.project}</label>
        <select id="gp-project" className={field} value={projectId} onChange={(e) => { setProjectId(e.target.value); setIsGame(null) }}>
          {!projectId && <option value="">{t.projectNone}</option>}
          {projects.map((p) => <option key={p.id} value={p.id}>{p.title || p.id.slice(0, 8)}</option>)}
        </select>
        {isGame === false && <p className="mt-2 text-[13px] text-muted-foreground">{t.notGame}</p>}
      </div>

      <div role="tablist" aria-label={t.title} className="mb-5 flex flex-wrap gap-1 border-b border-white/[0.06] pb-3">
        {STORES.map((id) => (
          <button key={id} type="button" role="tab" aria-selected={store === id} onClick={() => setStore(id)}
            className={cn('min-h-[40px] rounded-md px-3.5 text-[14px] font-medium transition-colors', store === id ? 'bg-foreground/[0.08] text-foreground' : 'text-muted-foreground hover:text-foreground', focusRing)}>
            {t.tabs[id]}
          </button>
        ))}
      </div>

      {(error || note) && (
        <p role="status" aria-live="polite" className={cn(surface.panel, 'mb-5 p-3 text-[14px]', error ? 'border-[#e0533d]/60 text-foreground' : 'text-muted-foreground')}>
          {error ?? note}
        </p>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <section className={cn(surface.panel, 'p-5 sm:p-6')}>
          {store === 'itch' && <ItchPanel t={t} lang={lang} status={status} busy={busy} onChanged={refresh} onPublish={(x) => publish('itch', x)} />}
          {store === 'steam' && <SteamPanel t={t} lang={lang} status={status} busy={busy} title={projectTitle} onChanged={refresh} onPublish={(x) => publish('steam', x)} />}
          {store === 'desktop' && (
            <div className="space-y-4">
              <p className="text-[15px] text-muted-foreground">{t.desktop.intro}</p>
              <button type="button" className={primaryButton} disabled={!!busy} onClick={() => publish('desktop', { platforms: ['windows', 'linux', 'mac'] })}>
                {busy === 'desktop' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{t.desktop.build}
              </button>
              <p className="text-[13px] text-muted-foreground">{t.desktop.note}</p>
              <p className="text-[13px] text-muted-foreground">{APP_EXPORT_NOTE[lang]}</p>
            </div>
          )}
          {store === 'android' && (
            <div className="space-y-4">
              <p className="text-[15px] text-muted-foreground">{t.android.intro}</p>
              <button type="button" className={primaryButton} disabled={!!busy} onClick={() => publish('android', {})}>
                {busy === 'android' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{t.android.build}
              </button>
              <p className="text-[13px] text-muted-foreground">{t.android.note}</p>
              <p className="text-[13px] text-muted-foreground">{APP_EXPORT_NOTE[lang]}</p>
            </div>
          )}
          {store === 'web' && (
            <div className="space-y-4">
              <p className="text-[15px] text-muted-foreground">{t.web.intro}</p>
              <button type="button" className={primaryButton} disabled={!!busy} onClick={() => void publishWeb()}>
                {busy === 'web' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{t.web.build}
              </button>
              {webUrl && <p className="text-[14px]">{t.web.done} <a className="underline underline-offset-2" href={webUrl} target="_blank" rel="noreferrer">{t.web.open} <ExternalLink className="inline h-3.5 w-3.5" aria-hidden /></a> <span className="text-muted-foreground">{webUrl}</span></p>}
            </div>
          )}
        </section>
        <JobsPanel t={t} lang={lang} jobs={status?.jobs ?? []} onChanged={refresh} />
      </div>
    </AppShell>
  )
}

function ItchPanel({ t, lang, status, busy, onChanged, onPublish }: { t: GpText; lang: GpLang; status: GpStatus | null; busy: string | null; onChanged: () => Promise<void>; onPublish: (x: Record<string, unknown>) => void }) {
  const [key, setKey] = useState('')
  const [games, setGames] = useState<ItchGame[] | null>(null)
  const [target, setTarget] = useState('')
  const [channel, setChannel] = useState('html5')
  const [version, setVersion] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  const connected = !!status?.itch.connected

  useEffect(() => {
    if (!connected || games) return
    void callGamePublish('itch_games').then((r) => {
      if (!r.ok) return
      const list = (r.games ?? []) as ItchGame[]
      setGames(list)
      setTarget((cur) => cur || list[0]?.target || '')
    })
  }, [connected, games])

  const connect = async () => {
    setErr(null)
    setWorking(true)
    const r = await callGamePublish('itch_connect', { api_key: key.trim() })
    setWorking(false)
    if (!r.ok) return setErr(gpErrorText(lang, r.error))
    setKey('')
    const list = (r.games ?? []) as ItchGame[]
    setGames(list)
    setTarget(list[0]?.target ?? '')
    await onChanged()
  }

  if (!connected) {
    return (
      <div className="space-y-4">
        <p className="text-[15px] text-muted-foreground">{t.itch.intro}</p>
        <div>
          <label className={label} htmlFor="gp-itch-key">{t.itch.keyLabel}</label>
          <input id="gp-itch-key" type="password" autoComplete="off" spellCheck={false} className={field} value={key} onChange={(e) => setKey(e.target.value)} />
          <p className="mt-2 text-[13px] text-muted-foreground">{t.itch.keyHelp}{' '}
            <a className="underline underline-offset-2" href="https://itch.io/user/settings/api-keys" target="_blank" rel="noreferrer">{t.itch.keyLink}</a>
          </p>
        </div>
        {err && <p className="text-[14px] text-[#e0533d]">{err}</p>}
        <button type="button" className={primaryButton} disabled={working || key.trim().length < 20} onClick={connect}>
          {working && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{t.itch.connect}
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[15px]">{t.itch.connected(String(status?.itch.username ?? ''))}</p>
        <button type="button" className={cn(secondaryButton, 'px-3 py-1.5 text-[13px]')} onClick={async () => { await callGamePublish('itch_disconnect'); setGames(null); await onChanged() }}>{t.itch.disconnect}</button>
      </div>
      <div>
        <label className={label} htmlFor="gp-itch-game">{t.itch.pickGame}</label>
        {games && games.length > 0 ? (
          <select id="gp-itch-game" className={field} value={target} onChange={(e) => setTarget(e.target.value)}>
            {games.map((g) => <option key={g.id} value={g.target ?? ''}>{g.title} · {g.target}</option>)}
          </select>
        ) : (
          <p className="text-[14px] text-muted-foreground">{games ? t.itch.noGames : '…'}{' '}
            <a className="underline underline-offset-2" href="https://itch.io/game/new" target="_blank" rel="noreferrer">{t.itch.newGame}</a>
          </p>
        )}
        <input aria-label={t.itch.orTarget} placeholder={t.itch.orTarget} className={cn(field, 'mt-2')} value={games?.some((g) => g.target === target) ? '' : target} onChange={(e) => setTarget(e.target.value)} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={label} htmlFor="gp-itch-channel">{t.itch.channel}</label>
          <input id="gp-itch-channel" className={field} value={channel} onChange={(e) => setChannel(e.target.value)} />
        </div>
        <div>
          <label className={label} htmlFor="gp-itch-version">{t.itch.version}</label>
          <input id="gp-itch-version" className={field} value={version} placeholder="1.0.0" onChange={(e) => setVersion(e.target.value)} />
        </div>
      </div>
      <button type="button" className={primaryButton} disabled={!!busy || !target} onClick={() => onPublish({ target, channel, version })}>
        {busy === 'itch' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{t.itch.publish}
      </button>
      <p className="text-[13px] text-muted-foreground">{t.itch.browserNote}</p>
    </div>
  )
}

function SteamPanel({ t, lang, status, busy, title, onChanged, onPublish }: { t: GpText; lang: GpLang; status: GpStatus | null; busy: string | null; title: string; onChanged: () => Promise<void>; onPublish: (x: Record<string, unknown>) => void }) {
  const s = status?.steam
  const [appId, setAppId] = useState('')
  const [depots, setDepots] = useState({ windows: '', linux: '', mac: '' })
  const [builder, setBuilder] = useState('')
  const [setLive, setSetLive] = useState('')
  const [password, setPassword] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    if (!s?.configured) return
    setAppId(s.app_id ?? '')
    setDepots({ windows: s.depots?.windows ?? '', linux: s.depots?.linux ?? '', mac: s.depots?.mac ?? '' })
    setBuilder(s.builder ?? '')
    setSetLive(s.set_live ?? '')
  }, [s?.configured, s?.app_id, s?.depots?.windows, s?.depots?.linux, s?.depots?.mac, s?.builder, s?.set_live])

  const save = async () => {
    setErr(null)
    setMsg(null)
    const r = await callGamePublish('steam_save', { settings: { app_id: appId, depots, builder, set_live: setLive } })
    if (!r.ok) return setErr(gpErrorText(lang, r.error))
    setMsg(t.steam.saved)
    await onChanged()
  }
  const launch = steamLaunchPaths(exeBaseName(title))

  return (
    <div className="space-y-5">
      <p className="text-[15px] text-muted-foreground">{t.steam.intro}</p>
      <div>
        <h3 className="mb-2 text-[14px] font-semibold">{t.steam.reqTitle}</h3>
        <ul className="list-disc space-y-1 pl-5 text-[14px] text-muted-foreground">
          {t.steam.req.map((r) => <li key={r}>{r}</li>)}
        </ul>
        <a className="mt-2 inline-flex items-center gap-1 text-[13px] underline underline-offset-2" href="https://partner.steamgames.com/steamdirect" target="_blank" rel="noreferrer">Steam Direct <ExternalLink className="h-3 w-3" aria-hidden /></a>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={label} htmlFor="gp-steam-app">{t.steam.appId}</label>
          <input id="gp-steam-app" inputMode="numeric" className={field} value={appId} onChange={(e) => setAppId(e.target.value.replace(/\D/g, ''))} />
        </div>
        {(['windows', 'linux', 'mac'] as const).map((p) => (
          <div key={p}>
            <label className={label} htmlFor={`gp-steam-${p}`}>{t.steam.depot(p === 'mac' ? 'macOS' : p === 'linux' ? 'Linux' : 'Windows')}</label>
            <input id={`gp-steam-${p}`} inputMode="numeric" className={field} value={depots[p]} onChange={(e) => setDepots((d) => ({ ...d, [p]: e.target.value.replace(/\D/g, '') }))} />
          </div>
        ))}
        <div>
          <label className={label} htmlFor="gp-steam-builder">{t.steam.builder}</label>
          <input id="gp-steam-builder" autoComplete="username" className={field} value={builder} onChange={(e) => setBuilder(e.target.value)} />
          <p className="mt-1.5 text-[12px] text-muted-foreground">{t.steam.builderHelp}</p>
        </div>
        <div>
          <label className={label} htmlFor="gp-steam-live">{t.steam.setLive}</label>
          <input id="gp-steam-live" className={field} value={setLive} placeholder="beta" onChange={(e) => setSetLive(e.target.value)} />
          <p className="mt-1.5 text-[12px] text-muted-foreground">{t.steam.setLiveHelp}</p>
        </div>
      </div>
      {err && <p className="text-[14px] text-[#e0533d]">{err}</p>}
      {msg && <p className="text-[14px] text-muted-foreground">{msg}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={secondaryButton} onClick={save}>{t.steam.save}</button>
        {s?.configured && <button type="button" className={cn(secondaryButton, 'border-transparent bg-transparent')} onClick={async () => { await callGamePublish('steam_forget'); await onChanged() }}>{t.steam.forget}</button>}
      </div>

      {s?.configured && (
        <div className="space-y-3 border-t border-white/[0.06] pt-5">
          <div>
            <label className={label} htmlFor="gp-steam-pass">{t.steam.password}</label>
            <input id="gp-steam-pass" type="password" autoComplete="current-password" className={field} value={password} onChange={(e) => setPassword(e.target.value)} />
            <p className="mt-1.5 text-[12px] text-muted-foreground">{t.steam.passwordHelp}</p>
          </div>
          <button type="button" className={primaryButton} disabled={!!busy || !password || !builder} onClick={() => { onPublish({ steam_username: builder, steam_password: password }); setPassword('') }}>
            {busy === 'steam' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{t.steam.publish}
          </button>
          <div className="text-[13px] text-muted-foreground">
            <p className="font-medium text-foreground">{t.steam.launchTitle}</p>
            <p>Windows: <code>{launch.windows}</code> · Linux: <code>{launch.linux}</code> · macOS: <code>{launch.mac}</code></p>
          </div>
        </div>
      )}
    </div>
  )
}

function JobsPanel({ t, lang, jobs, onChanged }: { t: GpText; lang: GpLang; jobs: GpJob[]; onChanged: () => Promise<void> }) {
  const [code, setCode] = useState('')
  const [links, setLinks] = useState<Record<string, GpJob['downloads']>>({})
  const [err, setErr] = useState<string | null>(null)

  const loadLinks = async (id: string) => {
    const r = await callGamePublish('job', { job_id: id })
    if (r.ok) setLinks((m) => ({ ...m, [id]: ((r.job as GpJob).downloads ?? []) }))
  }

  return (
    <aside className={cn(surface.panel, 'h-fit p-5')}>
      <h2 className="mb-3 text-[15px] font-semibold">{t.jobs.title}</h2>
      {jobs.length === 0 && <p className="text-[14px] text-muted-foreground">{t.jobs.empty}</p>}
      <ul className="space-y-3">
        {jobs.map((j) => (
          <li key={j.id} className="border-b border-white/[0.06] pb-3 last:border-0 last:pb-0">
            <div className="flex items-baseline justify-between gap-2">
              <span className="truncate text-[14px] font-medium">{j.title}</span>
              <span className="shrink-0 text-[12px] text-muted-foreground">{j.provider === 'itch' ? 'itch.io' : j.provider === 'steam' ? 'Steam' : 'PC'}</span>
            </div>
            <p className={cn('text-[13px]', j.status === 'failed' ? 'text-[#e0533d]' : 'text-muted-foreground')}>
              {t.jobs.status[j.status] ?? j.status}{j.status === 'failed' && j.message ? ` · ${j.message}` : ''}
            </p>
            {j.status === 'needs_guard_code' && (
              <div className="mt-2 space-y-2">
                <p className="text-[13px]">{t.steam.guardHelp}</p>
                <div className="flex gap-2">
                  <input aria-label={t.steam.guardTitle} className={cn(field, 'uppercase tracking-[0.2em]')} maxLength={5} value={code} onChange={(e) => setCode(e.target.value.replace(/[^a-z0-9]/gi, '').toUpperCase())} />
                  <button type="button" className={cn(secondaryButton, 'px-3')} disabled={code.length !== 5} onClick={async () => {
                    const r = await callGamePublish('guard_code', { job_id: j.id, code })
                    if (!r.ok) setErr(gpErrorText(lang, r.error)); else { setCode(''); setErr(null) }
                  }}>{t.steam.guardSend}</button>
                </div>
              </div>
            )}
            <div className="mt-1.5 flex flex-wrap gap-3 text-[13px]">
              {j.result?.url && <a className="underline underline-offset-2" href={j.result.url} target="_blank" rel="noreferrer">{t.jobs.open}</a>}
              {(j.provider === 'desktop' || j.provider === 'android') && j.status === 'done' && !links[j.id] && <button type="button" className="underline underline-offset-2" onClick={() => loadLinks(j.id)}>{t.desktop.download('…')}</button>}
              {(links[j.id] ?? []).map((d) => <a key={d.platform} className="underline underline-offset-2" href={d.url}>{d.platform === 'android' ? t.android.apk : d.platform === 'android-aab' ? t.android.aab : t.desktop.download(d.platform === 'mac' ? 'macOS' : d.platform === 'linux' ? 'Linux' : 'Windows')}</a>)}
              {ACTIVE.has(j.status) && <button type="button" className="text-muted-foreground underline underline-offset-2" onClick={async () => { await callGamePublish('cancel', { job_id: j.id }); await onChanged() }}>{t.jobs.cancel}</button>}
            </div>
          </li>
        ))}
      </ul>
      {err && <p className="mt-3 text-[13px] text-[#e0533d]">{err}</p>}
    </aside>
  )
}
