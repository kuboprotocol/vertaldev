// KYC no celular — regressões do teste real de 05/12/2026 (conta do Laércio):
// 1) depois do upload pelo celular o agente apagava o arquivo (navd: infra/vertal-browser/test_navd_kyc.py);
// 2) o turno (cartão + resposta) sumia da conversa ao recarregar;
// 3) depois do link vencer, um 2º cartão ficava "esperando" com a tarefa parada;
// 4) o chat recusava "envie a foto do meu documento".
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import {
  KYC_CHAT_RULE, isKycStopText, newHandoffRecord, transitionHandoff, wantsKycHelp, type KycDetection,
} from '../../supabase/functions/_shared/kycHandoff';
import { closeWhenRunStopped, showKycHandoff } from '@/components/kyc/KycNavigatorSlot';
import { KycHandoffCard } from '@/components/kyc/KycHandoffCard';
import { KYC_TEXTS } from '@/lib/kyc/i18n';
import { restoredNavigatorView } from '@/components/vertal-chat/VertalNavigatorCard';
import { KYC_STOP_FOLLOWUP } from '@/lib/chatAgent/runAction';
import { decodeMessage, encodeMessage, type Artifact } from '@/lib/chatAgent/artifacts';
import type { KycOwnerHandoff } from '@/lib/kyc/client';

afterEach(() => cleanup());

const DET: KycDetection = {
  detected: true, kind: 'document', vendor: null, vendorPhoneUrl: null,
  uploadSlots: [{ slot: 0, label: 'Frente do documento', side: 'front', accept: 'image/*' } as never], liveCameraOnly: false, reasons: [],
};
const rec = (now = 1_000_000) => newHandoffRecord({
  id: 'h'.repeat(22), userId: 'u', sessionId: '11111111-1111-4111-8111-111111111111', requestId: 'a'.repeat(16), detection: DET, pageUrl: 'https://x.dev/kyc', lang: 'pt', now,
});

describe('bug 3: cartão termina quando a tarefa para', () => {
  it('servidor: passagem aberta sem pedido no navd vira cancelled/run_stopped', () => {
    const t = transitionHandoff(rec(), { type: 'close', reason: 'run_stopped' }, 1_010_000);
    expect(t.ok).toBe(true);
    if (t.ok) {
      expect(t.record.status).toBe('cancelled');
      expect(t.record.reason).toBe('run_stopped');
    }
  });
  it('servidor: passagem já encerrada não muda', () => {
    const done = transitionHandoff(rec(), { type: 'cancel', by: 'owner' }, 1_001_000);
    expect(done.ok).toBe(true);
    if (done.ok) expect(transitionHandoff(done.record, { type: 'close', reason: 'run_stopped' }, 1_002_000).ok).toBe(false);
  });
  it('cliente: agente parado + passagem "waiting" = cartão no fim, sem QR nem contagem', () => {
    const h = { status: 'waiting', reason: null, updatedAt: 5 };
    expect(closeWhenRunStopped(h, true, 10)).toBe(h);
    expect(closeWhenRunStopped(h, false, 10)).toMatchObject({ status: 'cancelled', reason: 'run_stopped', updatedAt: 10 });
    expect(closeWhenRunStopped({ status: 'done', reason: 'files_applied', updatedAt: 5 }, false, 10)?.status).toBe('done');
    expect(closeWhenRunStopped(null, false, 10)).toBeNull();
    expect(showKycHandoff({ status: 'cancelled', updatedAt: 10 }, 20)).toBe(true);
  });
  it('cartão com reason run_stopped mostra "a tarefa parou" e nenhum link', () => {
    const handoff = {
      id: 'h'.repeat(22), sessionId: 's', status: 'cancelled', kind: 'document', vendor: null, hasVendorLink: false, uploadSlots: [], liveCameraOnly: false,
      lang: 'pt', linkExpiresAt: Date.now() + 60_000, reason: 'run_stopped', updatedAt: Date.now(), files: [],
    } as unknown as KycOwnerHandoff;
    render(<KycHandoffCard handoff={handoff} link={null} onCancel={() => undefined} />);
    expect(screen.getByTestId('kyc-status').textContent).toBe(KYC_TEXTS.pt.statusRunStopped);
    expect(screen.queryByTestId('kyc-qr')).toBeNull();
    expect(screen.queryByTestId('kyc-link')).toBeNull();
  });
  it('frases de fim do navd são reconhecidas (o chat não repete a tarefa sozinho)', () => {
    const src = readFileSync('infra/vertal-browser/navd.py', 'utf8');
    const block = src.slice(src.indexOf('def kyc_stop_text'), src.indexOf('def kyc_stop_now'));
    const texts = [...block.matchAll(/"(Parei[^"]+)"/g)].map((m) => m[1]);
    expect(texts.length).toBeGreaterThanOrEqual(6);
    for (const t of texts) expect(isKycStopText(t)).toBe(true);
    expect(isKycStopText('O título da página é Example Domain.')).toBe(false);
    expect(isKycStopText('Parei: o site pediu login.')).toBe(false);
    expect(KYC_STOP_FOLLOWUP).toMatch(/NÃO repita/);
  });
});

