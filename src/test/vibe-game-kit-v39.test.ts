// @vitest-environment node
// Vertal Game Kit 3D v3.9 (fase 8, 2026-12-10) + absorção no Vertal Dev: dialogue staging, tree LOD, Auto-QA for hidden
// mouths / perf budget (per tier, only growth vs the last self-test is news), story text in the player's language, the three
// app helpers (accessibility, photo filters, fast 3D) for any Vibe Code app, and faster app narration (early warm-up, all
// languages at once, quicker polling, content cache — no new GPU capacity).
import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { PERF_BUDGET, PERF_REGRESSION, perfIssue, mouthIssue, issueText } from '../../templates/vibe-game-3d/src/engine/director';
import { VGK_VERSION, VGK_PATCH } from '../../templates/vibe-game-3d/src/engine/version';
import { GAME_KIT_FILES } from '../../supabase/functions/_shared/vibeGameKit/template.generated';
import { generateVoices, readDubs, type VoiceReply } from '../../supabase/functions/_shared/vibeGameKit/voices';
import { appNarrationStep, narrationFastOn, warmNarrationVoices } from '../../supabase/functions/_shared/vibeAppKit/narrationStep';
import { NARRATION_AUDIO_PATH, NARRATION_PATH, readNarrationAudio } from '../../supabase/functions/_shared/vibeAppKit/narration';
import { APP_HELPERS, applyHelpers, helperEnabled, helperRuntime, wantedHelpers } from '../../supabase/functions/_shared/vibeAppKit/appKit39';
import { render as renderRuntimes } from '../../scripts/app-kit/build-runtimes.mjs';

const file = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)?.content ?? '';

