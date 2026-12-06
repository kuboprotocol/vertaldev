// Continuação do KYC no celular (05/12/2026, conta do Laércio — só atrás das flags dele):
//  1. "Open https://… and upload a photo of my ID" abria o cartão de compra de domínio (não o Navigator).
//  2. Textos do painel do Navigator só em português.
//  3. Recusar um formulário mostrava "Ação de pagamento recusada." (rótulo errado e sem idioma).
//  4. Resumo final depois de Recusar vinha em português num chat em inglês.
// Fora da flag tudo fica exatamente como antes (testado abaixo).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { asksAboutDomain, wantsNavigatorAction } from '../../supabase/functions/_shared/navigatorIntentRouting';
import { domainBuyIntent } from '../../supabase/functions/_shared/vertalDomainBuy/edge';
import { checkPersonaV21Turn, detectIntent, finishPersonaV21Turn, isDomainPurchase } from '../../supabase/functions/_shared/vertalPersonaV21';
import { finishPersonaV3Turn, personaV3ResultsLangLine } from '../../supabase/functions/_shared/vertalPersonaV3';
import { describeNavigatorEvent, navigatorStepLines } from '@/lib/navigator/describe';
import { navText } from '@/lib/navigator/navText';
import { __resetNavigatorI18n, navigatorReplyLangLine, navUiLang, setNavigatorI18n } from '@/lib/navigator/navLang';
import { __resetKycChatLang, setKycChatLang } from '@/lib/kyc/chatLang';
import { NAV_STATUS_LABEL, approvalCopy } from '@/components/navigator/navigatorUi';
import type { NavigatorState } from '@/lib/navigator/store';

vi.mock('@/lib/navigator/client', () => ({
  callNavigator: vi.fn(async () => ({ ok: true })),
  navigatorAudioUrl: vi.fn(),
  navigatorUserId: vi.fn(async () => null),
  pauseNavigatorMedia: vi.fn(),
}));

const URL = 'https://8000-i7eiyyfasa5k4x9fvy6wz.vertalrun.com';
const EN_OPEN = `Open ${URL} and upload a photo of my ID on this test page`;
const PT_OPEN = `Abra ${URL} e envie a foto do meu documento nessa página de teste`;
const ES_OPEN = `Abre ${URL} y sube una foto de mi documento en esta página de prueba`;

