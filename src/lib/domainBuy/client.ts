// Compra de domínio pelo Vertal Chat / Vibe Code / builder ("compro o domínio pra você").
// Fala com a rota do creative-router (tool "domain_buy"). Nada de cartão passa por aqui: o número fica no Stripe
// Elements (cofre de cartões do Vertal Dev, função `wallet`); aqui passam só o domínio, o selo do pedido e o "Aprovar".
import { supabase } from '@/integrations/supabase/client';

export type DomainBuySurface = 'chat' | 'code' | 'builder';
export type BuyLang = 'pt' | 'en' | 'es';

export interface OfferOption {
  domain: string;
  available: boolean | null;
  amountMinor: number | null;
  renewalMinor: number | null;
  currency: string;
}

export interface DomainBuyOffer {
  v: 1;
  asked: string | null;
  suggested: string | null;
  options: OfferOption[];
  /** Moeda do país do cliente (ISO 4217) ou USD. */
  currency: string;
  lang: BuyLang;
  sandbox: boolean;
  guideUrl: string | null;
  projectName: string | null;
  locale?: string;
  country?: string | null;
  currencyNote?: string | null;
}

export interface OrderCard {
  domain: string;
  years: number;
  amountMinor: number;
  currency: string;
  renewalMinor: number | null;
  autoRenew: boolean;
  registrant: { name: string; email: string };
  card: { brand: string; last4: string };
  sandbox: boolean;
  locale?: string;
  country?: string | null;
  currencyNote?: string | null;
}

export type DomainBuyReply = Record<string, unknown> & { ok?: boolean; status?: string; error?: string; message?: string };

/** Chama a porta do servidor. Erros HTTP voltam como { ok:false, error, message } (nunca lança). */
export async function callDomainBuy(surface: DomainBuySurface, payload: Record<string, unknown>): Promise<DomainBuyReply> {
  const { data, error } = await supabase.functions.invoke('creative-router', { body: { tool: 'domain_buy', domain_buy: { surface, locale: browserLocale(), timeZone: browserTimeZone(), ...payload } } });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    try {
      const body = ctx && typeof ctx.json === 'function' ? await ctx.clone().json() : null;
      if (body && typeof body === 'object') return { ok: false, ...(body as Record<string, unknown>) } as DomainBuyReply;
    } catch { /* corpo não-JSON */ }
    return { ok: false, error: 'unavailable' };
  }
  return (data ?? { ok: false, error: 'unavailable' }) as DomainBuyReply;
}

/** Fuso do navegador: ajuda o servidor a achar o país (moeda) quando o IP não vem no pedido. */
export function browserTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

/** Locale do navegador (só formata o valor; a MOEDA vem do país, no servidor). */
export function browserLocale(): string | undefined {
  return typeof navigator !== 'undefined' && navigator.language ? navigator.language : undefined;
}

export function guessLang(): BuyLang {
  const l = (typeof navigator !== 'undefined' ? navigator.language : 'pt-BR').toLowerCase();
  return l.startsWith('es') ? 'es' : l.startsWith('en') ? 'en' : 'pt';
}
