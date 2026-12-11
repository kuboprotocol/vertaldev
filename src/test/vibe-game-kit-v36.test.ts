// Vertal Game Kit 3D v3.6 (2026-12-10): AI Director / Auto-QA, atmosphere, lip-sync, adaptive music, narrator shots, dubs.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GAME_KIT_FILES } from '../../supabase/functions/_shared/vibeGameKit/template.generated';
import { checkFrame, Director, issueText } from '../../templates/vibe-game-3d/src/engine/director';
import { handleGameQa, parseShots, parseVerdict } from '../../supabase/functions/_shared/vibeGameKit/qa';
import { dubVoiceLang, lineKey, readDubs } from '../../supabase/functions/_shared/vibeGameKit/voices';
import { gameAssetsStep } from '../../supabase/functions/_shared/vibeGameKit/assetsStep';
import { readAssetsFile } from '../../supabase/functions/_shared/vibeGameKit/assets';
import { autoQaLabel } from '@/components/vibe-preview/GameSelfTest';

// jsdom has no AbortSignal.timeout (the Asset Studio uses it for its calls)
if (typeof (AbortSignal as unknown as { timeout?: unknown }).timeout !== 'function') (AbortSignal as unknown as { timeout: (ms: number) => AbortSignal }).timeout = () => new AbortController().signal;
const file = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)?.content ?? '';
const LAERCIO = '5441b397-7be8-44fc-87e8-8057fdb79a0e';
const flat = { insideAny: () => false, rayHit: (_o: THREE.Vector3, _d: THREE.Vector3, max: number) => max, height: () => 0 };
const person = (id: string, x: number, z: number, extra: Partial<{ y: number; pose: string }> = {}) => ({ id, name: id, pos: new THREE.Vector3(x, extra.y ?? 0, z), height: 1.6, pose: extra.pose ?? 'stand', visible: true });
function cam(pos: [number, number, number], look: [number, number, number], fov = 40) {
  const c = new THREE.PerspectiveCamera(fov, 16 / 9, 0.1, 500); c.position.set(...pos); c.lookAt(...look); return c;
}

