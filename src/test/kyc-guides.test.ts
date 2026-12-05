// KYC no celular — guias da câmera (selfie e documento), puros. Nada aqui altera a imagem.
import { describe, expect, it } from 'vitest';
import { createSteadyTracker, evaluateFace, glassesScore, regionStats, toGray, type FaceObs } from '@/lib/kyc/faceGuide';
import { createDocSteady, evaluateDocument, guideRect, measureDocument } from '@/lib/kyc/docGuide';
import { normalizeFaces } from '@/lib/kyc/faceDetector';

const face = (over: Partial<FaceObs> = {}): FaceObs => ({
  box: { x: 0.3, y: 0.2, w: 0.4, h: 0.5 },
  rightEye: { x: 0.42, y: 0.38 }, leftEye: { x: 0.58, y: 0.38 }, nose: { x: 0.5, y: 0.45 }, score: 0.95,
  ...over,
});
const frame = (faces: FaceObs[], extra: Partial<{ brightness: number; overexposed: number; glasses: number }> = {}) => ({ faces, brightness: 130, overexposed: 0, ...extra });

describe('dicas da selfie', () => {
  it('rosto centralizado, bem iluminado e de frente = ok', () => {
    expect(evaluateFace(frame([face()]))).toEqual({ tip: 'ok', aligned: true });
  });
  it.each([
    ['no_face', frame([])],
    ['many_faces', frame([face(), face()])],
    ['center', frame([face({ box: { x: 0.6, y: 0.2, w: 0.4, h: 0.5 } })])],
    ['closer', frame([face({ box: { x: 0.4, y: 0.35, w: 0.2, h: 0.2 } })])],
    ['farther', frame([face({ box: { x: 0.2, y: 0.1, w: 0.6, h: 0.7 } })])],
    ['more_light', frame([face()], { brightness: 40 })],
    ['too_bright', frame([face()], { overexposed: 0.5 })],
    ['look_camera', frame([face({ nose: { x: 0.56, y: 0.45 } })])],
    ['look_camera', frame([face({ leftEye: { x: 0.58, y: 0.46 } })])],
    ['remove_glasses', frame([face()], { glasses: 0.9 })],
  ])('%s', (tip, f) => {
    const r = evaluateFace(f);
    expect(r.tip).toBe(tip);
    expect(r.aligned).toBe(false);
  });
  it('rosto com pouca confiança é ignorado', () => {
    expect(evaluateFace(frame([face({ score: 0.2 })])).tip).toBe('no_face');
  });
  it('tira sozinha só depois de vários quadros alinhados e parados', () => {
    const t = createSteadyTracker(5, 0.01);
    for (let i = 0; i < 4; i++) expect(t.push(true, { x: 0.5, y: 0.45 }).ready).toBe(false);
    expect(t.push(true, { x: 0.5, y: 0.45 }).ready).toBe(true);
    expect(t.push(true, { x: 0.6, y: 0.45 }).ready).toBe(false); // mexeu: recomeça
    expect(t.push(false, { x: 0.6, y: 0.45 }).progress).toBe(0);
  });
  it('heurística de óculos: armação na ponte do nariz sobe a nota', () => {
    const w = 100;
    const h = 100;
    const g = new Uint8ClampedArray(w * h).fill(128);
    expect(glassesScore(g, w, h, { x: 40, y: 50 }, { x: 60, y: 50 })).toBe(0);
    for (let x = 30; x <= 70; x++) g[48 * w + x] = 20;
    expect(glassesScore(g, w, h, { x: 40, y: 50 }, { x: 60, y: 50 })).toBeGreaterThan(0.6);
  });
  it('luz da região e conversão para cinza', () => {
    const rgba = new Uint8ClampedArray(4 * 4 * 4).fill(255);
    const gray = toGray(rgba, 4, 4);
    expect(gray[0]).toBe(255);
    expect(regionStats(gray, 4, 4, { x: 0, y: 0, w: 4, h: 4 })).toEqual({ brightness: 255, overexposed: 1 });
  });
  it('MediaPipe → coordenadas normalizadas', () => {
    const [f] = normalizeFaces([{ boundingBox: { originX: 64, originY: 36, width: 128, height: 72 }, keypoints: [{ x: 0.4, y: 0.4 }, { x: 0.6, y: 0.4 }, { x: 0.5, y: 0.5 }], categories: [{ score: 0.9 }] }], 640, 360);
    expect(f.box).toEqual({ x: 0.1, y: 0.1, w: 0.2, h: 0.2 });
    expect(f.rightEye).toEqual({ x: 0.4, y: 0.4 });
    expect(f.score).toBe(0.9);
  });
});

function docImage(opts: { bg: number; card?: number; texture?: boolean; w?: number; h?: number }) {
  const w = opts.w ?? 320;
  const h = opts.h ?? 240;
  const g = new Uint8ClampedArray(w * h).fill(opts.bg);
  const r = guideRect(w, h);
  if (opts.card !== undefined) {
    for (let y = r.y; y < r.y + r.h; y++) {
      for (let x = r.x; x < r.x + r.w; x++) {
        const tex = opts.texture && ((Math.floor(x / 2) + Math.floor(y / 2)) % 2 === 0) ? 40 : 0;
        g[y * w + x] = opts.card - tex;
      }
    }
  }
  return { g, w, h, r };
}

describe('dicas do documento', () => {
  it('documento claro, com bordas e texto nítido = ok', () => {
    const { g, w, h, r } = docImage({ bg: 30, card: 235, texture: true });
    expect(evaluateDocument(measureDocument(g, w, h, r))).toEqual({ tip: 'ok', aligned: true });
  });
  it('sem documento = encaixe o documento', () => {
    const { g, w, h, r } = docImage({ bg: 120 });
    expect(evaluateDocument(measureDocument(g, w, h, r)).tip).toBe('fit_document');
  });
  it('escuro = mais luz', () => {
    const { g, w, h, r } = docImage({ bg: 10, card: 40, texture: true });
    expect(evaluateDocument(measureDocument(g, w, h, r)).tip).toBe('more_light');
  });
  it('liso/borrado = imagem tremida', () => {
    const { g, w, h, r } = docImage({ bg: 30, card: 200 });
    expect(evaluateDocument(measureDocument(g, w, h, r)).tip).toBe('blurry');
  });
  it('reflexo forte', () => {
    const { g, w, h, r } = docImage({ bg: 30, card: 255 });
    expect(evaluateDocument(measureDocument(g, w, h, r)).tip).toBe('too_bright');
  });
  it('retângulo guia na proporção do cartão ID-1 e auto-captura com quadros seguidos', () => {
    const r = guideRect(320, 240);
    expect(r.w / r.h).toBeCloseTo(85.6 / 54, 1);
    const s = createDocSteady(3);
    expect(s.push(true).ready).toBe(false);
    expect(s.push(true).ready).toBe(false);
    expect(s.push(true).ready).toBe(true);
    expect(s.push(false).ready).toBe(false);
  });
});
