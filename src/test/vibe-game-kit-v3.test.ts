// @vitest-environment node
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { GAME_KIT_FILES, gameKitPromptBlock, gameRealism, gameRealismBlock, gameBrief, GAME_KIT_CHAT_RULES } from '../../supabase/functions/_shared/vibeGameKit/index';

const file = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)?.content ?? '';

describe('Vertal Game Kit 3D v3 · realism tier "cinematic"', () => {
  it('engine v3 ships the cinematic modules and the CC0 library manifest', () => {
    expect(file('src/engine/version.ts')).toMatch(/"[34]\.[0-9]+\.[0-9]+"/);
    for (const p of ['src/engine/humanoid.ts', 'src/engine/cinematic.ts', 'src/engine/library.ts']) expect(file(p).length, p).toBeGreaterThan(500);
    const lib = file('src/engine/library.ts');
    expect(lib).toMatch(/vgk-library\/v1/);
    expect(lib).toMatch(/CC0/);
    // every library file the engine loads is also packed into offline zips (PC/Steam)
    const pub = fs.readFileSync(path.resolve(__dirname, '../lib/gamePublish/buildGame.ts'), 'utf8');
    const base = lib.match(/LIB_BASE = "([^"]+)"/)![1];
    expect(pub).toContain(`VGK_LIBRARY_BASE = '${base}'`);
    for (const m of lib.matchAll(/\$\{LIB_BASE\}\/([^`]+)`/g)) expect(pub, m[1]).toContain(`"${m[1]}"`);
  });

  it('types: realism/genre/water/pond/generated textures are part of the data schema', () => {
    const t = file('src/engine/types.ts');
    expect(t).toMatch(/realism\?: "stylized" \| "cinematic"/);
    expect(t).toMatch(/genre\?: string/);
    expect(t).toMatch(/water\?: Array/);
    expect(t).toMatch(/"pond"/);
    expect(t).toMatch(/textures\?: Partial/);
  });

  it('cinematic preset: settings, adaptive fallback to high, HDRI, grading, depth of field, stools, free spots', () => {
    const g = file('src/engine/game.ts');
    expect(file('src/engine/save.ts')).toMatch(/"cinematic"/);
    expect(file('src/engine/ui.ts')).toMatch(/value="cinematic"|\["cinematic", tr\("Cinematic"\)\]/);
    expect(g).toMatch(/quality === "cinematic" \? "high"/); // steps down by itself on slow machines
    expect(g).toMatch(/hdriEnvironment/);
    expect(g).toMatch(/BokehPass/);
    expect(g).toMatch(/gradePass/);
    expect(g).toMatch(/private seat\(/); // sit with nothing to sit on → stool (Grandma no longer sits in the air)
    expect(g).toMatch(/nearest free ground/); // spot in the middle of a stall → next to it
    expect(g).toMatch(/selfTesting/); // self-test does not draw while it plays (fast + deterministic)
    const h = file('src/engine/humanoid.ts');
    for (const clip of ['Idle_Loop', 'Idle_Talking_Loop', 'Walk_Loop', 'Jog_Fwd_Loop', 'Sitting_Idle_Loop', 'Crouch_Fwd_Loop']) expect(h, clip).toContain(clip);
    expect(h).toMatch(/buildShell/);
    expect(h).toMatch(/storybook rig/); // documented fallback
  });

  it('realism is chosen from the request (and the GAME SPEC wins)', () => {
    expect(gameRealism('Crie um jogo 3D realista de mistério na cidade')).toBe('cinematic');
    expect(gameRealism('Make a cinematic third-person detective story')).toBe('cinematic');
    expect(gameRealism('Jogo 3D infantil baseado no meu livro para crianças')).toBe('stylized');
    expect(gameRealism('GAME SPEC\nRealism: stylized\nTone: realistic dialogue')).toBe('stylized');
    expect(gameRealism('Faça um jogo de aventura')).toBeNull();
    expect(gameKitPromptBlock({ existing: false, prompt: 'jogo 3D realista' })).toContain('realism: \\"cinematic\\"'.replace(/\\/g, ''));
    expect(gameKitPromptBlock({ existing: false, prompt: 'jogo infantil' })).toContain('deixe realism de fora');
    expect(gameKitPromptBlock({ existing: false })).toMatch(/config\.realism/);
    expect(gameRealismBlock('a realistic 3D game')).toContain('cinematic');
    expect(gameRealismBlock('um jogo')).toBe('');
  });

  it('chat brief knows genre and realism; GAME SPEC carries them', () => {
    const b = gameBrief(['Quero um jogo de mistério realista em inglês para adultos baseado no meu livro']);
    expect(Object.keys(b.have)).toEqual(expect.arrayContaining(['genre', 'realism', 'story', 'language', 'audience']));
    expect(b.missing).toEqual([]);
    expect(GAME_KIT_CHAT_RULES).toMatch(/Genre \/ Realism/);
  });
});
