// KYC no celular, continuação 2 (05/12/2026, só nas flags do Laércio):
//  1. Resumo final do agente do Navigator no idioma da conversa (navd ganhou "lang"; o Worker só manda com a flag).
//  2. Linha de status do chat (Navigator e compra de domínio) no idioma da conversa.
// Fora da flag tudo fica exatamente como antes.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetNavigatorI18n, navigatorActionLabel, navUiLang, setNavigatorI18n } from '@/lib/navigator/navLang';
import { __resetKycChatLang, setKycChatLang } from '@/lib/kyc/chatLang';
import { domainBuyActionLabel } from '@/lib/domainBuy/runDomainBuy';

beforeEach(() => {
  __resetKycChatLang();
  __resetNavigatorI18n();
  localStorage.removeItem('vertal-ui-lang');
});
afterEach(() => vi.restoreAllMocks());

describe('status line (Navigator)', () => {
  it('flag off: same Portuguese text as always', () => {
    expect(navUiLang()).toBeNull();
    expect(navigatorActionLabel('task', navUiLang())).toBe('Navegando no site (você acompanha ao vivo)');
    expect(navigatorActionLabel('open', null)).toBe('Abrindo o navegador na nuvem');
    expect(navigatorActionLabel('stop', null)).toBe('Fechando o navegador (salvando o login)');
  });
  it('flag on + EN/ES chat: localized', () => {
    setNavigatorI18n(true);
    setKycChatLang('en');
    expect(navigatorActionLabel('task', navUiLang())).toBe('Browsing the site (watch it live)');
    setKycChatLang('es');
    expect(navigatorActionLabel('task', navUiLang())).toBe('Navegando en el sitio (lo ves en vivo)');
  });
});

describe('status line (domain buy)', () => {
  it('flag off: Portuguese, even with an EN order', () => {
    expect(domainBuyActionLabel({ tool: 'domain_buy', op: 'offer' })).toBe('Conferindo o domínio e o preço');
    expect(domainBuyActionLabel({ tool: 'domain_buy', op: 'prepare', domain: 'x.com', lang: 'en' }, null)).toBe('Preparando o pedido do domínio (você aprova antes)');
  });
  it('flag on: order language first, then chat language', () => {
    expect(domainBuyActionLabel({ tool: 'domain_buy', op: 'prepare', domain: 'x.com', lang: 'en' }, 'pt')).toBe('Preparing the domain order (you approve first)');
    expect(domainBuyActionLabel({ tool: 'domain_buy', op: 'offer', offer: { lang: 'es' } }, 'en')).toBe('Revisando el dominio y el precio');
    expect(domainBuyActionLabel({ tool: 'domain_buy', op: 'offer' }, 'en')).toBe('Checking the domain and price');
  });
});
