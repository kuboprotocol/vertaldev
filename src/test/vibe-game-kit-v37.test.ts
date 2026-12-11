// @vitest-environment node
// Vertal Game Kit 3D v3.7 (2026-12-10): device quality tier + dynamic resolution, world cells with distance culling,
// fewer draw calls per character, skin/cloth/hair shading + soft rim, mood colour grading for every game, gentle depth
// of field on close-ups, eyes that look at the speaker, far speakers walk up for the talk; Vibe Code / Chat options.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GAME_KIT_FILES } from '../../supabase/functions/_shared/vibeGameKit/template.generated';
import { basePixelRatio, cullChunks, DynamicResolution, tierFor } from '../../templates/vibe-game-3d/src/engine/quality';
import { gradeFor } from '../../templates/vibe-game-3d/src/engine/shading';
import { compactRig } from '../../templates/vibe-game-3d/src/engine/characters';
import { GRADES } from '../../templates/vibe-game-3d/src/engine/cinematic';
import { GAME_KIT_CHAT_RULES, gameBrief, gameLook } from '../../supabase/functions/_shared/vibeGameKit/core';
import { lookLine } from '../../supabase/functions/_shared/vibeGameKit/index';

const file = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)?.content ?? '';

describe('v3.7 device tier', () => {
  it('old / weak phones and software renderers start on low, recent phones on medium', () => {
    expect(tierFor({ cores: 8, memory: 4, mobile: true, gpu: 'Mali-G52 MC2' }).tier).toBe('low');
    expect(tierFor({ cores: 8, memory: 2, mobile: true, gpu: 'Adreno (TM) 610' }).tier).toBe('low');
    expect(tierFor({ cores: 4, memory: 0, mobile: true, gpu: '' }).tier).toBe('low');
    expect(tierFor({ cores: 8, memory: 8, mobile: true, gpu: 'Adreno (TM) 740' }).tier).toBe('medium');
    expect(tierFor({ cores: 16, memory: 8, mobile: false, gpu: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))' }).tier).toBe('low');
  });
  it('computers start on high; realistic games on fast computers on cinematic; small machines on medium', () => {
    expect(tierFor({ cores: 8, memory: 8, mobile: false, gpu: 'ANGLE (Intel, Intel(R) UHD Graphics 620)' }).tier).toBe('high');
    expect(tierFor({ cores: 12, memory: 16, mobile: false, gpu: 'NVIDIA GeForce RTX 3060' }, true).tier).toBe('cinematic');
    expect(tierFor({ cores: 2, memory: 8, mobile: false, gpu: '' }).tier).toBe('medium');
    expect(tierFor({ cores: 8, memory: 4, mobile: false, gpu: '' }).tier).toBe('medium');
  });
  it('phones never render past 1.5x pixels', () => {
    expect(basePixelRatio('high', true, 3)).toBe(1.5);
    expect(basePixelRatio('high', false, 3)).toBe(2);
    expect(basePixelRatio('low', true, 3)).toBe(1);
  });
});

describe('v3.7 dynamic resolution', () => {
  it('drops pixels first (to 60 %), only then asks for a lower preset; gives pixels back with headroom', () => {
    const seen: number[] = []; const d = new DynamicResolution((k) => seen.push(k), 45, 0.6);
    let r = 'ok';
    for (let i = 0; i < 6; i++) r = d.tick(1.01, 20);
    expect(d.scale).toBe(0.6); expect(r).toBe('ok');
    for (let i = 0; i < 4; i++) r = d.tick(1.01, 20);
    expect(r).toBe('floor');
    for (let i = 0; i < 3; i++) d.tick(1.01, 60);
    expect(d.scale).toBeCloseTo(0.75, 5);
    expect(seen.length).toBeGreaterThan(4);
  });
});

describe('v3.7 world cells', () => {
  it('hides cells past the fog and stops far cells casting shadows', () => {
    const mk = (x: number) => { const g = new THREE.BoxGeometry(2, 2, 2); g.translate(x, 0, 0); g.computeBoundingSphere(); return new THREE.Mesh(g); };
    const near = mk(10), mid = mk(80), far = mk(300);
    cullChunks([near, mid, far], new THREE.Vector3(0, 2, 0), 200, 45);
    expect([near.visible, mid.visible, far.visible]).toEqual([true, true, false]);
    expect([near.castShadow, mid.castShadow]).toEqual([true, false]);
  });
  it('merges static props per material per cell (not one mesh for the whole map)', () => {
    const w = file('src/engine/world.ts');
    expect(w).toMatch(/Math\.floor\(c\.x \/ cs\)/); expect(w).toMatch(/const cs = treePart \? TREE_CELL : CHUNK/); // v3.9: trees in 16 m cells, the rest 40 m
    expect(w).toMatch(/this\.chunks\.push\(mesh\)/);
    expect(file('src/engine/game.ts')).toMatch(/this\.world\.cull\(this\.camPos\)/);
  });
});

describe('v3.7 characters', () => {
  it('compactRig merges static pieces per material but keeps animated ones (mouth, brows) and joints', () => {
    const m1 = new THREE.MeshStandardMaterial(), m2 = new THREE.MeshStandardMaterial();
    const root = new THREE.Group(); const head = new THREE.Group(); root.add(head);
    for (let i = 0; i < 4; i++) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), m1); s.position.x = i * 0.1; head.add(s); }
    head.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), m2));
    const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), m1); mouth.userData.keep = true; head.add(mouth);
    const eye = new THREE.Group(); head.add(eye); eye.add(new THREE.Mesh(new THREE.SphereGeometry(0.02, 6, 4), m1));
    compactRig(root);
    const meshes = head.children.filter((c) => (c as THREE.Mesh).isMesh);
    expect(meshes.length).toBe(3); // 4×m1 → 1, the m2 box, the kept mouth
    expect(head.children).toContain(mouth); expect(head.children).toContain(eye);
  });
  it('eyes look at the speaker, saccades, nods while talking; softer kid faces; tufts instead of horn spikes', () => {
    const c = file('src/engine/characters.ts');
    expect(c).toMatch(/gaze\?: \{ yaw: number; pitch: number \} \| null/);
    expect(c).toMatch(/r\.sacc\.t < 0/);
    expect(c).toMatch(/r\.lip\.open \* 0\.07/);
    expect(c).toMatch(/kid \? 0\.7 : 1\.05/);
    expect(c).not.toMatch(/\[hs \* 0\.2, hs \* 0\.48, hs \* 0\.2\]/);
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/a\.rig\.gaze = this\.gazeOf\(a, pl \?\? null\)/);
    expect(g).toMatch(/shadeCharacter\(a\.rig\.root, q, this\.(materialShine|shine\(\))\)/); // v3.8: Settings toggle
    expect(g).toMatch(/this\.materialShine = data\.config\.materialShine === true;/);
  });
  it('skin / cloth / hair shading only from medium up, and a rim light per time of day', () => {
    const s = file('src/engine/shading.ts');
    expect(s).toMatch(/if \(quality === "low"(\) return;| \|\| )/); // v3.8 also restores originals on low
    expect(s).toMatch(/m\.anisotropy = 0\.35/);
    // cloth sheen + hair highlight are opt-in (GameConfig.materialShine); default keeps the painted look
    expect(s).toMatch(/export function shadeCharacter\(root: THREE\.Object3D, quality: string, shine = false\)/);
    expect(s).toMatch(/else if \(!shine\) \{/);
    expect(s.indexOf('else if (!shine)')).toBeLessThan(s.indexOf('kind === "fabric"'));
    expect(file('src/engine/types.ts')).toMatch(/materialShine\?: boolean;/);
    expect(s).toMatch(/reflectedLight\.indirectDiffuse \+= diffuseColor\.rgb \* vec3\(0\.42, 0\.13, 0\.08\)/);
    expect(file('src/engine/game.ts')).toMatch(/setRimTime\(t \?\? "dusk"\)/);
  });
});

