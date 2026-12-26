// @vitest-environment node
// Vertal Game Kit 3D v4.0 "living characters" (fase 9, 2026-12-11): idle life, greetings, ambient walkers during talks,
// 14 emotion faces + 30 gestures read from each line (or tagged in data), listeners react, motion meter for the self-test.
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
// the procedural textures need a canvas: plain materials are enough to test the motion
vi.mock('../../templates/vibe-game-3d/src/engine/textures', () => ({ pbr: (_k: string, color: string, o: { side?: THREE.Side } = {}) => new THREE.MeshStandardMaterial({ color, side: o.side }) }));
import { buildCharacter, animate, setExpression } from '../../templates/vibe-game-3d/src/engine/characters';
import { EMOTION_FACES, EMOTION_NAMES, GESTURES, GESTURE_NAMES, gesture, lifeOf, live, reaction, readLine, fidgetFor } from '../../templates/vibe-game-3d/src/engine/life';
import { VGK_VERSION } from '../../templates/vibe-game-3d/src/engine/version';
import { GAME_KIT_FILES } from '../../supabase/functions/_shared/vibeGameKit/template.generated';
import type { CharacterDef } from '../../templates/vibe-game-3d/src/engine/types';

const file = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)?.content ?? '';
const elder: CharacterDef = { id: 'bento', name: 'Seu Bento', look: { height: 1.68, skin: '#c58c62', hair: '#ddd', beard: true, hunch: 0.35, cane: true, sack: true, shirt: '#6b5a44', pants: '#4a3f33' } } as CharacterDef;
const kid: CharacterDef = { id: 'tico', name: 'Tico', look: { height: 1.2, skin: '#8d5a3b', hair: '#222', shirt: '#2e7dd7', pants: '#333' } } as CharacterDef;
const run = (def: CharacterDef, secs: number, o: Partial<Parameters<typeof live>[2]> = {}, pose: 'stand' | 'sit' = 'stand') => {
  const r = buildCharacter(def);
  for (let t = 0; t < secs; t += 1 / 30) { animate(r, 1 / 30, 0, pose); live(r, 1 / 30, { idle: pose === 'stand', sitting: pose === 'sit', sleeping: false, talking: false, ...o }); }
  return r;
};

