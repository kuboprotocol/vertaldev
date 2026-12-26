// Página do celular do "KYC no celular" (/k/:token). Sem login: o link curto (uso único, ~10 min, preso à
// sessão do Navigator) é a credencial e só o primeiro aparelho que abre vale.
// - Fornecedor com link oficial "continuar no celular" (Unico, idwall, Onfido, Veriff, Sumsub, Persona, Jumio…):
//   botão para o link DELE + "Terminei".
// - Upload comum de arquivo no site: selfie (oval + dicas) / documento (retângulo + bordas) ou "Escolher do
//   celular"; mostra exatamente o que vai e só envia no toque. O arquivo vai direto para o campo do site.
// - Etapa só com câmera ao vivo e sem link do fornecedor: "Abrir o site neste celular" + "Terminei".
// Nunca simula câmera no navegador remoto. Visual sóbrio (Hallmark, claro, sem efeitos).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { KYC_LIMITS, isKycLang, kycLang, type KycLang } from '../../supabase/functions/_shared/kycHandoff';
import { kycTexts, type KycTexts } from '@/lib/kyc/i18n';
import { phoneFinish, phoneOpen, phoneUpload, type KycPhoneView } from '@/lib/kyc/client';
import { shrinkToLimit } from '@/lib/kyc/capture';
import { isPdfBlob, pdfFirstPageToJpeg, photoName } from '@/lib/kyc/pdfToPhoto';
import { KycCamera } from '@/components/kyc/KycCamera';

type ErrKey = keyof KycTexts['errors'];
type Slot = KycPhoneView['uploadSlots'][number];

const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,application/pdf';

function errKey(e: string | undefined): ErrKey {
  const known: ErrKey[] = ['expired', 'used_elsewhere', 'invalid_link', 'ended', 'too_large', 'type', 'no_file_input', 'live_camera_only', 'needs_photo', 'page_changed'];
  if (e === 'mismatch') return 'type';
  return (known as string[]).includes(String(e)) ? (e as ErrKey) : 'generic';
}

/** Host da página, ou null (o texto de cada idioma diz "o site" / "the site" / "el sitio"). */
function hostLabel(url: string | null): string | null {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, '') : null;
  } catch {
    return null;
  }
}