describe('v3.7 grading + depth of field', () => {
  it('the chapter mood nudges the time-of-day grade; storybook is gentler, none is a real off switch', () => {
    const calm = gradeFor(GRADES.dusk, 'calm', 'film');
    expect(calm.saturation).toBeCloseTo(GRADES.dusk.saturation, 5);
    const sad = gradeFor(GRADES.dusk, 'sad', 'film'), joy = gradeFor(GRADES.dusk, 'joy', 'film');
    expect(sad.saturation).toBeLessThan(calm.saturation); expect(joy.saturation).toBeGreaterThan(calm.saturation);
    expect(gradeFor(GRADES.dusk, 'calm', 'storybook').vignette).toBeLessThan(calm.vignette);
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/if \(this\.grading !== "none"\) \{ this\.grade = gradePass\(\)/);
    expect(g).toMatch(/this\.chapter\?\.grade \?\? this\.chapter\?\.mood/);
    expect(g).toMatch(/const tight = this\.shotKind === "close" \|\| this\.shotKind === "ots"/);
    expect(file('src/engine/types.ts')).toMatch(/grading\?: "storybook" \| "film" \| "vivid" \| "soft" \| "none"/);
    expect(file('src/engine/types.ts')).toMatch(/quality\?: "auto" \| "low" \| "medium" \| "high" \| "cinematic"/);
  });
});

