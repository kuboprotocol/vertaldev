// KYC no celular — bugs do lado do chat (reteste ao vivo 06/12/2026, conta do Laércio):
// 1) num chat em inglês, logo depois de Cancelar o cartão, o chat repetia a tarefa do Navigator sozinho uma vez
//    (o resultado da tarefa era o texto do último passo, "🔗 Navigated to …", e não a frase de fim do KYC);
// 2) o cartão "Cancelado" antigo voltava nos turnos seguintes (no cartão ao vivo das tarefas novas da mesma sessão).
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const watchState: { handoff: Record<string, unknown> | null } = { handoff: null };
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u-kyc' } }) }));
vi.mock('@/lib/kyc/flags', () => ({ kycHandoffClientAllowed: (id: string | null | undefined) => id === 'u-kyc' }));
vi.mock('@/lib/kyc/useKycWatch', () => ({
  useKycWatch: () => ({ handoff: watchState.handoff, link: null, supported: true, cancel: async () => undefined }),
}));
const callNavigator = vi.fn();
vi.mock('@/lib/navigator/client', () => ({ callNavigator: (...args: unknown[]) => callNavigator(...args) }));

import {
  KYC_CHAT_STOP_REPLIES, KYC_STOP_TEXTS, isKycStopText, kycChatStopReply, kycStopReasonFromEvents,
} from '../../supabase/functions/_shared/kycHandoff';
import { KycNavigatorSlot, handoffForTask } from '@/components/kyc/KycNavigatorSlot';
import { __resetKycChatLang, setKycChatLang } from '@/lib/kyc/chatLang';

const SID = '33333333-4444-4555-8666-777777777777';

afterEach(() => cleanup());

describe('bug 1: fim do KYC visto pelo evento kyc_stopped da tarefa', () => {
  it('kycStopReasonFromEvents: lê o motivo do evento (o último vale); sem evento = null', () => {
    expect(kycStopReasonFromEvents([{ type: 'step' }, { type: 'kyc_stopped', result: 'cancelled' }, { type: 'done' }])).toBe('cancelled');
    expect(kycStopReasonFromEvents([{ type: 'kyc_stopped', result: 'expired' }])).toBe('expired');
    expect(kycStopReasonFromEvents([{ type: 'kyc_stopped', result: 'whatever' }])).toBe('other');
    expect(kycStopReasonFromEvents([{ type: 'step' }, { type: 'done', result: 'Parei: …' }])).toBeNull();
    expect(kycStopReasonFromEvents([])).toBeNull();
    expect(kycStopReasonFromEvents(null)).toBeNull();
  });

  it('resposta curta do chat no idioma da conversa (en/pt/es), padrão pt', () => {
    expect(kycChatStopReply('cancelled', 'en')).toBe('Stopped, as you asked. Nothing was sent. Just ask when you want to continue.');
    expect(kycChatStopReply('cancelled', 'pt')).toBe('Parei, como você pediu. Nada foi enviado. Quando quiser continuar, é só me pedir.');
    expect(kycChatStopReply('cancelled', 'es')).toMatch(/^Me detuve, como pediste/);
    expect(kycChatStopReply(null, null)).toBe(KYC_CHAT_STOP_REPLIES.pt.other);
    for (const lang of ['pt', 'en', 'es'] as const) {
      for (const r of Object.keys(KYC_CHAT_STOP_REPLIES.pt) as Array<keyof typeof KYC_CHAT_STOP_REPLIES.pt>) {
        const t = KYC_CHAT_STOP_REPLIES[lang][r];
        expect(t.length).toBeLessThan(140); // breve
        expect(t).not.toMatch(/retry|tentar de novo sozinho|intentar/i);
      }
    }
  });
});

