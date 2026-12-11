// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { GAME_KIT_CHAT_RULES, GAME_KIT_FILES, gameBrief, gameKitPromptBlock } from '../../supabase/functions/_shared/vibeGameKit/index';
import { CHAT_VOICE_PRESETS, GAME_VOICE_PRESETS } from '../../supabase/functions/_shared/chatVoice';
import fs from 'node:fs';
import path from 'node:path';

const file = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)?.content ?? '';

describe('Vertal Game Kit 3.5 · environment, shot director, child bodies, voices, connection', () => {
  it('ships the environment kit and wires it into the world (dressing, weather, particles, contact shadows)', () => {
    const env = file('src/engine/environment.ts');
    expect(env).toMatch(/export function dressWorld/);
    expect(env).toMatch(/export class Ambient/);
    expect(env).toMatch(/export function contactShadow/);
    expect(env).toMatch(/if \(def\.dressing === false\) return 0/);
    const w = file('src/engine/world.ts');
    expect(w).toMatch(/dressWorld\(\{ group: this\.group, staticRoot: this\.staticGroup!/);
    expect(w).toMatch(/setWeather\(w: Weather\)/);
    expect(w).toMatch(/surfaceAt\(x: number, z: number\): string \| null/);
    const t = file('src/engine/types.ts');
    expect(t).toMatch(/export type Weather = "clear" \| "rain" \| "mist"/);
    expect(t).toMatch(/weather\?: Weather/);
    expect(t).toMatch(/dressing\?: boolean/);
    expect(t).toMatch(/indoor\?: boolean/);
    expect(t).toMatch(/ambience\?: "street" \| "park" \| "market" \| "quiet"/);
  });

  it('dialogue camera: two-shot, close-up and over-the-shoulder; bystanders leave the frame; establishing shot', () => {
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/private directShot\(sp: Actor, pl: Actor, line: Line\)/);
    expect(g).toMatch(/private closeShot\(sp: Actor, ls: Actor \| null\)/);
    expect(g).toMatch(/private otsShot\(sp: Actor, ls: Actor\)/);
    expect(g).toMatch(/this\.fovWant = !pick \? 0 : this\.shotKind === "close" \? 30 : 36/);
    expect(g).toMatch(/lens = along > 0 && \(d < 3\.2/);
    expect(g).toMatch(/this\.estT = this\.stepI === 0 && !this\.selfTesting/);
    expect(g).toMatch(/get shotInfo\(\)/);
  });

  it('child bodies and per-character body choice', () => {
    const h = file('src/engine/humanoid.ts');
    expect(h).toMatch(/export function childGeometry/);
    expect(h).toMatch(/\[\/upperarm\/i, 0\.66\]/);
    expect(h).toMatch(/if \(kid\) \{\n\s+model\.traverse/);
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/d\.model \? d\.model === "library" : libAll/);
    expect(file('src/engine/types.ts')).toMatch(/model\?: "library" \| "storybook"/);
  });

  it('audio: 3D voices, per-character pitch, ambience beds, rain, room echo, footsteps by surface', () => {
    const a = file('src/engine/audio.ts');
    expect(a).toMatch(/speakAt\(url: string, rate: number, at:/);
    expect(a).toMatch(/pn\.panningModel = "HRTF"/);
    expect(a).toMatch(/setBed\(b: Bed\)/);
    expect(a).toMatch(/setWeather\(w: Weather\)/);
    expect(a).toMatch(/setIndoor\(on: boolean\)/);
    expect(a).toMatch(/if \(surface === "grass"\)/);
    expect(a).toMatch(/speakLine\(url: string, rate = 1\)/); // fallback stays
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/private voiceRate\(a: Actor\)/);
    expect(file('src/engine/types.ts')).toMatch(/voicePreset\?: string/);
    expect(file('src/engine/types.ts')).toMatch(/voicePitch\?: number/);
  });

  it('online: offline queue with back-off, flushed on reconnect', () => {
    const o = file('src/engine/online.ts');
    expect(o).toMatch(/addEventListener\("online", \(\) => void this\.flush\(\)\)/);
    expect(o).toMatch(/if \(body\.op === "save_put"\) q = q\.filter/);
    expect(o).toMatch(/async flush\(\): Promise<number>/);
    expect(file('src/engine/game.ts')).toMatch(/get onlinePending\(\)/);
    expect(file('src/engine/game.ts')).toMatch(/DefaultLoadingManager\.onProgress/);
    expect(file('src/engine/version.ts')).toMatch(/"(3\.([5-9]|[1-9][0-9])|4\.[0-9]+)\.[0-9]+"/);
  });

  it('game voices exist as files, stay out of the chat picker, and the Vibe Code / Chat prompts use the new kit', () => {
    for (const p of GAME_VOICE_PRESETS) expect(fs.existsSync(path.resolve(__dirname, '../../public/voices/presets', p.file)), p.file).toBe(true);
    expect(new Set([...CHAT_VOICE_PRESETS, ...GAME_VOICE_PRESETS].map((p) => p.id)).size).toBe(CHAT_VOICE_PRESETS.length + GAME_VOICE_PRESETS.length);
    const block = gameKitPromptBlock({ existing: false });
    expect(block).toMatch(/v3\.5/);
    expect(block).toMatch(/voicePreset/);
    expect(block).toMatch(/weather/);
    expect(GAME_KIT_CHAT_RULES).toMatch(/clima por capítulo/);
    expect(GAME_KIT_CHAT_RULES).toMatch(/weather \(limpo\/chuva\/neblina\)/);
    expect(gameBrief(['um jogo à noite com chuva']).have.environment).toBeTruthy();
  });
});