beforeEach(() => {
  __resetKycChatLang();
  __resetNavigatorI18n();
  localStorage.removeItem('vertal-ui-lang');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('1. link → Navigator; cartão de domínio só para comprar/registrar/consultar', () => {
  it('abrir/agir num link (pt/en/es) é Navigator, não domínio', () => {
    for (const m of [EN_OPEN, PT_OPEN, ES_OPEN, 'Go to vertalrun.com and log in', `Visit ${URL} and fill out the form`]) {
      expect(wantsNavigatorAction(m), m).toBe(true);
      expect(asksAboutDomain(m), m).toBe(false);
      expect(domainBuyIntent(m, '', { strict: true }), m).toBeNull();
    }
  });
  it('pergunta de domínio de verdade (pt/en/es) abre o cartão', () => {
    for (const m of [
      'is vertaltest123.com available?', 'o domínio vertaltest123.com está disponível?', '¿está disponible vertaltest123.com?',
      'buy vertaltest123.com for me', 'quero comprar o domínio vertaltest123.com.br', 'cómprame el dominio vertaltest123.com',
      'registre vertaltest123.dev', 'check the domain vertaltest123.com',
    ]) {
      expect(asksAboutDomain(m), m).toBe(true);
      expect(domainBuyIntent(m, '', { strict: true }), m).toEqual({ kind: 'offer' });
    }
  });
  it('link + pergunta explícita de domínio no mesmo pedido: ainda é domínio', () => {
    expect(asksAboutDomain('open vertal.dev and check if the domain vertaltest123.com is available')).toBe(true);
  });
  it('pedido de criar app de domínios e conversa comum: nem um nem outro', () => {
    expect(asksAboutDomain('cria um app pra comprar domínios')).toBe(false);
    expect(asksAboutDomain("what's the weather in São Paulo?")).toBe(false);
  });
  it('estrito: "page" em inglês não é "pagar"; sem a flag, o detector de sempre fica igual', () => {
    expect(detectIntent(EN_OPEN, { strict: true })).toBe('other');
    expect(detectIntent('buy vertaltest123.com', { strict: true })).toBe('purchase');
    expect(detectIntent('pague a conta de luz', { strict: true })).toBe('purchase');
    // fora da flag: comportamento antigo intocado (inclusive o falso positivo)
    expect(detectIntent(EN_OPEN)).toBe('purchase');
    expect(isDomainPurchase(EN_OPEN)).toBe(true);
    expect(domainBuyIntent(EN_OPEN, '')).toEqual({ kind: 'offer' });
  });
  it('v2.1/v3 estritos não colam preço/"go ahead" de compra no pedido do Navigator', () => {
    const reply = 'Opening the page and uploading the photo now.';
    const v21 = finishPersonaV21Turn({ lastUserText: EN_OPEN, reply, actions: [], strict: true });
    expect(v21.reply).toBe(reply);
    expect(checkPersonaV21Turn({ lastUserText: EN_OPEN, reply, actions: [], strict: true }).issues).not.toContain('purchase_no_price');
    expect(finishPersonaV3Turn({ lastUserText: EN_OPEN, reply, actions: [], strict: true }).fixes).not.toContain('domain_price');
    // sem a flag: igual antes
    expect(finishPersonaV21Turn({ lastUserText: EN_OPEN, reply, actions: [] }).reply).not.toBe(reply);
  });
  it('creative-router e vibe-code-agent: estrito só com as flags (persona v3 / KYC)', () => {
    const cr = readFileSync('supabase/functions/creative-router/index.ts', 'utf8');
    expect(cr).toMatch(/const strictRouting = personaV3On \|\| kycAllowed\(loadKycConfig\(Deno\.env\.toObject\(\)\), user\.id\);/);
    expect(cr).toMatch(/messages: all, strictRouting \}/);
    const va = readFileSync('supabase/functions/vibe-code-agent/index.ts', 'utf8');
    expect(va).toMatch(/strictRouting: personaV3User \|\| kycAllowed\(loadKycConfig\(Deno\.env\.toObject\(\)\), userId\)/);
  });
});

describe('2. painel do Navigator no idioma da conversa (só com a flag)', () => {
  it('flag desligada: textos de sempre, mesmo com conversa em inglês', () => {
    setKycChatLang('en');
    expect(navUiLang()).toBeNull();
    expect(navText(null).status.running).toBe('Trabalhando…');
    expect(navText(null).status).toEqual(NAV_STATUS_LABEL);
    expect(navText(null).steps).toBe('Passos do agente');
  });
  it('flag ligada: conversa → conta → navegador → pt-BR', () => {
    setNavigatorI18n(true);
    vi.spyOn(window.navigator, 'language', 'get').mockReturnValue('pt-BR');
    setKycChatLang('en');
    expect(navUiLang()).toBe('en');
    setKycChatLang('pt');
    expect(navUiLang()).toBe('pt');
    __resetKycChatLang();
    localStorage.setItem('vertal-ui-lang', 'es');
    expect(navUiLang()).toBe('es');
  });
  it('en/es têm todas as chaves do pt', () => {
    const keys = (o: object) => Object.keys(o).sort();
    expect(keys(navText('en'))).toEqual(keys(navText('pt')));
    expect(keys(navText('es'))).toEqual(keys(navText('pt')));
    expect(navText('en').status.running).toBe('Working…');
    expect(navText('es').steps).toBe('Pasos del agente');
  });
  it('controles, passos e som renderizam em inglês numa conversa em inglês; português numa em português', async () => {
    const { NavigatorControls, NavigatorStepList, NavigatorLiveFrame } = await import('@/components/navigator/NavigatorParts');
    const nav = { sessionId: 's1', takeover: false, busy: false, liveViewUrl: null, controlUrl: null, screenshot: null, url: null } as unknown as NavigatorState;
    setNavigatorI18n(true);
    act(() => setKycChatLang('en'));
    const { rerender } = render(<><NavigatorControls nav={nav} compact /><NavigatorStepList events={[]} /><NavigatorLiveFrame nav={nav} compact /></>);
    expect(screen.getByText(/Take control/)).toBeTruthy();
    expect(screen.getByText(/Close \(keeps the login\)/)).toBeTruthy();
    expect(screen.getByLabelText('Agent steps')).toBeTruthy();
    expect(screen.getByText('The agent steps show up here.')).toBeTruthy();
    expect(screen.getByText('Sound:')).toBeTruthy();
    act(() => setKycChatLang('pt'));
    rerender(<><NavigatorControls nav={nav} compact /><NavigatorStepList events={[]} /><NavigatorLiveFrame nav={nav} compact /></>);
    expect(screen.getByText(/Assumir controle/)).toBeTruthy();
    expect(screen.getByLabelText('Passos do agente')).toBeTruthy();
    expect(screen.getByText('Som:')).toBeTruthy();
  });
  it('flag desligada: renderiza exatamente em português', async () => {
    const { NavigatorControls } = await import('@/components/navigator/NavigatorParts');
    const nav = { sessionId: 's1', takeover: false, busy: false } as unknown as NavigatorState;
    setKycChatLang('en');
    render(<NavigatorControls nav={nav} compact />);
    expect(screen.getByText(/Assumir controle/)).toBeTruthy();
    expect(screen.getByText(/Fechar \(salva o login\)/)).toBeTruthy();
  });
  it('o chat liga o painel com a mesma flag do KYC (useKycChatLangSync)', () => {
    const src = readFileSync('src/lib/kyc/useKycChatLang.ts', 'utf8');
    expect(src).toMatch(/const on = kycHandoffClientAllowed\(user\?\.id\);/);
    expect(src).toMatch(/useEffect\(\(\) => \{ setNavigatorI18n\(on\); \}, \[on\]\);/);
  });
});

describe('3. recusa: rótulo certo por tipo de ação, no idioma', () => {
  const write = { seq: 1, ts: 1, type: 'approval_denied', action: 'click', target: 'Submit', category: 'write' };
  const pay = { seq: 2, ts: 2, type: 'approval_denied', action: 'click', target: 'Pay' };
  it('sem flag: linha de sempre (nada muda para os outros usuários)', () => {
    expect(describeNavigatorEvent(write)).toBe('Ação de pagamento recusada.');
    expect(describeNavigatorEvent(pay)).toBe('Ação de pagamento recusada.');
    expect(describeNavigatorEvent({ seq: 3, ts: 3, type: 'step', n: 1, goal: 'abrir' })).toBe('Passo 1: abrir');
  });
  it('com flag: formulário × pagamento, em pt/en/es', () => {
    expect(describeNavigatorEvent(write, 'en')).toBe('Form submission/confirmation declined: nothing was sent.');
    expect(describeNavigatorEvent(write, 'pt')).toBe('Envio/confirmação recusado: nada foi enviado.');
    expect(describeNavigatorEvent(write, 'es')).toBe('Envío/confirmación del formulario rechazado: no se envió nada.');
    expect(describeNavigatorEvent(pay, 'en')).toBe('Payment action declined.');
    expect(describeNavigatorEvent(pay, 'pt')).toBe('Ação de pagamento recusada.');
    expect(describeNavigatorEvent(pay, 'es')).toBe('Acción de pago rechazada.');
    expect(navigatorStepLines([{ seq: 1, ts: 1, type: 'step', n: 2, goal: 'open the page' }, write], 10, 'en').map((l) => l.text))
      .toEqual(['Form submission/confirmation declined: nothing was sent.', 'Step 2: open the page']);
  });
  it('navd já manda category "write" na recusa do formulário (sem rebuild do template)', () => {
    const py = readFileSync('infra/vertal-browser/navd.py', 'utf8');
    expect(py).toMatch(/S\.emit\("approval_denied", action=name, target=target\[:200\], category="write"\)/);
  });
  it('cartão de aprovação de pagamento também tem en/es (pt igual)', () => {
    expect(approvalCopy({}, 'en').title).toBe('Approve payment action?');
    expect(approvalCopy({}, 'es').rejectLabel).toBe('Rechazar');
    expect(approvalCopy({}).title).toBe('Aprovar ação de pagamento?');
    expect(approvalCopy({}, 'pt').title).toBe('Aprovar ação de pagamento?');
  });
});

describe('4. resumo final no idioma da conversa', () => {
  it('linha de idioma no fim dos resultados (servidor, v3): en/es; pt e links não mudam', () => {
    expect(personaV3ResultsLangLine(EN_OPEN)).toMatch(/INGLÊS/);
    expect(personaV3ResultsLangLine('Sube la foto de mi documento, por favor')).toMatch(/ESPANHOL/);
    expect(personaV3ResultsLangLine(PT_OPEN)).toBe('');
    expect(personaV3ResultsLangLine(undefined)).toBe('');
  });
  it('creative-router: só com a v3 e só depois de ferramentas', () => {
    const cr = readFileSync('supabase/functions/creative-router/index.ts', 'utf8');
    expect(cr).toMatch(/if \(personaV3On && results\.length\) \{/);
    expect(cr).toMatch(/personaV3ResultsLangLine\(/);
  });
  it('recusa: frase de "nada foi feito" no idioma da conversa', () => {
    const out = finishPersonaV3Turn({
      lastUserText: EN_OPEN, reply: 'Parei antes de enviar.', actions: [],
      toolResults: [{ tool: 'navigator', ok: false, summary: 'O usuário NÃO aprovou esta ação (envio/confirmação). status: declined' }],
      strict: true,
    });
    expect(out.reply).not.toMatch(/Parei/);
  });
  it('cliente (flag): dica de idioma no resultado do Navigator; pt/off = nada', () => {
    expect(navigatorReplyLangLine('en')).toMatch(/INGLÊS/);
    expect(navigatorReplyLangLine('es')).toMatch(/ESPANHOL/);
    expect(navigatorReplyLangLine('pt')).toBe('');
    expect(navigatorReplyLangLine(null)).toBe('');
  });
});