describe('bug 1: store — resultado "🔗 Navigated to …" depois de kyc_stopped vira a frase de fim', () => {
  beforeEach(async () => {
    callNavigator.mockReset();
    __resetKycChatLang();
    const store = await import('@/lib/navigator/store');
    store.__resetNavigatorStore();
  });

  const mockRun = (events: Array<Record<string, unknown>>) => {
    let tasked = false;
    callNavigator.mockImplementation(async (route: string) => {
      if (route === 'start') return { ok: true, status: 'ok', sessionId: SID };
      if (route === 'task') {
        tasked = true;
        return { ok: true, status: 'ok', runId: 'R1' };
      }
      if (route === 'status') {
        return tasked
          ? { ok: true, status: 'ok', agentStatus: 'done', lastSeq: 9, events }
          : { ok: true, status: 'ok', agentStatus: 'idle', lastSeq: 0, events: [] };
      }
      return { ok: true, status: 'ok' };
    });
  };

  it('chat em inglês: mensagem = frase de fim em inglês, ok=false e kycStop="cancelled"', async () => {
    setKycChatLang('en');
    mockRun([
      { seq: 1, ts: 0, type: 'step', n: 1, runId: 'R1' },
      { seq: 2, ts: 0, type: 'kyc_stopped', id: 'x', result: 'cancelled' },
      { seq: 3, ts: 0, type: 'done', runId: 'R1', success: false, result: '🔗 Navigated to https://8000-x.vertalrun.com/' },
    ]);
    const store = await import('@/lib/navigator/store');
    const out = await store.runNavigatorTask('open my test page', 'https://8000-x.vertalrun.com', { timeoutMs: 5_000 });
    expect(out.kycStop).toBe('cancelled');
    expect(out.ok).toBe(false);
    expect(out.message).toBe(KYC_STOP_TEXTS.en.cancelled);
    expect(isKycStopText(out.message)).toBe(true);
    store.__resetNavigatorStore();
  });

  it('a frase de fim já veio do navd (pt): continua a mesma, kycStop preenchido', async () => {
    mockRun([
      { seq: 2, ts: 0, type: 'kyc_stopped', id: 'x', result: 'cancelled' },
      { seq: 3, ts: 0, type: 'done', runId: 'R1', success: false, result: KYC_STOP_TEXTS.pt.cancelled },
    ]);
    const store = await import('@/lib/navigator/store');
    const out = await store.runNavigatorTask('abra a página', 'https://x.dev', { timeoutMs: 5_000 });
    expect(out.message).toBe(KYC_STOP_TEXTS.pt.cancelled);
    expect(out.kycStop).toBe('cancelled');
    store.__resetNavigatorStore();
  });

  it('sem evento kyc_stopped (KYC desligado: o navd nunca o escreve) nada muda', async () => {
    setKycChatLang('en');
    mockRun([
      { seq: 1, ts: 0, type: 'step', n: 1, runId: 'R1' },
      { seq: 3, ts: 0, type: 'done', runId: 'R1', success: true, result: 'The title is "Example Domain".' },
    ]);
    const store = await import('@/lib/navigator/store');
    const out = await store.runNavigatorTask('read the title', 'https://example.com', { timeoutMs: 5_000 });
    expect(out.ok).toBe(true);
    expect(out.message).toBe('The title is "Example Domain".');
    expect(out.kycStop).toBeUndefined();
    store.__resetNavigatorStore();
  });

  it('navd: o evento kyc_stopped só sai dos caminhos do KYC (armado)', () => {
    const src = readFileSync('infra/vertal-browser/navd.py', 'utf8');
    const emits = [...src.matchAll(/S\.emit\("kyc_stopped"/g)].length;
    expect(emits).toBe(2);
    expect(src.slice(src.indexOf('def kyc_stop_now'), src.indexOf('def kyc_stop_now') + 400)).toContain('S.emit("kyc_stopped"');
  });
});

describe('bug 1: useVertalChat encerra o pedido depois do fim do KYC (só com a flag)', () => {
  const src = readFileSync('src/hooks/useVertalChat.ts', 'utf8');
  it('sem nova rodada do modelo: resposta curta e break, tudo atrás de kycOn', () => {
    expect(src).toMatch(/if \(kycOn && kycStoppedThisTurn\) \{\s*\/\/ KYC no celular \(06\/12\)[\s\S]{0,400}replies\.push\(kycStopReply\(\)\);[\s\S]{0,200}break;/);
    expect(src).toMatch(/if \(kycOn && action\.tool === 'navigator' && \(outcome\.kycStop \|\|/);
    // a trava antiga (não roda outra tarefa do navegador no mesmo pedido) continua
    expect(src).toMatch(/if \(kycOn && kycStoppedThisTurn && action\.tool === 'navigator' && action\.op === 'run'\)/);
    // modo plano: sem síntese depois do fim do KYC
    expect(src).toMatch(/if \(kycOn && kycStoppedThisTurn\) break; \/\/ KYC no celular/);
  });
  it('idioma da resposta: o do pedido, depois o da passagem/conversa', () => {
    expect(src).toMatch(/kycChatStopReply\(kycStopReason, kycLangOfText\(text\) \?\? kycSessionLang\(getNavigatorState\(\)\.sessionId\) \?\? kycChatLang\(\)\)/);
  });
  it('runAction repassa kycStop do store', () => {
    const ra = readFileSync('src/lib/chatAgent/runAction.ts', 'utf8');
    expect(ra).toMatch(/\.\.\.\(out\.kycStop \? \{ kycStop: out\.kycStop \} : \{\}\)/);
  });
});

describe('bug 2: cartão encerrado aparece uma vez, só na tarefa em que aconteceu', () => {
  const base = {
    sessionId: SID, kind: 'document', vendor: null, hasVendorLink: false, uploadSlots: [], liveCameraOnly: false,
    lang: 'en', linkExpiresAt: Date.now() + 60_000, reason: null, files: [],
  };
  beforeEach(() => {
    watchState.handoff = null;
  });

  it('handoffForTask: encerrada e não vista aberta nesta tarefa = nada; vista = mostra; aberta = mostra', () => {
    const seen = new Set<string>(['A']);
    expect(handoffForTask({ id: 'A', status: 'cancelled' }, seen)).toMatchObject({ id: 'A' });
    expect(handoffForTask({ id: 'B', status: 'cancelled' }, seen)).toBeNull();
    expect(handoffForTask({ id: 'B', status: 'expired' }, seen)).toBeNull();
    expect(handoffForTask({ id: 'B', status: 'waiting' }, seen)).toMatchObject({ id: 'B' });
    expect(handoffForTask(null, seen)).toBeNull();
  });

  it('mesma tarefa: aberto → Cancelado aparece; tarefa nova: o Cancelado antigo não volta', () => {
    watchState.handoff = { ...base, id: 'H1', status: 'waiting', updatedAt: Date.now() };
    const { rerender, container } = render(<KycNavigatorSlot sessionId={SID} agentStatus="waiting" taskId="T1" />);
    expect(screen.getByTestId('kyc-status')).toBeTruthy();
    // usuário cancelou no cartão (turno T1): o fim aparece no próprio turno
    watchState.handoff = { ...base, id: 'H1', status: 'cancelled', updatedAt: Date.now() };
    rerender(<KycNavigatorSlot sessionId={SID} agentStatus="done" taskId="T1" />);
    expect(container.innerHTML).not.toBe('');
    // próxima tarefa (T2) na mesma sessão: o /watch ainda devolve H1 cancelado → nada
    rerender(<KycNavigatorSlot sessionId={SID} agentStatus="running" taskId="T2" />);
    expect(container.innerHTML).toBe('');
    rerender(<KycNavigatorSlot sessionId={SID} agentStatus="done" taskId="T2" />);
    expect(container.innerHTML).toBe('');
    // uma passagem NOVA na tarefa T2 aparece normalmente
    watchState.handoff = { ...base, id: 'H2', status: 'waiting', updatedAt: Date.now() };
    rerender(<KycNavigatorSlot sessionId={SID} agentStatus="waiting" taskId="T2" />);
    expect(container.innerHTML).not.toBe('');
  });

  it('cartão novo (montado depois) que só recebe a passagem antiga encerrada: nada', () => {
    watchState.handoff = { ...base, id: 'H1', status: 'cancelled', updatedAt: Date.now() };
    const { container } = render(<KycNavigatorSlot sessionId={SID} agentStatus="running" taskId="T3" />);
    expect(container.innerHTML).toBe('');
  });

  it('os dois cartões ao vivo (Vertal Chat e Vibe Code) passam a tarefa atual', () => {
    for (const f of ['src/components/vertal-chat/VertalNavigatorCard.tsx', 'src/components/vibe-code/VibeNavigatorCard.tsx']) {
      expect(readFileSync(f, 'utf8')).toContain('<KycNavigatorSlot sessionId={nav.sessionId} agentStatus={nav.agentStatus} taskId={nav.currentTask?.id ?? null} />');
    }
  });
});
