// Vertal Câmeras · /cameras/transmitir — qualquer aparelho com navegador e câmera vira câmera da conta.
// Pública (o aparelho não precisa estar logado): o QR/código do Hub é o convite, e o DONO aprova no Hub.
// Flag VITE_VERTAL_CAMERAS desligada → a página não existe (volta para a home).
import { useEffect, useRef, useState } from 'react'
import { Navigate, useSearchParams } from 'react-router-dom'
import { Radio, ShieldCheck } from 'lucide-react'
import { AppShell, AppTopBar, focusRing, primaryButton, secondaryButton, surface } from '@/components/site'
import { cn } from '@/lib/utils'
import { isCamerasEnabled } from '@/lib/vertalCameras/flags'
import { TRANSMIT_UI, camLang } from '@/lib/vertalCameras/i18n'
import { joinPairing } from '@/lib/vertalCameras/pairFlow'
import { openSignal } from '@/lib/vertalCameras/signal'
import { serveCamera } from '@/lib/vertalCameras/rtc'
import { formatPairCode, normalizePairCode, roomChannel } from '../../../supabase/functions/_shared/vertalCameras/pairing'

export const DEVICE_KEY = 'vertal.cameras.device.v1'

interface DevicePairing { cameraId: string; secret: string; audio: boolean; name: string; facing: 'user' | 'environment' }

function loadDevice(): DevicePairing | null {
  try {
    const d = JSON.parse(localStorage.getItem(DEVICE_KEY) ?? 'null') as DevicePairing | null
    return d && typeof d.secret === 'string' && typeof d.cameraId === 'string' ? d : null
  } catch { return null }
}

type Stage = 'form' | 'pairing' | 'denied' | 'live' | 'error'

export default function TransmitPage() {
  if (!isCamerasEnabled()) return <Navigate to="/" replace />
  return <Transmitter />
}

