// Guia da foto do documento (100% no aparelho): procura as 4 bordas do documento perto do retângulo da tela
// (gradiente forte numa faixa em volta de cada lado), mede nitidez (variância do Laplaciano), luz e reflexo,
// e diz quando dá para tirar sozinho. PURO e testado. Só mede; a foto sai como a câmera captou.

export type DocTip = 'fit_document' | 'closer' | 'more_light' | 'too_bright' | 'blurry' | 'hold_still' | 'ok';

export interface Rect { x: number; y: number; w: number; h: number }

export interface DocMeasure {
  /** Força da borda achada em cada lado (topo, direita, baixo, esquerda), média do gradiente 0–255. */
  sides: [number, number, number, number];
  /** Onde a borda foi achada, de -1 (bem para dentro) a 1 (bem para fora) da linha do retângulo. */
  offsets: [number, number, number, number];
  sharpness: number;
  brightness: number;
  glare: number;
}

export const DOC_GUIDE = {
  /** Faixa de busca em volta de cada lado, em fração do lado. */
  band: 0.12,
  minEdge: 22,
  minSharpness: 45,
  minBrightness: 60,
  maxGlare: 0.06,
  /** Todas as bordas achadas para dentro além disto = documento pequeno demais. */
  insideOffset: -0.55,
  steadyFrames: 8,
} as const;

/** Mede as bordas e a qualidade dentro do retângulo guia. `gray` = luminância 0–255. */
export function measureDocument(gray: ArrayLike<number>, width: number, height: number, rect: Rect): DocMeasure {
  const px = (x: number, y: number) => gray[Math.max(0, Math.min(height - 1, y)) * width + Math.max(0, Math.min(width - 1, x))];
  const bandY = Math.max(2, Math.round(rect.h * DOC_GUIDE.band));
  const bandX = Math.max(2, Math.round(rect.w * DOC_GUIDE.band));
  const step = 2;
  // Linha horizontal y: média de |I(y+1)-I(y-1)| entre x0..x1.
  const hLine = (y: number) => {
    let s = 0;
    let n = 0;
    for (let x = Math.round(rect.x + rect.w * 0.1); x <= rect.x + rect.w * 0.9; x += step) {
      s += Math.abs(px(x, y + 1) - px(x, y - 1));
      n++;
    }
    return n ? s / n : 0;
  };
  const vLine = (x: number) => {
    let s = 0;
    let n = 0;
    for (let y = Math.round(rect.y + rect.h * 0.1); y <= rect.y + rect.h * 0.9; y += step) {
      s += Math.abs(px(x + 1, y) - px(x - 1, y));
      n++;
    }
    return n ? s / n : 0;
  };
  const best = (line: (v: number) => number, center: number, band: number, outward: 1 | -1) => {
    let bestV = 0;
    let bestOff = 0;
    for (let d = -band; d <= band; d++) {
      const v = line(Math.round(center + d));
      if (v > bestV) {
        bestV = v;
        bestOff = (d / band) * outward;
      }
    }
    return [bestV, bestOff] as const;
  };
  const top = best(hLine, rect.y, bandY, -1);
  const bottom = best(hLine, rect.y + rect.h, bandY, 1);
  const left = best(vLine, rect.x, bandX, -1);
  const right = best(vLine, rect.x + rect.w, bandX, 1);

  // Nitidez e luz no miolo (amostrado).
  let lapSum = 0;
  let lapSq = 0;
  let lumSum = 0;
  let glare = 0;
  let n = 0;
  const x0 = Math.round(rect.x + rect.w * 0.15);
  const x1 = Math.round(rect.x + rect.w * 0.85);
  const y0 = Math.round(rect.y + rect.h * 0.15);
  const y1 = Math.round(rect.y + rect.h * 0.85);
  for (let y = y0; y <= y1; y += 3) {
    for (let x = x0; x <= x1; x += 3) {
      const c = px(x, y);
      const lap = px(x - 1, y) + px(x + 1, y) + px(x, y - 1) + px(x, y + 1) - 4 * c;
      lapSum += lap;
      lapSq += lap * lap;
      lumSum += c;
      if (c > 250) glare++;
      n++;
    }
  }
  const mean = n ? lapSum / n : 0;
  return {
    sides: [top[0], right[0], bottom[0], left[0]],
    offsets: [top[1], right[1], bottom[1], left[1]],
    sharpness: n ? lapSq / n - mean * mean : 0,
    brightness: n ? lumSum / n : 0,
    glare: n ? glare / n : 0,
  };
}

export function evaluateDocument(m: DocMeasure): { tip: DocTip; aligned: boolean } {
  if (m.brightness < DOC_GUIDE.minBrightness) return { tip: 'more_light', aligned: false };
  if (m.glare > DOC_GUIDE.maxGlare) return { tip: 'too_bright', aligned: false };
  if (Math.min(...m.sides) < DOC_GUIDE.minEdge) return { tip: 'fit_document', aligned: false };
  if (m.offsets.every((o) => o < DOC_GUIDE.insideOffset)) return { tip: 'closer', aligned: false };
  if (m.sharpness < DOC_GUIDE.minSharpness) return { tip: 'blurry', aligned: false };
  return { tip: 'ok', aligned: true };
}

/** Quadros seguidos com o documento alinhado. */
export function createDocSteady(frames: number = DOC_GUIDE.steadyFrames) {
  let count = 0;
  return {
    push(aligned: boolean): { ready: boolean; progress: number } {
      count = aligned ? Math.min(count + 1, frames) : 0;
      return { ready: count >= frames, progress: count / frames };
    },
    reset() {
      count = 0;
    },
  };
}

/** Retângulo guia (proporção de cartão ID-1, 85,6 × 54 mm) centrado no quadro. */
export function guideRect(width: number, height: number, ratio = 85.6 / 54, fill = 0.82): Rect {
  let w = width * fill;
  let h = w / ratio;
  if (h > height * fill) {
    h = height * fill;
    w = h * ratio;
  }
  return { x: Math.round((width - w) / 2), y: Math.round((height - h) / 2), w: Math.round(w), h: Math.round(h) };
}
