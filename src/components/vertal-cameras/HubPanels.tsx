// Vertal Câmeras · blocos do Hub. Visual no piso do Hallmark (grafite, acento âmbar, sem gradiente).
import { useEffect, useMemo, useRef, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { Camera, Circle, Download, Eye, Mic, ScanSearch, Square, Trash2, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import { focusRing, primaryButton, secondaryButton, surface } from '@/components/site'
import type { CamTexts, CamLang } from '@/lib/vertalCameras/i18n'
import { getRecordingBlob, listRecordings, deleteRecording, type RecordingMeta, type RecordMode } from '@/lib/vertalCameras/recorder'
import { TRANSMIT_ROUTE } from '@/lib/vertalCameras/flags'
import type { CameraEntry } from '@/lib/vertalCameras/registry'
import type { CamerasHub } from './useCamerasHub'
import { formatPairCode, PAIR_TTL_MS } from '../../../supabase/functions/_shared/vertalCameras/pairing'
import { AUDIO_WARNING, clampRetention, CONSENT_VERSION, NO_FACE_ID_NOTE, TRANSCRIPT_EMAIL_WARNING, type SiteConsent } from '../../../supabase/functions/_shared/vertalCameras/consent'
import { CAMERA_TEMPLATES, CONSENT_ITEMS, TEMPLATE_IDS, type ConsentItemId } from '../../../supabase/functions/_shared/vertalCameras/templates'
import { BRAND_PRESETS, maskSourceUrl } from '../../../supabase/functions/_shared/vertalCameras/presets'
import { estimate, type MeterKind } from '../../../supabase/functions/_shared/vertalCameras/metering'
import { DEFAULT_CAMERA_PRICES, type CameraPrices } from '../../../supabase/functions/_shared/vertalCameras/config'

export const seg = (active: boolean) =>
  cn('inline-flex min-h-[36px] items-center gap-1.5 rounded-md border px-3 text-[13px] font-medium transition-colors disabled:opacity-50',
    active ? 'border-primary text-primary' : 'border-white/[0.1] text-muted-foreground hover:text-foreground', focusRing)

function LiveVideo({ stream, label }: { stream: MediaStream | null; label: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  useEffect(() => {
    const v = ref.current
    if (!v) return
    v.srcObject = stream
    if (stream) void v.play().catch(() => undefined)
  }, [stream])
  return <video ref={ref} muted playsInline aria-label={label} className="aspect-video w-full bg-black object-cover" />
}

export function CameraTile({ cam, hub, t, lang, vigiaHref }: { cam: CameraEntry; hub: CamerasHub; t: CamTexts; lang: CamLang; vigiaHref?: string }) {
  const isLive = hub.liveIds.includes(cam.id)
  const rec = hub.recording[cam.id]
  const people = hub.mapping[cam.id]
  const st = hub.status[cam.id] ?? 'checking'
  const [mode, setMode] = useState<RecordMode>('video')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [shot, setShot] = useState<string | null>(null)
  const act = async (fn: () => Promise<{ ok: boolean; text: string } | void>) => {
    setBusy(true); setMsg(null)
    try { const r = await fn(); if (r && r.text) setMsg(r.text) } catch (e) { setMsg(String((e as Error).message)) } finally { setBusy(false) }
  }
  return (
    <article className={cn(surface.panel, 'overflow-hidden', rec && 'ring-2 ring-[#e0533d]')} data-testid="vcam-tile">
      <div className="relative">
        {isLive ? <LiveVideo stream={hub.streamOf(cam.id)} label={cam.name} /> : (
          <div className="flex aspect-video w-full items-center justify-center bg-black/60 text-muted-foreground"><Camera className="h-8 w-8" aria-hidden /></div>
        )}
        <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-black/70 px-2.5 py-0.5 text-[12px] text-white">
            <span className={cn('h-1.5 w-1.5 rounded-full', st === 'online' ? 'bg-[#4caf7a]' : st === 'offline' ? 'bg-white/40' : 'bg-[#d9a441]')} aria-hidden />
            {st === 'online' ? t.online : st === 'offline' ? t.offline : t.checking}
          </span>
          {rec && <span className="inline-flex items-center gap-1 rounded-full bg-[#e0533d] px-2.5 py-0.5 text-[12px] font-medium text-white"><Circle className="h-2 w-2 fill-current" aria-hidden />{t.recording} · {t.mode[rec.mode]}</span>}
          {people !== undefined && <span className="inline-flex items-center gap-1 rounded-full bg-black/70 px-2.5 py-0.5 text-[12px] text-white"><Users className="h-3 w-3" aria-hidden />{t.people(people)}</span>}
        </div>
      </div>
      <div className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="truncate text-[15px] font-medium">{cam.name}</h3>
            <p className="text-[12px] text-muted-foreground">
              {cam.kind === 'bridge' ? `${cam.bridgeName ?? 'Ponte'}${cam.brand ? ` · ${cam.brand}` : ''}` : (lang === 'pt' ? 'Aparelho' : 'Device')}
              {' · '}{cam.audio ? (lang === 'pt' ? 'áudio liberado' : 'audio allowed') : (lang === 'pt' ? 'sem áudio' : 'no audio')}
            </p>
          </div>
          <button type="button" className={cn('rounded-md p-1.5 text-muted-foreground hover:text-foreground', focusRing)} aria-label={t.remove}
            onClick={() => { if (window.confirm(t.confirmRemove)) void hub.removeCamera(cam.id) }}><Trash2 className="h-4 w-4" aria-hidden /></button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {isLive
            ? <button type="button" className={seg(false)} onClick={() => void hub.unwatch(cam.id)}>{t.stopWatch}</button>
            : <button type="button" className={seg(true)} disabled={busy} onClick={() => void act(async () => { await hub.watch(cam.id) })}><Eye className="h-3.5 w-3.5" aria-hidden />{t.watch}</button>}
          <button type="button" className={seg(false)} disabled={busy} onClick={() => void act(async () => { setShot(await hub.snapshot(cam.id)) })}><Camera className="h-3.5 w-3.5" aria-hidden />{t.snapshot}</button>
          <button type="button" className={seg(false)} disabled={busy} onClick={() => void act(() => hub.describe(cam.id))}><ScanSearch className="h-3.5 w-3.5" aria-hidden />{t.describe}</button>
          {people === undefined
            ? <button type="button" className={seg(false)} disabled={busy} onClick={() => void act(() => hub.startMap(cam.id))}><Users className="h-3.5 w-3.5" aria-hidden />{t.map}</button>
            : <button type="button" className={seg(true)} onClick={() => hub.stopMap(cam.id)}>{t.mapping}</button>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {!rec && (['video', 'audio', 'both'] as const).map((m) => (
            <button key={m} type="button" aria-pressed={mode === m} className={seg(mode === m)} disabled={m !== 'video' && !cam.audio} onClick={() => setMode(m)}>
              {m !== 'video' && <Mic className="h-3 w-3" aria-hidden />}{t.mode[m]}
            </button>
          ))}
          {rec
            ? <button type="button" className={seg(true)} onClick={() => void hub.stopRecord(cam.id)}><Square className="h-3 w-3 fill-current" aria-hidden />{t.stopRecord}</button>
            : <button type="button" className={seg(false)} disabled={busy} onClick={() => void act(() => hub.startRecord(cam.id, mode))}><Circle className="h-3 w-3 fill-[#e0533d] text-[#e0533d]" aria-hidden />{t.record}</button>}
        </div>
        {vigiaHref && <a href={vigiaHref} className="inline-block text-[13px] text-primary underline-offset-4 hover:underline">{t.openVigia}</a>}
        {msg && <p className="text-[13px] leading-relaxed text-muted-foreground" role="status">{msg}</p>}
        {shot && (
          <div className="space-y-1.5">
            <img src={shot} alt={cam.name} className="w-full rounded-md" />
            <a href={shot} download={`${cam.name}-${Date.now()}.jpg`} className="inline-flex items-center gap-1 text-[13px] text-primary"><Download className="h-3.5 w-3.5" aria-hidden />JPG</a>
          </div>
        )}
      </div>
    </article>
  )
}

export function ConnectPanel({ hub, t, lang }: { hub: CamerasHub; t: CamTexts; lang: CamLang }) {
  const [now, setNow] = useState(Date.now())
  const [audio, setAudio] = useState<Record<string, boolean>>({})
  useEffect(() => { const iv = setInterval(() => setNow(Date.now()), 1_000); return () => clearInterval(iv) }, [])
  const p = hub.pairing
  const left = p ? Math.max(0, PAIR_TTL_MS - (now - p.createdAt)) : 0
  const link = p ? `${window.location.origin}${TRANSMIT_ROUTE}?c=${p.code}${lang === 'en' ? '&lang=en' : ''}` : ''
  const audioOk = hub.reg.consent?.audioAcknowledged === true
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section className={cn(surface.panel, 'space-y-4 p-5')}>
        <h2 className="text-[17px] font-medium">{t.connect.deviceTitle}</h2>
        <p className="text-[14px] leading-relaxed text-muted-foreground">{t.connect.deviceText}</p>
        {!hub.can('view').ok && <p className="text-[13px] text-[#d9a441]">{lang === 'pt' ? 'Antes, confirme em Privacidade que há aviso visível de câmera no local.' : 'First confirm in Privacy that there is a visible camera notice on site.'}</p>}
        <button type="button" className={primaryButton} onClick={() => void hub.newPairCode()}>{t.connect.newCode}</button>
        {p && left > 0 && (
          <div className="flex flex-wrap items-center gap-5">
            <div className="rounded-lg bg-white p-3"><QRCodeSVG value={link} size={148} /></div>
            <div className="min-w-0 space-y-1.5">
              <p className="text-[12px] text-muted-foreground">{t.connect.codeLabel}</p>
              <p className="font-mono text-3xl tracking-[0.2em]" data-testid="vcam-code">{formatPairCode(p.code)}</p>
              <p className="text-[12px] text-muted-foreground">{t.connect.expires} · {Math.floor(left / 60000)}:{String(Math.floor((left % 60000) / 1000)).padStart(2, '0')}</p>
              <p className="break-all text-[12px] text-muted-foreground">{t.connect.link}: {link}</p>
              {!hub.pending.length && <p className="text-[13px]" role="status">{t.connect.waiting}</p>}
            </div>
          </div>
        )}
        {hub.pending.map((d) => (
          <div key={d.hello.nonce} className="space-y-3 rounded-lg border border-primary/40 p-4" role="alertdialog" aria-label={t.connect.approveTitle(d.hello.name)}>
            <p className="text-[15px] font-medium">{t.connect.approveTitle(d.hello.name)}</p>
            <p className="text-[13px] text-muted-foreground">{t.connect.approveDigits} <span className="font-mono text-lg text-foreground">{d.digits}</span></p>
            {d.hello.kind === 'bridge' && <p className="text-[13px] text-muted-foreground">{d.hello.cameras.map((c) => c.name).join(', ')}</p>}
            <label className={cn('flex items-center gap-2 text-[13px]', !audioOk && 'opacity-60')}>
              <input type="checkbox" disabled={!audioOk} checked={!!audio[d.hello.nonce]} onChange={(e) => setAudio((a) => ({ ...a, [d.hello.nonce]: e.target.checked }))} />
              {t.connect.withAudio}
            </label>
            {!audioOk && <p className="text-[12px] text-muted-foreground">{t.connect.audioLocked}</p>}
            <div className="flex gap-2">
              <button type="button" className={primaryButton} onClick={() => hub.answerPending(d.hello.nonce, true, !!audio[d.hello.nonce])}>{t.connect.approve}</button>
              <button type="button" className={secondaryButton} onClick={() => hub.answerPending(d.hello.nonce, false, false)}>{t.connect.deny}</button>
            </div>
          </div>
        ))}
        <p className="text-[12px] leading-relaxed text-muted-foreground">{t.connect.tvNote}</p>
      </section>
      <section className={cn(surface.panel, 'space-y-4 p-5')}>
        <h2 className="text-[17px] font-medium">{t.connect.bridgeTitle}</h2>
        <p className="text-[14px] leading-relaxed text-muted-foreground">{t.connect.bridgeText}</p>
        <ol className="list-decimal space-y-1.5 pl-5 text-[14px]">{t.connect.bridgeSteps.map((s) => <li key={s}>{s}</li>)}</ol>
        {p && left > 0 && (
          <div className="space-y-1">
            <p className="text-[12px] text-muted-foreground">{lang === 'pt' ? 'Comando para a Ponte (código válido agora):' : 'Command for the Bridge (code valid now):'}</p>
            <code className="block break-all rounded-md bg-black/40 p-3 font-mono text-[12px]" data-testid="vcam-bridge-cmd">{bridgePairCommand(p.code)}</code>
          </div>
        )}
        <a className="inline-block text-[14px] text-primary underline-offset-4 hover:underline" href="https://github.com/kuboprotocol/vertaldev/tree/main/tools/vertal-camera-bridge" target="_blank" rel="noreferrer">{t.connect.bridgeDocs}</a>
        <div>
          <p className="mb-2 text-[13px] text-muted-foreground">{t.connect.brands}</p>
          <ul className="space-y-2 text-[13px]">
            {Object.values(BRAND_PRESETS).map((b) => (
              <li key={b.id}><span className="font-medium">{b.name}</span>{b.id !== 'rtsp' && <span className="block break-all font-mono text-[11px] text-muted-foreground">{maskSourceUrl(b.template.replace('{pass}', 'senha'))}</span>}<span className="block text-muted-foreground">{lang === 'pt' ? b.notePt : b.noteEn}</span></li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  )
}

/** Comando pronto para parear a Ponte: URL e chave PÚBLICA do Supabase (as mesmas que já vão no site). */
export function bridgePairCommand(code: string, env: Record<string, string | boolean | undefined> = import.meta.env as Record<string, string | boolean | undefined>): string {
  const server = String(env?.VITE_SUPABASE_URL ?? '')
  const key = String(env?.VITE_SUPABASE_PUBLISHABLE_KEY ?? '')
  return `vertal-camera-bridge pair ${formatPairCode(code)} --server ${server} --key ${key}`
}

export function TemplatesPanel({ hub, t, lang }: { hub: CamerasHub; t: CamTexts; lang: CamLang }) {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {TEMPLATE_IDS.map((id) => {
        const tp = CAMERA_TEMPLATES[id]
        const active = hub.reg.template === id
        return (
          <section key={id} className={cn(surface.panel, 'space-y-3 p-5', active && 'border-primary/60')}>
            <h3 className="text-[16px] font-medium">{tp[lang].name}</h3>
            <p className="text-[14px] text-muted-foreground">{tp[lang].blurb}</p>
            {tp.legalNote && <p className="rounded-md border border-[#d9a441]/40 p-3 text-[13px] leading-relaxed">{tp.legalNote[lang]}</p>}
            <div>
              <p className="text-[12px] text-muted-foreground">{t.templates.ideas}</p>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-[13px]">{tp.ruleIdeas.map((r) => <li key={r.pt}>{r[lang]}</li>)}</ul>
            </div>
            <button type="button" className={active ? seg(true) : seg(false)} disabled={active} onClick={() => hub.setTemplate(id)}>{active ? t.templates.current : t.templates.pick}</button>
          </section>
        )
      })}
    </div>
  )
}

export function RulesPanel({ hub, t, lang }: { hub: CamerasHub; t: CamTexts; lang: CamLang }) {
  const [text, setText] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const ideas = CAMERA_TEMPLATES[hub.reg.template].ruleIdeas
  return (
    <section className={cn(surface.panel, 'space-y-4 p-5')}>
      <h2 className="text-[17px] font-medium">{t.rules.title}</h2>
      <p className="text-[14px] text-muted-foreground">{t.rules.hint}</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input value={text} onChange={(e) => setText(e.target.value)} className={cn('min-w-0 flex-1 rounded-md border border-white/[0.1] bg-transparent px-3 py-2 text-[14px]', focusRing)} placeholder={ideas[0]?.[lang]} aria-label={t.rules.title} />
        <button type="button" className={primaryButton} disabled={!text.trim()} onClick={() => { const r = hub.addRule(text); setMsg(r); if (r.ok) setText('') }}>{t.rules.add}</button>
      </div>
      {msg && <p className={cn('text-[13px]', msg.ok ? 'text-muted-foreground' : 'text-[#e07a66]')} role="status">{msg.text}</p>}
      {hub.reg.rules.length === 0 ? <p className="text-[14px] text-muted-foreground">{t.rules.none}</p> : (
        <ul className="divide-y divide-white/[0.06]">
          {hub.reg.rules.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-2 py-2.5">
              <span className="min-w-0 flex-1 text-[14px]">{r.name}{r.then.to?.length ? <span className="block text-[12px] text-muted-foreground">→ {r.then.to.join(', ')}</span> : null}</span>
              <button type="button" className={seg(r.enabled)} aria-pressed={r.enabled} onClick={() => hub.toggleRule(r.id)}>{r.enabled ? t.rules.on : t.rules.off}</button>
              <button type="button" className={seg(false)} onClick={() => hub.removeRule(r.id)}>{t.rules.remove}</button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[12px] text-muted-foreground">{t.rules.runsNote}</p>
    </section>
  )
}

export function RecordingsPanel({ hub, t, userId, lang }: { hub: CamerasHub; t: CamTexts; userId: string; lang: CamLang }) {
  const [list, setList] = useState<RecordingMeta[]>([])
  useEffect(() => { void listRecordings(userId).then(setList) }, [userId, hub.recVersion])
  const fmt = (ms: number) => new Date(ms).toLocaleString(lang === 'pt' ? 'pt-BR' : 'en-US')
  return (
    <section className={cn(surface.panel, 'space-y-3 p-5')}>
      <h2 className="text-[17px] font-medium">{t.recordings.title}</h2>
      <p className="text-[13px] text-muted-foreground">{t.recordings.note}</p>
      {list.length === 0 ? <p className="text-[14px] text-muted-foreground">{t.recordings.none}</p> : (
        <ul className="divide-y divide-white/[0.06]">
          {list.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-2 py-2.5 text-[14px]">
              <span className="min-w-0 flex-1">{m.cameraName} · {t.mode[m.mode]}<span className="block text-[12px] text-muted-foreground">{fmt(m.startedAt)} · {Math.round((m.endedAt - m.startedAt) / 1000)} s · {(m.size / 1_048_576).toFixed(1)} MB</span></span>
              <button type="button" className={seg(false)} onClick={() => void getRecordingBlob(m.id).then((b) => {
                if (!b) return
                const a = document.createElement('a')
                a.href = URL.createObjectURL(b)
                a.download = `${m.cameraName}-${new Date(m.startedAt).toISOString().replace(/[:.]/g, '-')}.${m.mime.includes('mp4') ? 'mp4' : 'webm'}`
                a.click()
                setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
              })}><Download className="h-3.5 w-3.5" aria-hidden />{t.recordings.download}</button>
              <button type="button" className={seg(false)} onClick={() => void deleteRecording(m.id).then(() => setList((l) => l.filter((x) => x.id !== m.id)))}>{t.recordings.remove}</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function PrivacyPanel({ hub, t, lang, userEmail }: { hub: CamerasHub; t: CamTexts; lang: CamLang; userEmail: string }) {
  const tpl = CAMERA_TEMPLATES[hub.reg.template]
  const c = hub.reg.consent
  const same = c && c.template === hub.reg.template && c.version === CONSENT_VERSION
  const [checked, setChecked] = useState<Set<ConsentItemId>>(new Set(same ? c.confirmed : []))
  const [audio, setAudio] = useState(!!(same && c.audioAcknowledged))
  const [mail, setMail] = useState(!!(same && c.transcriptEmailAcknowledged))
  const [days, setDays] = useState(c?.retentionDays ?? tpl.defaults.retentionDays)
  const [saved, setSaved] = useState(false)
  useEffect(() => { setChecked(new Set(same ? c!.confirmed : [])); setSaved(false) }, [hub.reg.template]) // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (id: ConsentItemId) => setChecked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const save = () => {
    const next: SiteConsent = {
      version: CONSENT_VERSION, template: hub.reg.template, confirmed: tpl.consent.filter((id) => checked.has(id)),
      audioAcknowledged: audio, transcriptEmailAcknowledged: audio && mail, retentionDays: clampRetention(days),
      confirmedBy: userEmail, confirmedAt: new Date().toISOString(),
    }
    hub.saveConsent(next)
    setSaved(true)
  }
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section className={cn(surface.panel, 'space-y-4 p-5')}>
        <h2 className="text-[17px] font-medium">{t.privacy.title} · {tpl[lang].name}</h2>
        <p className="text-[13px] text-muted-foreground">{t.privacy.checklist}</p>
        <ul className="space-y-2.5">
          {tpl.consent.map((id) => (
            <li key={id}><label className="flex items-start gap-2.5 text-[14px] leading-relaxed"><input type="checkbox" className="mt-1" checked={checked.has(id)} onChange={() => toggle(id)} />{CONSENT_ITEMS[id][lang]}</label></li>
          ))}
        </ul>
        <div className="space-y-2 rounded-lg border border-[#d9a441]/40 p-4">
          <p className="flex items-center gap-1.5 text-[14px] font-medium"><Mic className="h-4 w-4" aria-hidden />{t.privacy.audioTitle}</p>
          <p className="text-[13px] leading-relaxed">{AUDIO_WARNING[lang]}</p>
          <label className="flex items-start gap-2.5 text-[14px]"><input type="checkbox" className="mt-1" checked={audio} onChange={(e) => { setAudio(e.target.checked); if (!e.target.checked) setMail(false) }} />{t.privacy.audioConfirm}</label>
          {audio && (<>
            <p className="text-[13px] leading-relaxed text-muted-foreground">{TRANSCRIPT_EMAIL_WARNING[lang]}</p>
            <label className="flex items-start gap-2.5 text-[14px]"><input type="checkbox" className="mt-1" checked={mail} onChange={(e) => setMail(e.target.checked)} />{t.privacy.transcriptConfirm}</label>
          </>)}
        </div>
        <label className="flex items-center gap-2 text-[14px]">{t.privacy.retention}
          <input type="number" min={1} max={90} value={days} onChange={(e) => setDays(Number(e.target.value))} className={cn('w-20 rounded-md border border-white/[0.1] bg-transparent px-2 py-1', focusRing)} />{t.privacy.days}
        </label>
        <button type="button" className={primaryButton} onClick={save}>{t.privacy.save}</button>
        {saved && <p className="text-[13px] text-muted-foreground" role="status">{t.privacy.saved}</p>}
        {hub.reg.cameras.some((x) => x.kind === 'device') && audio && (
          <div className="space-y-1.5">
            {hub.reg.cameras.map((x) => (
              <label key={x.id} className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={x.audio} disabled={!hub.reg.consent?.audioAcknowledged} onChange={(e) => hub.setCameraAudio(x.id, e.target.checked)} />{x.name} · {lang === 'pt' ? 'áudio' : 'audio'}</label>
            ))}
            <p className="text-[12px] text-muted-foreground">{lang === 'pt' ? 'Áudio novo vale depois que o aparelho reconectar.' : 'New audio applies after the device reconnects.'}</p>
          </div>
        )}
        <p className="text-[13px] text-muted-foreground">{NO_FACE_ID_NOTE[lang]}</p>
        <p className="text-[12px] text-muted-foreground">{t.privacy.notCert}</p>
      </section>
      <section className={cn(surface.panel, 'space-y-3 p-5')}>
        <h2 className="text-[17px] font-medium">{t.privacy.audit}</h2>
        {hub.reg.audit.length === 0 ? <p className="text-[14px] text-muted-foreground">{t.privacy.auditNone}</p> : (
          <ul className="max-h-[420px] space-y-1.5 overflow-auto text-[13px]">
            {[...hub.reg.audit].reverse().slice(0, 200).map((e, i) => (
              <li key={`${e.at}-${i}`} className="flex gap-2"><span className="shrink-0 text-muted-foreground">{new Date(e.at).toLocaleString(lang === 'pt' ? 'pt-BR' : 'en-US')}</span><span>{e.action}{e.cameraId ? ` · ${hub.reg.cameras.find((c) => c.id === e.cameraId)?.name ?? e.cameraId.slice(0, 8)}` : ''}{e.detail ? ` · ${e.detail}` : ''}</span></li>
            ))}
          </ul>
        )}
        <button type="button" className={secondaryButton} onClick={() => { if (window.confirm(t.privacy.confirmDeleteAll)) void hub.deleteAll() }}><Trash2 className="h-4 w-4" aria-hidden />{t.privacy.deleteAll}</button>
      </section>
    </div>
  )
}

export function PriceTable({ prices, lang }: { prices?: Partial<CameraPrices>; lang: CamLang }) {
  const p = useMemo(() => ({ ...DEFAULT_CAMERA_PRICES, ...(prices ?? {}) }) as CameraPrices, [prices])
  const rows: Array<[MeterKind, string]> = [
    ['record_video', lang === 'pt' ? 'Gravar vídeo' : 'Record video'], ['record_audio', lang === 'pt' ? 'Gravar áudio' : 'Record audio'],
    ['record_both', lang === 'pt' ? 'Vídeo + áudio' : 'Video + audio'], ['map', lang === 'pt' ? 'Mapear' : 'Map'],
  ]
  return (
    <table className="w-full text-[13px]">
      <tbody>
        {rows.map(([k, label]) => { const e = estimate(p, k); return <tr key={k}><td className="py-1 pr-3">{label}</td><td className="py-1 text-muted-foreground">{e.perMin} / min · {e.perHour.toFixed(1)} / h</td></tr> })}
        <tr><td className="py-1 pr-3">{lang === 'pt' ? 'Descrever' : 'Describe'}</td><td className="py-1 text-muted-foreground">{p.describe} / {lang === 'pt' ? 'pedido' : 'request'}</td></tr>
        <tr><td className="py-1 pr-3">{lang === 'pt' ? 'Transcrever' : 'Transcribe'}</td><td className="py-1 text-muted-foreground">{p.transcribe_per_min} / min</td></tr>
        <tr><td className="py-1 pr-3">E-mail</td><td className="py-1 text-muted-foreground">{p.email}</td></tr>
      </tbody>
    </table>
  )
}
