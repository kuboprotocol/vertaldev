// @vitest-environment node
// Vertal Game Kit 3D v4.3 (fase 12, 2026-12-28): planted feet — the foot on the ground stays put while a character walks
// (cadence and step length from the speed, linear stance sweep, hips drop as the legs spread, knee lifts on the forward swing).
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
vi.mock('../../templates/vibe-game-3d/src/engine/textures', () => ({ pbr: (_k: string, color: string, o: { side?: THREE.Side } = {}) => new THREE.MeshStandardMaterial({ color, side: o.side }) }));
import { animate, buildCharacter } from '../../templates/vibe-game-3d/src/engine/characters';
import { VGK_PATCH, VGK_VERSION } from '../../templates/vibe-game-3d/src/engine/version';
import { GAME_KIT_FILES } from '../../supabase/functions/_shared/vibeGameKit/template.generated';
import { GAME_AGENT_ENGINE, GAME_AGENT_ENGINE_FEATURES } from '../../supabase/functions/_shared/gameAgent/core';
import type { CharacterDef } from '../../templates/vibe-game-3d/src/engine/types';

const file = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)?.content ?? '';
const kid = { id: 'lia', name: 'Lia', look: { height: 1.25, skin: '#c58c62', hair: '#3a2a1a', shirt: '#b56cc7', pants: '#333' } } as CharacterDef;
const elder = { id: 'old', name: 'Old', kind: 'elder', look: { height: 1.7, skin: '#c58c62', hair: '#ddd', shirt: '#777', pants: '#333', hunch: 0.5 } } as unknown as CharacterDef;
/** Walk straight ahead at v m/s for 10 s; each frame take the foot that moved least in the world (the planted one) and
 *  sum its travel. Returns metres of foot slide per metre walked (before 4.3: 0.5–0.85). */
function slide(def: CharacterDef, v: number) {
  const r = buildCharacter(def); const a = new THREE.Vector3(), b = new THREE.Vector3();
  let pa: THREE.Vector3 | null = null, pb: THREE.Vector3 | null = null, s = 0, dist = 0;
  for (let i = 0; i < 600; i++) {
    const dt = 1 / 60; animate(r, dt, v, 'stand'); r.root.position.z += v * dt; r.root.updateMatrixWorld(true);
    r.footL.getWorldPosition(a); r.footR.getWorldPosition(b);
    if (i > 60 && pa && pb) { dist += v * dt; s += Math.min(Math.hypot(a.x - pa.x, a.z - pa.z), Math.hypot(b.x - pb.x, b.z - pb.z)); }
    pa = a.clone(); pb = b.clone();
  }
  return s / dist;
}

describe('v4.3 planted feet', () => {
  it('version 4.3.0 in the generated template', () => {
    expect(VGK_VERSION).toBe('4.3.0'); expect(VGK_PATCH).toMatch(/^4\.3\.\d+$/);
    expect(file('src/engine/version.ts')).toMatch(/4\.3\.0/);
    expect(file('src/engine/characters.ts')).toMatch(/v4\.3 planted feet/);
  });
  it('kids: the planted foot slides under 0.2 m per metre walked (was 0.74 at 1.4 m/s)', () => {
    for (const v of [0.8, 1.4, 2.2]) expect(slide(kid, v)).toBeLessThan(0.2);
    expect(slide(kid, 3)).toBeLessThan(0.25); // sprint: the step is capped, a little slide is left
  });
  it('elders (hunched, with cane): under 0.3 m per metre (was 0.5–0.68)', () => {
    for (const v of [0.6, 1.2]) expect(slide(elder, v)).toBeLessThan(0.3);
  });
  it('standing still: no step (only the idle weight shift moves the legs a little)', () => {
    const r = buildCharacter(kid); for (let i = 0; i < 30; i++) animate(r, 1 / 60, 0, 'stand');
    expect(Math.abs(r.legL.rotation.x)).toBeLessThan(0.2); expect(Math.abs(r.legR.rotation.x)).toBeLessThan(0.2);
  });
  it('test API orbit() turns the follow camera round the player without moving anyone', () => {
    expect(file('src/engine/game.ts')).toMatch(/orbit: \(side = 1\.6, dist = 2\.6, pitch = 0\.14\)/);
  });
  it('game agent capabilities name the engine version and its 4.3 features', () => {
    expect(GAME_AGENT_ENGINE).toBe(VGK_VERSION);
    expect(GAME_AGENT_ENGINE_FEATURES.join(' ')).toMatch(/planted feet/);
    expect(GAME_AGENT_ENGINE_FEATURES.join(' ')).toMatch(/hand-meet/);
  });
});
