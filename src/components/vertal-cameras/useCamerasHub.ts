// Vertal Câmeras · cérebro do Hub (/creative/cameras): cadastro, visualização ao vivo, gravação local, mapear,
// regras, medidor de créditos, pareamento e os pedidos do Vertal Chat (hubBus). Tudo no navegador do dono.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { drawToJpeg } from '@/lib/vertalCodeAi/senses'
import { callCameras } from '@/lib/vertalCameras/client'
import { openSignal, type SignalChannel } from '@/lib/vertalCameras/signal'
import { connectViewer, pingCamera, type ViewerHandle } from '@/lib/vertalCameras/rtc'
import { hostPairing, type PendingDevice } from '@/lib/vertalCameras/pairFlow'
import { startRecording, purgeExpired, deleteAllRecordings, type RecordingHandle, type RecordMode } from '@/lib/vertalCameras/recorder'
import { SessionMeter, type StopReason } from '@/lib/vertalCameras/meter'
import { serveHub, type HubRequest, type HubResponse } from '@/lib/vertalCameras/hubBus'
import { blobToWavChunks, ConversationTracker, PeopleTracker, startWatcher, type Watcher } from '@/lib/vertalCameras/activity'
import { clearRegistry, loadRegistry, saveRegistry, withAudit, type CameraEntry, type CamerasRegistry } from '@/lib/vertalCameras/registry'
import { camErrorText, type CamLang } from '@/lib/vertalCameras/i18n'
import { gate, type Capability, type SiteConsent } from '../../../supabase/functions/_shared/vertalCameras/consent'
import { evaluateRules, localClock, parseRuleText, validateRule, type CameraEvent, type CameraRule } from '../../../supabase/functions/_shared/vertalCameras/rules'
import { generatePairCode, newId, roomChannel } from '../../../supabase/functions/_shared/vertalCameras/pairing'
import type { MeterKind } from '../../../supabase/functions/_shared/vertalCameras/metering'
import type { TemplateId } from '../../../supabase/functions/_shared/vertalCameras/templates'
import type { AuditEntry } from '../../../supabase/functions/_shared/vertalCameras/server'

export type CamStatus = 'checking' | 'online' | 'offline'
export interface Notice { id: string; at: number; text: string; tone: 'info' | 'alert' }
interface Live { stream: MediaStream; video: HTMLVideoElement; handle: ViewerHandle; channel: SignalChannel; audio: boolean }
interface Pending extends PendingDevice { resolve: (d: { approve: boolean; audio: boolean }) => void }
interface ServerInfo { ok: boolean; charge: boolean; prices?: Record<string, number>; vision?: boolean; hear?: boolean }


