// @vitest-environment node
// Vertal Game Kit 3D v4.1.1 (fase 10 B, 2026-12-11): gestures on library rigs, eye contact in play, signpost boards block
// the camera's view, game_qa drops "X is missing" when the engine measured X inside the frame.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { retargetGesture } from '../../templates/vibe-game-3d/src/engine/humanoid';
import { sightFor } from '../../templates/vibe-game-3d/src/engine/world';
import { VGK_PATCH } from '../../templates/vibe-game-3d/src/engine/version';
import { GAME_KIT_FILES } from '../../supabase/functions/_shared/vibeGameKit/template.generated';
import { knownFalsePositive, parseContext } from '../../supabase/functions/_shared/vibeGameKit/qa';

const file = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)?.content ?? '';

/** A tiny rig: storybook arm groups + a library skeleton (upperarm → lowerarm → hand) hanging straight down. */
function rig() {
  const root = new THREE.Group(); const g = () => new THREE.Group();
  const r: Record<string, unknown> = { root, body: g(), hips: g(), torso: g(), head: g(), neck: g(), armL: g(), armR: g(), foreL: g(), foreR: g() };
  for (const [k, x] of [['armR', -0.2], ['armL', 0.2]] as const) { const a = r[k] as THREE.Group; a.position.set(x, 1.4, 0); root.add(a); const f = (k === 'armR' ? r.foreR : r.foreL) as THREE.Group; f.position.set(0, -0.3, 0); a.add(f); }
  const bones = new Map<string, THREE.Bone>(); const skel = new THREE.Group(); root.add(skel);
  for (const s of ['r', 'l']) {
    const up = new THREE.Bone(), lo = new THREE.Bone(), ha = new THREE.Bone();
    up.position.set(s === 'r' ? -0.2 : 0.2, 1.4, 0); lo.position.set(0, -0.3, 0); ha.position.set(0, -0.28, 0);
    up.add(lo); lo.add(ha); skel.add(up); bones.set(`upperarm_${s}`, up); bones.set(`lowerarm_${s}`, lo); bones.set(`hand_${s}`, ha);
  }
  const head = new THREE.Bone(); head.position.set(0, 1.6, 0); skel.add(head); bones.set('Head', head);
  r.skinned = { root: skel, bones, shown: true, scale: 1, hunch: 0, current: 'idle', actions: new Map(), mixer: null };
  root.updateMatrixWorld(true);
  return r as never as Parameters<typeof retargetGesture>[0] & { armR: THREE.Group; skinned: { bones: Map<string, THREE.Bone> } };
}
const dir = (b: THREE.Bone, c: THREE.Bone) => c.getWorldPosition(new THREE.Vector3()).sub(b.getWorldPosition(new THREE.Vector3())).normalize();

describe('v4.1.1', () => {
  it('patch 4.1.1 in the generated template', () => { expect(VGK_PATCH).toMatch(/^4\.(1\.1|[2-9]\d*\.\d+)$/); /* v4.2 keeps 4.1.1 */ expect(file('src/engine/version.ts')).toMatch(/4\.1\.1/); });
  it('a raised storybook arm (wave) raises the library arm; weight 0 leaves the clip alone; one-handed gestures move one arm', () => {
    const r = rig(); r.armR.rotation.z = Math.PI; r.root.updateMatrixWorld(true); // storybook arm straight up
    const b = r.skinned.bones;
    expect(retargetGesture(r, 0, { hands: 2 })).toBe(0);
    expect(dir(b.get('upperarm_r')!, b.get('lowerarm_r')!).y).toBeLessThan(-0.99);
    const moved = retargetGesture(r, 1, { hands: 1, left: false });
    expect(moved).toBeGreaterThan(2.5);
    expect(dir(b.get('upperarm_r')!, b.get('lowerarm_r')!).y).toBeGreaterThan(0.99); // now points up like the storybook arm
    expect(dir(b.get('upperarm_l')!, b.get('lowerarm_l')!).y).toBeLessThan(-0.99); // the other arm keeps the clip
  });
  it('half weight goes half way; a nod turns the head bone; no skinned body = nothing', () => {
    const r = rig(); r.armR.rotation.z = Math.PI / 2; r.root.updateMatrixWorld(true);
    retargetGesture(r, 0.5, { hands: 1 });
    const d = dir(r.skinned.bones.get('upperarm_r')!, r.skinned.bones.get('lowerarm_r')!);
    expect(Math.acos(-d.y)).toBeCloseTo(Math.PI / 4, 2);
    const q0 = r.skinned.bones.get('Head')!.quaternion.clone(); retargetGesture(r, 1, { head: [0.3, 0, 0] });
    expect(r.skinned.bones.get('Head')!.quaternion.angleTo(q0)).toBeCloseTo(0.3, 3);
    expect(retargetGesture({ ...r, skinned: undefined } as never, 1, { hands: 2 })).toBe(0);
  });
  it('signpost board is a sight-only box up off the ground; other kinds add none', () => {
    const [s] = sightFor({ kind: 'sign', at: [0, 0] } as never); expect(s.hw).toBeGreaterThan(0.6); expect(s.y0).toBeGreaterThan(1.5); expect(s.h).toBeGreaterThan(0.5);
    expect(sightFor({ kind: 'tree', at: [0, 0] } as never)).toEqual([]);
    const w = file('src/engine/world.ts'); expect(w).toMatch(/this\.sight\.push\(c\)/); expect(w).toMatch(/\[\.\.\.this\.colliders, \.\.\.this\.sight\]/);
  });
  it('engine wiring: gestures retargeted every frame on skinned rigs; eye contact on the ball / friend / play partner', () => {
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/retargetGesture\(a\.rig, LG\.w/);
    expect(g).toMatch(/v4\.1 eye contact/); expect(g).toMatch(/pt = B\.pos/);
  });
  it('game_qa: "X is missing" is dropped when the engine measured X in frame; an off-screen bystander is low; a missing speaker stays', () => {
    const ctx = parseContext({ speaker: { name: 'Dad' }, player: { name: 'Davi' }, people: [{ name: 'Dad', role: 'speaker', m: 3 }, { name: 'Davi', role: 'player', m: 2 }], sight: true })!;
    expect(knownFalsePositive({ chapter: 'ch10', what: 'Dad is missing from the frame', who: 'Dad' }, ctx)).toBe('drop');
    expect(knownFalsePositive({ chapter: 'ch10', what: 'Lia is not visible in the shot', who: 'Lia' }, ctx)).toBe('low');
    const gone = parseContext({ speaker: { name: 'Dad' }, people: [{ name: 'Davi', role: 'player', m: 2 }], sight: true })!;
    expect(knownFalsePositive({ chapter: 'ch10', what: 'Dad is missing from the frame', who: 'Dad' }, gone)).toBe('keep');
    const blocked = parseContext({ speaker: { name: 'Dad' }, people: [{ name: 'Dad', role: 'speaker', view: 'blocked' }], sight: true })!;
    expect(knownFalsePositive({ chapter: 'ch10', what: 'Dad is not visible', who: 'Dad' }, blocked)).not.toBe('drop');
  });
});
