// Captura do quadro da câmera SEM retoque: mesmo tamanho do vídeo, sem filtro, sem espelhar
// (o espelho da selfie é só no CSS da prévia), sem suavização. PNG (sem perda) quando cabe no limite;
// senão JPEG de qualidade máxima. Redução de tamanho só se a pessoa aceitar (shrinkToLimit) e ela vê antes.
import { KYC_LIMITS } from '../../../supabase/functions/_shared/kycHandoff';

export function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), type, quality));
}

export async function captureVideoFrame(video: HTMLVideoElement, maxBytes: number = KYC_LIMITS.maxFileBytes): Promise<Blob | null> {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!w || !h) return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = false;
  ctx.filter = 'none';
  ctx.drawImage(video, 0, 0, w, h);
  const png = await canvasToBlob(canvas, 'image/png');
  if (png && png.size <= maxBytes) return png;
  return await canvasToBlob(canvas, 'image/jpeg', 1);
}

/** Só com o "sim" da pessoa: mesma foto com menos pixels até caber no limite. */
export async function shrinkToLimit(blob: Blob, maxBytes: number = KYC_LIMITS.maxFileBytes): Promise<Blob | null> {
  const bmp = await createImageBitmap(blob);
  let scale = Math.sqrt(maxBytes / blob.size) * 0.95;
  for (let i = 0; i < 4; i++) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return null;
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const out = await canvasToBlob(canvas, 'image/jpeg', 0.95);
    if (out && out.size <= maxBytes) return out;
    scale *= 0.8;
  }
  return null;
}

/** Luminância de um quadro reduzido (só para medir luz/bordas; a foto não passa por aqui). */
export function sampleFrame(video: HTMLVideoElement, canvas: HTMLCanvasElement, width = 320): { rgba: Uint8ClampedArray; w: number; h: number } | null {
  if (!video.videoWidth || !video.videoHeight) return null;
  const h = Math.round((width * video.videoHeight) / video.videoWidth);
  canvas.width = width;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, width, h);
  return { rgba: ctx.getImageData(0, 0, width, h).data, w: width, h };
}