describe('bug 4: chat oferece o "Continuar no celular" em vez de recusar', () => {
  it('reconhece pedidos de documento/selfie', () => {
    for (const t of [
      'Use o navegador: abra https://x.dev/ e envie a foto do meu documento no campo Frente do documento.',
      'envie a foto do meu documento', 'preciso mandar uma selfie no site do banco', 'faça a prova de vida', 'upload my ID on this site',
    ]) expect(wantsKycHelp(t)).toBe(true);
    for (const t of ['abra example.com e me diga o título', 'crie um app de lista de compras', 'documente o código']) expect(wantsKycHelp(t)).toBe(false);
  });
  it('a regra não deixa recusar nem inventar documento', () => {
    expect(KYC_CHAT_RULE).toMatch(/NÃO recuse/);
    expect(KYC_CHAT_RULE).toMatch(/Continuar no celular/);
    expect(KYC_CHAT_RULE).toMatch(/Nunca gere, invente, edite ou baixe documento/);
    expect(KYC_CHAT_RULE).toMatch(/NÃO repita a tarefa sozinho/);
    expect(KYC_CHAT_RULE).toMatch(/Nunca comece com \"não consigo\"/);
  });
  it('página do celular: sem texto misturado ("goes to o site")', () => {
    expect(KYC_TEXTS.en.reviewBody(null)).toBe('This image goes to the site exactly as it is. Nothing was edited.');
    expect(KYC_TEXTS.pt.reviewBody(null)).toContain('vai para o site');
    expect(KYC_TEXTS.es.reviewBody(null)).toContain('va al sitio');
    expect(KYC_TEXTS.en.reviewBody('x.dev')).toContain('goes to x.dev');
  });
  it('creative-router: regra e rota do navegador só com a flag do servidor (kycAllowed)', () => {
    const src = readFileSync('supabase/functions/creative-router/index.ts', 'utf8');
    expect(src).toMatch(/const kycChatOn = !delegated && kycAllowed\(loadKycConfig\(Deno\.env\.toObject\(\)\), user\.id\)/);
    expect(src).toMatch(/\(kycChatOn \? `\\n\\n\$\{KYC_CHAT_RULE\}` : ""\)/);
  });
});

describe('bug 2: turno guardado durante a tarefa do navegador', () => {
  const live: Artifact = { id: 'nav-live-x', kind: 'navigator', title: 't', task: 'Abrir a página', ok: false, answer: '', steps: [], live: { sessionId: 'S1', runId: 'R1', startedAt: 1 } } as Artifact;
  it('o cartão "ao vivo" sobrevive à gravação no banco', () => {
    const back = decodeMessage(encodeMessage('Beleza, abrindo a página.', { artifacts: [live], panels: [], errors: [] }));
    expect(back.text).toBe('Beleza, abrindo a página.');
    expect(back.extras.artifacts[0]).toMatchObject({ kind: 'navigator', live: { sessionId: 'S1', runId: 'R1' } });
  });
  it('depois de recarregar: ao vivo, terminado ou interrompido (nunca some)', () => {
    const l = { sessionId: 'S1', runId: 'R1' };
    expect(restoredNavigatorView({ sessionId: 'S1', agentStatus: 'waiting', runId: 'R1', events: [] }, l)).toEqual({ mode: 'live' });
    expect(restoredNavigatorView({ sessionId: 'S1', agentStatus: 'done', events: [{ type: 'done', runId: 'R1', success: false, result: 'Parei: …' }] }, l)).toEqual({ mode: 'done', ok: false, result: 'Parei: …' });
    expect(restoredNavigatorView({ sessionId: null, agentStatus: 'none', events: [] }, l)).toEqual({ mode: 'gone' });
    // mesma sessão com outra tarefa rodando: não mostra a tarefa de outro pedido
    expect(restoredNavigatorView({ sessionId: 'S1', agentStatus: 'running', runId: 'R2', events: [] }, l)).toEqual({ mode: 'gone' });
  });
  it('useVertalChat: grava cedo e troca no fim só com a flag do cliente', () => {
    const src = readFileSync('src/hooks/useVertalChat.ts', 'utf8');
    expect(src).toMatch(/const kycOn = kycHandoffClientAllowed\(user\.id\);/);
    expect(src).toMatch(/if \(!kycOn \|\| !convId\) return;/);
    expect(src).toMatch(/\.\.\.\(kycOn \? \{ onNavigatorLive: checkpoint \} : \{\}\)/);
    expect(src).toMatch(/updateMessageContent\(savedRowId/);
  });
});