describe('v3.9 engine', () => {
  it('version and generated template are 3.9', () => {
    expect(VGK_VERSION).toMatch(/^(3\.9|4\.\d)\.0$/); expect(VGK_PATCH).toMatch(/^(3\.9\.0|4\.\d\.\d)$/); // v4.0 keeps every 3.9 feature
    expect(file('src/engine/version.ts')).toMatch(/(3\.9|4\.\d)\.0/);
    expect(file('src/engine/fonts.ts')).toMatch(/SIL Open Font License/);
  });
  it('perf budget: realistic per tier, low note without baseline, only growth > 15 % is news with one', () => {
    expect(PERF_BUDGET.low.calls).toBeLessThan(PERF_BUDGET.medium.calls); expect(PERF_BUDGET.medium.calls).toBeLessThan(PERF_BUDGET.high.calls);
    // phase 8 village measurements (low): 250–350 calls / 200–280k triangles → inside the budget
    expect(perfIssue('ch2', 'chapter start', 'low', 342, 268_770)).toBeNull();
    const note = perfIssue('ch2', 'chapter start', 'low', 450, 300_000)!; expect(note.severity).toBe('low');
    expect(perfIssue('ch2', 'chapter start', 'low', 700, 300_000)!.severity).toBe('high'); // > 1.5× budget
    expect(perfIssue('ch2', 'chapter start', 'low', 450, 300_000, { calls: 440, tris: 300_000 })).toBeNull(); // was already that heavy
    const grew = perfIssue('ch2', 'chapter start', 'low', 450, 300_000, { calls: 300, tris: 300_000 })!;
    expect(grew.severity).toBe('high'); expect(grew.at).toMatch(/was 300/);
    expect(PERF_REGRESSION).toBeCloseTo(1.15);
  });
  it('mouth check: only shots facing the speaker, all three lip points blocked; flagged frames are kept as shots', () => {
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/fwd\.dot\(toCam\) < 0\.7/);
    expect(g).toMatch(/for \(const lx of \[0, -0\.6, 0\.6\]\)/);
    expect(g).toMatch(/· mouth-hidden`, undefined, true\)/);
    expect(issueText(mouthIssue('ch4', 'Seu Bento', 'line 1, close shot'))).toMatch(/mouth is covered/);
  });
  it('staging: a placed newcomer is moved where the player can see them; close/two shots keep the lips clear', () => {
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/private blockedFromPlayer\(/); expect(g).toMatch(/private unhide\(/);
    expect(g).toMatch(/this\.spot\(s\.at\), s\.behavior\?\.type === "sit" \|\| s\.behavior\?\.type === "sleep", true\)/);
    expect(g).toMatch(/lips && sp\.rig\.mouth/);
    expect(g).toMatch(/const want = spread > 3 \|\| grp\.length \? Math\.min\(7, Math\.max\(3\.4, 1\.4 \+ spread \* 0\.85\)\) : 3\.4/); // v4.0.1: three-shots widen too
  });
  it('perf baseline is kept per game and tier in the browser', () => {
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/vgk-perf:\$\{slug\(this\.data\.config\.title\)\}:\$\{this\.settings\.quality\}/);
    expect(g).toMatch(/baseline: Object\.keys\(perfBase\)\.length \? perfBase : null/);
  });
});

describe('v3.9 dubs: story text in the dub language', () => {
  it('readDubs keeps ui strings next to the lines', () => {
    const src = `export const dubs = { "pt-BR": { label: "Português (BR)", lines: { "Hello.": "Olá." }, ui: { "The Dare": "O Desafio", "Find Tico.": "Encontre o Tico." } } };`;
    const d = readDubs(src);
    expect(d).toHaveLength(1); expect(d[0].lines['Hello.']).toBe('Olá.');
    expect(d[0].ui).toEqual({ 'The Dare': 'O Desafio', 'Find Tico.': 'Encontre o Tico.' });
    expect(readDubs(`export const dubs = { "pt-BR": { lines: { "Hi.": "Oi." } } };`)[0].ui).toBeUndefined();
  });
});

describe('Fase 8 · narração mais rápida (sem GPU nova)', () => {
  const reply = (n: number): VoiceReply => ({ lines: Array.from({ length: n }, (_, i) => ({ key: `k${i}`, who: 'narrator', text: `Line ${i}.`, voice: 'af_heart' })), totalChars: n * 8 });
  it('generateVoices: chunk 0 first, the rest in parallel batches, all open jobs polled per round', async () => {
    const order: number[] = []; let inflight = 0, peak = 0;
    const speak = vi.fn(async (b: Record<string, unknown>) => { inflight++; peak = Math.max(peak, inflight); order.push(Number(b.chunk_index)); await new Promise((r) => setTimeout(r, 5)); inflight--; return { status: 200, job_id: `j${b.chunk_index}` }; });
    let round = 0; const status = vi.fn(async (j: string) => ({ audio_url: round > 0 || j === 'j0' ? `https://x/${j}.mp3` : null }));
    const sleeps: number[] = [];
    const res = await generateVoices([reply(6)], { speak, status, host: async (u) => u, sleep: async (ms) => { sleeps.push(ms); round++; }, pollMs: 800, submitConcurrency: 4 });
    expect(order[0]).toBe(0); expect(peak).toBeGreaterThan(1); expect(peak).toBeLessThanOrEqual(4);
    expect(res.made).toHaveLength(6); expect(sleeps.every((s) => s === 800)).toBe(true);
    expect(status.mock.calls.length).toBeLessThanOrEqual(6 + 5); // round 1 asks all 6, round 2 the 5 still open
  });
  it('generateVoices defaults stay as before (2 s, in order) for games', async () => {
    const order: number[] = [];
    const sleeps: number[] = [];
    let n = 0;
    await generateVoices([reply(3)], { speak: async (b) => { order.push(Number(b.chunk_index)); return { status: 200, job_id: `j${b.chunk_index}` }; }, status: async () => ({ audio_url: n++ > 2 ? 'https://x/a.mp3' : null }), host: async (u) => u, sleep: async (ms) => { sleeps.push(ms); } });
    expect(order).toEqual([0, 1, 2]); expect(sleeps[0]).toBe(2000);
  });
  it('warm-up asks creative-music voice_chat_warm (no charge) and never throws; kill switch respected', async () => {
    const calls: Array<{ url: string; body: string }> = [];
    const f = vi.fn(async (url: string, init?: RequestInit) => { calls.push({ url, body: String(init?.body) }); return new Response(JSON.stringify({ ok: true, warming: true }), { status: 200 }); }) as unknown as typeof fetch;
    const env = { SUPABASE_URL: 'https://p.supabase.co', SUPABASE_ANON_KEY: 'a' };
    expect(await warmNarrationVoices({ token: 't', env, fetchImpl: f })).toBe(true);
    expect(calls[0].url).toBe('https://p.supabase.co/functions/v1/creative-music'); expect(JSON.parse(calls[0].body)).toEqual({ action: 'voice_chat_warm' });
    expect(await warmNarrationVoices({ token: 't', env: { ...env, VERTAL_VIBE_NARRATION_FAST: 'false' }, fetchImpl: f })).toBe(false);
    expect(await warmNarrationVoices({ token: 't', env: { ...env, VERTAL_VGK_KILL: 'narration' }, fetchImpl: f })).toBe(false);
    const bad = (async () => { throw new Error('down'); }) as unknown as typeof fetch;
    expect(await warmNarrationVoices({ token: 't', env, fetchImpl: bad })).toBe(false);
    expect(narrationFastOn({})).toBe(true); expect(narrationFastOn({ VERTAL_VIBE_NARRATION_FAST: 'off' })).toBe(false);
  });
  it('appNarrationStep: languages recorded at the same time; a line already recorded by this user is reused (not charged)', async () => {
    const narration = `export const narration = { "pt-BR": { label: "Português (BR)", voice: "female", lines: { welcome: "Olá, bem-vindo!", bye: "Tchau!" } }, "en": { label: "English", voice: "female", lines: { welcome: "Hello, welcome!", bye: "Bye!" } } };`;
    const proposed = new Map<string, { content: string }>([[NARRATION_PATH, { content: narration }]]);
    const stored = new Map<string, boolean>();
    const bucket = {
      upload: async (p: string) => { stored.set(p, true); return { error: null }; },
      getPublicUrl: (p: string) => ({ data: { publicUrl: `https://cdn/${p}` } }),
    };
    let started: Record<string, number> = {}; let speaks = 0;
    const t0 = Date.now();
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'HEAD') { const hit = [...stored.keys()].some((k) => url.endsWith(k)); return new Response(null, { status: hit ? 200 : 404, headers: { 'content-type': hit ? 'audio/mpeg' : 'application/json' } }); }
      if (url.startsWith('https://audio/')) return new Response(new Uint8Array([1, 2, 3]), { status: 200 });
      const b = JSON.parse(String(init?.body ?? '{}'));
      if (b.action === 'voice_chat_warm') return new Response(JSON.stringify({ ok: true, warming: true }));
      if (b.action === 'voice_chat_speak') { speaks++; const lang = /[ãéá]|Tchau/.test(b.text) ? 'pt' : 'en'; started[lang] = started[lang] ?? Date.now() - t0; await new Promise((r) => setTimeout(r, 20)); return new Response(JSON.stringify({ ok: true, job_id: `${lang}-${b.chunk_index}-${b.reply_key}` })); }
      if (b.action === 'voice_chat_status') return new Response(JSON.stringify({ audio_url: `https://audio/${b.job_id}.mp3` }));
      return new Response('{}', { status: 404 });
    }) as unknown as typeof fetch;
    const events: Array<Record<string, unknown>> = [];
    const admin = { rpc: async () => ({ data: 300, error: null }), from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) }) }) };
    const r = await appNarrationStep({ userId: 'u1', token: 't', projectId: 'p1', proposed: proposed as never, tree: [], read: async () => '', send: (e) => events.push(e), env: { SUPABASE_URL: 'https://p.supabase.co', SUPABASE_ANON_KEY: 'a' }, fetchImpl: f, bucket, admin, budgetMs: 20_000 });
    expect(r?.made).toBe(4); expect(r?.left).toBe(0);
    expect(Math.abs((started.pt ?? 0) - (started.en ?? 0))).toBeLessThan(15); // both languages start together
    const audio = readNarrationAudio(proposed.get(NARRATION_AUDIO_PATH)!.content);
    expect(Object.keys(audio).sort()).toEqual(['en', 'pt-BR']);
    expect(audio['pt-BR'].welcome.url).toMatch(/app-voices\/u1\/_lines\/pt-br\/[^/]+\/[^/]+\.mp3$/);
    // second run of the same app text (e.g. another project): every line is a cache hit → no new recording
    const before = speaks;
    const proposed2 = new Map<string, { content: string }>([[NARRATION_PATH, { content: narration }]]);
    const r2 = await appNarrationStep({ userId: 'u1', token: 't', projectId: 'p2', proposed: proposed2 as never, tree: [], read: async () => '', send: () => {}, env: { SUPABASE_URL: 'https://p.supabase.co', SUPABASE_ANON_KEY: 'a' }, fetchImpl: f, bucket, admin, budgetMs: 20_000 });
    expect(speaks).toBe(before); expect(r2?.made).toBe(4);
    expect(fs.readFileSync('supabase/functions/vibe-code-agent/index.ts', 'utf8')).toMatch(/if \(narrationOn\) void warmNarrationVoices\(\{ token \}\)/);
  });
});

