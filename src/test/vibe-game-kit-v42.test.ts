// @vitest-environment node
// Vertal Game Kit 3D v4.2 (fase 11, 2026-12-12): upright heads (no more crooked heads after a tilt / shrug / think / scratch
// gesture), Auto-QA head-tilt, real swings (pendulum seat + chains, riders with hands on the chains and pumping legs,
// taking turns, a gentle push of the seat from behind) and the player's swing actions.
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
// the procedural textures need a canvas: plain materials are enough to test poses and heads
vi.mock('../../templates/vibe-game-3d/src/engine/textures', () => ({ pbr: (_k: string, color: string, o: { side?: THREE.Side } = {}) => new THREE.MeshStandardMaterial({ color, side: o.side }) }));
import { animate, buildCharacter, HEAD_LIMITS, uprightHead } from '../../templates/vibe-game-3d/src/engine/characters';
import { gesture, GESTURES, KIND_GESTURES, live } from '../../templates/vibe-game-3d/src/engine/life';
import { actionsFor, actLabel, REACTIONS } from '../../templates/vibe-game-3d/src/engine/play';
import { seatRider, SWING, SwingBody, swingQa } from '../../templates/vibe-game-3d/src/engine/swing';
import { headTiltIssue, HEAD_TILT_LIMIT, issueText, swingIssue } from '../../templates/vibe-game-3d/src/engine/director';
import { VGK_PATCH, VGK_VERSION } from '../../templates/vibe-game-3d/src/engine/version';
import { GAME_KIT_FILES } from '../../supabase/functions/_shared/vibeGameKit/template.generated';
import type { CharacterDef } from '../../templates/vibe-game-3d/src/engine/types';

const file = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)?.content ?? '';
const kid: CharacterDef = { id: 'lia', name: 'Lia', look: { height: 1.25, skin: '#c58c62', hair: '#3a2a1a', shirt: '#b56cc7', pants: '#333' } } as CharacterDef;
/** world roll of the head relative to the body (degrees), measured independently of uprightHead */
const rollDeg = (r: ReturnType<typeof buildCharacter>) => {
  r.root.updateMatrixWorld(true);
  const q = r.root.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(r.head.getWorldQuaternion(new THREE.Quaternion()));
  return Math.abs(new THREE.Euler().setFromQuaternion(q, 'YXZ').z) * 57.2958;
};
const play = (r: ReturnType<typeof buildCharacter>, secs: number, clamp: boolean) => {
  let max = 0;
  for (let t = 0; t < secs; t += 1 / 60) { animate(r, 1 / 60, 0, 'stand'); live(r, 1 / 60, { idle: false, sitting: false, sleeping: false, talking: false }); if (clamp) uprightHead(r, 'stand'); max = Math.max(max, rollDeg(r)); }
  return max;
};

