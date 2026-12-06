// KYC no celular — o idioma segue a CONVERSA (o idioma em que o usuário escreve), não o navegador.
// Bug do teste real (05/12): num navegador em inglês, com o chat em português, o cartão e a página do celular
// saíam em inglês.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import {
  KYC_STOP_TEXTS, isKycStopText, kycStopReasonOf, localizeKycStopText, pickKycLang,
} from '../../supabase/functions/_shared/kycHandoff';
import { kycLangFromUserTexts, kycLangOfText, noteKycChatMessages } from '@/lib/kyc/chatLangDetect';
import {
  KYC_APPROVAL_LANG_MS, __resetKycChatLang, kycChatLang, kycHandoffLang, kycRecentHandoffLang, kycSessionLang, noteKycSessionLang,
} from '@/lib/kyc/chatLang';
import { approvalCopy, writeDetailsCopy, WRITE_DETAILS_PT } from '@/components/navigator/navigatorUi';
import { KYC_TEXTS } from '@/lib/kyc/i18n';

const phoneOpen = vi.fn();
vi.mock('@/lib/kyc/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/kyc/client')>();
  return { ...real, phoneOpen: (...a: unknown[]) => phoneOpen(...a) };
});

const setBrowserLang = (l: string) => vi.spyOn(window.navigator, 'language', 'get').mockReturnValue(l);

beforeEach(() => {
  __resetKycChatLang();
  localStorage.removeItem('vertal-ui-lang');
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  phoneOpen.mockReset();
});

describe('ordem do idioma', () => {
  it('conversa → idioma salvo da conta → navegador → pt-BR', () => {
    expect(pickKycLang({ chat: 'pt', setting: 'en', browser: 'en-US' })).toBe('pt');
    expect(pickKycLang({ chat: null, setting: 'es', browser: 'en-US' })).toBe('es');
    expect(pickKycLang({ chat: null, setting: null, browser: 'en-US' })).toBe('en');
    expect(pickKycLang({})).toBe('pt');
    expect(pickKycLang({ chat: 'en', browser: 'pt-BR' })).toBe('en');
  });
});

describe('idioma em que o usuário escreve', () => {
  it('reconhece pt, en e es; mensagem curta ou link não decide', () => {
    expect(kycLangOfText('Envie a foto do meu documento nesta página de teste')).toBe('pt');
    expect(kycLangOfText('Upload a photo of my ID on this test page, please')).toBe('en');
    expect(kycLangOfText('Sube la foto de mi documento en esta página de prueba')).toBe('es');
    expect(kycLangOfText('ok')).toBeNull();
    expect(kycLangOfText('https://example.com/kyc')).toBeNull();
    expect(kycLangOfText('Open https://8000-abc.e2b.app and upload a photo of my ID')).toBe('en');
    expect(kycLangOfText('Abra https://8000-abc.e2b.app e envie a foto do meu documento')).toBe('pt');
  });
  it('vale a mensagem mais recente que dá para reconhecer', () => {
    expect(kycLangFromUserTexts(['Upload my ID photo on this page please', 'Abra a página e envie a foto do meu documento', 'ok'])).toBe('pt');
    expect(kycLangFromUserTexts(['Abra a página e envie a foto do meu documento', 'Now upload the photo of my ID on the page'])).toBe('en');
    expect(kycLangFromUserTexts(['ok', '👍'])).toBeNull();
  });
  it('português no chat + navegador em inglês → passagem em português', () => {
    setBrowserLang('en-US');
    noteKycChatMessages(['Envie a foto do meu documento nesta página de teste']);
    expect(kycChatLang()).toBe('pt');
    expect(kycHandoffLang()).toBe('pt');
  });
  it('inglês no chat (navegador em português) → passagem em inglês', () => {
    setBrowserLang('pt-BR');
    noteKycChatMessages(['Please upload a photo of my ID on this test page']);
    expect(kycHandoffLang()).toBe('en');
  });
  it('sem idioma da conversa: idioma salvo da conta, e só então o navegador', () => {
    setBrowserLang('en-US');
    expect(kycHandoffLang()).toBe('en');
    localStorage.setItem('vertal-ui-lang', 'pt-BR');
    expect(kycHandoffLang()).toBe('pt');
  });
  it('fica na aba (sessionStorage): vale depois de recarregar', () => {
    noteKycChatMessages(['Sube la foto de mi documento en esta página de prueba']);
    expect(sessionStorage.getItem('vertal-kyc-chat-lang')).toBe('es');
  });
  it('mensagem sem idioma reconhecível não apaga o idioma conhecido', () => {
    noteKycChatMessages(['Envie a foto do meu documento nesta página']);
    noteKycChatMessages(['ok']);
    expect(kycChatLang()).toBe('pt');
  });
});

