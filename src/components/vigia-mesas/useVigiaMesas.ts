// Estado do Vigia de Mesas: o que fica salvo (mesas, ajustes, histórico), a fonte de vídeo,
// o laço de detecção (4 quadros por segundo) e os alertas. Nenhuma imagem é guardada ou enviada.
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { isValidZone, type Zone } from '@/lib/vigiaMesas/geometry'
import {
  DEFAULT_SETTINGS,
  applyManual,
  initialState,
  step,
  type Detection,
  type EngineState,
  type ManualAction,
  type VigiaEvent,
  type VigiaSettings,
} from '@/lib/vigiaMesas/engine'
import { MAX_EVENTS, loadSaved, saveSaved } from '@/lib/vigiaMesas/storage'
import { createDemoSim, demoZones, DEMO_ASPECT, DEMO_SPEED, type DemoSim } from '@/lib/vigiaMesas/demo'
import { loadDetector, type FrameDetector } from '@/lib/vigiaMesas/detector'
import type { VmTexts } from '@/lib/vigiaMesas/i18n'

export type SourceKind = 'demo' | 'webcam' | 'file' | 'ip'
export type RunError = 'cam' | 'model' | 'cors' | null

export const TICK_MS = 250

export interface MediaRefs {
  video: RefObject<HTMLVideoElement>
  image: RefObject<HTMLImageElement>
}

/** Bipe curto pelo Web Audio (sem arquivo de som). */
export function beep() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return
    const ctx = new Ctx()
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.frequency.value = 880
    g.gain.setValueAtTime(0.0001, ctx.currentTime)
    g.gain.exponentialRampToValueAtTime(0.2, ctx.currentTime + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.5)
    o.connect(g).connect(ctx.destination)
    o.start()
    o.stop(ctx.currentTime + 0.55)
    o.onended = () => void ctx.close()
  } catch {
    // sem áudio neste navegador
  }
}