export function useCamerasHub(userId: string, lang: CamLang) {
  const [reg, setReg] = useState<CamerasRegistry>(() => loadRegistry(userId))
  const regRef = useRef(reg)
  regRef.current = reg
  const [status, setStatus] = useState<Record<string, CamStatus>>({})
  const [liveIds, setLiveIds] = useState<string[]>([])
  const [recording, setRecording] = useState<Record<string, { mode: RecordMode; startedAt: number }>>({})
  const [mapping, setMapping] = useState<Record<string, number>>({})
  const [notices, setNotices] = useState<Notice[]>([])
  const [server, setServer] = useState<ServerInfo>({ ok: false, charge: false })
  const [meterView, setMeterView] = useState<{ owed: number; charging: boolean; balance: number | null } | null>(null)
  const [pairing, setPairing] = useState<{ code: string; createdAt: number } | null>(null)
  const [pending, setPending] = useState<Pending[]>([])
  const [recVersion, setRecVersion] = useState(0)

  const live = useRef(new Map<string, Live>())
  const recs = useRef(new Map<string, RecordingHandle>())
  const recTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>())
  const watchers = useRef(new Map<string, Watcher>())
  const people = useRef(new Map<string, PeopleTracker>())
  const convs = useRef(new Map<string, { tracker: ConversationTracker; rec: MediaRecorder | null; chunks: Blob[]; last: Blob | null }>())
  const hourStats = useRef(new Map<string, { max: number; sum: number; n: number; enters: number }>())
  const lastFired = useRef<Record<string, number>>({})
  const meter = useRef<SessionMeter | null>(null)
  const pairHost = useRef<{ close: () => void } | null>(null)

  // ─── cadastro ───────────────────────────────────────────────────────────
  const update = useCallback((fn: (r: CamerasRegistry) => CamerasRegistry) => {
    const next = fn(regRef.current)
    regRef.current = next
    saveRegistry(userId, next)
    setReg(next)
  }, [userId])

  const audit = useCallback((e: Omit<AuditEntry, 'at'>) => {
    update((r) => withAudit(r, e))
    if (server.ok) void callCameras('audit', { entries: [{ ...e, at: new Date().toISOString() }] })
  }, [update, server.ok])

  const notify = useCallback((text: string, tone: Notice['tone'] = 'info') => {
    setNotices((n) => [{ id: newId(), at: Date.now(), text, tone }, ...n].slice(0, 50))
    if (tone === 'alert' && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try { new Notification('Vertal Câmeras', { body: text }) } catch { /* sem notificação */ }
    }
  }, [])

  const can = useCallback((cap: Capability) => gate(regRef.current.consent, regRef.current.template, cap), [])

  // ─── servidor (status/preços) e limpeza por prazo ────────────────────────
  useEffect(() => {
    void callCameras('status').then((r) => setServer(r.ok ? { ok: true, charge: r.charge === true, prices: r.prices as Record<string, number>, vision: r.vision === true, hear: r.hear === true } : { ok: false, charge: false }))
    void purgeExpired(userId, reg.consent?.retentionDays ?? 7).then((n) => { if (n) setRecVersion((v) => v + 1) })
  }, [userId]) // eslint-disable-line react-hooks/exhaustive-deps

  // ─── status online/offline (ping a cada 20 s) ────────────────────────────
  useEffect(() => {
    let stop = false
    const channels = new Map<string, SignalChannel>()
    const run = async () => {
      for (const c of regRef.current.cameras) {
        if (stop) return
        let ch = channels.get(c.id)
        if (!ch) { ch = openSignal(await roomChannel(c.secret)); channels.set(c.id, ch) }
        const r = await pingCamera(ch)
        if (!stop) setStatus((s) => ({ ...s, [c.id]: r.online || live.current.has(c.id) ? 'online' : 'offline' }))
      }
    }
    void run()
    const iv = setInterval(() => void run(), 20_000)
    return () => { stop = true; clearInterval(iv); channels.forEach((ch) => ch.close()) }
  }, [reg.cameras.length])

  // ─── medidor de créditos ────────────────────────────────────────────────
  const activeKinds = useCallback((): Partial<Record<MeterKind, number>> => {
    const k: Partial<Record<MeterKind, number>> = {}
    for (const h of recs.current.values()) {
      const key: MeterKind = h.mode === 'video' ? 'record_video' : h.mode === 'audio' ? 'record_audio' : 'record_both'
      k[key] = (k[key] ?? 0) + 1
    }
    if (watchers.current.size) k.map = watchers.current.size
    return k
  }, [])

  const stopEverythingPaid = useRef<(reason: StopReason) => void>(() => {})

  const syncMeter = useCallback(() => {
    const busy = recs.current.size + watchers.current.size > 0
    if (busy && !meter.current && server.ok) {
      meter.current = new SessionMeter({
        call: callCameras,
        active: activeKinds,
        onStop: (reason) => stopEverythingPaid.current(reason),
        onUpdate: (m) => setMeterView({ owed: m.owedCredits, charging: m.charging, balance: m.balance }),
      })
      meter.current.start()
    } else if (!busy && meter.current) {
      const m = meter.current
      meter.current = null
      void m.finish()
    }
  }, [activeKinds, server.ok])

  // ─── ver ao vivo ────────────────────────────────────────────────────────
  const watch = useCallback(async (cameraId: string, wantAudio = false): Promise<Live> => {
    const existing = live.current.get(cameraId)
    if (existing && (existing.audio || !wantAudio)) return existing
    if (existing) unwatchRaw(cameraId)
    const cam = regRef.current.cameras.find((c) => c.id === cameraId)
    if (!cam) throw new Error('no_camera')
    const g = can('view')
    if (!g.ok) throw new Error(g.code)
    const audio = wantAudio && cam.audio && regRef.current.consent?.audioAcknowledged === true
    const channel = openSignal(await roomChannel(cam.secret))
    const handle = connectViewer({ channel, secret: cam.secret, key: cam.sourceKey, audio })
    let stream: MediaStream
    try { stream = await handle.stream } catch (e) { handle.close(); channel.close(); throw e }
    const video = document.createElement('video')
    video.muted = true
    video.playsInline = true
    video.srcObject = stream
    void video.play().catch(() => undefined)
    const l: Live = { stream, video, handle, channel, audio }
    live.current.set(cameraId, l)
    setLiveIds([...live.current.keys()])
    setStatus((s) => ({ ...s, [cameraId]: 'online' }))
    audit({ action: 'view', cameraId })
    return l
  }, [can, audit]) // eslint-disable-line react-hooks/exhaustive-deps

  function unwatchRaw(cameraId: string) {
    const l = live.current.get(cameraId)
    if (!l) return
    l.handle.close()
    l.channel.close()
    l.video.srcObject = null
    live.current.delete(cameraId)
    setLiveIds([...live.current.keys()])
  }

  const unwatch = useCallback(async (cameraId: string) => {
    await stopRecord(cameraId)
    stopMap(cameraId)
    unwatchRaw(cameraId)
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ─── foto / descrever ───────────────────────────────────────────────────
  const snapshot = useCallback(async (cameraId: string): Promise<string> => {
    const l = await watch(cameraId)
    if (l.video.readyState < 2) await new Promise((r) => setTimeout(r, 800))
    audit({ action: 'snapshot', cameraId })
    return drawToJpeg(l.video, 1024, 0.82)
  }, [watch, audit])

  const describe = useCallback(async (cameraId: string, question?: string): Promise<{ ok: boolean; text: string }> => {
    const g = can('describe')
    if (!g.ok) return { ok: false, text: camErrorText(g.code, lang) }
    const image = await snapshot(cameraId)
    const r = await callCameras('describe', { requestId: crypto.randomUUID(), image, question, consent: regRef.current.consent })
    audit({ action: 'describe', cameraId })
    return r.ok ? { ok: true, text: String(r.text ?? '') } : { ok: false, text: camErrorText(r.error, lang) }
  }, [can, snapshot, audit, lang])

  // ─── gravar ─────────────────────────────────────────────────────────────
  const startRecord = useCallback(async (cameraId: string, mode: RecordMode, minutes?: number): Promise<{ ok: boolean; text: string }> => {
    const cap: Capability = mode === 'video' ? 'record_video' : mode === 'audio' ? 'record_audio' : 'record_both'
    const g = can(cap)
    if (!g.ok) return { ok: false, text: camErrorText(g.code, lang) }
    if (recs.current.has(cameraId)) return { ok: true, text: lang === 'pt' ? 'Já está gravando.' : 'Already recording.' }
    const cam = regRef.current.cameras.find((c) => c.id === cameraId)
    if (!cam) return { ok: false, text: camErrorText('no_camera', lang) }
    if (mode !== 'video' && !cam.audio) return { ok: false, text: camErrorText('no_audio', lang) }
    let l: Live
    try { l = await watch(cameraId, mode !== 'video') } catch (e) { return { ok: false, text: camErrorText(String((e as Error).message), lang) } }
    if (mode !== 'video' && !l.stream.getAudioTracks().length) return { ok: false, text: camErrorText('no_audio', lang) }
    const h = startRecording({ userId, stream: l.stream, cameraId, cameraName: cam.name, mode, onSaved: () => setRecVersion((v) => v + 1), onError: () => notify(lang === 'pt' ? 'Falha ao salvar um trecho da gravação.' : 'Failed to save part of the recording.', 'alert') })
    recs.current.set(cameraId, h)
    setRecording((r) => ({ ...r, [cameraId]: { mode, startedAt: h.startedAt } }))
    if (minutes) recTimers.current.set(cameraId, setTimeout(() => void stopRecord(cameraId), minutes * 60_000))
    audit({ action: 'record_start', cameraId, detail: mode })
    syncMeter()
    return { ok: true, text: lang === 'pt' ? `Gravando ${cam.name} (${mode === 'video' ? 'vídeo' : mode === 'audio' ? 'áudio' : 'vídeo + áudio'}) neste navegador${minutes ? `, para em ${minutes} min` : ''}.` : `Recording ${cam.name} in this browser.` }
  }, [can, watch, userId, notify, audit, syncMeter, lang]) // eslint-disable-line react-hooks/exhaustive-deps

  async function stopRecord(cameraId: string): Promise<boolean> {
    const h = recs.current.get(cameraId)
    if (!h) return false
    recs.current.delete(cameraId)
    const t = recTimers.current.get(cameraId)
    if (t) clearTimeout(t)
    recTimers.current.delete(cameraId)
    setRecording((r) => { const n = { ...r }; delete n[cameraId]; return n })
    await h.stop()
    convs.current.set(cameraId, { ...(convs.current.get(cameraId) ?? { tracker: new ConversationTracker(), rec: null, chunks: [] }), last: h.mode !== 'video' ? h.lastBlob() : convs.current.get(cameraId)?.last ?? null })
    audit({ action: 'record_stop', cameraId })
    syncMeter()
    return true
  }

  // ─── regras: executar uma ação ──────────────────────────────────────────
  const runRuleAction = useCallback(async (rule: CameraRule, ev: CameraEvent, extra: { text?: string } = {}) => {
    lastFired.current[rule.id] = ev.at
    const cam = regRef.current.cameras.find((c) => c.id === ev.cameraId)
    const camName = cam?.name ?? (lang === 'pt' ? 'câmera' : 'camera')
    const when = new Date(ev.at).toLocaleString(lang === 'pt' ? 'pt-BR' : 'en-US', { timeZone: regRef.current.timeZone })
    const base = extra.text ?? (lang === 'pt'
      ? `${rule.name}\nCâmera: ${camName}\nQuando: ${when}${ev.count !== undefined ? `\nPessoas vistas: ${ev.count}` : ''}`
      : `${rule.name}\nCamera: ${camName}\nWhen: ${when}${ev.count !== undefined ? `\nPeople seen: ${ev.count}` : ''}`)
    if (rule.then.action === 'alert') notify(`${rule.name} · ${camName}`, 'alert')
    if (rule.then.action === 'record_clip') void startRecord(ev.cameraId, 'video', 2)
    if (rule.then.action === 'email' && rule.then.to?.length) {
      const r = await callCameras('email', {
        requestId: crypto.randomUUID(), to: rule.then.to, subject: `Vertal Câmeras · ${rule.name}`.slice(0, 150), text: base,
        kind: ev.type === 'conversation_end' ? 'transcript' : 'summary', consent: regRef.current.consent,
      })
      audit({ action: 'email', cameraId: ev.cameraId, detail: `${rule.name} → ${rule.then.to.join(', ')}${r.ok ? '' : ` (${r.error})`}` })
      notify(r.ok ? (lang === 'pt' ? `E-mail enviado: ${rule.name}` : `Email sent: ${rule.name}`) : camErrorText(r.error, lang), r.ok ? 'info' : 'alert')
    }
  }, [notify, startRecord, audit, lang])

  const fire = useCallback((ev: CameraEvent, extra?: { text?: string }) => {
    for (const r of evaluateRules(regRef.current.rules, ev, lastFired.current, regRef.current.timeZone)) void runRuleAction(r, ev, extra)
  }, [runRuleAction])

  // ─── transcrever ────────────────────────────────────────────────────────
  const transcribeBlob = useCallback(async (blob: Blob): Promise<{ ok: boolean; transcript: string; summary: string; error?: string }> => {
    const g = can('transcribe')
    if (!g.ok) return { ok: false, transcript: '', summary: '', error: g.code }
    const chunks = await blobToWavChunks(blob)
    const parts: string[] = []
    let summary = ''
    for (const c of chunks) {
      const r = await callCameras('transcribe', { requestId: crypto.randomUUID(), audio: c.dataUrl, seconds: c.seconds, consent: regRef.current.consent })
      if (!r.ok) return { ok: false, transcript: parts.join('\n'), summary, error: r.error }
      parts.push(String(r.transcript ?? ''))
      summary = summary ? `${summary} ${String(r.summary ?? '')}` : String(r.summary ?? '')
    }
    return { ok: true, transcript: parts.join('\n'), summary }
  }, [can])

  // ─── mapear ─────────────────────────────────────────────────────────────
  function stopMap(cameraId: string) {
    watchers.current.get(cameraId)?.stop()
    watchers.current.delete(cameraId)
    const cv = convs.current.get(cameraId)
    if (cv?.rec && cv.rec.state !== 'inactive') cv.rec.stop()
    setMapping((m) => { const n = { ...m }; delete n[cameraId]; return n })
    syncMeter()
  }

  const startMap = useCallback(async (cameraId: string): Promise<{ ok: boolean; text: string }> => {
    const g = can('map')
    if (!g.ok) return { ok: false, text: camErrorText(g.code, lang) }
    if (watchers.current.has(cameraId)) return { ok: true, text: '' }
    const wantsConv = regRef.current.rules.some((r) => r.enabled && r.when.event === 'conversation_end')
    let l: Live
    try { l = await watch(cameraId, wantsConv) } catch (e) { return { ok: false, text: camErrorText(String((e as Error).message), lang) } }
    const pt = new PeopleTracker()
    people.current.set(cameraId, pt)
    let lastMotion = 0
    const conv = { tracker: new ConversationTracker(), rec: null as MediaRecorder | null, chunks: [] as Blob[], last: convs.current.get(cameraId)?.last ?? null }
    convs.current.set(cameraId, conv)
    const hasAudio = l.stream.getAudioTracks().length > 0 && gate(regRef.current.consent, regRef.current.template, 'transcribe').ok
    const w = startWatcher({
      video: l.video,
      stream: l.stream,
      onPeople: (n) => {
        const r = pt.feed(n)
        setMapping((m) => (m[cameraId] === r.count ? m : { ...m, [cameraId]: r.count }))
        const hs = hourStats.current.get(cameraId) ?? { max: 0, sum: 0, n: 0, enters: 0 }
        hs.max = Math.max(hs.max, r.count); hs.sum += r.count; hs.n++; if (r.enter) hs.enters++
        hourStats.current.set(cameraId, hs)
        const at = Date.now()
        if (r.enter) fire({ type: 'person_enter', cameraId, at, count: r.count })
        if (r.count > 0) fire({ type: 'people_over', cameraId, at, count: r.count })
      },
      onMotion: (s) => { const at = Date.now(); if (s > 0.08 && at - lastMotion > 5_000) { lastMotion = at; fire({ type: 'motion', cameraId, at }) } },
      ...(hasAudio ? {
        onLevel: (level: number, t: number) => {
          const r = conv.tracker.feed(level, t)
          if (r.started && typeof MediaRecorder !== 'undefined') {
            conv.chunks = []
            conv.rec = new MediaRecorder(new MediaStream(l.stream.getAudioTracks()))
            conv.rec.ondataavailable = (e) => { if (e.data.size) conv.chunks.push(e.data) }
            conv.rec.start(5_000)
          }
          if (r.ended && conv.rec) {
            const rec = conv.rec
            conv.rec = null
            const ended = r.ended
            rec.onstop = () => {
              const blob = new Blob(conv.chunks, { type: rec.mimeType || 'audio/webm' })
              conv.last = blob
              const ev: CameraEvent = { type: 'conversation_end', cameraId, at: Date.now(), durationSec: ended.durationSec }
              const rules = evaluateRules(regRef.current.rules, ev, lastFired.current, regRef.current.timeZone)
              if (!rules.length) return
              void transcribeBlob(blob).then((tr) => {
                audit({ action: 'transcribe', cameraId })
                const text = tr.ok
                  ? `${lang === 'pt' ? 'Conversa' : 'Conversation'} · ${regRef.current.cameras.find((c) => c.id === cameraId)?.name ?? ''} · ${new Date(ended.startedAt).toLocaleString('pt-BR', { timeZone: regRef.current.timeZone })} · ${ended.durationSec}s\n\n${tr.summary ? `Resumo: ${tr.summary}\n\n` : ''}${tr.transcript}`
                  : camErrorText(tr.error ?? 'hear_unavailable', lang)
                for (const rule of rules) void runRuleAction(rule, ev, { text })
              })
            }
            rec.stop()
          }
        },
      } : {}),
      onError: () => notify(lang === 'pt' ? 'Não deu para carregar o detector de pessoas (primeira vez baixa ~20 MB).' : 'Could not load the people detector (first time downloads ~20 MB).', 'alert'),
    })
    watchers.current.set(cameraId, w)
    setMapping((m) => ({ ...m, [cameraId]: 0 }))
    syncMeter()
    return { ok: true, text: '' }
  }, [can, watch, fire, transcribeBlob, runRuleAction, audit, notify, syncMeter, lang])

  // Resumo de hora em hora (regras hourly_summary), conferido a cada minuto.
  useEffect(() => {
    let lastHour = -1
    const iv = setInterval(() => {
      const now = Date.now()
      const { minutes } = localClock(now, regRef.current.timeZone)
      const hour = Math.floor(minutes / 60)
      if (minutes % 60 !== 0 || hour === lastHour) return
      lastHour = hour
      for (const [cameraId, s] of hourStats.current) {
        const name = regRef.current.cameras.find((c) => c.id === cameraId)?.name ?? ''
        const text = lang === 'pt'
          ? `Resumo da última hora · ${name}\nPico de pessoas: ${s.max}\nMédia: ${(s.sum / Math.max(1, s.n)).toFixed(1)}\nEntradas: ${s.enters}`
          : `Last hour summary · ${name}\nPeak people: ${s.max}\nAverage: ${(s.sum / Math.max(1, s.n)).toFixed(1)}\nEntries: ${s.enters}`
        fire({ type: 'hourly_summary', cameraId, at: now }, { text })
      }
      hourStats.current.clear()
    }, 30_000)
    return () => clearInterval(iv)
  }, [fire, lang])

  // ─── parar tudo que cobra (saldo baixo) ─────────────────────────────────
  stopEverythingPaid.current = (reason: StopReason) => {
    for (const id of [...recs.current.keys()]) void stopRecord(id)
    for (const id of [...watchers.current.keys()]) stopMap(id)
    notify(camErrorText(reason, lang), 'alert')
  }

  // ─── pareamento ─────────────────────────────────────────────────────────
  const newPairCode = useCallback(async () => {
    pairHost.current?.close()
    const code = generatePairCode()
    const createdAt = Date.now()
    setPairing({ code, createdAt })
    setPending([])
    pairHost.current = await hostPairing({
      code, createdAt, open: openSignal,
      decide: (p) => new Promise((resolve) => setPending((list) => [...list, { ...p, resolve }])),
      onApproved: (cams, hello) => {
        update((r) => {
          const add: CameraEntry[] = cams.map((c) => ({
            id: c.cameraId, name: c.name, kind: hello.kind, sourceKey: c.key, secret: c.secret, audio: c.audio,
            ...(hello.kind === 'bridge' ? { bridgeName: hello.name } : {}), ...(c.brand ? { brand: c.brand } : {}), addedAt: new Date().toISOString(),
          }))
          return withAudit({ ...r, cameras: [...r.cameras, ...add].slice(0, 32) }, { action: 'pair', detail: `${hello.kind}: ${hello.name} (${cams.length})` })
        })
        notify(lang === 'pt' ? `"${hello.name}" conectado.` : `"${hello.name}" connected.`)
      },
      onReject: () => setPairing(null),
    })
  }, [update, notify, lang])

  const answerPending = useCallback((nonce: string, approve: boolean, audio: boolean) => {
    setPending((list) => {
      const p = list.find((x) => x.hello.nonce === nonce)
      p?.resolve({ approve, audio: approve && audio && regRef.current.consent?.audioAcknowledged === true })
      return list.filter((x) => x.hello.nonce !== nonce)
    })
  }, [])

  useEffect(() => () => pairHost.current?.close(), [])

  // ─── edição ─────────────────────────────────────────────────────────────
  const removeCamera = useCallback(async (cameraId: string) => {
    await unwatch(cameraId)
    update((r) => withAudit({ ...r, cameras: r.cameras.filter((c) => c.id !== cameraId), rules: r.rules.map((x) => ({ ...x, cameraIds: x.cameraIds.filter((id) => id !== cameraId) })).map((x) => (x.cameraIds.length ? x : { ...x, cameraIds: ['*'] })) }, { action: 'remove', cameraId }))
  }, [unwatch, update])

  const renameCamera = useCallback((cameraId: string, name: string) => {
    update((r) => ({ ...r, cameras: r.cameras.map((c) => (c.id === cameraId ? { ...c, name: name.trim().slice(0, 60) || c.name } : c)) }))
  }, [update])

  const setTemplate = useCallback((template: TemplateId) => update((r) => ({ ...r, template })), [update])

  const saveConsent = useCallback((c: SiteConsent) => {
    update((r) => withAudit({
      ...r, consent: c,
      // Áudio desconfirmado → tira o áudio de todas as câmeras.
      cameras: c.audioAcknowledged ? r.cameras : r.cameras.map((x) => ({ ...x, audio: false })),
    }, { action: 'consent', detail: `${c.template}: ${c.confirmed.length} itens; áudio ${c.audioAcknowledged ? 'sim' : 'não'}` }))
  }, [update])

  const setCameraAudio = useCallback((cameraId: string, audio: boolean) => {
    update((r) => ({ ...r, cameras: r.cameras.map((c) => (c.id === cameraId ? { ...c, audio: audio && r.consent?.audioAcknowledged === true } : c)) }))
  }, [update])

  const addRule = useCallback((input: string | Record<string, unknown>): { ok: boolean; text: string } => {
    const draft = typeof input === 'string' ? parseRuleText(input) : input
    if (!draft) return { ok: false, text: lang === 'pt' ? 'Não entendi a regra.' : 'I did not understand the rule.' }
    if ('error' in draft) return { ok: false, text: camErrorText(String(draft.error), lang) }
    const v = validateRule(draft, regRef.current.consent, regRef.current.template)
    if (!v.ok) return { ok: false, text: camErrorText(v.error, lang) }
    const rule = { ...v.rule, id: newId() }
    update((r) => withAudit({ ...r, rules: [...r.rules, rule].slice(-30) }, { action: 'rule_add', detail: rule.name }))
    return { ok: true, text: rule.name }
  }, [update, lang])

  const toggleRule = useCallback((id: string) => update((r) => ({ ...r, rules: r.rules.map((x) => (x.id === id ? { ...x, enabled: !x.enabled } : x)) })), [update])
  const removeRule = useCallback((id: string) => update((r) => withAudit({ ...r, rules: r.rules.filter((x) => x.id !== id) }, { action: 'rule_remove', detail: id })), [update])

  const deleteAll = useCallback(async () => {
    for (const id of [...live.current.keys()]) await unwatch(id)
    pairHost.current?.close()
    await deleteAllRecordings(userId)
    if (server.ok) void callCameras('audit', { entries: [{ action: 'delete_all', at: new Date().toISOString() }] })
    clearRegistry(userId)
    const fresh = loadRegistry(userId)
    regRef.current = fresh
    setReg(fresh)
    setRecVersion((v) => v + 1)
  }, [unwatch, userId, server.ok])

  // ─── pedidos do Vertal Chat ─────────────────────────────────────────────
  const handleHub = useCallback(async (req: HubRequest): Promise<HubResponse> => {
    const res = (summary: string): HubResponse => ({ id: req.id, ok: true, result: { summary } })
    const fail = (error: string): HubResponse => ({ id: req.id, ok: false, error })
    const r = regRef.current
    const targetId = typeof req.args.cameraId === 'string' ? req.args.cameraId : r.cameras[0]?.id
    if (req.cmd === 'reload') { const n = loadRegistry(userId); regRef.current = n; setReg(n); return res('ok') }
    if (req.cmd === 'status') {
      const lines = r.cameras.map((c) => `- ${c.name}: ${status[c.id] ?? 'checking'}${recs.current.has(c.id) ? `, gravando (${recs.current.get(c.id)!.mode})` : ''}${watchers.current.has(c.id) ? `, mapeando (${mapping[c.id] ?? 0} pessoas agora)` : ''}`)
      return res(lines.length ? lines.join('\n') : 'Nenhuma câmera conectada.')
    }
    if (!targetId) return fail('no_camera')
    try {
      if (req.cmd === 'snapshot') { await snapshot(targetId); return res('Foto tirada e mostrada no painel de câmeras (não foi enviada para a nuvem).') }
      if (req.cmd === 'describe') { const d = await describe(targetId, typeof req.args.question === 'string' ? req.args.question : undefined); return d.ok ? res(d.text) : fail(d.text) }
      if (req.cmd === 'record_start') {
        const mode = (['video', 'audio', 'both'] as const).includes(req.args.mode as RecordMode) ? (req.args.mode as RecordMode) : 'video'
        const ids = typeof req.args.cameraId === 'string' ? [targetId] : r.cameras.map((c) => c.id)
        const outs = await Promise.all(ids.map((id) => startRecord(id, mode, Number(req.args.minutes) || undefined)))
        const bad = outs.find((o) => !o.ok)
        return bad && outs.every((o) => !o.ok) ? { id: req.id, ok: false, error: 'record_failed', detail: bad.text } : res(outs.map((o) => o.text).join('\n'))
      }
      if (req.cmd === 'record_stop') {
        const ids = typeof req.args.cameraId === 'string' ? [targetId] : [...recs.current.keys()]
        let n = 0
        for (const id of ids) if (await stopRecord(id)) n++
        return res(n ? `Parei ${n} gravação(ões). Os arquivos estão em Gravações, neste navegador.` : 'Nada estava gravando.')
      }
      if (req.cmd === 'transcribe_last') {
        const blob = recs.current.get(targetId)?.lastBlob() ?? convs.current.get(targetId)?.last ?? null
        if (!blob) return fail('no_recording')
        const tr = await transcribeBlob(blob)
        audit({ action: 'transcribe', cameraId: targetId })
        return tr.ok ? res(`${tr.summary ? `Resumo: ${tr.summary}\n\n` : ''}${tr.transcript}`.slice(0, 6000)) : fail(tr.error ?? 'hear_unavailable')
      }
    } catch (e) {
      return fail(String((e as Error)?.message ?? 'hub_error'))
    }
    return fail('unknown_op')
  }, [userId, status, mapping, snapshot, describe, startRecord, transcribeBlob, audit]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleRef = useRef(handleHub)
  handleRef.current = handleHub
  useEffect(() => serveHub(userId, (req) => handleRef.current(req)), [userId])

  // Ao sair da página: fecha tudo (gravações salvam o trecho atual).
  useEffect(() => () => {
    for (const id of [...recs.current.keys()]) void stopRecord(id)
    for (const id of [...watchers.current.keys()]) stopMap(id)
    for (const id of [...live.current.keys()]) unwatchRaw(id)
    void meter.current?.finish()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const streamOf = useCallback((cameraId: string) => live.current.get(cameraId)?.stream ?? null, [])

  return useMemo(() => ({
    reg, status, liveIds, recording, mapping, notices, server, meterView, pairing, pending, recVersion,
    watch, unwatch, snapshot, describe, startRecord, stopRecord, startMap, stopMap, streamOf,
    newPairCode, answerPending, removeCamera, renameCamera, setTemplate, saveConsent, setCameraAudio,
    addRule, toggleRule, removeRule, deleteAll, can, dismissNotice: (id: string) => setNotices((n) => n.filter((x) => x.id !== id)),
  }), [reg, status, liveIds, recording, mapping, notices, server, meterView, pairing, pending, recVersion, watch, unwatch, snapshot, describe, startRecord, startMap, streamOf, newPairCode, answerPending, removeCamera, renameCamera, setTemplate, saveConsent, setCameraAudio, addRule, toggleRule, removeRule, deleteAll, can]) // eslint-disable-line react-hooks/exhaustive-deps
}

export type CamerasHub = ReturnType<typeof useCamerasHub>
