// Detector de rosto 100% no aparelho: MediaPipe Tasks Vision (Apache-2.0) com o BlazeFace short range
// (Apache-2.0). Carregado do CDN só quando a pessoa abre a câmera, como no Vigia de Mesas (sem dependência
// nova no package.json). Nenhum quadro sai do aparelho.
import { MEDIAPIPE_BUNDLE_URL, MEDIAPIPE_WASM_URL } from '@/lib/vigiaMesas/detector';
import type { FaceObs } from './faceGuide';

export const FACE_MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite';

interface MpKeypoint { x: number; y: number }
interface MpBox { originX: number; originY: number; width: number; height: number }
export interface MpFace { boundingBox?: MpBox; keypoints?: MpKeypoint[]; categories?: Array<{ score?: number }> }
interface MpFaceDetector { detectForVideo(src: HTMLVideoElement, t: number): { detections?: MpFace[] }; close(): void }
interface MpModule {
  FilesetResolver: { forVisionTasks(base: string): Promise<unknown> };
  FaceDetector: { createFromOptions(fs: unknown, o: Record<string, unknown>): Promise<MpFaceDetector> };
}

/** Saída do MediaPipe (caixa em pixels, pontos já normalizados) → FaceObs normalizado. */
export function normalizeFaces(dets: MpFace[] | undefined, w: number, h: number): FaceObs[] {
  if (!dets || !w || !h) return [];
  const out: FaceObs[] = [];
  for (const d of dets) {
    const b = d.boundingBox;
    if (!b) continue;
    const k = d.keypoints ?? [];
    out.push({
      box: { x: b.originX / w, y: b.originY / h, w: b.width / w, h: b.height / h },
      rightEye: k[0], leftEye: k[1], nose: k[2], mouth: k[3],
      score: d.categories?.[0]?.score ?? 1,
    });
  }
  return out;
}

export interface FaceDetectorHandle {
  detect(video: HTMLVideoElement, t: number): FaceObs[];
  close(): void;
}

let modulePromise: Promise<MpModule> | null = null;

export async function loadFaceDetector(): Promise<FaceDetectorHandle> {
  modulePromise ??= import(/* @vite-ignore */ MEDIAPIPE_BUNDLE_URL) as Promise<MpModule>;
  const mp = await modulePromise.catch((e) => { modulePromise = null; throw e; });
  const fileset = await mp.FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_URL);
  const opts = (delegate: 'GPU' | 'CPU') => ({ baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate }, runningMode: 'VIDEO', minDetectionConfidence: 0.5 });
  let det: MpFaceDetector;
  try {
    det = await mp.FaceDetector.createFromOptions(fileset, opts('GPU'));
  } catch {
    det = await mp.FaceDetector.createFromOptions(fileset, opts('CPU'));
  }
  let lastT = 0;
  return {
    detect(video, t) {
      if (!video.videoWidth || !video.videoHeight) return [];
      lastT = Math.max(lastT + 1, Math.floor(t));
      return normalizeFaces(det.detectForVideo(video, lastT).detections, video.videoWidth, video.videoHeight);
    },
    close() {
      try { det.close(); } catch { /* já fechado */ }
    },
  };
}