describe('frases de fim do navd no idioma da conversa', () => {
  it('as frases pt são exatamente as do navd.py (kyc_stop_text)', () => {
    const py = readFileSync('infra/vertal-browser/navd.py', 'utf8');
    for (const [reason, phrase] of Object.entries(KYC_STOP_TEXTS.pt)) {
      if (reason === 'other') expect(py).toContain(`}.get(reason, "${phrase}")`);
      else expect(py).toContain(`"${reason}": "${phrase}"`);
    }
  });
  it('pt, en e es têm os mesmos motivos', () => {
    expect(Object.keys(KYC_STOP_TEXTS.en).sort()).toEqual(Object.keys(KYC_STOP_TEXTS.pt).sort());
    expect(Object.keys(KYC_STOP_TEXTS.es).sort()).toEqual(Object.keys(KYC_STOP_TEXTS.pt).sort());
  });
  it('troca a frase inteira (nada misturado); pt e texto comum ficam iguais', () => {
    for (const reason of Object.keys(KYC_STOP_TEXTS.pt) as Array<keyof typeof KYC_STOP_TEXTS.pt>) {
      const pt = KYC_STOP_TEXTS.pt[reason];
      expect(localizeKycStopText(pt, 'en')).toBe(KYC_STOP_TEXTS.en[reason]);
      expect(localizeKycStopText(pt, 'es')).toBe(KYC_STOP_TEXTS.es[reason]);
      expect(localizeKycStopText(pt, 'pt')).toBe(pt);
      expect(localizeKycStopText(pt, null)).toBe(pt);
      expect(kycStopReasonOf(KYC_STOP_TEXTS.en[reason])).toBe(reason);
    }
    expect(localizeKycStopText('Example Domain', 'en')).toBe('Example Domain');
    expect(localizeKycStopText('Parei de rolar a página.', 'en')).toBe('Parei de rolar a página.');
  });
  it('a trava "não repita" do chat reconhece a frase em en/es', () => {
    expect(isKycStopText(KYC_STOP_TEXTS.pt.cancelled)).toBe(true);
    expect(isKycStopText(KYC_STOP_TEXTS.en.expired)).toBe(true);
    expect(isKycStopText(KYC_STOP_TEXTS.es.field_loop)).toBe(true);
    expect(isKycStopText('I stopped scrolling.')).toBe(false);
  });
  it('sem passagem e sem idioma da conversa: nada muda no Navigator', () => {
    expect(kycSessionLang('s1')).toBeNull();
    expect(kycChatLang()).toBeNull();
    expect(kycRecentHandoffLang()).toBeNull();
  });
});

