// Vertal Game Kit · rollout para todos (2026-12-10): cotas diárias + interruptores. Ver docs/VERTAL-GAME-KIT.md.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { publishQuotaFor, VGK_QUOTA_DEFAULTS, vgkKilled, vgkQuotaLimit, vgkQuotaRefund, vgkQuotaTake } from '../../supabase/functions/_shared/vibeGameKit/quota';
import { gameAssetsStep } from '../../supabase/functions/_shared/vibeGameKit/assetsStep';
import { handleVgk } from '../../supabase/functions/_shared/vibeGameKit/online';

const LAERCIO = '5441b397-7be8-44fc-87e8-8057fdb79a0e';
const OTHER = '11111111-1111-4111-8111-111111111111';

/** In-memory twin of public.vgk_quota_take. */
function fakeAdmin() {
  const used = new Map<string, number>();
  const calls: Array<{ subject: string; feature: string; want: number; limit: number }> = [];
  return {
    used, calls,
    rpc: async (name: string, a: { _subject: string; _feature: string; _want: number; _limit: number }) => {
      if (name !== 'vgk_quota_take') return { data: null, error: { message: 'no' } };
      calls.push({ subject: a._subject, feature: a._feature, want: a._want, limit: a._limit });
      const k = `${a._subject}:${a._feature}`; const u = used.get(k) ?? 0;
      const g = a._want < 0 ? Math.max(a._want, -u) : Math.min(a._want, Math.max(a._limit - u, 0));
      used.set(k, u + g);
      return { data: g, error: null };
    },
  };
}

describe('vgk quotas', () => {
  it('limits: defaults, owner ×10, override via VERTAL_VGK_QUOTAS in VERTAL_GPU_CONFIG', () => {
    expect(vgkQuotaLimit({}, 'voice_lines', OTHER)).toBe(VGK_QUOTA_DEFAULTS.voice_lines);
    expect(vgkQuotaLimit({}, 'build_android', LAERCIO)).toBe(VGK_QUOTA_DEFAULTS.build_android * 10);
    expect(vgkQuotaLimit({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VGK_QUOTAS: { voice_lines: 50 } }) }, 'voice_lines', OTHER)).toBe(50);
    expect(vgkQuotaLimit({ VERTAL_VGK_QUOTAS: '{"images":0}' }, 'images', OTHER)).toBe(0);
    expect(vgkQuotaLimit({ VERTAL_VGK_QUOTAS: 'not json' }, 'images', OTHER)).toBe(VGK_QUOTA_DEFAULTS.images);
  });
  it('kill switch per feature (string or array, "all")', () => {
    expect(vgkKilled({}, 'voices')).toBe(false);
    expect(vgkKilled({ VERTAL_VGK_KILL: 'voices, android' }, 'android')).toBe(true);
    expect(vgkKilled({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VGK_KILL: ['steam'] }) }, 'steam')).toBe(true);
    expect(vgkKilled({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VGK_KILL: 'all' }) }, 'web')).toBe(true);
    expect(publishQuotaFor('android')).toEqual({ quota: 'build_android', kill: 'android' });
    expect(publishQuotaFor('web')).toBeNull();
  });
  it('take grants up to the limit, refunds give back, fail-closed for non-owners', async () => {
    const a = fakeAdmin();
    const env = { VERTAL_VGK_QUOTAS: '{"build_desktop":2}' };
    expect((await vgkQuotaTake(a, env, OTHER, 'build_desktop', 1)).ok).toBe(true);
    expect((await vgkQuotaTake(a, env, OTHER, 'build_desktop', 1)).ok).toBe(true);
    const third = await vgkQuotaTake(a, env, OTHER, 'build_desktop', 1);
    expect(third).toMatchObject({ ok: false, granted: 0, limit: 2 });
    await vgkQuotaRefund(a, OTHER, 'build_desktop', 1);
    expect((await vgkQuotaTake(a, env, OTHER, 'build_desktop', 1)).ok).toBe(true);
    const broken = { rpc: async () => ({ data: null, error: { message: 'function does not exist' } }) };
    expect((await vgkQuotaTake(broken, {}, OTHER, 'voice_lines', 5)).granted).toBe(0);
    expect((await vgkQuotaTake(broken, {}, LAERCIO, 'voice_lines', 5)).granted).toBe(5);
  });
  it('online writes of a published game are capped per game; reads are not', async () => {
    const P = '22222222-2222-4222-8222-222222222222'; const PL = '33333333-3333-4333-8333-333333333333';
    const db = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { user_id: OTHER } }) }), match: () => ({ maybeSingle: async () => ({ data: null }) }) }), upsert: async () => ({ error: null }) }) };
    let allow = false;
    const deps = { db, ownerAllowed: () => true, writeAllowed: async () => allow };
    expect((await handleVgk({ project: P, player: PL, op: 'save_put', data: { a: 1 } }, deps))[0]).toBe(429);
    expect((await handleVgk({ project: P, player: PL, op: 'save_get' }, deps))[0]).toBe(200);
    allow = true;
    expect((await handleVgk({ project: P, player: PL, op: 'save_put', data: { a: 1 } }, deps))[0]).toBe(200);
  });
  it('Asset Studio: a non-owner over the image quota generates nothing and is told why; voices/images killed = skipped', async () => {
    const a = fakeAdmin(); a.used.set(`${OTHER}:images`, 24);
    const events: Array<Record<string, unknown>> = [];
    const proposed = new Map<string, { content: string }>();
    proposed.set('src/game/config.ts', { content: 'export const config = { title: "T", art: { music: "https://x/m.mp3" } };' });
    proposed.set('src/game/world.ts', { content: 'export const world = { characters: [{ id: "a", name: "Ana", look: { skin: "#c89" } }] };' });
    let fetched = 0;
    const fetchImpl = (async () => { fetched++; return new Response('{}', { status: 500 }); }) as unknown as typeof fetch;
    const env = { SUPABASE_URL: 'https://s', VERTAL_VIBE_GAME_ASSETS_ENABLED: 'all' };
    await gameAssetsStep({ userId: OTHER, token: 't', proposed, tree: [], read: async () => '', send: (e) => events.push(e), env, fetchImpl, admin: a });
    expect(fetched).toBe(0);
    expect(events.some((e) => /Limite diário/.test(String(e.title)))).toBe(true);
    const killed = await gameAssetsStep({ userId: OTHER, token: 't', proposed, tree: [], read: async () => '', send: () => {}, env: { ...env, VERTAL_VGK_KILL: 'images,voices' }, fetchImpl, admin: a });
    expect(killed).toBeNull();
  });
  it('migration is additive, RLS on, function service-role only', () => {
    const sql = fs.readFileSync('supabase/migrations/20261210120000_vgk_quotas.sql', 'utf8');
    expect(sql).not.toMatch(/\b(drop|alter\s+table\s+public\.(?!vgk_daily_usage))/i);
    expect(sql).toMatch(/enable row level security/);
    expect(sql).toMatch(/revoke execute on function public\.vgk_quota_take[^;]+from public, anon, authenticated/);
    expect(sql).not.toMatch(/create policy/i);
  });
});