export function Transmitter() {
  const [params] = useSearchParams()
  const t = TRANSMIT_UI[camLang(params.get('lang') ?? (typeof navigator !== 'undefined' ? navigator.language : 'pt'))]
  const saved = useRef(loadDevice())
  const [code, setCode] = useState(formatPairCode(normalizePairCode(params.get('c')) || ''))
  const [name, setName] = useState(saved.current?.name ?? '')
  const [facing, setFacing] = useState<'user' | 'environment'>(saved.current?.facing ?? 'environment')
  const [stage, setStage] = useState<Stage>('form')
  const [digits, setDigits] = useState('')
  const [viewers, setViewers] = useState(0)
  const [audio, setAudio] = useState(false)
  const videoRef = useRef<HTMLVideoElement>(null)
  const cleanup = useRef<Array<() => void>>([])

  useEffect(() => () => { cleanup.current.forEach((f) => f()); cleanup.current = [] }, [])

  const stopAll = () => { cleanup.current.forEach((f) => f()); cleanup.current = []; setStage('form'); setViewers(0) }

  async function openCamera(withAudio: boolean): Promise<MediaStream> {
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: withAudio })
    cleanup.current.push(() => s.getTracks().forEach((tr) => tr.stop()))
    if (videoRef.current) { videoRef.current.srcObject = s; void videoRef.current.play().catch(() => undefined) }
    return s
  }

  async function goLive(p: DevicePairing, stream: MediaStream) {
    const ch = openSignal(await roomChannel(p.secret))
    const srv = serveCamera({ channel: ch, secret: p.secret, stream, allowAudio: p.audio, name: p.name, onViewers: setViewers })
    cleanup.current.push(() => { srv.close(); ch.close() })
    setAudio(p.audio && stream.getAudioTracks().length > 0)
    // Tela acesa enquanto transmite (onde o navegador permite).
    try {
      const nav = navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }
      const lock = await nav.wakeLock?.request('screen')
      if (lock) cleanup.current.push(() => { void lock.release() })
    } catch { /* sem wake lock */ }
    setStage('live')
  }

  async function resume() {
    const p = saved.current
    if (!p) return
    try { await goLive(p, await openCamera(p.audio)) } catch { setStage('error') }
  }

  async function connect() {
    const c = normalizePairCode(code)
    if (!c) return
    let stream: MediaStream
    try { stream = await openCamera(false) } catch { setStage('error'); return }
    setStage('pairing')
    const label = name.trim() || (facing === 'user' ? 'Webcam' : 'Celular')
    const j = await joinPairing({ code: c, open: openSignal, hello: { kind: 'device', name: label, cameras: [{ key: 'main', name: label }], hasMic: true } })
    cleanup.current.push(j.close)
    setDigits(j.digits)
    const a = await j.result
    j.close()
    if (!a) { setStage('denied'); return }
    const cam = a.cameras[0]
    const p: DevicePairing = { cameraId: cam.cameraId, secret: cam.secret, audio: cam.audio, name: label, facing }
    localStorage.setItem(DEVICE_KEY, JSON.stringify(p))
    saved.current = p
    if (p.audio) {
      // Áudio só depois do "sim" do dono (que já confirmou o aviso de áudio no Hub).
      try {
        const mic = await navigator.mediaDevices.getUserMedia({ audio: true })
        mic.getAudioTracks().forEach((tr) => stream.addTrack(tr))
        cleanup.current.push(() => mic.getTracks().forEach((tr) => tr.stop()))
      } catch { /* sem microfone: segue só com vídeo */ }
    }
    await goLive(p, stream)
  }

  const field = cn('w-full rounded-md border border-white/[0.1] bg-transparent px-3 py-2.5 text-[15px]', focusRing)

  return (
    <AppShell width="narrow" topBar={<AppTopBar title={t.title} />}>
      <div className="pt-8 md:pt-12">
        <div className={cn('relative overflow-hidden', surface.panel, stage === 'live' ? 'ring-2 ring-[#e0533d]' : '')}>
          <video ref={videoRef} muted playsInline className="aspect-video w-full bg-black object-cover" aria-label={t.camera} />
          {stage === 'live' && (
            <div className="absolute left-3 top-3 inline-flex items-center gap-2 rounded-full bg-black/70 px-3 py-1 text-[13px] font-medium text-white" role="status">
              <span className="h-2 w-2 rounded-full bg-[#e0533d]" aria-hidden />
              {t.live} · {t.viewers(viewers)}
            </div>
          )}
        </div>

        {stage === 'form' && (
          <div className="mt-5 space-y-4">
            {saved.current && (
              <div className={cn(surface.panel, 'flex flex-wrap items-center gap-3 p-4')}>
                <span className="flex-1 text-[15px]">{saved.current.name}</span>
                <button type="button" className={primaryButton} onClick={() => void resume()}>{t.resume}</button>
                <button type="button" className={secondaryButton} onClick={() => { localStorage.removeItem(DEVICE_KEY); saved.current = null; setName('') }}>{t.forget}</button>
              </div>
            )}
            <label className="block space-y-1.5">
              <span className="text-[13px] text-muted-foreground">{t.codePrompt}</span>
              <input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} inputMode="text" autoCapitalize="characters" autoComplete="off" placeholder="ABCD-EFGH" className={cn(field, 'font-mono tracking-[0.2em]')} />
            </label>
            <label className="block space-y-1.5">
              <span className="text-[13px] text-muted-foreground">{t.name}</span>
              <input value={name} onChange={(e) => setName(e.target.value.slice(0, 60))} placeholder={t.namePlaceholder} className={field} />
            </label>
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t.camera}>
              {(['environment', 'user'] as const).map((f) => (
                <button key={f} type="button" aria-pressed={facing === f} onClick={() => setFacing(f)}
                  className={cn('min-h-[40px] rounded-md border px-3.5 text-[14px]', facing === f ? 'border-primary text-primary' : 'border-white/[0.1] text-muted-foreground', focusRing)}>
                  {f === 'environment' ? t.back : t.front}
                </button>
              ))}
            </div>
            <button type="button" className={primaryButton} disabled={!normalizePairCode(code)} onClick={() => void connect()}>
              <Radio className="h-4 w-4" aria-hidden /> {t.start}
            </button>
            <p className="text-[13px] text-muted-foreground">{t.tvNote}</p>
          </div>
        )}

        {stage === 'pairing' && (
          <div className="mt-6 space-y-2 text-center">
            <p className="text-[13px] text-muted-foreground">{t.digits}</p>
            <p className="font-mono text-5xl tracking-[0.3em]" data-testid="vcam-digits">{digits || '····'}</p>
            <p className="text-[15px] text-muted-foreground" role="status">{t.waiting}</p>
          </div>
        )}

        {stage === 'denied' && <p className="mt-6 text-[15px]" role="alert">{t.denied}</p>}
        {stage === 'error' && <p className="mt-6 text-[15px] text-[#e07a66]" role="alert">{t.camError}</p>}

        {stage === 'live' && (
          <div className="mt-5 space-y-3">
            <p className="flex items-start gap-2 text-[15px]"><ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />{t.notice}</p>
            <p className="text-[13px] text-muted-foreground">{audio ? t.audioOn : t.audioOff}</p>
            <button type="button" className={secondaryButton} onClick={stopAll}>{t.stop}</button>
          </div>
        )}
      </div>
    </AppShell>
  )
}