describe('aprovação de envio depois da passagem', () => {
  it('sem passagem recente: textos de sempre (pt)', () => {
    expect(approvalCopy({ category: 'write' })).toMatchObject({ isWrite: true, title: 'Aprovar envio/confirmação?', approveLabel: 'Aprovar e enviar' });
    expect(approvalCopy({ category: 'write' }, 'pt')).toEqual(approvalCopy({ category: 'write' }));
    expect(approvalCopy({})).toMatchObject({ isWrite: false, title: 'Aprovar ação de pagamento?' });
    // Continuação (PR #443): com idioma (flag/passagem), o cartão de pagamento também segue a conversa.
    expect(approvalCopy({}, 'en')).toMatchObject({ isWrite: false, title: 'Approve payment action?' });
    expect(writeDetailsCopy(null)).toBe(WRITE_DETAILS_PT);
  });
  it('passagem em inglês: aprovação inteira em inglês; some depois de 30 min', () => {
    const t0 = 1_000_000;
    noteKycSessionLang('sess', 'en', t0);
    expect(kycSessionLang('sess')).toBe('en');
    expect(kycRecentHandoffLang(t0 + 1000)).toBe('en');
    expect(approvalCopy({ category: 'write' }, 'en')).toMatchObject({ title: 'Approve sending/confirming?', approveLabel: 'Approve and send', rejectLabel: 'Decline', pageLabel: 'Page:' });
    expect(writeDetailsCopy('en').button).toBe('Button');
    expect(kycRecentHandoffLang(t0 + KYC_APPROVAL_LANG_MS + 1)).toBeNull();
  });
  it('es também, com as mesmas chaves', () => {
    expect(approvalCopy({ category: 'write' }, 'es')).toMatchObject({ title: '¿Aprobar envío/confirmación?', rejectLabel: 'Rechazar' });
    expect(Object.keys(writeDetailsCopy('es')).sort()).toEqual(Object.keys(WRITE_DETAILS_PT).sort());
  });
});

const view = (lang: 'pt' | 'en' | 'es') => ({
  status: 'opened', kind: 'document', vendor: null, vendorPhoneUrl: null, pageUrl: 'https://teste.example/kyc',
  uploadSlots: [{ slot: 0, label: '', side: 'front' }], liveCameraOnly: false, lang, linkExpiresAt: Date.now() + 9 * 60_000, sent: [],
});

async function renderPhone() {
  const { default: KycPhonePage } = await import('@/pages/KycPhonePage');
  return render(
    <MemoryRouter initialEntries={['/k/AAAAAAAAAAAAAAAABBBBBBBBBBBBBBBB']}>
      <Routes><Route path="/k/:token" element={<KycPhonePage />} /></Routes>
    </MemoryRouter>,
  );
}

describe('página do celular', () => {
  it('celular em inglês, conversa em português → página em português', async () => {
    setBrowserLang('en-US');
    phoneOpen.mockResolvedValue({ ok: true, view: view('pt') });
    await renderPhone();
    expect(await screen.findByText(KYC_TEXTS.pt.phoneIntro.document)).toBeTruthy();
    expect(screen.getByText(KYC_TEXTS.pt.phoneTitle)).toBeTruthy();
    expect(screen.queryByText(KYC_TEXTS.en.phoneTitle)).toBeNull();
    await waitFor(() => expect(document.documentElement.lang).toBe('pt-BR')); // o efeito do <html lang> roda depois do texto
  });
  it('conversa em inglês → página em inglês (celular em português)', async () => {
    setBrowserLang('pt-BR');
    phoneOpen.mockResolvedValue({ ok: true, view: view('en') });
    await renderPhone();
    expect(await screen.findByText(KYC_TEXTS.en.phoneIntro.document)).toBeTruthy();
    expect(screen.queryByText(KYC_TEXTS.pt.phoneTitle)).toBeNull();
    await waitFor(() => expect(document.documentElement.lang).toBe('en'));
  });
  it('erro sem view (aberto em outro aparelho) usa o idioma da passagem', async () => {
    setBrowserLang('en-US');
    phoneOpen.mockResolvedValue({ ok: false, error: 'used_elsewhere', lang: 'pt' });
    await renderPhone();
    expect(await screen.findByText(KYC_TEXTS.pt.errors.used_elsewhere)).toBeTruthy();
    expect(screen.getByText(KYC_TEXTS.pt.phoneTitle)).toBeTruthy();
  });
});
