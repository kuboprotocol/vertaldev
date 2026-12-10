// VIDEO_FREE_DAILY + VIDEO_DAILY_CHARGED: regra única do vídeo nos chats (plano grátis = 1 vídeo/dia até 10 s COBRADO dos
// créditos que a conta tem; pago = quantos quiser; preço fixo opcional VERTAL_VIDEO_PRICE_CREDITS; aviso; devolução).
import { describe, expect, it } from 'vitest';
import {
  dailyLimitError,
  insufficientCreditsError,
  quoteVideoFree,
  videoFreeAllowed,
  videoFreeDay,
  videoFreeResetAt,
  videoFreeTestAccount,
  videoPriceCredits,
  videoPriceOverride,
  videoQuoteLine,
  VIDEO_FREE_OWNER_IDS,
} from '../../supabase/functions/_shared/media/videoFree';
import { readVideoAccount, videoJobExpired, videoSettleRow, videoStart } from '../../supabase/functions/_shared/media/videoFreeEdge';

const OWNER = VIDEO_FREE_OWNER_IDS[0];
const OTHER = '11111111-2222-3333-4444-555555555555';

// ─── banco falso (só o que o módulo usa) ───
type Row = Record<string, any>;
function fakeDb(init: { subs?: Row[]; orders?: Row[]; tx?: Row[]; admins?: string[]; failDeduct?: boolean } = {}) {
  const tables: Record<string, Row[]> = { subscriptions: init.subs ?? [], credit_orders: init.orders ?? [], credit_transactions: init.tx ?? [], video_charge_jobs: [] };
  const rpcs: Array<{ fn: string; args: Row }> = [];
  let seq = 0;
  function q(table: string) {
    const filters: Array<(r: Row) => boolean> = [];
    let op: 'select' | 'insert' | 'update' | 'delete' = 'select';
    let payload: Row | null = null;
    let lim = Infinity;
    const api: any = {
      select: () => api,
      eq: (k: string, v: any) => (filters.push((r) => r[k] === v), api),
      gt: (k: string, v: any) => (filters.push((r) => r[k] > v), api),
      in: (k: string, vs: any[]) => (filters.push((r) => vs.includes(r[k])), api),
      limit: (n: number) => ((lim = n), api),
      insert: (p: Row) => ((op = 'insert'), (payload = p), api),
      update: (p: Row) => ((op = 'update'), (payload = p), api),
      delete: () => ((op = 'delete'), api),
      run() {
        const rows = tables[table];
        if (op === 'insert') {
          const r = { id: `row-${++seq}`, status: 'reserved', created_at: new Date().toISOString(), ...payload };
          if (table === 'video_charge_jobs' && r.mode === 'free' && rows.some((x) => x.user_id === r.user_id && x.day === r.day && x.mode === 'free' && ['reserved', 'running', 'done'].includes(x.status))) {
            return { data: null, error: { code: '23505', message: 'duplicate' } };
          }
          rows.push(r);
          return { data: [r], error: null };
        }
        const hit = rows.filter((r) => filters.every((f) => f(r)));
        if (op === 'update') { hit.forEach((r) => Object.assign(r, payload)); return { data: hit, error: null }; }
        if (op === 'delete') { tables[table] = rows.filter((r) => !hit.includes(r)); return { data: hit, error: null }; }
        return { data: hit.slice(0, lim), error: null };
      },
      single: () => { const r = api.run(); return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error }); },
      maybeSingle: () => { const r = api.run(); return Promise.resolve({ data: r.data?.[0] ?? null, error: r.error }); },
      then: (res: any, rej: any) => Promise.resolve(api.run()).then(res, rej),
    };
    return api;
  }
  const admin = {
    from: q,
    rpc: async (fn: string, args: Row) => {
      rpcs.push({ fn, args });
      if (fn === 'is_admin') return { data: (init.admins ?? []).includes(args.p_user_id), error: null };
      const sub = tables.subscriptions.find((s) => s.user_id === args._user_id);
      if (fn === 'execute_atomic_credit_deduction') {
        if (init.failDeduct || !sub || sub.edits_limit - sub.edits_used < args._amount) return { data: null, error: { message: 'insufficient_credits' } };
        sub.edits_used += args._amount;
        return { data: { success: true, balance_after: sub.edits_limit - sub.edits_used }, error: null };
      }
      if (fn === 'execute_atomic_credit_topup') { sub.edits_used -= args._amount; return { data: { success: true }, error: null }; }
      return { data: null, error: null };
    },
  };
  return { admin, tables, rpcs };
}
const PRICE = { modelSeconds: 4, retailCredits: 4.51 };

describe('VIDEO_FREE_DAILY · flag', () => {
  it('padrão = só a conta do Laércio; "false" desliga; "all" abre', () => {
    expect(videoFreeAllowed({}, OWNER)).toBe(true);
    expect(videoFreeAllowed({}, OTHER)).toBe(false);
    expect(videoFreeAllowed({ VERTAL_VIDEO_FREE_DAILY_ENABLED: 'false' }, OWNER)).toBe(false);
    expect(videoFreeAllowed({ VERTAL_VIDEO_FREE_DAILY_ENABLED: 'all' }, OTHER)).toBe(true);
    expect(videoFreeAllowed({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIDEO_FREE_DAILY_USER_IDS: OTHER }) }, OTHER)).toBe(true);
    expect(videoFreeTestAccount({ VERTAL_VIDEO_FREE_DAILY_TEST_FREE_IDS: OWNER }, OWNER)).toBe(true);
  });
});