describe('v3.6 AI Director / Auto-QA (engine)', () => {
  it('a clean conversation frame has no issues', () => {
    const sp = person('bento', 0, 0), pl = person('joao', 1, 1);
    expect(checkFrame({ camera: cam([0, 1.5, 3], [0, 1.4, 0]), world: flat, speaker: sp, cast: [sp, pl], dialogue: true, chapter: 'ch4', at: 'line 1' })).toEqual([]);
  });
  it('flags camera in a wall, hidden speaker, face cut, floating, tiny and empty frames', () => {
    const sp = person('bento', 0, 0);
    const walled = { ...flat, insideAny: () => true, rayHit: () => 0.5 };
    const kinds = checkFrame({ camera: cam([0, 1.5, 3], [0, 1.4, 0]), world: walled, speaker: sp, cast: [sp], dialogue: true, chapter: 'c', at: 'x' }).map((i) => i.kind);
    expect(kinds).toEqual(expect.arrayContaining(['camera-in-wall', 'hidden']));
    expect(checkFrame({ camera: cam([0, 1.5, 3], [0, -2, 0]), world: flat, speaker: sp, cast: [sp], dialogue: true, chapter: 'c', at: 'x' }).map((i) => i.kind)).toContain('face-cut');
    const floater = person('tico', 0, 0, { y: 1 });
    expect(checkFrame({ camera: cam([0, 3, 6], [0, 1, 0]), world: flat, speaker: null, cast: [floater], dialogue: false, chapter: 'c', at: 'x' }).map((i) => i.kind)).toEqual(['floating']);
    expect(checkFrame({ camera: cam([0, 1.5, 10], [0, 1.4, 0], 60), world: flat, speaker: sp, cast: [sp], dialogue: true, chapter: 'c', at: 'x' }).map((i) => i.kind)).toContain('tiny');
    // v3.6.1: past 14 m the speaker is an off-screen voice (low note), not a framing bug
    expect(checkFrame({ camera: cam([0, 1.5, 120], [0, 1.4, 0], 20), world: flat, speaker: sp, cast: [sp], dialogue: true, chapter: 'c', at: 'x' }).map((i) => i.kind)).toEqual(['offscreen']);
    expect(checkFrame({ camera: cam([0, 1.5, 3], [0, 1.5, 10]), world: flat, speaker: sp, cast: [sp], dialogue: true, chapter: 'c', at: 'x' }).map((i) => i.kind)).toContain('face-cut'); // v3.6.1: no extra "empty" on a face-cut frame
  });
  it('director dedupes issues and writes "[autoqa]" lines with a data-level fix', () => {
    const d = new Director();
    const i = { kind: 'hidden' as const, chapter: 'ch4', who: 'Seu Bento', at: 'line 2', hint: 'move it' };
    d.add([i, i]); expect(d.issues).toHaveLength(1);
    expect(issueText(i)).toMatch(/^\[autoqa\] chapter "ch4" \(line 2\): Seu Bento is hidden behind something\. Fix: move it\.$/);
  });
  it('engine 3.6 wires the director into the self-test, lip-sync, stems, atmosphere, narrator shots and dubs', () => {
    const g = file('src/engine/game.ts');
    expect(file('src/engine/version.ts')).toMatch(/"(3\.([6-9]|[1-9][0-9])|4\.[0-9]+)\.[0-9]+"/);
    expect(g).toMatch(/qa: \{ version: 1, issues: qaOut\.issues, shots: qaOut\.shots/);
    expect(g).toMatch(/this\.audio\.lip\(\)/);
    expect(g).toMatch(/this\.audio\.setIntensity\(this\.sceneIntensity\(\)\)/);
    expect(g).toMatch(/narratorShot\(line\.text\)/);
    expect(g).toMatch(/new Atmosphere\(/);
    expect(g).toMatch(/data-vgk-dub/);
    expect(file('src/engine/audio.ts')).toMatch(/lip\(\): \{ open: number; wide: number \} \| null/);
    expect(file('src/engine/types.ts')).toMatch(/dubs\?: Record<string, GameDub>/);
    expect(file('src/engine/atmosphere.ts')).toMatch(/class Atmosphere/);
  });
});

describe('v3.6 Auto-QA vision (creative-router game_qa)', () => {
  const img = 'data:image/jpeg;base64,' + 'A'.repeat(40);
  it('keeps only real image data URLs (max 12) and parses the model verdict', () => {
    expect(parseShots({ shots: [{ chapter: 'a', image: img }, { chapter: 'b', image: 'https://x/y.jpg' }, ...Array(20).fill({ chapter: 'c', image: img })] })).toHaveLength(12);
    expect(parseVerdict('```json\n{"ok":false,"problems":[{"what":"arm through the head","who":"Joãozinho","fix":"pose stand"}]}\n```', 'ch3')).toEqual([{ chapter: 'ch3', what: 'arm through the head', who: 'Joãozinho', fix: 'pose stand' }]);
    expect(parseVerdict('{"ok":true}', 'x')).toEqual([]);
    expect(parseVerdict('nonsense', 'x')).toEqual([]);
  });
  it('quota, kill switch and the vision call', async () => {
    const vision = async () => ({ text: '{"ok":false,"problems":[{"what":"camera inside a wall","who":null,"fix":"move the spot"}]}' });
    expect((await handleGameQa({ shots: [{ chapter: 'a', image: img }] }, { killed: true, take: async () => ({ ok: true, limit: 6 }), vision }))[0]).toBe(503);
    expect((await handleGameQa({ shots: [] }, { killed: false, take: async () => ({ ok: true, limit: 6 }), vision }))[0]).toBe(400);
    expect((await handleGameQa({ shots: [{ chapter: 'a', image: img }] }, { killed: false, take: async () => ({ ok: false, limit: 6 }), vision }))[1].error).toBe('daily_quota');
    const [st, out] = await handleGameQa({ shots: [{ chapter: 'ch8', image: img }] }, { killed: false, take: async () => ({ ok: true, limit: 6 }), vision });
    expect(st).toBe(200);
    expect((out.problems as Array<{ text: string }>)[0].text).toBe('[autoqa-vision] chapter "ch8": camera inside a wall. Fix: move the spot.');
  });
  it('Vibe Code badge text', () => {
    const r = { type: 'vgk-selftest' as const, ok: true, finished: true, chapters: 2, reached: 2, seconds: 3, errors: [], qa: { version: 1, issues: [{ kind: 'hidden', chapter: 'a', text: 'x' }], shots: [{ chapter: 'a', label: 'l', image: img }] } };
    expect(autoQaLabel(r, { running: true, problems: 0, checked: 0 })).toMatch(/olhando 1 cena/);
    expect(autoQaLabel(r, { running: false, problems: 1, checked: 1 })).toBe('Auto-QA: 2 problema(s) de cena → Corrigir erros');
    expect(autoQaLabel({ ...r, qa: { ...r.qa, issues: [] } }, { running: false, problems: 0, checked: 1 })).toBe('Auto-QA: cenas ok (1 vistas)');
  });
});

describe('v3.6 dubbed voice track (Asset Studio)', () => {
  const dubsSrc = `export const dubs = { "pt-BR": { label: "Português (BR)", lines: { "Hello, Bento!": "Olá, Seu Bento!", 'Don\\'t go.': "Não vá." } } };`;
  it('reads src/game/dubs.ts without running it', () => {
    expect(readDubs(dubsSrc)).toEqual([{ lang: 'pt-BR', label: 'Português (BR)', lines: { 'Hello, Bento!': 'Olá, Seu Bento!', "Don't go.": 'Não vá.' } }]);
    expect(dubVoiceLang('pt-BR')).toBe('pt');
    expect(readDubs('')).toEqual([]);
  });
  it('records the dub with the Portuguese cast and writes assets.dubs (voices + subtitles by the original line key)', async () => {
    const proposed = new Map<string, { content: string }>();
    proposed.set('src/game/config.ts', { content: 'export const config = { title: "T", art: { music: "https://x/m.mp3" } };' });
    proposed.set('src/game/world.ts', { content: 'export const world = { characters: [{ id: "joao", name: "Joãozinho", role: "boy, 9 years old", voicePreset: "en-boy" }] };' });
    proposed.set('src/game/story.ts', { content: 'lines: [ { who: "joao", text: "Hello, Bento!" }, { who: "narrator", text: "Don\'t go." } ]' });
    proposed.set('src/game/dubs.ts', { content: dubsSrc });
    const voicesAt: string[] = []; const uploads: string[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      const b = init?.body ? JSON.parse(String(init.body)) : {};
      if (String(url).endsWith('/creative-music') && b.action === 'voice_chat_speak') { voicesAt.push(b.voice); return new Response(JSON.stringify({ job_id: 'j' + b.chunk_index }), { status: 200 }); }
      if (String(url).endsWith('/creative-music') && b.action === 'voice_chat_status') return new Response(JSON.stringify({ audio_url: 'https://signed/' + b.job_id }), { status: 200 });
      if (String(url).startsWith('https://signed/')) return new Response(new Uint8Array([1, 2]), { status: 200 });
      return new Response('{}', { status: 500 });
    }) as unknown as typeof fetch;
    const bucket = { upload: async (p: string) => { uploads.push(p); return { error: null }; }, getPublicUrl: (p: string) => ({ data: { publicUrl: 'https://pub/' + p } }) };
    const admin = { rpc: async (_n: string, a: { _want: number }) => ({ data: a._want, error: null }) };
    const env = { SUPABASE_URL: 'https://s', VERTAL_VIBE_GAME_VOICES_ENABLED: 'all', VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VGK_KILL: 'images' }) };
    const ev: unknown[] = [];
    await gameAssetsStep({ userId: LAERCIO, token: 't', proposed, tree: [], read: async () => '', send: (e) => ev.push(e), env, fetchImpl, bucket, admin, projectId: 'p1' });
    const a = readAssetsFile(proposed.get('src/game/assets.ts')?.content);
    const k = lineKey('joao', 'Hello, Bento!');
    expect(a.dubs?.['pt-BR']?.text?.[k]).toBe('Olá, Seu Bento!');
    expect(a.dubs?.['pt-BR']?.voices?.[k]).toMatch(/dub-pt-br\//);
    expect(voicesAt).toEqual(expect.arrayContaining(['preset:pt-br-menino', 'preset:pt-br-feminina']));
    expect(uploads.some((u) => u.includes('/dub-pt-br/'))).toBe(true);
  });
});
