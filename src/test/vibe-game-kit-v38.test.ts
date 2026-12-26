// @vitest-environment node
// Vertal Game Kit 3D v3.8 (2026-12-10): natural skin under the dusk grade, doorway listeners step out, Settings for
// graphics + shine, kids' accessibility (subtitle size, easy-read font, colour-blind-safe marker, reduced motion,
// one-handed touch, hints when stuck), look-around moments, chapter recap, photo mode; Vibe Code / Chat options.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GAME_KIT_FILES } from '../../supabase/functions/_shared/vibeGameKit/template.generated';
import { directionWord, hintFor, lookables, LOOK_KEYS, MARKER_COLORS, photoName, storyPropIds } from '../../templates/vibe-game-3d/src/engine/comfort';
import { DEFAULT_SETTINGS } from '../../templates/vibe-game-3d/src/engine/save';
import { GRADES } from '../../templates/vibe-game-3d/src/engine/cinematic';
import { I18N_TABLES } from '../../templates/vibe-game-3d/src/engine/i18n';
import { GAME_KIT_CHAT_RULES, gameBrief, gameComfort } from '../../supabase/functions/_shared/vibeGameKit/core';
import { comfortLine, gameKitPromptBlock } from '../../supabase/functions/_shared/vibeGameKit/index';
import type { PropDef, Step } from '../../templates/vibe-game-3d/src/engine/types';

const file = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)?.content ?? '';
const flat = () => 0;

describe('v3.8 look-around', () => {
  const props: PropDef[] = [
    { kind: 'bench', at: [1, 2] },
    { kind: 'sign', at: [3, 4], label: 'Bakery' },
    { kind: 'house', at: [0, 0] },
    { id: 'horse', kind: 'toy', at: [5, 5], look: 'A wooden horse.' },
    { id: 'story_bench', kind: 'bench', at: [9, 9] },
    { kind: 'flowers', at: [7, 7], look: '' },
    { id: 'shell', kind: 'rock', at: [8, 1], look: 'A tiny shell!', pickup: true },
  ];
  const used = storyPropIds([{ type: 'interact', prop: 'story_bench', objective: 'x' } as Step, { type: 'if', flag: 'f', then: [{ type: 'carry', prop: 'c', to: 's', objective: 'y' } as Step] }]);
  it('uses the game lines first, neutral defaults for some kinds, never props a story step uses, "" turns one off', () => {
    const l = lookables(props, used, true, flat);
    expect(l.map((x) => x.key)).toEqual(['p0', 'p1', 'horse', 'shell']);
    expect(l[1].text).toContain('Bakery');
    expect(l.find((x) => x.key === 'horse')!.text).toBe('A wooden horse.');
    expect(l.find((x) => x.key === 'shell')!.pickup).toBe(true);
    expect(used.has('c')).toBe(true);
  });
  it('config.lookAround = false keeps only the game\'s own lines', () => {
    expect(lookables(props, used, false, flat).map((x) => x.key)).toEqual(['horse', 'shell']);
  });
});

describe('v3.8 hints', () => {
  const cam = new THREE.Vector3(0, 2, 5), tgt = new THREE.Vector3(0, 1, 0), me = new THREE.Vector3(0, 0, 0);
  it('says which way from the camera view', () => {
    expect(directionWord(cam, tgt, me, new THREE.Vector3(0, 0, -10))).toBe('Straight ahead');
    expect(directionWord(cam, tgt, me, new THREE.Vector3(0, 0, 10))).toBe('Behind you');
    expect(directionWord(cam, tgt, me, new THREE.Vector3(10, 0, 0))).toBe('To your right');
    expect(directionWord(cam, tgt, me, new THREE.Vector3(-10, 0, 0))).toBe('To your left');
  });
  it('gentle text per step; nothing for minigames and scenes', () => {
    expect(hintFor({ type: 'talk', to: 'mom', dialogue: 'd', objective: 'o' }, 'Mom', 'To your left', 12.4, false, 'E')).toBe('Hint: look for Mom. To your left, about 12 m.');
    expect(hintFor({ type: 'goto', at: 'x', objective: 'o' }, null, 'Straight ahead', 30, false, 'E')).toContain('follow the light');
    expect(hintFor({ type: 'interact', prop: 'p', objective: 'o' }, null, 'Straight ahead', 1, true, 'E')).toBe("You're close! Press E.");
    expect(hintFor({ type: 'scene', dialogue: 'd' }, null, '', 0, false, 'E')).toBeNull();
    expect(hintFor({ type: 'minigame', objective: 'o', game: { type: 'patience', title: 't', hint: 'h', seconds: 3 } }, null, '', 0, false, 'E')).toBeNull();
  });
});