describe('VIDEO_FREE_DAILY · dia e preço', () => {
  it('dia de São Paulo vira à meia-noite local (03:00 UTC)', () => {
    expect(videoFreeDay(new Date('2026-12-11T02:59:00Z'))).toBe('2026-12-10');
    expect(videoFreeDay(new Date('2026-12-11T03:00:00Z'))).toBe('2026-12-11');
    expect(videoFreeResetAt(new Date('2026-12-10T22:00:00Z'))).toBe('2026-12-11T03:00:00.000Z');
  });
  it('preço de sempre arredondado para cima (extrato inteiro)', () => {
    expect(videoPriceCredits(4.51)).toBe(5);
    expect(videoPriceCredits(6.76)).toBe(7);
    expect(videoPriceCredits(5)).toBe(5);
    expect(videoPriceCredits(0)).toBe(1);
  });
  it('preço fixo pela config (VERTAL_VIDEO_PRICE_CREDITS) ganha da estimativa', () => {
    expect(videoPriceOverride({})).toBeNull();
    expect(videoPriceOverride({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIDEO_PRICE_CREDITS: '6' }) })).toBe(6);
    expect(videoPriceOverride({ VERTAL_VIDEO_PRICE_CREDITS: 'abc' })).toBeNull();
    expect(videoPriceOverride({ VERTAL_VIDEO_PRICE_CREDITS: '0' })).toBeNull();
  });
});

describe('VIDEO_DAILY_CHARGED · cotação', () => {
  const base = { modelSeconds: 4, cost: 6, rechargeUrl: 'https://vertal.dev/pricing#topup-title', resetAt: 'x' };
  it('plano grátis: vídeo do dia é cobrado dos créditos (não é custo zero)', () => {
    const q = quoteVideoFree({ ...base, balance: 20, paidUser: false, freeUsedToday: false });
    expect(q).toMatchObject({ cost: 6, free: false, daily: true, blocked: null, enough: true, free_today_available: true, max_free_seconds: 10, reason: 'free_today' });
    expect(videoQuoteLine('pt', q)).toContain('Seu vídeo do dia (até 10 s) custa 6 créditos');
    expect(videoQuoteLine('pt', q)).not.toMatch(/grátis de hoje|sai pelo grátis/);
  });
  it('plano grátis sem saldo → insufficient_credits com precisa/tem', () => {
    const q = quoteVideoFree({ ...base, balance: 2, paidUser: false, freeUsedToday: false });
    expect(q).toMatchObject({ cost: 6, enough: false, needed: 6, missing: 4, reason: 'insufficient_credits', free_today_available: true });
    expect(insufficientCreditsError(q)).toMatchObject({ error: 'insufficient_credits', needed: 6, balance: 2, recharge_url: base.rechargeUrl });
    expect(videoQuoteLine('pt', q)).toContain('Seu vídeo do dia custa 6 créditos e você tem 2');
  });
  it('plano grátis: 2º do dia bloqueado mesmo com saldo (429 daily_video_used)', () => {
    const q = quoteVideoFree({ ...base, balance: 100, paidUser: false, freeUsedToday: true });
    expect(q).toMatchObject({ enough: false, blocked: 'daily_used', reason: 'free_used', free_today_available: false, missing: 0 });
    expect(dailyLimitError(q)).toMatchObject({ error: 'daily_video_used' });
    expect(videoQuoteLine('pt', q)).toContain('Você já fez seu vídeo do dia');
  });
  it('plano grátis: mais de 10 s bloqueado', () => {
    const q = quoteVideoFree({ ...base, requestedSeconds: 15, balance: 100, paidUser: false, freeUsedToday: false });
    expect(q).toMatchObject({ enough: false, blocked: 'too_long', reason: 'free_too_long' });
    expect(dailyLimitError(q).error).toBe('daily_video_too_long');
  });
  it('usuário pago: quantos quiser no preço; saldo acabando e conselho de vídeo curto', () => {
    const q = quoteVideoFree({ ...base, balance: 12, paidUser: true, freeUsedToday: true });
    expect(q).toMatchObject({ cost: 6, free: false, daily: false, blocked: null, free_today_available: false, enough: true, low_balance: true, advise_short: true, reason: 'paid' });
    const rich = quoteVideoFree({ ...base, balance: 1000, paidUser: true, freeUsedToday: false });
    expect(rich.low_balance).toBe(false);
    expect(rich.advise_short).toBe(false);
  });
});

