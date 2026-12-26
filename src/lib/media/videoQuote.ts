// VIDEO_FREE_DAILY (cliente): pergunta o preço antes de gerar e lê o erro estruturado "insufficient_credits".
// Mesma regra/textos do servidor (supabase/functions/_shared/media/videoFree.ts).
import { type VideoLang, type VideoQuote, videoQuoteLine } from '../../../supabase/functions/_shared/media/videoFree';

export type { VideoQuote, VideoLang };
export { videoQuoteLine };

export interface InsufficientCredits {
  error: 'insufficient_credits';
  needed: number;
  balance: number;
  missing: number;
  recharge_url: string;
  free_today_available?: boolean;
  free_resets_at?: string;
  quote?: VideoQuote;
}

export function videoLang(raw?: string | null): VideoLang {
  const l = String(raw ?? (typeof navigator !== 'undefined' ? navigator.language : 'pt')).slice(0, 2).toLowerCase();
  return l === 'en' ? 'en' : l === 'es' ? 'es' : 'pt';
}

/** Cotação no vertal-code-ai. null = regra nova desligada para esta conta (segue o fluxo de antes). */
export async function fetchVideoQuote(url: string, token: string, seconds?: number, fetchImpl: typeof fetch = fetch): Promise<VideoQuote | null> {
  const r = await fetchImpl(url, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'video_quote', ...(seconds ? { seconds } : {}) }) });
  if (r.status === 404) return null;
  const d = await r.json().catch(() => null);
  if (!r.ok || !d?.ok) return null;
  return d as VideoQuote;
}

/** Quote equivalente a partir do erro 402 (para o mesmo cartão). */
export function quoteFromInsufficient(e: InsufficientCredits): VideoQuote {
  if (e.quote) return e.quote;
  return {
    ok: true, cost: e.needed, price: e.needed, balance: e.balance, enough: false, free: false,
    free_today_available: !!e.free_today_available, max_free_seconds: 10, seconds: 4, paid_user: false,
    needed: e.needed, missing: e.missing, low_balance: false, advise_short: true, recharge_url: e.recharge_url,
    free_resets_at: e.free_resets_at ?? '', reason: 'insufficient_credits', daily: false, blocked: null,
  };
}

export function isInsufficient(d: unknown): d is InsufficientCredits {
  return !!d && typeof d === 'object' && (d as { error?: string }).error === 'insufficient_credits' && typeof (d as { needed?: unknown }).needed === 'number';
}
