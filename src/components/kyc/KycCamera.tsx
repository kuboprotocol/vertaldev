// Câmera do PRÓPRIO aparelho para a selfie (frontal, oval, dicas do MediaPipe) e para o documento
// (traseira, retângulo, bordas). Tira sozinha quando alinhado e parado; "Tirar agora" sempre disponível.
// Nada de filtro/retoque: a foto é o quadro da câmera (captureVideoFrame). O espelho é só na prévia (CSS).
import { useEffect, useRef, useState } from 'react';
import type { KycTexts } from '@/lib/kyc/i18n';
import { captureVideoFrame, sampleFrame } from '@/lib/kyc/capture';
import { createSteadyTracker, DEFAULT_OVAL, evaluateFace, glassesScore, regionStats, toGray, type FaceTip } from '@/lib/kyc/faceGuide';
import { createDocSteady, evaluateDocument, guideRect, measureDocument, type DocTip } from '@/lib/kyc/docGuide';
import { loadFaceDetector, type FaceDetectorHandle } from '@/lib/kyc/faceDetector';

interface Props {
  mode: 'selfie' | 'document';
  t: KycTexts;
  onCapture: (blob: Blob) => void;
  onError: (key: 'camera_denied' | 'camera_missing') => void;
}

export function KycCamera({ mode, t, onCapture, onError }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const sampleRef = useRef<HTMLCanvasElement | null>(null);
  const [ready, setReady] = useState(false);
  const [tip, setTip] = useState<FaceTip | DocTip>(mode === 'selfie' ? 'no_face' : 'fit_document');
  const [progress, setProgress] = useState(0);
  const taken = useRef(false);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let detector: FaceDetectorHandle | null = null;
    let alive = true;
    const faceSteady = createSteadyTracker();
    const docSteady = createDocSteady();
    let glassesRun = 0;
    sampleRef.current ??= document.createElement('canvas');

    const take = async () => {
      if (taken.current || !videoRef.current) return;
      taken.current = true;
      const blob = await captureVideoFrame(videoRef.current);
      if (blob) onCapture(blob);
      else taken.current = false;
    };

    const loop = () => {
      if (!alive) return;
      const v = videoRef.current;
      const c = sampleRef.current;
      if (v && c && v.readyState >= 2 && !taken.current) {
        const s = sampleFrame(v, c);
        if (s) {
          const gray = toGray(s.rgba, s.w, s.h);
          if (mode === 'selfie') {
            const faces = detector ? detector.detect(v, performance.now()) : [];
            const f = faces[0];
            const box = f ? { x: f.box.x * s.w, y: f.box.y * s.h, w: f.box.w * s.w, h: f.box.h * s.h } : { x: 0, y: 0, w: s.w, h: s.h };
            const st = regionStats(gray, s.w, s.h, box);
            let glasses = 0;
            if (f?.rightEye && f.leftEye) {
              const g = glassesScore(gray, s.w, s.h, { x: f.rightEye.x * s.w, y: f.rightEye.y * s.h }, { x: f.leftEye.x * s.w, y: f.leftEye.y * s.h });
              glassesRun = g >= 0.6 ? glassesRun + 1 : 0;
              glasses = glassesRun >= 15 ? g : 0; // só depois de vários quadros seguidos
            }
            const r = evaluateFace({ faces, brightness: st.brightness, overexposed: st.overexposed, glasses }, DEFAULT_OVAL);
            const center = f ? { x: f.box.x + f.box.w / 2, y: f.box.y + f.box.h / 2 } : null;
            const sd = faceSteady.push(r.aligned, center);
            setTip(r.aligned && !sd.ready ? 'hold_still' : r.tip);
            setProgress(sd.progress);
            if (sd.ready) void take();
          } else {
            const m = measureDocument(gray, s.w, s.h, guideRect(s.w, s.h));
            const r = evaluateDocument(m);
            const sd = docSteady.push(r.aligned);
            setTip(r.aligned && !sd.ready ? 'hold_still' : r.tip);
            setProgress(sd.progress);
            if (sd.ready) void take();
          }
        }
      }
      raf = requestAnimationFrame(loop);
    };

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: mode === 'selfie' ? 'user' : { ideal: 'environment' }, width: { ideal: mode === 'selfie' ? 1280 : 1920 }, height: { ideal: mode === 'selfie' ? 720 : 1080 } },
          audio: false,
        });
      } catch (e) {
        const name = (e as { name?: string })?.name ?? '';
        onError(name === 'NotFoundError' || name === 'OverconstrainedError' ? 'camera_missing' : 'camera_denied');
        return;
      }
      if (!alive || !videoRef.current) {
        stream.getTracks().forEach((tr) => tr.stop());
        return;
      }
      videoRef.current.srcObject = stream;
      await videoRef.current.play().catch(() => undefined);
      setReady(true);
      if (mode === 'selfie') detector = await loadFaceDetector().catch(() => null);
      raf = requestAnimationFrame(loop);
    })();

    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      detector?.close();
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [mode, onCapture, onError]);

  const tipText = mode === 'selfie' ? t.face[tip as FaceTip] : t.doc[tip as DocTip];
  const good = tip === 'ok' || tip === 'hold_still';
  return (
    <div className="space-y-3" data-testid={`kyc-camera-${mode}`}>
      <div className="relative mx-auto aspect-[3/4] w-full max-w-sm overflow-hidden rounded-2xl bg-black">
        <video
          ref={videoRef}
          playsInline
          muted
          className={`h-full w-full object-cover ${mode === 'selfie' ? '-scale-x-100' : ''}`}
          aria-label={mode === 'selfie' ? t.phoneTakeSelfie : t.phoneTakePhoto}
        />
        {mode === 'selfie' ? (
          <div
            aria-hidden
            className={`pointer-events-none absolute rounded-[50%] border-2 transition-colors ${good ? 'border-white' : 'border-white/50'}`}
            style={{ left: `${(DEFAULT_OVAL.cx - DEFAULT_OVAL.rx) * 100}%`, top: `${(DEFAULT_OVAL.cy - DEFAULT_OVAL.ry) * 100}%`, width: `${DEFAULT_OVAL.rx * 200}%`, height: `${DEFAULT_OVAL.ry * 200}%`, boxShadow: '0 0 0 9999px rgba(0,0,0,0.45)' }}
          />
        ) : (
          <div aria-hidden className={`pointer-events-none absolute inset-x-[9%] top-1/2 aspect-[85.6/54] -translate-y-1/2 rounded-xl border-2 transition-colors ${good ? 'border-white' : 'border-white/50'}`} style={{ boxShadow: '0 0 0 9999px rgba(0,0,0,0.45)' }} />
        )}
        <div className="absolute inset-x-0 bottom-0 p-3">
          <p className="rounded-full bg-black/60 px-3 py-1.5 text-center text-sm font-medium text-white" role="status" aria-live="polite" data-testid="kyc-tip">
            {ready ? tipText : t.cameraLoading}
          </p>
          {progress > 0 && <div className="mx-auto mt-2 h-0.5 w-24 overflow-hidden rounded bg-white/30"><div className="h-full bg-white" style={{ width: `${Math.round(progress * 100)}%` }} /></div>}
        </div>
      </div>
      <p className="text-center text-xs text-neutral-500">{t.noRetouch}</p>
      <button
        type="button"
        disabled={!ready}
        onClick={async () => {
          if (!videoRef.current || taken.current) return;
          taken.current = true;
          const blob = await captureVideoFrame(videoRef.current);
          if (blob) onCapture(blob);
          else taken.current = false;
        }}
        className="mx-auto block rounded-full border border-neutral-300 px-5 py-2 text-sm text-neutral-800 disabled:opacity-40"
      >
        {t.captureNow}
      </button>
    </div>
  );
}
