// @vitest-environment node
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { GAME_KIT_FILES } from '../../supabase/functions/_shared/vibeGameKit/index';
import { CHAT_VOICE_PRESETS, chatVoicePreset, GAME_VOICE_PRESETS } from '../../supabase/functions/_shared/chatVoice';
import { castAge, castVoices, detectVoiceLang, generateVoices, guessGender, lineKey, planVoiceReplies, readVoiceLines, voicePlanCost, VOICE_MAX_REPLY_LINES } from '../../supabase/functions/_shared/vibeGameKit/voices';
import { planGameAssets, readCharacters } from '../../supabase/functions/_shared/vibeGameKit/assets';
import { lineKey as engineLineKey } from '../../templates/vibe-game-3d/src/engine/util';

const file = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)?.content ?? '';

describe('Vertal Game Kit 3D v3.1 · voiced dialogue (Asset Studio)', () => {
  it('server and engine compute the same line key', () => {
    for (const [w, t] of [['bento', 'My name is Bento. Not \'sir\'.'], ['narrator', '  Saturday   morning.\n'], ['joao', 'Vó, ele nunca pede — é presente!']]) {
      expect(lineKey(w, t)).toBe(engineLineKey(w, t));
    }
    expect(lineKey('a', 'x  y')).toBe(lineKey('a', 'x y'));
    expect(lineKey('a', 'x')).not.toBe(lineKey('b', 'x'));
  });

  it('reads dialogue lines and choice lines, unescaping literals, without duplicates', () => {
    const src = `dialogues: { d1: { lines: [ { who: "bento", text: "My name is \\"Bento\\".", mood: "warm" }, { who: 'tico', text: 'Don\\'t!' } ],
      choice: { prompt: "?", options: [ { text: "ok", then: [ { who: "joao", text: \`Okay.\` } ] } ] } },
      d2: { lines: [ { who: "bento", text: "My name is \\"Bento\\"." }, { who: "x", text: \`Hi \${name}\` } ] } }`;
    const lines = readVoiceLines([src]);
    expect(lines.map((l) => [l.who, l.text])).toEqual([['bento', 'My name is "Bento".'], ['tico', "Don't!"], ['joao', 'Okay.']]);
  });

  it('casts preset voices by language, role words, explicit voice and children', () => {
    expect(detectVoiceLang([{ text: 'Did you see that? Grandma says he is the old man with the sack and you are not.' }])).toBe('en');
    expect(detectVoiceLang([{ text: 'Você viu isso? A vó disse que ele não é mau, é só triste com a vida que está.' }])).toBe('pt');
    expect(guessGender({ id: 'g', name: 'Grandma' })).toBe('female');
    expect(guessGender({ id: 'b', name: 'Seu Bento', role: 'An old carpenter. He walks with a cane.' })).toBe('male');
    expect(guessGender({ id: 'q', name: 'Quinn', voice: 'female' })).toBe('female');
    const world = `characters: [ { id: "joao", name: "Joãozinho", role: "Nine years old", look: { height: 1.32, shirt: "#c8402a" } },
      { id: "bento", name: "Seu Bento", role: "Old carpenter", look: { height: 1.7, beard: true } },
      { id: "mom", name: "Mom", look: { height: 1.65 } }, { id: "lia", name: "Lia", voice: "female", look: { height: 1.4 } } ]`;
    const cast = castVoices(readCharacters(world), 'en');
    // v3.5 casting: kids, elders and the narrator get their own voices
    expect(cast).toMatchObject({ narrator: 'en-narrator', joao: 'en-boy', bento: 'en-elder-male', mom: 'en-female', lia: 'en-girl' });
    expect(castVoices(readCharacters(world), 'pt').bento).toBe('pt-br-idoso');
    expect(castVoices(readCharacters(world), 'es').bento).toBe('es-masculina');
  });

  it('v3.5: friends get different boy voices, explicit voicePreset wins, every cast preset is a real voice', () => {
    const world = `characters: [ { id: "a", name: "Ana", look: { height: 1.3 }, voice: "female" }, { id: "b", name: "Beto", look: { height: 1.3 } },
      { id: "c", name: "Caio", look: { height: 1.4 } }, { id: "d", name: "Davi", look: { height: 1.2 } },
      { id: "g", name: "Grandma", look: { height: 1.6, hunch: 0.3 } }, { id: "x", name: "Xavier", voicePreset: "en-narrator", look: { height: 1.8 } } ]`;
    const cast = castVoices(readCharacters(world), 'en');
    expect(new Set([cast.b, cast.c, cast.d]).size).toBe(3);
    expect(cast).toMatchObject({ a: 'en-girl', g: 'en-elder-female', x: 'en-narrator' });
    for (const lang of ['en', 'pt', 'es'] as const) for (const id of Object.values(castVoices(readCharacters(world), lang))) expect(chatVoicePreset(id), `${lang} ${id}`).not.toBeNull();
    // game voices are not offered in the chat voice picker
    expect(CHAT_VOICE_PRESETS.some((p) => GAME_VOICE_PRESETS.includes(p))).toBe(false);
    expect(castAge({ id: 't', name: 'Tico', look: 'a small child of about 8 years old' })).toBe('child');
  });

  it('plans paid replies (≤ 60 lines each), skips recorded lines, caps the run, prices like chat voice', () => {
    const lines = Array.from({ length: 130 }, (_, i) => ({ key: `k${i}`, who: i % 2 ? 'bento' : 'narrator', text: 'x'.repeat(50) }));
    const have = { k0: 'https://x/k0.mp3' };
    const replies = planVoiceReplies(lines, have, { narrator: 'en-female', bento: 'en-male' }, 'en-male', 125);
    expect(replies.reduce((n, r) => n + r.lines.length, 0)).toBe(125);
    expect(replies.every((r) => r.lines.length <= VOICE_MAX_REPLY_LINES)).toBe(true);
    expect(replies[0].lines[0].key).toBe('k1');
    expect(replies[0].lines[0].voice).toBe('en-male');
    expect(voicePlanCost(replies)).toBe(replies.reduce((n, r) => n + Math.max(1, Math.ceil(r.totalChars / 1500)), 0));
  });

  it('records a reply: chunk 0 pays, the rest ride on the same reply_key; stops on no credits', async () => {
    const calls: Array<Record<string, unknown>> = [];
    const reply = { lines: [{ key: 'a', who: 'n', text: 'Hello there.', voice: 'en-female' }, { key: 'b', who: 'b', text: 'Hi.', voice: 'en-male' }], totalChars: 15 };
    const res = await generateVoices([reply], {
      speak: async (b) => { calls.push(b); return { status: 200, job_id: `j${b.chunk_index}` }; },
      status: async (j) => ({ audio_url: `https://signed/${j}.mp3` }),
      host: async (_u, k) => `https://public/${k}.mp3`,
      uuid: () => '11111111-1111-4111-8111-111111111111', sleep: async () => {},
    });
    expect(res.voices).toEqual({ a: 'https://public/a.mp3', b: 'https://public/b.mp3' });
    expect(calls.map((c) => [c.chunk_index, c.total_chars, c.reply_key, c.voice])).toEqual([[0, 15, '11111111-1111-4111-8111-111111111111', 'preset:en-female'], [1, 15, '11111111-1111-4111-8111-111111111111', 'preset:en-male']]);
    const broke = await generateVoices([reply, reply], { speak: async () => ({ status: 402, code: 'insufficient_credits' }), status: async () => ({}), host: async () => null, sleep: async () => {} });
    expect(broke.stopped).toBe('insufficient_credits');
    expect(broke.made).toEqual([]);
  });

  it('engine plays recordings under the subtitles and ducks the music; types carry voices', () => {
    const g = file('src/engine/game.ts'), a = file('src/engine/audio.ts'), t = file('src/engine/types.ts');
    expect(g).toMatch(/sayLine\(/);
    expect(g).toMatch(/voices: \{ \.\.\.\(a\.voices/);
    expect(g).toMatch(/this\.audio\.stopLine\(\)/);
    expect(a).toMatch(/speakLine\(url: string, rate = 1\)/);
    expect(a).toMatch(/private duck\(/);
    expect(t).toMatch(/voices\?: Record<string, string>/);
    expect(t).toMatch(/voice\?: "female" \| "male"/);
    expect(file('src/engine/version.ts')).toMatch(/"(3\.[1-9][0-9]*|4\.[0-9]+)\.[0-9]+"/);
  });

  it('Asset Studio plans surface textures only for cinematic games', () => {
    const world = 'characters: []';
    const cin = planGameAssets({ world, config: 'realism: "cinematic", art: { cover: "https://x/c.png" }' });
    expect(cin.filter((j) => j.kind === 'texture').map((j) => j.id)).toEqual(['grass', 'plaster', 'cobble']);
    const sty = planGameAssets({ world, config: 'realism: "stylized", art: { cover: "https://x/c.png" }' });
    expect(sty.some((j) => j.kind === 'texture')).toBe(false);
  });

  it('the step hosts recordings in the public audio bucket and offline zips take up to 600 media files', () => {
    const step = fs.readFileSync(path.resolve(__dirname, '../../supabase/functions/_shared/vibeGameKit/assetsStep.ts'), 'utf8');
    expect(step).toMatch(/GAME_VOICES_BUCKET = "kubo-music"/);
    expect(step).toMatch(/game-voices\/\$\{ctx\.userId\}/);
    expect(step).toMatch(/gameVoicesConfig/);
    const pub = fs.readFileSync(path.resolve(__dirname, '../lib/gamePublish/buildGame.ts'), 'utf8');
    expect(pub).toMatch(/slice\(0, 600\)/);
  });
});