describe('v4.2 upright heads', () => {
  it('version 4.2.0 with swing.ts in the generated template', () => {
    expect(VGK_VERSION).toMatch(/^4\.\d+\.0$/); expect(VGK_PATCH).toMatch(/^4\.\d+\.\d+$/); // 4.3 keeps every 4.2 feature
    expect(file('src/engine/version.ts')).toMatch(/v4\.2\.0/); expect(file('src/engine/swing.ts')).toMatch(/export class SwingBody/);
  });
  it('the head roll starts from zero every frame: a tilt / scratch / shrug / think no longer leaves the head crooked', () => {
    for (const g of ['tilt', 'scratch', 'shrug', 'think'] as const) {
      const r = buildCharacter(kid); gesture(r, g, 0, true);
      const during = play(r, GESTURES[g].dur * 1.3 + 0.6, false); // no clamp: only the 4.2 reset in animate()
      expect(during).toBeLessThan(15); // was 57–60° after one gesture before 4.2 (roll added every frame)
      play(r, 0.8, false); expect(rollDeg(r)).toBeLessThan(3); // back to level after the gesture (idle sway is random: up to ~1.5°; the QA limit is 4°)
    }
  });
  it('uprightHead clamps the roll to ±4° (and pitch / yaw to a neck\'s range), reports the raw roll, leaves a level head alone', () => {
    const r = buildCharacter(kid); animate(r, 1 / 60, 0, 'stand');
    r.head.rotation.set(0.1, 0.2, 0.6); const h = uprightHead(r, 'stand');
    expect(h.raw).toBeCloseTo(0.6, 1); expect(Math.abs(h.roll)).toBeLessThanOrEqual(HEAD_LIMITS.roll + 1e-6);
    expect(rollDeg(r)).toBeLessThan(4.1);
    r.head.rotation.set(1.4, 0, 0); uprightHead(r, 'stand'); { const hq = new THREE.Quaternion(), rq = new THREE.Quaternion(); r.head.getWorldQuaternion(hq); r.root.getWorldQuaternion(rq); expect(new THREE.Euler().setFromQuaternion(rq.invert().multiply(hq), 'YXZ').x).toBeLessThanOrEqual(HEAD_LIMITS.down + 1e-3); } // the limit is head vs body (root), not vs the neck bone
    r.head.rotation.set(0.05, 0.3, 0.01); const q0 = r.head.quaternion.clone(); uprightHead(r, 'stand'); expect(r.head.quaternion.angleTo(q0)).toBeLessThan(1e-6);
    expect(uprightHead(r, 'sleep').raw).toBe(0);
    // body roll (idle weight shift) is countered so the eyes stay level
    r.torso.rotation.z = 0.2; r.head.rotation.set(0, 0, 0); uprightHead(r, 'stand'); expect(rollDeg(r)).toBeLessThan(4.1);
  });
  it('a whole minute of gestures with the clamp never rolls a head past the QA limit', () => {
    const r = buildCharacter(kid); let max = 0;
    for (const g of ['tilt', 'shrug', 'think', 'scratch', 'laugh', 'nod', 'lookaround', 'push'] as const) { gesture(r, g, 0, true); max = Math.max(max, play(r, 4, true)); }
    expect(max).toBeLessThanOrEqual(HEAD_TILT_LIMIT); expect(max).toBeLessThanOrEqual(4.1);
  });
  it('Auto-QA head-tilt: high above 6°, wiring in the self-test', () => {
    expect(headTiltIssue('ch1', 'Lia', 12).severity).toBe('high'); expect(headTiltIssue('ch1', 'Lia', 3).severity).toBe('low');
    expect(issueText(headTiltIssue('ch1', 'Lia', 12))).toMatch(/crooked/);
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/uprightHead\(a\.rig, a\.pose\)/); expect(g).toMatch(/head: headOut/); expect(g).toMatch(/headTiltIssue\(h\.chapter/);
    expect(file('src/engine/characters.ts')).toMatch(/r\.head\.rotation\.z = 0;/);
  });
});

