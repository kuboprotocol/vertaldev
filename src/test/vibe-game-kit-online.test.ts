// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
// buildGame imports the browser Supabase client; node has no WebSocket here, so stub it (nothing in this file talks to it).
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
import fs from 'node:fs';
import path from 'node:path';
import { GAME_KIT_FILES, gameKitPromptBlock } from '../../supabase/functions/_shared/vibeGameKit/index';
import { boardAscending, handleVgk, parseVgk } from '../../supabase/functions/_shared/vibeGameKit/online';
import { steamAchievementFiles } from '../lib/gamePublish/buildGame';
import { I18N_KEYS, I18N_TABLES } from '../../templates/vibe-game-3d/src/engine/i18n';

const file = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)?.content ?? '';
const P = '2314bead-a8ae-4343-90c5-badaa40d4eab', PL = '11111111-1111-4111-8111-111111111111';

function fakeDb(owner = '5441b397-7be8-44fc-87e8-8057fdb79a0e') {
  const rows: Record<string, Array<Record<string, unknown>>> = { vgk_saves: [], vgk_unlocks: [], vgk_scores: [], vgk_events: [] };
  const q = (table: string) => {
    let filt: Array<(r: Record<string, unknown>) => boolean> = []; let ord: [string, boolean] | null = null; let lim = 1000;
    const api: Record<string, unknown> = {
      select: () => api, match: (m: Record<string, unknown>) => { filt.push((r) => Object.entries(m).every(([k, v]) => r[k] === v)); return api; },
      eq: (k: string, v: unknown) => { filt.push((r) => r[k] === v); return api; }, gte: () => api,
      order: (k: string, o: { ascending: boolean }) => { ord = ord ?? [k, o.ascending]; return api; }, limit: (n: number) => { lim = n; return api; },
      maybeSingle: async () => table === 'projects' ? { data: { user_id: owner } } : { data: rows[table].filter((r) => filt.every((f) => f(r)))[0] ?? null },
      upsert: async (row: Record<string, unknown>, o: { onConflict: string; ignoreDuplicates?: boolean }) => {
        const keys = o.onConflict.split(','); const i = rows[table].findIndex((r) => keys.every((k) => r[k] === row[k]));
        if (i >= 0) { if (!o.ignoreDuplicates) rows[table][i] = { ...rows[table][i], ...row }; } else rows[table].push(row); return { error: null };
      },
      insert: async (row: Record<string, unknown>) => { rows[table].push(row); return { error: null }; },
      then: (res: (v: unknown) => void) => { let out = rows[table].filter((r) => filt.every((f) => f(r))); if (ord) { const [k, asc] = ord; out = [...out].sort((a, b) => (Number(a[k]) - Number(b[k])) * (asc ? 1 : -1)); } res({ data: out.slice(0, lim), count: out.length }); },
    };
    return api;
  };
  return { db: { from: q }, rows };
}