export default function KycPhonePage() {
  const { token = '' } = useParams<{ token: string }>();
  const [view, setView] = useState<KycPhoneView | null>(null);
  const [error, setError] = useState<ErrKey | null>(null);
  const [busy, setBusy] = useState(false);
  const [camera, setCamera] = useState<{ slot: Slot; mode: 'selfie' | 'document' } | null>(null);
  const [review, setReview] = useState<{ slot: Slot; blob: Blob; name: string; url: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Idioma: o gravado com a passagem (o da conversa no computador). O do aparelho só enquanto a resposta não chega.
  const [linkLang, setLinkLang] = useState<KycLang | null>(null);
  const lang = view?.lang ?? linkLang ?? kycLang(typeof navigator !== 'undefined' ? navigator.language : null);
  const t = kycTexts(lang);
  useEffect(() => {
    document.documentElement.lang = lang === 'pt' ? 'pt-BR' : lang;
  }, [lang]);

  useEffect(() => {
    document.title = 'Vertal';
    const meta = document.createElement('meta');
    meta.name = 'robots';
    meta.content = 'noindex';
    document.head.appendChild(meta);
    return () => meta.remove();
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      const res = await phoneOpen(token);
      if (!alive) return;
      if (isKycLang(res.lang)) setLinkLang(res.lang);
      if (res.view) setView(res.view);
      if (!res.ok) setError(errKey(res.error));
    })();
    return () => {
      alive = false;
    };
  }, [token]);

  useEffect(() => () => { if (review) URL.revokeObjectURL(review.url); }, [review]);

  const ended = !!view && ['done', 'cancelled', 'expired', 'failed'].includes(view.status);
  const site = useMemo(() => hostLabel(view?.pageUrl ?? view?.vendorPhoneUrl ?? null), [view]);

  const startReview = useCallback((slot: Slot, blob: Blob, name: string) => {
    setCamera(null);
    if (isPdfBlob(blob) && slot.photoOnly) {
      // O site só aceita foto (ex.: X): a 1ª página do PDF vira JPEG aqui no celular; a pessoa confere antes de enviar.
      setBusy(true);
      void pdfFirstPageToJpeg(blob).then((jpg) => {
        setBusy(false);
        if (!jpg) {
          setError('needs_photo');
          return;
        }
        setNotice(t.pdfConverted);
        setReview({ slot, blob: jpg, name: photoName(name), url: URL.createObjectURL(jpg) });
      });
      return;
    }
    setReview({ slot, blob, name, url: URL.createObjectURL(blob) });
  }, [t.pdfConverted]);

  const send = async (blob: Blob) => {
    if (!review) return;
    setBusy(true);
    let res = await phoneUpload(token, blob, { slot: review.slot.slot, side: review.slot.side, name: review.name });
    if (!res.ok && res.error === 'page_changed' && res.view && res.mimeFits?.length === 1) {
      // A página do site mudou: o link já foi re-armado para o campo novo; reenvia uma vez para ele.
      const next = res.view.uploadSlots.find((s) => s.slot === res.mimeFits![0]);
      if (next && !(isPdfBlob(blob) && next.photoOnly)) {
        setView(res.view);
        res = await phoneUpload(token, blob, { slot: next.slot, side: next.side, name: review.name });
        if (res.ok) setNotice(t.pageChangedResent);
      }
    }
    setBusy(false);
    if (res.view) setView(res.view);
    if (!res.ok) {
      setError(errKey(res.error));
      if (res.error === 'needs_photo' || res.error === 'page_changed') setReview(null);
      return;
    }
    setReview(null);
    setError(null);
    setNotice((n) => (n === t.pageChangedResent ? n : t.sentOk));
  };

  const finish = async (op: 'done' | 'cancel') => {
    setBusy(true);
    const res = await phoneFinish(token, op);
    setBusy(false);
    if (res.view) setView(res.view);
    if (!res.ok) setError(errKey(res.error));
  };

  const onCameraError = useCallback((k: 'camera_denied' | 'camera_missing') => {
    setCamera(null);
    setError(k);
  }, []);

  return (
    <main className="min-h-[100dvh] bg-[#f7f7f5] px-5 py-8 text-neutral-900" data-testid="kyc-phone-page">
      <div className="mx-auto max-w-md space-y-5">
        <header className="space-y-1">
          <p className="text-xs font-medium uppercase tracking-[0.14em] text-neutral-500">Vertal</p>
          <h1 className="text-2xl font-semibold tracking-tight">{t.phoneTitle}</h1>
          {view && !ended && <p className="text-[15px] leading-relaxed text-neutral-700">{t.phoneIntro[view.kind]}</p>}
        </header>

        {error && <p className="rounded-xl border border-neutral-300 bg-white px-4 py-3 text-sm" role="alert" data-testid="kyc-phone-error">{t.errors[error]}</p>}
        {notice && !error && <p className="rounded-xl bg-white px-4 py-3 text-sm" role="status">{notice}</p>}

        {view && ended && (
          <section className="rounded-2xl bg-white p-5 text-[15px]" data-testid="kyc-phone-ended">
            <p>{view.status === 'done' ? t.allDone : t.status[view.status]}</p>
            <p className="mt-2 text-sm text-neutral-500">{t.closeTab}</p>
          </section>
        )}

        {view && !ended && camera && (
          <KycCamera mode={camera.mode} t={t} onError={onCameraError} onCapture={(b) => startReview(camera.slot, b, camera.mode === 'selfie' ? 'selfie' : `documento-${camera.slot.side}`)} />
        )}

        {view && !ended && review && (
          <ReviewPanel t={t} site={site} review={review} busy={busy} onSend={send} onRetake={() => setReview(null)} onReplace={(b) => startReview(review.slot, b, review.name)} />
        )}

        {view && !ended && !camera && !review && (
          <section className="space-y-4">
            {view.vendorPhoneUrl && (
              <div className="space-y-2 rounded-2xl bg-white p-5">
                <a href={view.vendorPhoneUrl} target="_blank" rel="noopener noreferrer" className="block rounded-full bg-neutral-900 px-5 py-3 text-center text-[15px] font-medium text-white" data-testid="kyc-vendor-link">
                  {t.phoneVendorButton(view.vendor?.name ?? site)}
                </a>
                <p className="text-sm text-neutral-600">{t.phoneVendorThen}</p>
              </div>
            )}
            {!view.vendorPhoneUrl && view.liveCameraOnly && view.pageUrl && (
              <div className="space-y-2 rounded-2xl bg-white p-5">
                <a href={view.pageUrl} target="_blank" rel="noopener noreferrer" className="block rounded-full bg-neutral-900 px-5 py-3 text-center text-[15px] font-medium text-white" data-testid="kyc-site-link">
                  {t.phoneSiteButton}
                </a>
                <p className="text-sm text-neutral-600">{t.phoneSiteThen}</p>
              </div>
            )}
            {!view.liveCameraOnly && view.uploadSlots.map((slot) => {
              const sent = view.sent.some((s) => s.slot === slot.slot);
              const selfie = slot.side === 'selfie' || view.kind === 'selfie';
              return (
                <div key={slot.slot} className="space-y-3 rounded-2xl bg-white p-5" data-testid={`kyc-slot-${slot.slot}`}>
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="text-[15px] font-semibold">{slot.label || t.phoneSlot[slot.side]}</h2>
                    {sent && <span className="text-xs text-neutral-500">{t.phoneSent}</span>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="rounded-full bg-neutral-900 px-4 py-2 text-sm font-medium text-white" onClick={() => { setError(null); setNotice(null); setCamera({ slot, mode: selfie ? 'selfie' : 'document' }); }}>
                      {selfie ? t.phoneTakeSelfie : t.phoneTakePhoto}
                    </button>
                    <label className="cursor-pointer rounded-full border border-neutral-300 px-4 py-2 text-sm">
                      {t.phoneChoose}
                      <input
                        type="file"
                        accept={ACCEPT}
                        className="sr-only"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) { setError(null); setNotice(null); startReview(slot, f, f.name); }
                        }}
                      />
                    </label>
                  </div>
                </div>
              );
            })}
            <div className="flex gap-2 pt-1">
              <button type="button" disabled={busy} onClick={() => void finish('done')} className="flex-1 rounded-full bg-neutral-900 px-5 py-3 text-[15px] font-medium text-white disabled:opacity-50" data-testid="kyc-done">
                {t.phoneDoneButton}
              </button>
              <button type="button" disabled={busy} onClick={() => void finish('cancel')} className="rounded-full px-5 py-3 text-[15px] text-neutral-600" data-testid="kyc-cancel-phone">
                {t.phoneCancelButton}
              </button>
            </div>
          </section>
        )}
        <p className="text-xs leading-relaxed text-neutral-500">{t.cardPrivacy}</p>
      </div>
    </main>
  );
}

