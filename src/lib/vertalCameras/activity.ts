// Vertal Câmeras · "mapear o que acontece", 100% no navegador do Hub: contagem de pessoas (o mesmo detector do
// Vigia de Mesas, MediaPipe + EfficientDet-Lite0), movimento (diferença entre quadros pequenos) e conversas
// (volume do áudio, só quando o áudio foi liberado). Nada sai do aparelho; não identifica ninguém.
import { loadDetector, type FrameDetector } from '@/lib/vigiaMesas/detector'
import { arrayBufferToBase64, downsample, encodeWav } from '@/lib/vertalCodeAi/senses'

// ─── partes puras (testadas) ─────────────────────────────────────────────

/** Pessoa "entrou" = a contagem sai de 0 e fica ≥1 por 2 leituras seguidas (evita falha do detector). */
export class PeopleTracker {
  count = 0
  private streak = 0
  private stableZero = true
  feed(raw: number): { enter: boolean; count: number } {
    const n = Math.max(0, Math.floor(raw))
    let enter = false
    if (n > 0) {
      this.streak++
      if (this.stableZero && this.streak >= 2) { enter = true; this.stableZero = false }
    } else {
      this.streak = 0
      this.stableZero = true
    }
    this.count = n
    return { enter, count: n }
  }
}

/** Conversa = som acima do limiar; termina depois de `gapMs` de silêncio. Curta demais (< minMs) é ignorada. */
export class ConversationTracker {
  private start: number | null = null
  private lastVoice = 0
  private voiced = 0
  private lastT = 0
  constructor(private o: { threshold?: number; gapMs?: number; minMs?: number; maxMs?: number } = {}) {}
  feed(level: number, t: number): { started?: true; ended?: { startedAt: number; durationSec: number } } {
    const thr = this.o.threshold ?? 0.02
    const gap = this.o.gapMs ?? 20_000
    const dt = this.lastT ? Math.min(t - this.lastT, 2_000) : 0
    this.lastT = t
    if (level >= thr) {
      if (this.start === null) { this.start = t; this.voiced = 0; this.lastVoice = t; return { started: true } }
      this.voiced += dt
      this.lastVoice = t
    }
    if (this.start !== null) {
      const tooLong = t - this.start >= (this.o.maxMs ?? 10 * 60_000)
      if (t - this.lastVoice >= gap || tooLong) {
        const startedAt = this.start
        const voiced = this.voiced
        this.start = null
        if (voiced >= (this.o.minMs ?? 5_000)) return { ended: { startedAt, durationSec: Math.round((t - startedAt) / 1000) } }
      }
    }
    return {}
  }
  get active() { return this.start !== null }
}

/** Fração de pixels que mudaram entre dois quadros em tons de cinza (0–1). */
export function motionScore(prev: Uint8ClampedArray | null, cur: Uint8ClampedArray, delta = 28): number {
  if (!prev || prev.length !== cur.length || !cur.length) return 0
  let changed = 0
  for (let i = 0; i < cur.length; i++) if (Math.abs(cur[i] - prev[i]) > delta) changed++
  return changed / cur.length
}

export const countPeople = (dets: Array<{ label: string; score: number }>, min = 0.5) => dets.filter((d) => d.label === 'person' && d.score >= min).length

// ─── ligação no navegador ─────────────────────────────────────────────────

let shared: Promise<FrameDetector> | null = null
const detector = () => (shared ??= loadDetector().catch((e) => { shared = null; throw e }))

export interface Watcher { stop: () => void }

/** Lê a câmera 1×/s: pessoas e movimento; com áudio, o volume 4×/s. */
export function startWatcher(opts: {
  video: HTMLVideoElement
  stream: MediaStream
  onPeople: (n: number) => void
  onMotion: (score: number) => void
  onLevel?: (level: number, t: number) => void
  onError?: (e: unknown) => void
}): Watcher {
  let stopped = false
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 36
  const g = canvas.getContext('2d', { willReadFrequently: true })
  let prev: Uint8ClampedArray | null = null
  let det: FrameDetector | null = null
  detector().then((d) => { det = d }).catch((e) => opts.onError?.(e))
  const iv = setInterval(() => {
    if (stopped || opts.video.readyState < 2) return
    if (det) { try { opts.onPeople(countPeople(det.detect(opts.video, performance.now()))) } catch { /* quadro ruim */ } }
    if (g) {
      g.drawImage(opts.video, 0, 0, 64, 36)
      const px = g.getImageData(0, 0, 64, 36).data
      const gray = new Uint8ClampedArray(64 * 36)
      for (let i = 0; i < gray.length; i++) gray[i] = (px[i * 4] * 3 + px[i * 4 + 1] * 6 + px[i * 4 + 2]) / 10
      opts.onMotion(motionScore(prev, gray))
      prev = gray
    }
  }, 1_000)

  let audioCtx: AudioContext | null = null
  let aiv: ReturnType<typeof setInterval> | null = null
  if (opts.onLevel && opts.stream.getAudioTracks().length) {
    audioCtx = new AudioContext()
    const an = audioCtx.createAnalyser()
    an.fftSize = 1024
    audioCtx.createMediaStreamSource(new MediaStream(opts.stream.getAudioTracks())).connect(an)
    const buf = new Float32Array(an.fftSize)
    aiv = setInterval(() => {
      an.getFloatTimeDomainData(buf)
      let s = 0
      for (const x of buf) s += x * x
      opts.onLevel?.(Math.sqrt(s / buf.length), Date.now())
    }, 250)
  }
  return {
    stop: () => {
      stopped = true
      clearInterval(iv)
      if (aiv) clearInterval(aiv)
      void audioCtx?.close()
    },
  }
}

/** Áudio gravado → pedaços WAV 16 kHz mono de até `chunkSec` (cabem no limite do servidor). */
export async function blobToWavChunks(blob: Blob, chunkSec = 120, maxSec = 600): Promise<Array<{ dataUrl: string; seconds: number }>> {
  const ctx = new AudioContext()
  try {
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer())
    const ch0 = audio.getChannelData(0)
    const pcm = downsample(ch0, audio.sampleRate, 16_000).slice(0, 16_000 * maxSec)
    const out: Array<{ dataUrl: string; seconds: number }> = []
    for (let i = 0; i < pcm.length; i += 16_000 * chunkSec) {
      const part = pcm.slice(i, i + 16_000 * chunkSec)
      out.push({ dataUrl: `data:audio/wav;base64,${arrayBufferToBase64(encodeWav(part, 16_000))}`, seconds: Math.ceil(part.length / 16_000) })
    }
    return out
  } finally {
    void ctx.close()
  }
}
