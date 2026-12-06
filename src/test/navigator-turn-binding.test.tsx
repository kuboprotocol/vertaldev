// Vertal Navigator — cartão ao vivo preso ao turno (reteste 06/12/2026, conta do Laércio):
// no turno seguinte a uma tarefa do navegador, enquanto a resposta nova era gerada, o cartão ao vivo voltava por
// um instante com o status da tarefa anterior ("Parado · 6 min · …") e sumia quando a resposta chegava.
// Com a flag do KYC no celular: o cartão só mostra a tarefa (ou a abertura do navegador) que começou neste turno.
// Sem a flag: exatamente como antes.
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';

vi.mock('@/lib/navigator/client', () => ({ callNavigator: vi.fn(async () => ({ ok: true, status: 'ok' })) }));
vi.mock('@/components/kyc/KycNavigatorSlot', () => ({ KycNavigatorSlot: () => null }));
vi.mock('@/components/navigator/NavigatorSecureForms', () => ({ NavigatorRequestCard: () => null }));
vi.mock('@/components/navigator/NavigatorParts', () => ({
  NavigatorApprovalInline: () => null,
  NavigatorControls: () => null,
  NavigatorFilling: () => null,
  NavigatorLiveFrame: () => <div data-testid="frame" />,
  NavigatorReceipts: () => null,
  NavigatorStepList: () => null,
}));

import { VertalNavigatorInline, ownTurnTask, showLiveForTurn } from '@/components/vertal-chat/VertalNavigatorCard';
import { vibeCardShowsLive } from '@/components/vibe-code/VibeNavigatorCard';
import { __patchNavigatorStoreForTest, __resetNavigatorStore, type CurrentTask } from '@/lib/navigator/store';
import { __resetNavigatorI18n, navigatorKycFlagOn, setNavigatorI18n } from '@/lib/navigator/navLang';

const T0 = 1_700_000_000_000;
const oldTask: CurrentTask = { id: 'old', task: 'Abra https://8000-x.vertalrun.com', runId: 'r-old', baseSeq: 0, startedAt: T0 - 60_000, origin: 'vertal-chat' };
const newTask: CurrentTask = { id: 'new', task: 'Leia https://example.com', runId: 'r-new', baseSeq: 10, startedAt: T0 + 2_000, origin: 'vertal-chat' };

beforeEach(() => {
  __resetNavigatorStore();
  __resetNavigatorI18n();
});
afterEach(() => cleanup());

describe('ownTurnTask / showLiveForTurn', () => {
  it('task from an earlier turn is not this turn', () => {
    expect(ownTurnTask(oldTask, T0)).toBeNull();
    expect(ownTurnTask(newTask, T0)).toBe(newTask);
    expect(ownTurnTask(null, T0)).toBeNull();
  });

  it('flag off (no turnStartedAt): exactly the old rule', () => {
    const stale = { currentTask: oldTask, agentStatus: 'stopped' as const, busy: false };
    expect(showLiveForTurn(stale, true)).toBe(true); // o comportamento antigo (o flash) continua fora da flag
    expect(showLiveForTurn(stale, false)).toBe(false);
    expect(showLiveForTurn({ currentTask: null, agentStatus: 'none', busy: true }, true)).toBe(true);
    expect(showLiveForTurn({ currentTask: null, agentStatus: 'none', busy: false }, true)).toBe(false);
  });

  it('flag on: previous task (stopped/done/running) never shows on the new turn', () => {
    for (const agentStatus of ['stopped', 'done', 'failed', 'idle', 'running'] as const) {
      expect(showLiveForTurn({ currentTask: oldTask, agentStatus, busy: false }, true, T0)).toBe(false);
    }
  });

  it('flag on: this turn\'s task shows; opening shows only if it started in this turn', () => {
    expect(showLiveForTurn({ currentTask: newTask, agentStatus: 'running', busy: false }, true, T0)).toBe(true);
    expect(showLiveForTurn({ currentTask: newTask, agentStatus: 'running', busy: false }, false, T0)).toBe(false);
    expect(showLiveForTurn({ currentTask: oldTask, agentStatus: 'stopped', busy: true, busyAt: T0 + 500 }, true, T0)).toBe(true);
    expect(showLiveForTurn({ currentTask: oldTask, agentStatus: 'stopped', busy: true, busyAt: T0 - 500 }, true, T0)).toBe(false);
    expect(showLiveForTurn({ currentTask: oldTask, agentStatus: 'stopped', busy: true }, true, T0)).toBe(false);
    // Tarefa de outra origem (Vibe Code) começou agora: não é do Vertal Chat.
    expect(showLiveForTurn({ currentTask: { ...newTask, origin: 'vibe-code' }, agentStatus: 'running', busy: false }, true, T0)).toBe(false);
  });
});

