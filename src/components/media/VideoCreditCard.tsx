// VIDEO_FREE_DAILY / VIDEO_DAILY_CHARGED: cartão antes de gerar o vídeo (preço, saldo, vídeo do dia cobrado em créditos, recarga). Texto neutro.
import { videoQuoteLine, type VideoLang, type VideoQuote } from '@/lib/media/videoQuote';

const T = {
  pt: { make: 'Gerar vídeo', daily: 'Seu vídeo do dia', credits: 'créditos', recharge: 'Recarregar créditos', cancel: 'Agora não', title: 'Antes de gerar o vídeo' },
  en: { make: 'Make video', daily: 'Your video of the day', credits: 'credits', recharge: 'Top up credits', cancel: 'Not now', title: 'Before making the video' },
  es: { make: 'Generar video', daily: 'Tu video del día', credits: 'créditos', recharge: 'Recargar créditos', cancel: 'Ahora no', title: 'Antes de generar el video' },
};

export function VideoCreditCard({ quote, lang, onConfirm, onCancel, busy }: { quote: VideoQuote; lang: VideoLang; onConfirm?: () => void; onCancel?: () => void; busy?: boolean }) {
  const t = T[lang];
  return (
    <div role="status" data-testid="video-credit-card" className="rounded-xl border border-white/10 bg-white/[0.04] p-3 text-sm text-white/85">
      <p className="mb-1 font-medium text-white">{t.title}</p>
      <p>{videoQuoteLine(lang, quote)}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {quote.enough && onConfirm && (
          <button type="button" disabled={busy} onClick={onConfirm} className="rounded-lg bg-white px-3 py-1.5 font-medium text-black disabled:opacity-50">
            {`${quote.daily ? t.daily : t.make} · ${quote.cost} ${t.credits}`}
          </button>
        )}
        {(!quote.enough || quote.low_balance || quote.advise_short) && (
          <a href={quote.recharge_url} target="_blank" rel="noopener noreferrer" className="rounded-lg border border-white/20 px-3 py-1.5 font-medium text-white hover:bg-white/10">
            {t.recharge}
          </a>
        )}
        {onCancel && (
          <button type="button" onClick={onCancel} className="rounded-lg px-3 py-1.5 text-white/60 hover:text-white">
            {t.cancel}
          </button>
        )}
      </div>
    </div>
  );
}
