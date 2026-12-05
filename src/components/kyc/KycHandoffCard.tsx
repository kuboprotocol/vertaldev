// Cartão "Continuar no celular" (dentro do cartão ao vivo do Navigator, no Vertal Chat e no Vibe Code).
// Desenho sóbrio (Hallmark): uma superfície, texto curto, um botão principal. QR + link curto de uso único.
import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Smartphone } from 'lucide-react';
import type { KycOwnerHandoff } from '@/lib/kyc/client';
import { kycTexts } from '@/lib/kyc/i18n';

interface Props {
  handoff: KycOwnerHandoff;
  link: string | null;
  onCancel: () => void | Promise<void>;
  /** Para teste: agora em ms. */
  now?: () => number;
}

export function isLikelyPhone(ua: string = typeof navigator !== 'undefined' ? navigator.userAgent : ''): boolean {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
}

const LIVE = new Set(['waiting', 'opened', 'applied']);

export function KycHandoffCard({ handoff, link, onCancel, now = Date.now }: Props) {
  const t = kycTexts(handoff.lang);
  const [clock, setClock] = useState(now());
  const [copied, setCopied] = useState(false);
  const live = LIVE.has(handoff.status);
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setClock(now()), 1_000);
    return () => clearInterval(id);
  }, [live, now]);
  const left = Math.max(0, Math.floor((handoff.linkExpiresAt - clock) / 1000));
  const phone = isLikelyPhone();

  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1_800);
    } catch { /* sem permissão de área de transferência */ }
  };

  return (
    <section
      className="rounded-xl border border-border/70 bg-background/80 p-3 text-xs"
      data-testid="kyc-handoff-card"
      data-status={handoff.status}
      aria-label={t.cardTitle}
      aria-live="polite"
      data-sentry-mask
    >
      <header className="mb-2 flex items-center gap-2">
        <Smartphone className="h-4 w-4 text-foreground/80" aria-hidden />
        <h3 className="text-[13px] font-semibold tracking-tight text-foreground">{t.cardTitle}</h3>
      </header>

      {live ? (
        <>
          <p className="text-foreground/90">{t.cardWhy[handoff.kind]}</p>
          {handoff.vendor && handoff.hasVendorLink && <p className="mt-1 text-muted-foreground">{t.cardVendorNote(handoff.vendor.name)}</p>}
          {handoff.liveCameraOnly && !handoff.hasVendorLink && <p className="mt-1 text-muted-foreground">{t.cardLiveOnly}</p>}
          {link && (
            <div className="mt-3 flex flex-col items-center gap-3 sm:flex-row sm:items-start">
              {!phone && (
                <div className="rounded-lg bg-white p-2" data-testid="kyc-qr">
                  <QRCodeSVG value={link} size={132} level="M" marginSize={0} />
                </div>
              )}
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                {!phone && <p className="text-muted-foreground">{t.cardScan}</p>}
                <p className="break-all font-mono text-[11px] text-foreground/80" data-testid="kyc-link">{link.replace(/^https?:\/\//, '')}</p>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-md bg-foreground px-3 py-1.5 text-[12px] font-medium text-background hover:opacity-90"
                    data-testid="kyc-open-here"
                  >
                    {t.cardOpenHere}
                  </a>
                  <button type="button" onClick={copy} className="rounded-md border border-border px-3 py-1.5 text-[12px] hover:bg-secondary">
                    {copied ? t.cardCopied : t.cardCopy}
                  </button>
                  <button type="button" onClick={() => void onCancel()} className="rounded-md px-3 py-1.5 text-[12px] text-muted-foreground hover:text-foreground" data-testid="kyc-cancel">
                    {t.cardCancel}
                  </button>
                </div>
                <p className="text-[11px] text-muted-foreground">{t.cardExpiresIn(Math.floor(left / 60), left % 60)}</p>
              </div>
            </div>
          )}
          <p className="mt-2 text-[11px] text-foreground/70" data-testid="kyc-status">
            {t.status[handoff.status]}
            {handoff.files.length > 0 ? ` · ${t.statusFiles(handoff.files.length)}` : ''}
          </p>
          <p className="mt-1 text-[10px] text-muted-foreground">{t.cardPrivacy}</p>
        </>
      ) : (
        <p className="text-foreground/90" data-testid="kyc-status">
          {handoff.reason === 'run_stopped' ? t.statusRunStopped : t.status[handoff.status]}
          {handoff.status === 'done' && handoff.files.length > 0 ? ` · ${t.statusFiles(handoff.files.length)}` : ''}
        </p>
      )}
    </section>
  );
}