describe('VertalNavigatorInline (render)', () => {
  it('flag on: stale session panel does not flash on the next turn ("2+2")', () => {
    act(() => { setNavigatorI18n(true); });
    expect(navigatorKycFlagOn()).toBe(true);
    __patchNavigatorStoreForTest({ sessionId: 's1', currentTask: oldTask, agentStatus: 'stopped', billedMinutes: 6 });
    render(<VertalNavigatorInline pending turnStartedAt={T0} />);
    expect(screen.queryByTestId('vertal-navigator-live')).toBeNull();
  });

  it('flag on: the task started in this turn shows its own text, not the old one', () => {
    act(() => { setNavigatorI18n(true); });
    __patchNavigatorStoreForTest({ sessionId: 's1', currentTask: newTask, agentStatus: 'running' });
    render(<VertalNavigatorInline pending turnStartedAt={T0} />);
    const card = screen.getByTestId('vertal-navigator-live');
    expect(card.textContent).toContain('Leia https://example.com');
    expect(card.textContent).not.toContain('8000-x');
  });

  it('flag on: opening for this turn shows "opening" without the old task text or status', () => {
    act(() => { setNavigatorI18n(true); });
    __patchNavigatorStoreForTest({ sessionId: 's1', currentTask: oldTask, agentStatus: 'stopped', busy: true, busyAt: T0 + 100 });
    render(<VertalNavigatorInline pending turnStartedAt={T0} />);
    const card = screen.getByTestId('vertal-navigator-live');
    expect(card.textContent).not.toContain('8000-x');
  });

  it('flag off: renders as before even with turnStartedAt (it is ignored)', () => {
    __patchNavigatorStoreForTest({ sessionId: 's1', currentTask: oldTask, agentStatus: 'stopped' });
    render(<VertalNavigatorInline pending turnStartedAt={T0} />);
    expect(screen.getByTestId('vertal-navigator-live')).toBeTruthy();
  });

  it('not pending: nothing (both modes)', () => {
    __patchNavigatorStoreForTest({ sessionId: 's1', currentTask: newTask, agentStatus: 'running' });
    const { container } = render(<VertalNavigatorInline turnStartedAt={T0} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('Vibe Code card', () => {
  const card = { state: 'running' as const, taskId: 'mine', startedAt: T0 };
  it('flag off: running = live, as always', () => {
    expect(vibeCardShowsLive(card, { id: 'other', startedAt: T0 + 5_000 }, false)).toBe(true);
  });
  it('flag on: a newer task owns the browser → the older running card does not show its live view', () => {
    expect(vibeCardShowsLive(card, { id: 'other', startedAt: T0 + 5_000 }, true)).toBe(false);
  });
  it('flag on: own task, or own task not started yet (opening), shows live', () => {
    expect(vibeCardShowsLive(card, { id: 'mine', startedAt: T0 + 10 }, true)).toBe(true);
    expect(vibeCardShowsLive(card, { id: 'previous', startedAt: T0 - 60_000 }, true)).toBe(true);
    expect(vibeCardShowsLive(card, null, true)).toBe(true);
  });
  it('finished cards are never live', () => {
    expect(vibeCardShowsLive({ ...card, state: 'done' }, null, true)).toBe(false);
    expect(vibeCardShowsLive({ ...card, state: 'done' }, null, false)).toBe(false);
  });
});

describe('wiring (source)', () => {
  it('chat marks the turn start only with the KYC flag', () => {
    const src = readFileSync('src/hooks/useVertalChat.ts', 'utf-8');
    expect(src).toContain("pending: true, ...(kycOn ? { turnStartedAt: Date.now() } : {}) };");
  });
  it('message row passes the turn start to the inline card', () => {
    const src = readFileSync('src/components/vertal-chat/VertalChat.tsx', 'utf-8');
    expect(src).toContain('<VertalNavigatorInline pending={message.pending} turnStartedAt={message.turnStartedAt} />');
  });
  it('store stamps busyAt on start/stop', () => {
    const src = readFileSync('src/lib/navigator/store.ts', 'utf-8');
    expect(src).toContain('set({ busy: true, busyAt: Date.now(), error: null });');
    expect(src).toContain('set({ busy: true, busyAt: Date.now() });');
  });
});
