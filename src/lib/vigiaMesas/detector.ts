// Detector de pessoas e louça 100% no navegador: MediaPipe Tasks Vision (Apache-2.0) com o modelo
// EfficientDet-Lite0 (Apache-2.0, classes do COCO). Carregado do CDN só quando a pessoa liga a câmera,
// sem dependência nova no package.json. Nenhum quadro sai do aparelho: a inferência roda em WebAssembly/WebGL.
import type { Detection } from './engine'

export const MEDIAPIPE_VERSION = '1.3.0'
export const MEDIAPIPE_BUNDLE_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/vision_bundle.mjs`
export const MEDIAPIPE_WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`
export const DETECTOR_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite'

export type DetectorSource = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement

export interface FrameDetector {
  detect(source: DetectorSource, t: number): Detection[]
  close(): void
}

interface MpBox { originX: number; originY: number; width: number; height: number }
interface MpDetection { boundingBox?: MpBox; categories?: Array<{ categoryName?: string; score?: number }> }
interface MpDetector {
  detectForVideo(src: DetectorSource, t: number): { detections?: MpDetection[] }
  close(): void
}
interface MpModule {
  FilesetResolver: { forVisionTasks(base: string): Promise<unknown> }
  ObjectDetector: { createFromOptions(fs: unknown, o: Record<string, unknown>): Promise<MpDetector> }
}

function sourceSize(src: DetectorSource): { w: number; h: number } {
  if ('videoWidth' in src) return { w: src.videoWidth, h: src.videoHeight }
  if ('naturalWidth' in src) return { w: src.naturalWidth, h: src.naturalHeight }
  return { w: src.width, h: src.height }
}

/** Converte a saída do MediaPipe (pixels) em detecções normalizadas (0 a 1). */
export function normalizeMediapipe(dets: MpDetection[] | undefined, w: number, h: number): Detection[] {
  if (!dets || !w || !h) return []
  const out: Detection[] = []
  for (const d of dets) {
    const b = d.boundingBox
    const c = d.categories?.[0]
    if (!b || !c?.categoryName) continue
    out.push({
      label: c.categoryName,
      score: c.score ?? 0,
      box: { x: b.originX / w, y: b.originY / h, w: b.width / w, h: b.height / h },
    })
  }
  return out
}

let modulePromise: Promise<MpModule> | null = null

export async function loadDetector(): Promise<FrameDetector> {
  modulePromise ??= import(/* @vite-ignore */ MEDIAPIPE_BUNDLE_URL) as Promise<MpModule>
  const mp = await modulePromise.catch((e) => { modulePromise = null; throw e })
  const fileset = await mp.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL)
  const opts = (delegate: 'GPU' | 'CPU') => ({
    baseOptions: { modelAssetPath: DETECTOR_MODEL_URL, delegate },
    runningMode: 'VIDEO',
    scoreThreshold: 0.3,
    maxResults: 40,
  })
  let det: MpDetector
  try {
    det = await mp.ObjectDetector.createFromOptions(fileset, opts('GPU'))
  } catch {
    det = await mp.ObjectDetector.createFromOptions(fileset, opts('CPU'))
  }
  let lastT = 0
  return {
    detect(source, t) {
      const { w, h } = sourceSize(source)
      if (!w || !h) return []
      // O MediaPipe exige tempo sempre crescente no modo vídeo.
      lastT = Math.max(lastT + 1, Math.floor(t))
      return normalizeMediapipe(det.detectForVideo(source, lastT).detections, w, h)
    },
    close() {
      try { det.close() } catch { /* já fechado */ }
    },
  }
}