export function useVigiaMesas(userId: string | null | undefined, media: MediaRefs, t: VmTexts) {
  const saved = useMemo(() => loadSaved(userId), [userId])
  const [zones, setZones] = useState<Zone[]>(saved?.zones ?? [])
  const [settings, setSettings] = useState<VigiaSettings>(saved?.settings ?? DEFAULT_SETTINGS)
  const [events, setEvents] = useState<VigiaEvent[]>(saved?.events ?? [])
  const [sound, setSound] = useState<boolean>(saved?.sound ?? true)
  const [demoEvents, setDemoEvents] = useState<VigiaEvent[]>([])

  const [source, setSource] = useState<SourceKind>('demo')
  const [running, setRunning] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<RunError>(null)
  const [engine, setEngine] = useState<EngineState>(initialState)
  const [now, setNow] = useState(() => Date.now())
  const [aspect, setAspect] = useState(DEMO_ASPECT)
  const [detections, setDetections] = useState<Detection[]>([])

  // Refs para o laço não depender de re-render.
  const engineRef = useRef<EngineState>(engine)
  const simRef = useRef<DemoSim | null>(null)
  const detRef = useRef<FrameDetector | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const soundRef = useRef(sound)
  soundRef.current = sound
  const zonesRef = useRef(zones)
  zonesRef.current = zones
  const sourceRef = useRef(source)
  sourceRef.current = source
  const textsRef = useRef(t)
  textsRef.current = t

  const demoLayout = useMemo(() => demoZones(), [])
  const activeZones = source === 'demo' ? demoLayout : zones
  const activeZonesRef = useRef(activeZones)
  activeZonesRef.current = activeZones

  // Salva (com um pequeno atraso para não escrever a cada quadro). O histórico da demonstração não é salvo.
  useEffect(() => {
    const id = setTimeout(() => saveSaved(userId, { zones, settings, events, sound }), 400)
    return () => clearTimeout(id)
  }, [userId, zones, settings, events, sound])

  const zoneName = useCallback(
    (id?: string) => [...demoLayout, ...zonesRef.current].find((z) => z.id === id)?.name ?? '',
    [demoLayout],
  )

  const pushEvents = useCallback((evs: VigiaEvent[], demo: boolean) => {
    if (!evs.length) return
    const set = demo ? setDemoEvents : setEvents
    set((prev) => [...prev, ...evs].slice(-MAX_EVENTS))
    const alerts = evs.filter((e) => e.type === 'alerta_sem_atendimento' || e.type === 'alerta_limpeza')
    if (!alerts.length) return
    if (soundRef.current) beep()
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        for (const a of alerts) {
          const tx = textsRef.current
          new Notification(tx.title, {
            body: `${zoneName(a.zoneId)}: ${a.type === 'alerta_sem_atendimento' ? tx.alerts.noServiceShort : tx.alerts.dirtyShort}`,
            tag: `vm-${a.zoneId}-${a.type}`,
          })
        }
      }
    } catch {
      // notificação indisponível
    }
  }, [zoneName])

  const stopMedia = useCallback(() => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop())
    streamRef.current = null
    const v = media.video.current
    if (v) {
      if (!v.paused) v.pause()
      if (v.srcObject) v.srcObject = null
    }
  }, [media.video])

  const stop = useCallback(() => {
    setRunning(false)
    stopMedia()
  }, [stopMedia])

  /** Liga a fonte escolhida. `fileUrl`/`ipUrl` só para essas fontes; nada disso é salvo. `stream` (Vertal Câmeras): câmera conectada, no lugar da câmera do aparelho. */
  const start = useCallback(async (kind: SourceKind, opts: { fileUrl?: string; ipUrl?: string; stream?: MediaStream } = {}) => {
    stopMedia()
    setError(null)
    setSource(kind)
    engineRef.current = initialState()
    setEngine(engineRef.current)
    if (kind === 'demo') {
      simRef.current = createDemoSim(Date.now())
      setAspect(DEMO_ASPECT)
      setRunning(true)
      return
    }
    setLoading(true)
    try {
      if (!detRef.current) {
        try {
          detRef.current = await loadDetector()
        } catch {
          setError('model')
          return
        }
      }
      const v = media.video.current
      if (kind === 'webcam') {
        try {
          const stream = opts.stream ?? await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
          streamRef.current = stream
          if (v) {
            v.srcObject = stream
            await v.play().catch(() => undefined)
          }
        } catch {
          setError('cam')
          return
        }
      } else if (kind === 'file' && opts.fileUrl && v) {
        v.src = opts.fileUrl
        v.loop = true
        await v.play().catch(() => undefined)
      } else if (kind === 'ip' && opts.ipUrl && media.image.current) {
        media.image.current.crossOrigin = 'anonymous'
        media.image.current.src = opts.ipUrl
      }
      setRunning(true)
    } finally {
      setLoading(false)
    }
  }, [media.video, media.image, stopMedia])

  // Laço principal.
  useEffect(() => {
    if (!running) return
    let ipRefresh = 0
    const id = setInterval(() => {
      const kind = sourceRef.current
      let at = Date.now()
      let dets: Detection[] = []
      let frameAspect = DEMO_ASPECT
      if (kind === 'demo') {
        const sim = simRef.current
        if (!sim) return
        sim.advance(TICK_MS * DEMO_SPEED)
        at = sim.t
        dets = sim.detections()
      } else {
        const det = detRef.current
        if (!det) return
        const el = kind === 'ip' ? media.image.current : media.video.current
        if (!el) return
        const w = 'videoWidth' in el ? el.videoWidth : el.naturalWidth
        const h = 'videoHeight' in el ? el.videoHeight : el.naturalHeight
        if (!w || !h) return
        frameAspect = w / h
        try {
          dets = det.detect(el, performance.now())
        } catch {
          setError(kind === 'ip' ? 'cors' : 'model')
          setRunning(false)
          return
        }
        // Câmera IP por foto (não MJPEG): busca uma nova a cada segundo.
        const img = media.image.current
        if (kind === 'ip' && img && !/mjpe?g|stream|video/i.test(img.src)) {
          ipRefresh += TICK_MS
          if (ipRefresh >= 1000) {
            ipRefresh = 0
            try {
              const u = new URL(img.src)
              u.searchParams.set('_vm', String(Date.now()))
              img.src = u.toString()
            } catch {
              // endereço inválido: fica na última imagem
            }
          }
        }
      }
      const r = step(engineRef.current, { t: at, detections: dets, aspect: frameAspect }, activeZonesRef.current, settingsRef.current)
      engineRef.current = r.state
      setEngine(r.state)
      setNow(at)
      setAspect(frameAspect)
      setDetections(dets)
      pushEvents(r.events, kind === 'demo')
    }, TICK_MS)
    return () => clearInterval(id)
  }, [running, media.image, media.video, pushEvents])

  useEffect(() => () => stopMedia(), [stopMedia])

  const manual = useCallback((zoneId: string, action: ManualAction) => {
    const at = sourceRef.current === 'demo' && simRef.current ? simRef.current.t : Date.now()
    const r = applyManual(engineRef.current, zoneId, action, at)
    engineRef.current = r.state
    setEngine(r.state)
    pushEvents(r.events, sourceRef.current === 'demo')
  }, [pushEvents])

  const saveZones = useCallback((next: Zone[]) => setZones(next.filter(isValidZone)), [])
  const clearHistory = useCallback(() => setEvents([]), [])

  return {
    zones, saveZones, activeZones,
    settings, setSettings,
    events, demoEvents, clearHistory,
    sound, setSound,
    source, running, loading, error, start, stop,
    engine, now, aspect, detections,
    manual, zoneName,
    sim: simRef,
  }
}

export type VigiaMesasApi = ReturnType<typeof useVigiaMesas>
