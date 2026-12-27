// KYC no celular — flag do cliente e cartão "Continuar no celular".
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { kycHandoffBuildEnabled, kycHandoffClientAllowed } from '@/lib/kyc/flags';
import { KYC_TEXTS } from '@/lib/kyc/i18n';
import { KycHandoffCard } from '@/components/kyc/KycHandoffCard';
import { KycNavigatorSlot, showKycHandoff } from '@/components/kyc/KycNavigatorSlot';
import type { KycOwnerHandoff } from '@/lib/kyc/client';

const LAERCIO = '5441b397-7be8-44fc-87e8-8057fdb79a0e';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('flag do cliente', () => {
  it('desligada sem VITE_VERTAL_KYC_HANDOFF', () => {
    expect(kycHandoffBuildEnabled({})).toBe(false);
    expect(kycHandoffClientAllowed(LAERCIO, {})).toBe(false);
  });
  it('lista vazia = só o Laércio; "*" = todos', () => {
    expect(kycHandoffClientAllowed(LAERCIO, { VITE_VERTAL_KYC_HANDOFF: 'true' })).toBe(true);
    expect(kycHandoffClientAllowed('outro', { VITE_VERTAL_KYC_HANDOFF: 'true' })).toBe(false);
    expect(kycHandoffClientAllowed('outro', { VITE_VERTAL_KYC_HANDOFF: 'true', VITE_VERTAL_KYC_HANDOFF_USER_IDS: '*' })).toBe(true);
  });
  it('build de produção: aberto para todos ("*", decisão do Laércio 27/12/2026 com os posts pelo navegador)', async () => {
    const { readFileSync } = await import('node:fs');
    const env = readFileSync('.env.production', 'utf8');
    expect(env).toMatch(/^VITE_VERTAL_KYC_HANDOFF=(true|false)$/m);
    expect(env).toMatch(/^VITE_VERTAL_KYC_HANDOFF_USER_IDS=\*$/m);
  });
});

describe('textos', () => {
  it('pt, en e es têm as mesmas chaves', () => {
    const keys = (o: object) => Object.keys(o).sort();
    expect(keys(KYC_TEXTS.en)).toEqual(keys(KYC_TEXTS.pt));
    expect(keys(KYC_TEXTS.es)).toEqual(keys(KYC_TEXTS.pt));
    expect(keys(KYC_TEXTS.en.face)).toEqual(keys(KYC_TEXTS.pt.face));
    expect(keys(KYC_TEXTS.es.doc)).toEqual(keys(KYC_TEXTS.pt.doc));
    expect(keys(KYC_TEXTS.es.errors)).toEqual(keys(KYC_TEXTS.pt.errors));
  });
  it('sem jargão de IA nem nome de motor', () => {
    const all = JSON.stringify(KYC_TEXTS);
    expect(all).not.toMatch(/\b(IA|AI|GPT|Gemini|DeepSeek|OpenRouter|MediaPipe|modelo)\b/);
  });
});

const handoff = (over: Partial<KycOwnerHandoff> = {}): KycOwnerHandoff => ({
  id: 'AAAAAAAAAAAAAAAA', sessionId: '22222222-2222-4222-8222-222222222222', status: 'waiting', kind: 'document', vendor: null,
  hasVendorLink: false, uploadSlots: [{ slot: 0, label: 'Frente', accept: 'image/*', side: 'front' }], liveCameraOnly: false,
  lang: 'pt', linkExpiresAt: Date.now() + 9 * 60_000, reason: null, updatedAt: Date.now(), files: [], ...over,
});

describe('cartão "Continuar no celular"', () => {
  const LINK = 'https://vertal.dev/k/AAAAAAAAAAAAAAAABBBBBBBBBBBBBBBB';
  it('mostra QR, link curto, "Abrir aqui" e cancelar', () => {
    const onCancel = vi.fn();
    render(<KycHandoffCard handoff={handoff()} link={LINK} onCancel={onCancel} />);
    expect(screen.getByText('Continuar no celular')).toBeInTheDocument();
    expect(screen.getByTestId('kyc-qr')).toBeInTheDocument();
    expect(screen.getByTestId('kyc-link').textContent).toBe('vertal.dev/k/AAAAAAAAAAAAAAAABBBBBBBBBBBBBBBB');
    const open = screen.getByTestId('kyc-open-here');
    expect(open.getAttribute('href')).toBe(LINK);
    expect(open.getAttribute('rel')).toContain('noopener');
    fireEvent.click(screen.getByTestId('kyc-cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/nunca é simulada/)).toBeInTheDocument();
  });
  it('fornecedor com link oficial e etapa só com câmera ao vivo', () => {
    render(<KycHandoffCard handoff={handoff({ vendor: { id: 'veriff', name: 'Veriff' }, hasVendorLink: true, kind: 'liveness', liveCameraOnly: true, uploadSlots: [] })} link={LINK} onCancel={() => undefined} />);
    expect(screen.getByText(/A verificação é da Veriff/)).toBeInTheDocument();
    expect(screen.getByText(/prova de vida/)).toBeInTheDocument();
  });
  it('fim claro, sem link nem spinner', () => {
    render(<KycHandoffCard handoff={handoff({ status: 'expired' })} link={null} onCancel={() => undefined} />);
    expect(screen.getByTestId('kyc-status').textContent).toMatch(/expirou/);
    expect(screen.queryByTestId('kyc-open-here')).toBeNull();
  });
  it('em inglês quando o idioma do usuário é inglês', () => {
    render(<KycHandoffCard handoff={handoff({ lang: 'en' })} link={LINK} onCancel={() => undefined} />);
    expect(screen.getByText('Continue on your phone')).toBeInTheDocument();
  });
  it('fim de passagem some depois de alguns minutos', () => {
    const now = Date.now();
    expect(showKycHandoff({ status: 'waiting', updatedAt: 0 }, now)).toBe(true);
    expect(showKycHandoff({ status: 'done', updatedAt: now - 1_000 }, now)).toBe(true);
    expect(showKycHandoff({ status: 'done', updatedAt: now - 10 * 60_000 }, now)).toBe(false);
    expect(showKycHandoff(null, now)).toBe(false);
  });
});

describe('KycNavigatorSlot (inerte com a flag desligada)', () => {
  it('não renderiza nada e não chama a rede', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const { container } = render(<KycNavigatorSlot sessionId="22222222-2222-4222-8222-222222222222" agentStatus="running" />);
    expect(container.innerHTML).toBe('');
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
