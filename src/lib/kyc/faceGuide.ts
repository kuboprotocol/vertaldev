// Guia da selfie (100% no aparelho): a partir do rosto detectado pelo MediaPipe (BlazeFace) e da luz do
// quadro, decide a dica ("centralize", "aproxime", "mais luz", "tire os óculos", "olhe para a câmera") e
// quando a foto pode ser tirada sozinha (alinhado e parado por alguns quadros). PURO e testado.
//
// Nada aqui altera a imagem: só lê números. A foto é o quadro da câmera como veio (sem filtro/retoque).

export type FaceTip =
  | 'no_face' | 'many_faces' | 'center' | 'closer' | 'farther' | 'more_light' | 'too_bright'
  | 'remove_glasses' | 'look_camera' | 'hold_still' | 'ok';

export interface Pt { x: number; y: number }
export interface Box { x: number; y: number; w: number; h: number }

/** Rosto normalizado (0–1 no quadro). Pontos na ordem do BlazeFace: olho direito, olho esquerdo, nariz, boca. */
export interface FaceObs {
  box: Box;
  rightEye?: Pt;
  leftEye?: Pt;
  nose?: Pt;
  mouth?: Pt;
  score?: number;
}

/** Oval da tela, normalizado (centro e raios). */
export interface Oval { cx: number; cy: number; rx: number; ry: number }

export interface FaceFrame {
  faces: FaceObs[];
  /** Brilho médio do rosto (0–255). */
  brightness: number;
  /** Fração de pixels estourados (>245) no rosto (0–1). */
  overexposed: number;
  /** 0–1, heurística de armação de óculos (ver glassesScore). */
  glasses?: number;
}

export const FACE_GUIDE = {
  minBrightness: 70,
  maxOverexposed: 0.22,
  /** Distância do centro do rosto ao centro do oval, em raios do oval. */
  maxCenterOffset: 0.3,
  /** Altura do rosto (caixa do detector) em relação à altura do oval. */
  minFill: 0.5,
  maxFill: 0.95,
  /** Nariz deslocado do meio dos olhos, em distâncias entre os olhos (cabeça virada). */
  maxYaw: 0.22,
  /** Inclinação da linha dos olhos (graus). */
  maxRollDeg: 12,
  glassesThreshold: 0.6,
  steadyFrames: 10,
  steadyMaxMove: 0.015,
} as const;

export const DEFAULT_OVAL: Oval = { cx: 0.5, cy: 0.45, rx: 0.3, ry: 0.34 };

export function evaluateFace(frame: FaceFrame, oval: Oval = DEFAULT_OVAL): { tip: FaceTip; aligned: boolean } {
  const faces = (frame.faces ?? []).filter((f) => (f.score ?? 1) >= 0.5);
  if (faces.length === 0) return { tip: 'no_face', aligned: false };
  if (faces.length > 1) return { tip: 'many_faces', aligned: false };
  const f = faces[0];
  const fx = f.box.x + f.box.w / 2;
  const fy = f.box.y + f.box.h / 2;
  const off = Math.hypot((fx - oval.cx) / oval.rx, (fy - oval.cy) / oval.ry);
  if (off > FACE_GUIDE.maxCenterOffset) return { tip: 'center', aligned: false };
  const fill = f.box.h / (2 * oval.ry);
  if (fill < FACE_GUIDE.minFill) return { tip: 'closer', aligned: false };
  if (fill > FACE_GUIDE.maxFill) return { tip: 'farther', aligned: false };
  if (frame.brightness < FACE_GUIDE.minBrightness) return { tip: 'more_light', aligned: false };
  if (frame.overexposed > FACE_GUIDE.maxOverexposed) return { tip: 'too_bright', aligned: false };
  if (f.rightEye && f.leftEye) {
    const ex = (f.rightEye.x + f.leftEye.x) / 2;
    const dist = Math.hypot(f.leftEye.x - f.rightEye.x, f.leftEye.y - f.rightEye.y) || 1e-6;
    const roll = Math.abs((Math.atan2(f.leftEye.y - f.rightEye.y, f.leftEye.x - f.rightEye.x) * 180) / Math.PI);
    const rollDeg = Math.min(roll, Math.abs(180 - roll));
    const yaw = f.nose ? Math.abs(f.nose.x - ex) / dist : 0;
    if (yaw > FACE_GUIDE.maxYaw || rollDeg > FACE_GUIDE.maxRollDeg) return { tip: 'look_camera', aligned: false };
  }
  if ((frame.glasses ?? 0) >= FACE_GUIDE.glassesThreshold) return { tip: 'remove_glasses', aligned: false };
  return { tip: 'ok', aligned: true };
}

