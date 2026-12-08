// Regressão (2026-12-08): abrir o boas-vindas v2 para TODAS as contas novas sem backfill e sem envio duplo.
import { describe, expect, it, vi } from 'vitest';
import { welcomeAppliesTo, welcomeConfig } from '../../../../supabase/functions/_shared/vertalWelcome/welcomeEmail';
import { runWelcomeV2, type WelcomeDeps, type WelcomeUser } from '../../../../supabase/functions/_shared/vertalWelcome/welcomeFlow';

const NOW = Date.UTC(2026, 11, 8, 15, 0, 0);
const CUTOFF = new Date(NOW - 3_600_000).toISOString();
const ID = '11111111-2222-4333-8444-555555555555';
const open = welcomeConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_WELCOME_EMAIL: { enabled: true, userIds: [], notBefore: CUTOFF } }) })!;
const user = (createdMsAgo: number, over: Partial<WelcomeUser> = {}): WelcomeUser => ({
  id: ID,
  email: 'nova@example.test',
  createdAt: new Date(NOW - createdMsAgo).toISOString(),
  emailConfirmedAt: new Date(NOW - createdMsAgo + 60_000).toISOString(),
  meta: { display_name: 'Nova Conta' },
  ...over,
});

/** Dublês com trava única compartilhada (como o índice único do banco). */
function deps(locks: Set<string>, sentLog: Set<string>, sendOk = true) {
  const sends: unknown[] = [];
  const d: WelcomeDeps = {
    alreadySent: vi.fn(async (r: string) => sentLog.has(r)),
    claim: vi.fn(async (r: string) => (locks.has(r) ? ('taken' as const) : (locks.add(r), 'claimed' as const))),
    release: vi.fn(async (r: string) => void locks.delete(r)),
    send: vi.fn(async (i) => (sends.push(i), sendOk ? { sent: true } : { sent: false, reason: 'x' })),
    log: vi.fn(async (e) => void (e.status === 'sent' && sentLog.add(e.recipient))),
    now: () => NOW,
  };
  return { d, sends };
}

describe('welcome v2 · aberto a contas novas', () => {
  it('lista vazia só vale com corte notBefore', () => {
    expect(open.notBefore).toBe(Date.parse(CUTOFF));
    expect(welcomeAppliesTo(open, ID)).toBe(true);
    const noCut = welcomeConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_WELCOME_EMAIL: { enabled: true, userIds: [] } }) });
    expect(welcomeAppliesTo(noCut, ID)).toBe(false);
    const badCut = welcomeConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_WELCOME_EMAIL: { enabled: true, notBefore: 'ontem' } }) });
    expect(welcomeAppliesTo(badCut, ID)).toBe(false);
  });

  it('conta criada antes do corte (mesmo dentro de 7 dias) nunca recebe', async () => {
    const { d, sends } = deps(new Set(), new Set());
    expect(await runWelcomeV2(open, user(2 * 3_600_000), d)).toEqual({ status: 'skipped', reason: 'account_not_new' });
    expect(sends).toHaveLength(0);
    expect(d.claim).not.toHaveBeenCalled();
  });

  it('conta nova recebe uma vez; chamadas simultâneas não enviam duas (trava)', async () => {
    const locks = new Set<string>();
    const sentLog = new Set<string>();
    const a = deps(locks, sentLog);
    const b = deps(locks, new Set()); // b não vê o log ainda (corrida): a trava segura
    expect(await runWelcomeV2(open, user(10 * 60_000), a.d)).toEqual({ status: 'sent' });
    expect(await runWelcomeV2(open, user(10 * 60_000), b.d)).toEqual({ status: 'skipped', reason: 'already_sent' });
    expect(a.sends.length + b.sends.length).toBe(1);
  });

  it('erro ao travar = não envia; recusa do provedor libera a trava para nova tentativa', async () => {
    const e = deps(new Set(), new Set());
    e.d.claim = vi.fn(async () => 'error' as const);
    expect((await runWelcomeV2(open, user(60_000), e.d)).status).toBe('skipped');
    expect(e.sends).toHaveLength(0);
    const locks = new Set<string>();
    const r = deps(locks, new Set(), false);
    expect(await runWelcomeV2(open, user(60_000), r.d)).toEqual({ status: 'skipped', reason: 'suppressed' });
    expect(locks.size).toBe(0);
  });
});