describe('Fase 8 · ajudantes do Vertal em qualquer app', () => {
  it('runtimes generated from templates/vertal-app-kit are up to date', () => {
    expect(fs.readFileSync('supabase/functions/_shared/vibeAppKit/runtimes.generated.ts', 'utf8')).toBe(renderRuntimes());
  });
  it('asks → helpers; off switches; runtime added when imported; font embedded', () => {
    expect(wantedHelpers('quero acessibilidade e fonte para dislexia')).toEqual(['access']);
    expect(wantedHelpers('filtros de foto bonitos e cartão para compartilhar')).toEqual(['photo']);
    expect(wantedHelpers('meu app three.js está lento no celular')).toEqual(['perf3d']);
    expect(wantedHelpers('app 3d bonito')).toEqual([]);
    expect(wantedHelpers('acessibilidade', [], { VERTAL_VGK_KILL: 'access' })).toEqual([]);
    expect(helperEnabled({ VERTAL_VIBE_APP_PHOTO_ENABLED: 'false' }, 'photo')).toBe(false);
    const proposed = new Map([['src/App.tsx', { content: 'import { applyAccess } from "./lib/vertalAccess";' }]]);
    expect(applyHelpers(proposed, [])).toEqual(['access']);
    expect(proposed.get(APP_HELPERS.access.path)!.content).not.toMatch(/__VERTAL_OPEN_DYSLEXIC_WOFF2__/);
    expect(helperRuntime('access').length).toBeGreaterThan(20_000);
  });
});

describe('v3.9 chapter opening', () => {
  it('turns toward the first objective from 0.6 m (no facing left over from the previous chapter)', () => {
    expect(file('src/engine/game.ts')).toMatch(/if \(d < 0\.6 \|\| d > 40\) return;/);
  });
});
