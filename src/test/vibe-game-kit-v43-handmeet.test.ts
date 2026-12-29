// @vitest-environment node
// Vertal Game Kit 3D v4.3 (fase 12, 2026-12-28): hand-meet — in a high-five both palms go to one point between the two
// raised shoulders (two-bone arm: shoulder aim + elbow bend), and the walk-up distance comes from the arm length. Before:
// each child raised a straight arm over its own head and the palms stayed ~0.3–0.45 m apart (final/phase11c/hf-1.png).
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
vi.mock('../../templates/vibe-game-3d/src/engine/textures', () => ({ pbr: (_k: string, color: string, o: { side?: THREE.Side } = {}) => new THREE.MeshStandardMaterial({ color, side: o.side }) }));
import { animate, buildCharacter, meetDistance, meetPoint, palmAt, reachArm, type Rig } from '../../templates/vibe-game-3d/src/engine/characters';
import { gesture, live } from '../../templates/vibe-game-3d/src/engine/life';
import { HAND_MEET_LIMIT, issueText, handMeetIssue } from '../../templates/vibe-game-3d/src/engine/director';
import { GAME_KIT_FILES } from '../../supabase/functions/_shared/vibeGameKit/template.generated';
import type { CharacterDef } from '../../templates/vibe-game-3d/src/engine/types';

const file = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)?.content ?? '';
const kid = (id: string, height: number) => ({ id, name: id, look: { height, skin: '#c58c62', hair: '#3a2a1a', shirt: '#b56cc7', pants: '#333' } }) as CharacterDef;
const adult = { id: 'mom', name: 'Mom', look: { height: 1.68, skin: '#c58c62', hair: '#3a2a1a', shirt: '#777', pants: '#333' } } as CharacterDef;

/** Two people facing each other `d` apart; both play "highfive"; each frame both arms reach the shared point. */
function five(da: CharacterDef, db: CharacterDef, d?: number, meet = true) {
  const a = buildCharacter(da), b = buildCharacter(db);
  const dist = d ?? meetDistance(a, b);
  a.root.position.set(0, 0, 0); a.root.rotation.y = 0; b.root.position.set(0, 0, dist); b.root.rotation.y = Math.PI;
  gesture(a, 'highfive', 0, true); gesture(b, 'highfive', 0, true);
  const P = new THREE.Vector3(); let best = 9, lift = 0;
  for (let i = 0; i < 70; i++) {
    for (const r of [a, b] as Rig[]) { animate(r, 1 / 60, 0, 'stand'); live(r, 1 / 60, { idle: true, sitting: false, sleeping: false, talking: false }); r.root.updateMatrixWorld(true); }
    if (meet) for (const [r, o] of [[a, b], [b, a]] as Rig[][]) { const g = r.life!.g; if (g?.name === 'highfive') { meetPoint(r, g.left, o, false, P); reachArm(r, g.left, P, g.w); } }
    const ga = a.life!.g, gb = b.life!.g;
    if (ga && gb && ga.w > 0.85 && gb.w > 0.85) { const pa = palmAt(a, false, new THREE.Vector3()), g = pa.distanceTo(palmAt(b, false, new THREE.Vector3())); if (g < best) { best = g; lift = pa.y - a.armR.getWorldPosition(new THREE.Vector3()).y; } }
  }
  return { gap: best, dist, lift };
}

describe('v4.3 hand-meet (high-five)', () => {
  it('before (straight arm over the own head): palms far apart', () => {
    expect(five(kid('lia', 1.25), kid('tico', 1.2), 0.85, false).gap).toBeGreaterThan(0.2);
  });
  it('kids of different heights: palms meet (gap under the QA limit) at the walk-up distance', () => {
    for (const [h1, h2] of [[1.25, 1.2], [1.1, 1.35], [1.3, 1.3]]) {
      const r = five(kid('a', h1), kid('b', h2));
      expect(r.gap).toBeLessThan(HAND_MEET_LIMIT);
      expect(five(kid('a', h1), kid('b', h2), r.dist + 0.08).gap).toBeLessThan(HAND_MEET_LIMIT); // the walk-up stops up to 8 cm short
      expect(r.dist).toBeGreaterThanOrEqual(0.58); expect(r.dist).toBeLessThan(0.86); // outside the 0.55 m personal space, within reach
    }
  });
  it('a kid and an adult: palms meet too', () => {
    expect(five(kid('lia', 1.25), adult).gap).toBeLessThan(HAND_MEET_LIMIT);
  });
  it('the palms meet above the shoulders (a high-five, not a handshake)', () => {
    expect(five(kid('lia', 1.25), kid('tico', 1.2)).lift).toBeGreaterThan(0.12);
  });
  it('Auto-QA issue and engine wiring', () => {
    const i = handMeetIssue('ch1', 'Lia + Tico', 0.31);
    expect(i.kind).toBe('hand-meet'); expect(issueText(i)).toMatch(/high-five missed/);
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/handMeet: meetOut/); expect(g).toMatch(/this\.highFive\(A, B\)/); expect(g).toMatch(/meetDistance\(p\.rig, a\.rig\)/);
    expect(file('src/engine/characters.ts')).toMatch(/v4\.3 hand-meet/);
  });
});

describe('fase 12 absorção (app kit)', () => {
  it('plantedGait: the stance foot moves back exactly with the body (no skate)', async () => {
    const { plantedGait } = await import('../../templates/vertal-app-kit/vertalCharacters');
    const leg = 0.55, v = 1.4, g = plantedGait(v, leg);
    expect(g.stepsPerSec).toBeGreaterThanOrEqual(1.7); expect(g.stepsPerSec).toBeLessThanOrEqual(4);
    expect(g.stepLen).toBeCloseTo(v / g.stepsPerSec, 5);
    // foot x along the walk = leg·sin(−thigh); over the stance it travels one step length back
    const z0 = leg * Math.sin(-g.legAt(0).thigh), z1 = leg * Math.sin(-g.legAt(Math.PI - 1e-6).thigh);
    expect(z0 - z1).toBeCloseTo(g.stepLen, 2); expect(g.legAt(1).planted).toBe(true); expect(g.legAt(4).planted).toBe(false);
    expect(plantedGait(0, leg).stepLen).toBe(0);
  });
  it('handMeetPoint + twoBoneArm: both palms reach the same point', async () => {
    const { handMeetPoint, twoBoneArm, ACT_DIST } = await import('../../templates/vertal-app-kit/vertalInteract');
    const a = { shoulder: { x: -0.13, y: 0.93, z: 0 }, reach: 0.44 }, b = { shoulder: { x: 0.12, y: 0.9, z: 0.6 }, reach: 0.42 };
    const m = handMeetPoint(a, b);
    for (const s of [a, b]) { const d = Math.hypot(m.x - s.shoulder.x, m.y - s.shoulder.y, m.z - s.shoulder.z); expect(d).toBeLessThanOrEqual(s.reach); expect(twoBoneArm(d, s.reach * 0.53, s.reach * 0.47).reached).toBe(true); }
    expect(m.y).toBeGreaterThan(0.95);
    expect(ACT_DIST.highfive).toBeLessThan(0.7);
  });
});