function ReviewPanel({ t, site, review, busy, onSend, onRetake, onReplace }: {
  t: KycTexts; site: string; review: { blob: Blob; url: string; name: string }; busy: boolean;
  onSend: (b: Blob) => void; onRetake: () => void; onReplace: (b: Blob) => void;
}) {
  const tooBig = review.blob.size > KYC_LIMITS.maxFileBytes;
  const isPdf = review.blob.type === 'application/pdf';
  const [shrinking, setShrinking] = useState(false);
  return (
    <section className="space-y-3 rounded-2xl bg-white p-5" data-testid="kyc-review">
      <h2 className="text-[15px] font-semibold">{t.reviewTitle}</h2>
      {isPdf
        ? <p className="rounded-xl bg-neutral-100 px-3 py-6 text-center text-sm">{review.name}</p>
        : <img src={review.url} alt={t.reviewTitle} className="max-h-[50vh] w-full rounded-xl object-contain" />}
      <p className="text-sm text-neutral-600">{t.reviewBody(site)}</p>
      {tooBig && <p className="text-sm text-neutral-800" role="alert">{t.reviewTooBig((review.blob.size / 1024 / 1024).toFixed(1))}</p>}
      <div className="flex flex-wrap gap-2">
        {!tooBig && (
          <button type="button" disabled={busy} onClick={() => onSend(review.blob)} className="rounded-full bg-neutral-900 px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50" data-testid="kyc-send">
            {busy ? t.sending : t.reviewSend}
          </button>
        )}
        {tooBig && !isPdf && (
          <button
            type="button"
            disabled={busy || shrinking}
            onClick={async () => {
              setShrinking(true);
              const small = await shrinkToLimit(review.blob);
              setShrinking(false);
              // A pessoa vê a versão menor antes de enviar.
              if (small) onReplace(small);
            }}
            className="rounded-full bg-neutral-900 px-5 py-2.5 text-sm font-medium text-white disabled:opacity-50"
          >
            {t.reviewShrink}
          </button>
        )}
        <button type="button" disabled={busy} onClick={onRetake} className="rounded-full border border-neutral-300 px-5 py-2.5 text-sm">
          {t.reviewRetake}
        </button>
      </div>
    </section>
  );
}