/** Conta quadros alinhados e parados; `ready` = pode tirar a foto sozinho. */
export function createSteadyTracker(frames: number = FACE_GUIDE.steadyFrames, maxMove: number = FACE_GUIDE.steadyMaxMove) {
  let last: Pt | null = null;
  let count = 0;
  return {
    push(aligned: boolean, center: Pt | null): { ready: boolean; progress: number } {
      if (!aligned || !center) {
        last = null;
        count = 0;
        return { ready: false, progress: 0 };
      }
      if (last && Math.hypot(center.x - last.x, center.y - last.y) > maxMove) count = 0;
      last = center;
      count = Math.min(count + 1, frames);
      return { ready: count >= frames, progress: count / frames };
    },
    reset() {
      last = null;
      count = 0;
    },
  };
}

/**
 * Heurística de óculos: armação = bordas horizontais fortes na faixa entre os olhos (ponte) comparada a uma
 * faixa da bochecha. `gray` é luminância 0–255 (linha a linha), olhos em pixels. Retorna 0–1.
 * É só uma dica (pede "tire os óculos"); nunca bloqueia a foto.
 */
export function glassesScore(gray: ArrayLike<number>, width: number, height: number, rightEye: Pt, leftEye: Pt): number {
  const d = Math.hypot(leftEye.x - rightEye.x, leftEye.y - rightEye.y);
  if (!(d > 8)) return 0;
  const mx = (rightEye.x + leftEye.x) / 2;
  const my = (rightEye.y + leftEye.y) / 2;
  const band = (x0: number, x1: number, y0: number, y1: number) => {
    let sum = 0;
    let n = 0;
    const xa = Math.max(0, Math.floor(x0));
    const xb = Math.min(width - 1, Math.ceil(x1));
    const ya = Math.max(0, Math.floor(y0));
    const yb = Math.min(height - 2, Math.ceil(y1));
    for (let y = ya; y <= yb; y++) {
      for (let x = xa; x <= xb; x++) {
        sum += Math.abs(gray[(y + 1) * width + x] - gray[y * width + x]);
        n++;
      }
    }
    return n ? sum / n : 0;
  };
  const bridge = band(mx - 0.22 * d, mx + 0.22 * d, my - 0.15 * d, my + 0.05 * d);
  const cheek = band(Math.min(rightEye.x, leftEye.x), Math.max(rightEye.x, leftEye.x), my + 0.35 * d, my + 0.5 * d);
  const ratio = bridge / (cheek + 1);
  return Math.max(0, Math.min(1, (ratio - 1.4) / 1.6));
}

/** Brilho médio e fração estourada numa caixa (pixels) da luminância. */
export function regionStats(gray: ArrayLike<number>, width: number, height: number, box: Box): { brightness: number; overexposed: number } {
  const x0 = Math.max(0, Math.floor(box.x));
  const y0 = Math.max(0, Math.floor(box.y));
  const x1 = Math.min(width - 1, Math.ceil(box.x + box.w));
  const y1 = Math.min(height - 1, Math.ceil(box.y + box.h));
  let sum = 0;
  let over = 0;
  let n = 0;
  for (let y = y0; y <= y1; y += 2) {
    for (let x = x0; x <= x1; x += 2) {
      const v = gray[y * width + x];
      sum += v;
      if (v > 245) over++;
      n++;
    }
  }
  return n ? { brightness: sum / n, overexposed: over / n } : { brightness: 0, overexposed: 0 };
}

/** RGBA → luminância (Rec. 601), para os cálculos acima. Não muda a foto (é uma cópia só para medir). */
export function toGray(rgba: ArrayLike<number>, width: number, height: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = (rgba[i] * 299 + rgba[i + 1] * 587 + rgba[i + 2] * 114) / 1000;
  return out;
}