describe('v4.2 swings', () => {
  const body = () => { const pv = new THREE.Group(); return new SwingBody('swing', pv, 0, 0, 0.35, 0); };
  it('a real pendulum: period ≈ 2π√(L/g), never above the cap, pumping keeps it going, braking stops it', () => {
    const s = body(); s.angle = 0.3; let crossings = 0, prev = s.angle, t = 0;
    while (t < 6) { s.step(1 / 60); t += 1 / 60; if (prev < 0 && s.angle >= 0) crossings++; prev = s.angle; }
    const T = 2 * Math.PI * Math.sqrt(s.L / 9.8); expect(crossings).toBe(Math.floor(6 / T)); // one upward zero crossing per period
    s.rider = 'lia'; s.pump = 1; for (let i = 0; i < 60 * 30; i++) s.step(1 / 60);
    expect(s.facts.maxAngle).toBeLessThanOrEqual(SWING.maxAngle); expect(s.amplitude()).toBeGreaterThan(SWING.pumpTo * 0.85);
    s.brake = true; for (let i = 0; i < 60 * 8; i++) s.step(1 / 60); expect(s.still()).toBe(true);
    expect(s.pivot.rotation.x).toBeCloseTo(-s.angle, 6);
  });
  it('a push is gentle: only at the back, only while low, and never past pushTo', () => {
    const s = body(); s.rider = 'lia'; s.pusher = 'tico'; s.angle = 0.2; s.vel = 0; expect(s.push()).toBe(false); // in front: no push
    s.angle = -0.2; s.vel = 0; expect(s.push()).toBe(true); expect(s.vel).toBeCloseTo(SWING.push, 6);
    s.angle = -SWING.pushTo - 0.01; s.vel = 0; expect(s.push()).toBe(false); // already high enough
    for (let i = 0; i < 60 * 40; i++) { if (s.step(1 / 60)) s.push(); }
    expect(s.facts.maxAngle).toBeLessThanOrEqual(SWING.maxAngle);
  });
  it('the rider sits on the seat and tilts with the chains; the pusher stands clear behind the seat', () => {
    const s = body(); const r = buildCharacter(kid);
    for (const a of [-0.45, 0, 0.45]) {
      s.angle = a; s.pivot.rotation.x = -a; r.ride = { pump: 1, lean: 0 }; animate(r, 1 / 60, 0, 'swing');
      seatRider(r.root, s, r.dims.shin + r.height * 0.04 - 0.03); r.root.updateMatrixWorld(true);
      const top = s.seatTop(new THREE.Vector3()), up = s.up(new THREE.Vector3()); const hp = r.hips.getWorldPosition(new THREE.Vector3()).sub(top);
      const dUp = hp.dot(up); expect(Math.abs(dUp - 0.03)).toBeLessThan(0.03); expect(hp.addScaledVector(up, -dUp).length()).toBeLessThan(0.1);
      for (const f of [r.footL, r.footR]) expect(f.getWorldPosition(new THREE.Vector3()).y - 0.05).toBeGreaterThan(0); // feet clear of the ground
      const hand = r.foreL.getWorldPosition(new THREE.Vector3()); expect(hand.y).toBeGreaterThan(top.y + 0.3); // hands up on the chains
    }
    const back = s.pushSpot(0.4); const reach = s.L * Math.sin(SWING.pushTo) + SWING.seatD / 2; expect(Math.hypot(back.x - s.x, back.z - s.z)).toBeGreaterThan(reach + 0.3);
    expect(swingQa({ maxAngle: 0.5, pushes: 2, rides: 1, attachErr: 0.01, footClear: 0.15, clips: 0, turns: 1 }).ok).toBe(true);
    expect(swingQa({ maxAngle: 0.5, pushes: 2, rides: 1, attachErr: 0.3, footClear: -0.02, clips: 3, turns: 1 }).why.length).toBe(3);
    expect(swingIssue('ch1', 'Lia', 'x').severity).toBe('high');
  });
  it('player actions: ride a free swing, push a friend on a swing, get off; kind answers in pt-BR', () => {
    const base = { bond: 'friend' as const, kid: true, sleeping: false };
    const ctx = { hasBall: false, sitting: false, calm: true, sneaking: false, carrying: false };
    expect(actionsFor({ ...base, pose: 'swing' }, ctx)).toEqual(['pushswing', 'wave']);
    expect(actionsFor({ ...base, pose: 'stand' }, { ...ctx, freeSwing: true })[0]).toBe('swing');
    expect(actionsFor({ ...base, pose: 'stand' }, { ...ctx, riding: true })).toEqual(['getoff', 'wave']);
    expect(actLabel('swing', 'Lia', 'pt-BR')).toBe('Balançar'); expect(actLabel('pushswing', 'Lia', 'pt-BR')).toBe('Empurrar o balanço de Lia');
    expect(REACTIONS.pushswing.text.pt.length).toBeGreaterThan(0); expect(KIND_GESTURES).toContain('push');
    const g = file('src/engine/game.ts'); expect(g).toMatch(/swingTick\(g, dt, tick\)/); expect(g).toMatch(/this\.swingsStep\(dt\)/); expect(g).toMatch(/swing: swingOut/);
    expect(file('src/engine/world.ts')).toMatch(/swingPivot/);
  });
});