describe('VIDEO_FREE_DAILY · banco (reserva atômica, débito, devolução)', () => {
  const env = {};
  it('pago = qualquer compra (plano não grátis, credit_orders paga ou crédito comprado)', async () => {
    expect((await readVideoAccount(fakeDb({ subs: [{ user_id: OWNER, is_active: true, plan: 'free', edits_limit: 10, edits_used: 0 }] }).admin, env, OWNER)).paidUser).toBe(false);
    expect((await readVideoAccount(fakeDb({ subs: [{ user_id: OWNER, is_active: true, plan: 'pro', edits_limit: 10, edits_used: 0 }] }).admin, env, OWNER)).paidUser).toBe(true);
    expect((await readVideoAccount(fakeDb({ subs: [{ user_id: OWNER, is_active: true, plan: 'free', edits_limit: 10, edits_used: 0 }], orders: [{ user_id: OWNER, status: 'paid' }] }).admin, env, OWNER)).paidUser).toBe(true);
    expect((await readVideoAccount(fakeDb({ subs: [{ user_id: OWNER, is_active: true, plan: 'free', edits_limit: 10, edits_used: 0 }], tx: [{ user_id: OWNER, reason: 'credit_purchase', delta: 100 }] }).admin, env, OWNER)).paidUser).toBe(true);
  });
  it('plano grátis: 1 por dia cobrado; o 2º dá 429; falha devolve créditos e libera o dia', async () => {
    const db = fakeDb({ subs: [{ user_id: OWNER, is_active: true, plan: 'free', edits_limit: 20, edits_used: 0 }] });
    const a = await videoStart(db.admin, env, OWNER, PRICE);
    expect(a.ok && a.mode).toBe('free');
    expect(a.ok && a.credits).toBe(5);
    expect(db.tables.subscriptions[0].edits_used).toBe(5);
    const b = await videoStart(db.admin, env, OWNER, PRICE);
    expect(b.ok).toBe(false);
    if (!b.ok) { expect(b.status).toBe(429); expect(b.body).toMatchObject({ error: 'daily_video_used' }); }
    const row = db.tables.video_charge_jobs[0];
    row.status = 'running';
    expect(await videoSettleRow(db.admin, row as any, 'failed')).toEqual({ refunded: 5, released: true });
    expect(db.tables.subscriptions[0].edits_used).toBe(0);
    const c = await videoStart(db.admin, env, OWNER, PRICE);
    expect(c.ok && c.mode).toBe('free');
  });
  it('plano grátis sem saldo → 402 e nada reservado', async () => {
    const db = fakeDb({ subs: [{ user_id: OWNER, is_active: true, plan: 'free', edits_limit: 3, edits_used: 0 }] });
    const s = await videoStart(db.admin, { VERTAL_VIDEO_PRICE_CREDITS: '6' }, OWNER, PRICE);
    expect(!s.ok && s.status).toBe(402);
    if (!s.ok) expect(s.body).toMatchObject({ error: 'insufficient_credits', needed: 6, balance: 3 });
    expect(db.tables.video_charge_jobs).toHaveLength(0);
  });
  it('pago debita o preço (fixo 6 pela config), vários por dia, e devolve se falhar (idempotente)', async () => {
    const db = fakeDb({ subs: [{ user_id: OWNER, is_active: true, plan: 'pro', edits_limit: 100, edits_used: 0 }] });
    const penv = { VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIDEO_PRICE_CREDITS: '6' }) };
    const s = await videoStart(db.admin, penv, OWNER, PRICE);
    expect(s.ok && s.mode).toBe('paid');
    expect((await videoStart(db.admin, penv, OWNER, PRICE)).ok).toBe(true);
    expect(db.tables.subscriptions[0].edits_used).toBe(12);
    const row = db.tables.video_charge_jobs[0];
    row.status = 'running';
    expect(await videoSettleRow(db.admin, row as any, 'failed')).toEqual({ refunded: 6, released: false });
    expect(db.tables.subscriptions[0].edits_used).toBe(6);
    expect(await videoSettleRow(db.admin, row as any, 'failed')).toEqual({ refunded: 0, released: false });
    expect(db.rpcs.filter((r) => r.fn === 'execute_atomic_credit_topup')).toHaveLength(1);
  });
  it('conta de teste: tratada como plano grátis com saldo 0, nunca debita', async () => {
    const db = fakeDb({ subs: [{ user_id: OWNER, is_active: true, plan: 'enterprise', edits_limit: 9e6, edits_used: 0 }], admins: [OWNER] });
    const tenv = { VERTAL_VIDEO_FREE_DAILY_TEST_FREE_IDS: OWNER };
    const b = await videoStart(db.admin, tenv, OWNER, PRICE);
    expect(!b.ok && b.status).toBe(402);
    if (!b.ok) expect(b.body).toMatchObject({ needed: 5, balance: 0, quote: { test_mode: true, daily: true } });
    expect(db.rpcs.some((r) => r.fn === 'execute_atomic_credit_deduction')).toBe(false);
  });
  it('trabalho sem fim depois de 15 min = expirado', () => {
    const old = new Date(Date.now() - 16 * 60_000).toISOString();
    expect(videoJobExpired({ status: 'running', created_at: old })).toBe(true);
    expect(videoJobExpired({ status: 'done', created_at: old })).toBe(false);
  });
});