describe('v3.8 settings + accessibility', () => {
  it('defaults: hints after 45 s, golden marker, two-thumb touch, normal motion; extra-large text exists', () => {
    expect(DEFAULT_SETTINGS.hints).toBe(45);
    expect(DEFAULT_SETTINGS.markerStyle).toBe('gold');
    expect(DEFAULT_SETTINGS.touchLayout).toBe('two');
    expect(DEFAULT_SETTINGS.reduceMotion).toBe(false);
    expect(file('src/engine/ui.ts')).toContain('["xl", tr("Extra large")]');
    expect(file('src/engine/ui.ts')).toContain('data-k="${k}"');
  });
  it('the settings screen has graphics, shine, easy font, marker, reduced motion, hints, one-hand touch', () => {
    const ui = file('src/engine/ui.ts');
    for (const k of ['"quality"', '"shine"', '"font"', '"markerStyle"', '"reduceMotion"', '"hints"', '"touchLayout"', '"boldText"', '"textSize"']) expect(ui).toContain(k);
  });
  it('colour-blind-safe marker is blue/white (no red/green) with a ground ring', () => {
    expect(MARKER_COLORS.contrast.gem).toBe('#ffffff');
    expect(MARKER_COLORS.contrast.beam).toBe('#3fa7ff');
    expect(file('src/engine/game.ts')).toContain('RingGeometry(0.55, 0.78');
  });
  it('reduced motion turns off depth of field, the establishing fly-over and camera glides', () => {
    const g = file('src/engine/game.ts');
    expect(g).toContain('if (hi && !this.settings.reduceMotion) { try { this.bokeh');
    expect(g).toContain('!this.settings.reduceMotion && !/[?&]test=1/');
    expect(g).toContain('const gk = this.settings.reduceMotion ? 1 :');
    expect(file('src/engine/styles.ts')).toContain('.vgk-reduce *');
  });
  it('every new interface string is translated to pt and es', () => {
    for (const k of [...LOOK_KEYS, 'Hints when stuck', 'Photo mode', 'Save photo', 'Chapter {n} complete', 'Easy-read font (dyslexia-friendly)', 'One hand (left)', 'Cloth and hair shine', 'Quality']) {
      expect(I18N_TABLES.pt[k], k).toBeTruthy();
      expect(I18N_TABLES.es[k], k).toBeTruthy();
    }
  });
  it('photo file names are safe', () => { expect(photoName('The Old Man / Big Sack!', 2)).toBe('the-old-man-big-sack-photo-2.png'); });
});

describe('v3.8 look fixes', () => {
  it('dusk is less orange and the grade keeps skin natural', () => {
    expect(GRADES.dusk.warmth).toBeLessThan(0.06);
    expect(file('src/engine/cinematic.ts')).toContain('skin keeper');
  });
  it('doorway listeners step out at the start of a talk; shine can change at runtime', () => {
    const g = file('src/engine/game.ts');
    expect(g).toContain('this.doorwayListeners();');
    expect(g).toContain('if (ap.side)');
    expect(file('src/engine/shading.ts')).toContain('vgkSrc');
    expect(file('src/engine/version.ts')).toMatch(/(3\.(8|9)|4\.\d)\.0/); // v3.9 keeps every 3.8 feature
  });
});

describe('v3.8 Vibe Code / Chat', () => {
  it('reads comfort options from a GAME SPEC or plain words', () => {
    expect(gameComfort('Hints: 30 / Marker: contrast / Photo mode: no / Recap: yes')).toEqual({ hints: 30, marker: 'contrast', photoMode: false, recap: true });
    expect(gameComfort('um jogo para criança daltônica')).toMatchObject({ marker: 'contrast', hints: null });
    expect(gameComfort('Hints: off').hints).toBe(0);
    expect(comfortLine('Marker: contrast')).toContain('markerStyle: "contrast"');
    expect(comfortLine('a story game')).toBe('');
  });
  it('prompt tells the agent to write look / pickup / recap; chat rules + brief mention accessibility', () => {
    const b = gameKitPromptBlock({ existing: false, prompt: 'game' });
    expect(b).toContain('v3.8'); expect(b).toContain('`look`'); expect(b).toContain('`recap`');
    expect(GAME_KIT_CHAT_RULES).toContain('v3.8');
    expect(GAME_KIT_CHAT_RULES).toContain('Hints (45 s');
    expect(gameBrief(['quero um jogo com acessibilidade para meu filho']).have.accessibility).toBeTruthy();
  });
});