describe('v4.0 living characters', () => {
  it('version 4.0 and life.ts in the generated template', () => {
    expect(VGK_VERSION).toMatch(/^4\.\d+\.0$/); // v4.1 keeps every 4.0 feature
    expect(file('src/engine/life.ts')).toMatch(/export function live\(/);
    expect(file('src/engine/game.ts')).toMatch(/live\(a\.rig, dt, \{ idle:/);
  });
  it('14 emotions with eyes, 30 gestures; every gesture pose is finite', () => {
    expect(EMOTION_NAMES.length).toBe(14); expect(GESTURE_NAMES.length).toBeGreaterThanOrEqual(30); // v4.1: + turnrope, pat
    for (const e of EMOTION_NAMES) expect(Number.isFinite(EMOTION_FACES[e].eye)).toBe(true);
    for (const g of GESTURE_NAMES) for (const k of [0, 0.5, 1]) { const p = GESTURES[g].f(k * GESTURES[g].dur, k); for (const rec of [p.set, p.add]) for (const v of Object.values(rec ?? {})) for (const n of v!) expect(Number.isFinite(n)).toBe(true); }
  });
  it('a standing elder never freezes: idle life + fidgets keep the motion meter up for 30 s', () => {
    const r = run(elder, 30);
    const L = lifeOf(r); expect(L.energy).toBeGreaterThan(0.05); expect(L.still).toBeLessThan(1);
  });
  it('a seated person breathes and looks around (not a statue)', () => {
    const r = run(elder, 20, {}, 'sit'); expect(lifeOf(r).energy).toBeGreaterThan(0.03); expect(lifeOf(r).still).toBeLessThan(1);
  });
  it('the sack hand never lets go: one-hand gestures use the other hand', () => {
    const r = buildCharacter(elder); animate(r, 1 / 30, 0, 'stand'); const rope = r.armR.rotation.x;
    gesture(r, 'point', 0, true);
    for (let i = 0; i < 20; i++) { animate(r, 1 / 30, 0, 'stand'); live(r, 1 / 30, { idle: true, sitting: false, sleeping: false, talking: false }); }
    expect(r.life!.g!.left).toBe(true); expect(r.armR.rotation.x).toBeCloseTo(rope, 5); expect(r.armL.rotation.x).toBeLessThan(-0.6);
  });
  it('gestures blend in and out smoothly and end', () => {
    const r = buildCharacter(kid); gesture(r, 'shrug', 0, true);
    let maxJump = 0, prev = 0;
    for (let i = 0; i < 90; i++) { animate(r, 1 / 30, 0, 'stand'); live(r, 1 / 30, { idle: true, sitting: false, sleeping: false, talking: false, reduce: true }); const w = r.life!.g?.w ?? 0; maxJump = Math.max(maxJump, Math.abs(w - prev)); prev = w; }
    expect(maxJump).toBeLessThan(0.35); expect(r.life!.g).toBeNull();
  });
  it('emotion faces change the eyes (surprised wide, laugh squint)', () => {
    const r = buildCharacter(kid); setExpression(r, 'surprised');
    for (let i = 0; i < 30; i++) animate(r, 1 / 30, 0, 'stand');
    expect(r.face.eye!).toBeGreaterThan(1.2);
    setExpression(r, 'laugh'); for (let i = 0; i < 30; i++) animate(r, 1 / 30, 0, 'stand');
    expect(r.face.eye!).toBeLessThan(0.5);
  });
  it('lines are read for emotion + gesture; data tags win', () => {
    expect(readLine('Hahaha, you should see your face!')).toMatchObject({ emotion: 'laugh', gesture: 'laugh' });
    expect(readLine('No. I will not do that.', 'tense')).toMatchObject({ emotion: 'cross', gesture: 'shake' });
    expect(readLine('Yes, let us go.', 'warm').gesture).toBe('nod');
    expect(readLine("Maybe. I don't know what is in there.")).toMatchObject({ emotion: 'thinking', gesture: 'shrug' });
    expect(readLine('Look, there he is!', 'tense')).toMatchObject({ emotion: 'scared', gesture: 'point' });
    expect(readLine('What do you think is in there?', 'curious').gesture).toBe('tilt');
    expect(readLine('I miss him so much.', 'sad')).toMatchObject({ emotion: 'sad', gesture: 'slump' });
    expect(readLine('Whatever.', 'calm', 'proud', 'hips')).toMatchObject({ emotion: 'proud', gesture: 'hips' });
    expect(readLine('Não sei, talvez.').gesture).toBe('shrug');
  });
  it('listeners react kindly (never anything rough); fidgets fit the person', () => {
    for (let s = 0; s < 40; s++) for (const e of EMOTION_NAMES) { const re = reaction(e, s % 2 === 0, s); expect(['pushaway', 'kick', 'throw']).not.toContain(re.gesture); }
    const r = buildCharacter(elder); for (let i = 0; i < 20; i++) expect(['hoist', 'lookaround', 'scratch']).toContain(fidgetFor(r, false));
  });
  it('engine wiring: ambient walkers keep living in a talk, greetings, line feel, test API', () => {
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/const ambient = !ap && !this\.dlgWho\.has\(a\.def\.id\)/);
    expect(g).toMatch(/if \(d < 4\.5 && !L\.greeted\)/);
    expect(g).toMatch(/const feel = readLine\(line\.text/);
    expect(g).toMatch(/motion: \(\) =>/);
    expect(file('src/engine/types.ts')).toMatch(/emotion\?: Emotion;/);
  });
});
