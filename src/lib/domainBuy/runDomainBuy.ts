// Ação "domain_buy" do Vertal Chat (fica fora de runAction.ts: lá entra só o "case").
// Não cobra nada: só abre o cartão. A cobrança acontece no servidor, depois do toque do cliente em "Aprovar".
import { openDomainBuy } from './store';
import type { BuyLang, DomainBuyOffer } from './client';

export type DomainBuyAction = { tool: 'domain_buy'; op: 'offer' | 'prepare'; offer?: unknown; domain?: string; lang?: string };

const LANGS: BuyLang[] = ['pt', 'en', 'es'];

export async function runDomainBuyAction(action: DomainBuyAction): Promise<{ result: { tool: string; ok: boolean; summary: string }; error?: string }> {
  const lang = (LANGS.includes(action.lang as BuyLang) ? action.lang : 'pt') as BuyLang;
  const offer = action.offer as DomainBuyOffer | undefined;
  if (action.op === 'offer' && offer && Array.isArray(offer.options)) {
    openDomainBuy({ op: 'offer', offer });
    return { result: { tool: 'domain_buy', ok: true, summary: `Cartão de compra aberto (${offer.suggested ?? 'sem nome livre'}). Nada foi cobrado.` } };
  }
  if (action.op === 'prepare' && typeof action.domain === 'string' && action.domain) {
    openDomainBuy({ op: 'prepare', domain: action.domain, lang });
    return { result: { tool: 'domain_buy', ok: true, summary: `Pedido de ${action.domain} aberto para aprovação. Nada foi cobrado.` } };
  }
  return { result: { tool: 'domain_buy', ok: false, summary: 'Pedido de domínio inválido.' }, error: 'Pedido de domínio inválido.' };
}

const ACTION_LABEL: Record<BuyLang, { prepare: string; offer: string }> = {
  pt: { prepare: 'Preparando o pedido do domínio (você aprova antes)', offer: 'Conferindo o domínio e o preço' },
  en: { prepare: 'Preparing the domain order (you approve first)', offer: 'Checking the domain and price' },
  es: { prepare: 'Preparando el pedido del dominio (tú apruebas antes)', offer: 'Revisando el dominio y el precio' },
};

/**
 * Linha de status do chat. uiLang = idioma da conversa só com a flag (navUiLang); null/ausente = português de sempre.
 * Com a flag, vale o idioma do próprio pedido (o servidor detectou) e, sem ele, o da conversa.
 */
export function domainBuyActionLabel(action: DomainBuyAction, uiLang?: BuyLang | null): string {
  const own = (LANGS.includes(action.lang as BuyLang) ? action.lang : (action.offer as DomainBuyOffer | undefined)?.lang) as BuyLang | undefined;
  const lang: BuyLang = uiLang ? (own && LANGS.includes(own) ? own : uiLang) : 'pt';
  const t = ACTION_LABEL[lang] ?? ACTION_LABEL.pt;
  return action.op === 'prepare' ? t.prepare : t.offer;
}