describe('v3.7 camera: far speakers walk up', () => {
  it('a speaker 7–30 m away walks to ~2.3 m (clear straight path), gets a two-shot, then walks back', () => {
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/if \(d < 7\) return;/); expect(g).toMatch(/if \(d > 30\) \{ if \(d <= 80 && this\.state === \"dialogue\"\) this\.bringIn\(sp, pl, dir\); return; \}/); // v3.9: 30–80 m brought in
    expect(g).toMatch(/for \(const r of \[2\.3, 2\.8, 3\.4\]\)/);
    expect(g).toMatch(/this\.maybeApproach\(sp, pl\)/);
    expect(g).toMatch(/this\.walkTo\(a, ap\.home/);
    expect(g).toMatch(/a\.approach = undefined;\n/);
  });
  it('someone talking from a doorway / against a wall steps out (clear ground, not onto the player) first', () => {
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/if \(d < 7 && solidAt\(sp\.pos, 0\.8\)\)/);
    expect(g).toMatch(/if \(dp < 1\.1 \|\| solidAt\(to, 0\.5\)\) continue;/);
  });
  it('engine version is 3.7 or later', () => { expect(file('src/engine/version.ts')).toMatch(/"(3\.([7-9]|\d\d)|4\.\d+)\.\d+"/); });
});

describe('v3.7 Vibe Code + Chat options', () => {
  it('reads Graphics / Color grading from a GAME SPEC and plain words', () => {
    expect(gameLook('GAME SPEC\nGraphics: low\nColor grading: vivid')).toEqual({ quality: 'low', grading: 'vivid' });
    expect(gameLook('quero cores pastel, bem suave')).toEqual({ quality: null, grading: 'soft' });
    expect(gameLook('a story game for kids')).toEqual({ quality: null, grading: null });
    expect(lookLine('Graphics: auto\nColor grading: film')).toBe('- ESTE pedido pede `grading: "film"` em src/game/config.ts.');
    expect(lookLine('nothing')).toBe('');
  });
  it('the chat brief confirms graphics and colour with defaults; the spec has the fields', () => {
    expect(GAME_KIT_CHAT_RULES).toMatch(/v3\.7: na mesma linha de extras/);
    expect(GAME_KIT_CHAT_RULES).toMatch(/Graphics \(auto \| low \| medium \| high \| cinematic\) \/ Color grading/);
    expect(gameBrief(['quero gráficos fluidos']).have.graphics).toBeTruthy();
  });
});