describe('Vertal Game Kit 3D v3.2 · online services, i18n, Steam achievements', () => {
  it('validates requests: uuids, ops, payload size, generated names only (kids safe)', () => {
    expect(parseVgk({ project: 'x', player: PL, op: 'save_get' })).toEqual({ error: 'bad_project' });
    expect(parseVgk({ project: P, player: PL, op: 'nope' })).toEqual({ error: 'bad_op' });
    expect(parseVgk({ project: P, player: PL, op: 'save_put', data: { a: 'x'.repeat(40_000) } })).toEqual({ error: 'too_big' });
    expect(parseVgk({ project: P, player: PL, op: 'score', score: 5, name: 'my real name' })).toEqual({ error: 'bad_name' });
    expect(parseVgk({ project: P, player: PL, op: 'score', score: 5, name: 'Kind Otter 42', kind: 'time' })).toMatchObject({ score: 5, kind: 'time' });
    expect(parseVgk({ project: P, player: PL, op: 'event', name: 'chapter_done', props: { chapter: 'ch1', email: 'x'.repeat(200), nested: { a: 1 } } })).toMatchObject({ ev: 'chapter_done', props: { chapter: 'ch1', email: 'x'.repeat(64) } });
    expect(boardAscending('time')).toBe(true); expect(boardAscending('choices')).toBe(false);
  });

  it('cloud save, unlocks, best score per player and the top 10; not enabled for other owners', async () => {
    const { db, rows } = fakeDb();
    const ok = (id: string) => id === '5441b397-7be8-44fc-87e8-8057fdb79a0e';
    expect((await handleVgk({ project: P, player: PL, op: 'save_put', data: { chapter: 'ch3', step: 1 } }, { db, ownerAllowed: ok }))[0]).toBe(200);
    expect((await handleVgk({ project: P, player: PL, op: 'save_get' }, { db, ownerAllowed: ok }))[1].data).toEqual({ chapter: 'ch3', step: 1 });
    await handleVgk({ project: P, player: PL, op: 'unlock', achievement: 'kind-heart' }, { db, ownerAllowed: ok });
    await handleVgk({ project: P, player: PL, op: 'unlock', achievement: 'kind-heart' }, { db, ownerAllowed: ok });
    expect(rows.vgk_unlocks.length).toBe(1);
    await handleVgk({ project: P, player: PL, op: 'score', score: 30, kind: 'time', name: 'Kind Otter 42' }, { db, ownerAllowed: ok });
    const [, out] = await handleVgk({ project: P, player: PL, op: 'score', score: 40, kind: 'time', name: 'Kind Otter 42' }, { db, ownerAllowed: ok });
    expect(out.top).toEqual([{ name: 'Kind Otter 42', score: 30 }]); // slower run does not replace the best time
    const other = fakeDb('22222222-2222-4222-8222-222222222222');
    expect((await handleVgk({ project: P, player: PL, op: 'save_get' }, { db: other.db, ownerAllowed: ok }))[0]).toBe(404);
  });

  it('get-games serves ?vgk=1 before the login check; config turns off the gateway JWT; migration is additive with RLS and no policies', () => {
    const fn = fs.readFileSync(path.resolve(__dirname, '../../supabase/functions/get-games/index.ts'), 'utf8');
    expect(fn.indexOf('searchParams.get("vgk") === "1"')).toBeLessThan(fn.indexOf('return json({ error: "unauthorized" }, 401)'));
    expect(fn).toMatch(/VERTAL_VGK_ONLINE/);
    expect(fs.readFileSync(path.resolve(__dirname, '../../supabase/config.toml'), 'utf8')).toMatch(/\[functions\.get-games\]\s+verify_jwt = false/);
    const sql = fs.readFileSync(path.resolve(__dirname, '../../supabase/migrations/20261209170000_vgk_online.sql'), 'utf8');
    expect(sql).not.toMatch(/\b(drop|alter\s+table\s+public\.(?!vgk_))/i);
    for (const t of ['vgk_saves', 'vgk_unlocks', 'vgk_scores', 'vgk_events']) { expect(sql).toMatch(new RegExp(`create table if not exists public\\.${t}`)); expect(sql).toMatch(new RegExp(`alter table public\\.${t} enable row level security`)); }
    expect(sql).not.toMatch(/create policy/i);
  });

  it('engine: pt-BR and es cover every interface string; online is quiet in tests; achievements, consent, leaderboard wired', () => {
    for (const k of I18N_KEYS) { expect(I18N_TABLES.es[k], k).toBeTruthy(); }
    expect(Object.keys(I18N_TABLES.es).sort()).toEqual(Object.keys(I18N_TABLES.pt).sort());
    const g = file('src/engine/game.ts'), o = file('src/engine/online.ts'), t = file('src/engine/types.ts');
    expect(g).toMatch(/setLang\(data\.config\.lang\)/);
    expect(g).toMatch(/const quiet = \(\/\[\?&\]\(test\|autoplay\)=1\/\.test\(location\.search\) && !\/\[\?&\]online=1\//);
    expect(g).toMatch(/new Online\(data\.config, `vgk:\$\{slug\(data\.config\.title\)\}`, quiet\)/);
    expect(g).toMatch(/unlockFor\(`chapter:\$\{ch\.id\}`\)/);
    expect(g).toMatch(/askConsent\(\)/);
    expect(o).toMatch(/consent !== true\) return/);
    expect(o).toMatch(/vgk:achievement/);
    expect(t).toMatch(/achievements\?: AchievementDef\[\]/);
    expect(t).toMatch(/lang\?: "en" \| "pt" \| "es"/);
    expect(file('src/engine/version.ts')).toMatch(/"(3\.([4-9]|[1-9][0-9])|4\.[0-9]+)\.[0-9]+"/);
    expect(gameKitPromptBlock({ existing: false })).toMatch(/config\.achievements/);
  });

  it('PC/Steam zips get steam/achievements.json with ACH_ names', () => {
    const cfg = `export const config = { title: "X", achievements: [ { id: "kind-heart", title: "Kind heart", description: "You said good morning to Bento's friend.", on: "chapter:ch4" }, { id: "secret", title: "Surprise", description: "?", on: "ending", hidden: true } ] };`;
    const files = steamAchievementFiles(cfg);
    const j = JSON.parse(new TextDecoder().decode(files[0].data));
    expect(files.map((f) => f.path)).toEqual(['steam/achievements.json', 'steam/achievements.csv']);
    expect(j.achievements).toEqual([
      { apiName: 'ACH_KIND_HEART', id: 'kind-heart', displayName: 'Kind heart', description: "You said good morning to Bento's friend.", hidden: false },
      { apiName: 'ACH_SECRET', id: 'secret', displayName: 'Surprise', description: '?', hidden: true },
    ]);
    expect(steamAchievementFiles('export const config = { title: "X" }')).toEqual([]);
  });
});
