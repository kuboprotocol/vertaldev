// @vitest-environment node
// Vertal Game Kit 3D v3.8.1 (2026-12-10, Laércio: "O menino passa por meio da árvore e isso não pode acontecer"):
// solid colliders for every prop (trees, bushes, goal posts, border trees too), spatial grid, capsule slide for the player
// and every NPC, A* around obstacles, spots/objectives snapped to free ground, clipping check in the self-test + game_qa
// facts, and the same geometry as a runtime for any 3D Vibe Code app.
import { describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as THREE from 'three';
import { findPath, penetration, SpatialGrid } from '../../templates/vibe-game-3d/src/engine/collision';
import { clipIssue, frameContext, issueText, type QaActor } from '../../templates/vibe-game-3d/src/engine/director';
import { GAME_KIT_FILES } from '../../supabase/functions/_shared/vibeGameKit/template.generated';
import { framePrompt, knownFalsePositive, parseContext } from '../../supabase/functions/_shared/vibeGameKit/qa';
import { staticPlaytest } from '../../supabase/functions/_shared/vibeGameKit/playtest';
import { gameKitPromptBlock } from '../../supabase/functions/_shared/vibeGameKit/index';
import { GAME_KIT_CHAT_RULES } from '../../supabase/functions/_shared/vibeGameKit/core';
import { APP_KIT_CHAT_RULES, wantsAppKitChat } from '../../supabase/functions/_shared/vibeAppKit/chat';
import { applyCollision3d, collisionPromptBlock, COLLISION3D_EXPORTS, COLLISION3D_RUNTIME, COLLISION3D_RUNTIME_PATH, wantsCollision3d } from '../../supabase/functions/_shared/vibeAppKit/collision3d';

const file = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)?.content ?? '';

describe('v3.8.1 collision geometry', () => {
  it('circle and rotated box penetration with the way out', () => {
    const t = penetration({ x: 0, z: 0, r: 0.4 }, 0.5, 0, 0.32);
    expect(t.d).toBeCloseTo(0.22, 5); expect(t.nx).toBeCloseTo(1); expect(t.nz).toBeCloseTo(0);
    const box = { x: 10, z: 0, hw: 2, hd: 0.5, rot: Math.PI / 2 }; // turned 90°: long side along z
    const inside = penetration(box, 10.2, 1.5, 0.3); expect(inside.d).toBeGreaterThan(0.3);
    const out = penetration(box, 12, 0, 0.3); expect(out.d).toBeLessThan(0);
  });
  it('spatial grid returns each nearby collider once and nothing far away', () => {
    const g = new SpatialGrid<{ x: number; z: number; r?: number; hw?: number; hd?: number }>(4);
    const big = { x: 0, z: 0, hw: 9, hd: 9 }, tree = { x: 1, z: 1, r: 0.4 }, far = { x: 60, z: 60, r: 1 };
    g.rebuild([big, tree, far]);
    const n = g.near(2, 2, 1);
    expect(n).toContain(big); expect(n).toContain(tree); expect(n).not.toContain(far);
    expect(n.filter((c) => c === big)).toHaveLength(1);
  });
  it('A* walks around a wall and fails inside a closed box', () => {
    const wall = { x: 0, z: 0, hw: 0.3, hd: 6 };
    const free = (x: number, z: number) => penetration(wall, x, z, 0.35).d <= 0.01;
    const p = findPath([-4, 0], [4, 0], free, { size: 40 })!;
    expect(p).not.toBeNull(); expect(p[p.length - 1]).toEqual([4, 0]);
    let a: [number, number] = [-4, 0];
    for (const b of p) { for (let k = 1; k <= 20; k++) { const t = k / 20; expect(free(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)).toBe(true); } a = b; }
    const room = [{ x: 0, z: 3, hw: 3, hd: 0.2 }, { x: 0, z: -3, hw: 3, hd: 0.2 }, { x: 3, z: 0, hw: 0.2, hd: 3 }, { x: -3, z: 0, hw: 0.2, hd: 3 }];
    expect(findPath([0, 0], [10, 0], (x, z) => room.every((w) => penetration(w, x, z, 0.35).d <= 0.01), { size: 40 })).toBeNull();
  });
});

describe('v3.8.1 engine wiring', () => {
  const w = file('src/engine/world.ts'), g = file('src/engine/game.ts');
  it('every solid prop keeps colliders (bushes, goal posts, border trees as edge colliders), grid lookup, capsule slide', () => {
    expect(w).toContain('case "bush": return { x: 0, z: 0, r: 0.6');
    expect(w).toMatch(/kind === "goal"\) return \[\{ x: -1\.8/);
    expect(w).toContain('if (!collide) c.edge = true;');
    expect(w).toMatch(/move\(pos: THREE\.Vector3, dx: number, dz: number, radius: number\)/);
    expect(w).toContain('freeSpot(x: number, z: number');
    expect(w).toContain('this.bound = Math.max(S + 3.5');
    expect(w).toMatch(/if \(c\.edge \|\| !this\.active\(c\)\) continue;/); // camera rays ignore the border trees
    expect(file('src/engine/types.ts')).toContain('solid?: boolean | number;');
  });
  it('player and every NPC move with the slide; NPCs steer around solids; spots and objectives are snapped to free ground', () => {
    expect(g).toContain('this.stepPlayer(p, dt);');
    expect(g).toMatch(/private walkTo\(a: Actor, to: THREE\.Vector3, sp: number, dt: number\) \{ this\.steer\(/);
    expect(g).toContain('this.world.path([a.pos.x, a.pos.z], [tx, tz], 0.33)');
    expect(g).toContain('this.checkSpots();');
    expect(g).toContain('private reachAt(key: string');
    expect(g).toContain('g.world.freeSpot(at[0], at[1], 0.33, 6)'); // the self-test stands where a walking player could
    expect(g).toMatch(/colliders=1/);
  });
  it('the self-test checks clipping every frame + a walk-into sweep per chapter and reports it', () => {
    expect(g).toContain('clipWatch(');
    expect(g).toContain('this.collisionSweep(6)');
    expect(g).toContain('collision: { colliders: this.world.colliders.length, checks, sweepWalks, sweepStuck, clips:');
    expect(g).toContain('qa.add([clipIssue(');
    expect(file('src/engine/version.ts')).toMatch(/VGK_PATCH = "(3\.8\.1|3\.9\.0|4\.\d+\.\d+)"/); // v3.9 keeps collision
  });
});

describe('v3.8.1 Auto-QA', () => {
  it('a clip is a high issue with a data fix', () => {
    const i = clipIssue('ch6', 'Pedrinho', 'bigTree "mango_tree"', 'step 2');
    expect(i.severity).toBe('high');
    expect(issueText({ ...i })).toMatch(/Pedrinho passes through a solid prop \(step 2: inside bigTree "mango_tree"\)/);
  });
  it('frame facts carry clipping and measured line of sight', () => {
    const cam = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 200); cam.position.set(0, 1.6, 6); cam.lookAt(0, 1, 0);
    const kid: QaActor = { id: 'p', name: 'Pedrinho', pos: new THREE.Vector3(0, 0, 0), height: 1.3, pose: 'stand', visible: true, yaw: 0 };
    const ctx = frameContext({ camera: cam, player: null, speaker: null, people: [kid], clipping: [], sight: () => 'clear' });
    expect(ctx.clipping).toEqual([]); expect(ctx.sight).toBe(true); expect(ctx.people[0].view).toBeUndefined();
    const ctx2 = frameContext({ camera: cam, player: null, speaker: null, people: [kid], sight: () => 'partly' });
    expect(ctx2.people[0].view).toBe('partly');
  });
  it('game_qa: measured facts explain "behind / inside a tree"; real clips and camera-in-wall stay', () => {
    const ctx = parseContext({ people: [{ name: 'Pedrinho', role: 'bystander', m: 6 }], clipping: [], sight: true })!;
    expect(framePrompt(ctx)).toMatch(/nobody in this frame stands inside a tree/);
    expect(knownFalsePositive({ chapter: 'ch6', what: 'Pedrinho is partially hidden behind a tree', who: 'Pedrinho' }, ctx)).toBe('drop');
    expect(knownFalsePositive({ chapter: 'ch6', what: 'Pedrinho walks through the tree trunk', who: 'Pedrinho' }, ctx)).toBe('drop');
    expect(knownFalsePositive({ chapter: 'ch6', what: 'The camera is inside a wall', who: null }, ctx)).toBe('keep');
    const partly = parseContext({ people: [{ name: 'Pedrinho', role: 'bystander', view: 'partly' }], clipping: [], sight: true })!;
    expect(knownFalsePositive({ chapter: 'ch6', what: 'Pedrinho is partially hidden behind a tree', who: 'Pedrinho' }, partly)).toBe('keep');
    const clip = parseContext({ people: [{ name: 'Pedrinho', role: 'bystander' }], clipping: [{ who: 'Pedrinho', prop: 'bush' }], sight: true })!;
    expect(framePrompt(clip)).toMatch(/Pedrinho inside bush/);
    expect(knownFalsePositive({ chapter: 'ch6', what: 'Pedrinho stands inside the bush', who: 'Pedrinho' }, clip)).toBe('keep');
    expect(knownFalsePositive({ chapter: 'ch6', what: 'Pedrinho is partially hidden behind a tree', who: 'Pedrinho' }, undefined)).toBe('keep'); // older engines: no facts
  });
  it('static playtest knows trees and bushes; solid:false is walk-through', () => {
    const world = 'export const world = { size: 40, props: [ { id: "oak", kind: "tree", at: [5, 5] }, { kind: "bush", at: [9, 9], solid: false } ], characters: [], spots: { under_oak: [5, 5.1], by_bush: [9, 9] } };';
    const ch = 'export const c = { id: "ch1", playerAt: "under_oak", steps: [ { type: "goto", at: "by_bush", objective: "x" } ] };';
    const out = staticPlaytest(new Map([['src/game/world.ts', { content: world }], ['src/game/chapters/part1.ts', { content: ch }]]));
    const msgs = Object.values(out).flat().join('\n');
    expect(msgs).toMatch(/under_oak.*tree "oak"/); expect(msgs).not.toMatch(/by_bush/);
  });
  it('Vibe Code prompt and Vertal Chat rules mention it', () => {
    expect(gameKitPromptBlock({ existing: false })).toMatch(/Colisão \(v3\.8\.1/);
    expect(gameKitPromptBlock({ existing: false })).toContain('solid: false');
    expect(GAME_KIT_CHAT_RULES).toMatch(/v3\.8\.1: colisão real/);
  });
});

describe('v3.8.1 absorbed: collision for any 3D Vibe Code app', () => {
  it('runtime = the engine geometry + the app API (no copy drift), Vertal-owned file', () => {
    expect(COLLISION3D_RUNTIME).toContain(file('src/engine/collision.ts').split('\n').slice(10, 20).join('\n'));
    for (const n of COLLISION3D_EXPORTS) expect(COLLISION3D_RUNTIME).toMatch(new RegExp(`export (class|function) ${n}\\b`));
    expect(COLLISION3D_RUNTIME).not.toMatch(/from "three"/);
  });
  it('runs: people slide along solids, never through them; checkOverlaps reports clips as [collision]', async () => {
    const tmp = path.join(os.tmpdir(), `vertalCollision-${Date.now()}.ts`); fs.writeFileSync(tmp, COLLISION3D_RUNTIME);
    const m = await import(/* @vite-ignore */ tmp);
    const c = new m.VertalColliders(50); c.addCircle(0, 0, 0.4, 'oak', 'tree'); c.addBox(5, 0, 0.4, 8, 0, 'wall', 'wall');
    const p = { x: -3, z: 0.05 };
    for (let i = 0; i < 120; i++) { c.move(p, 0.1, 0, 0.32); expect(c.overlap(p.x, p.z, 0.3).d).toBeLessThanOrEqual(0.03); }
    expect(p.x).toBeLessThan(5); // stopped by the wall, went around the trunk
    const route = c.path([0, 2], [10, 0]); expect(route).not.toBeNull();
    expect(c.freeSpot(0, 0)).not.toEqual([0, 0]);
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const bad = m.checkOverlaps(c, [{ id: 'kid', x: 0.1, z: 0 }, { id: 'ok', x: 3, z: 3 }], 'test');
    expect(bad).toHaveLength(1); expect(err.mock.calls[0][0]).toMatch(/\[collision\] test: "kid" is inside tree "oak"/);
    err.mockRestore(); fs.unlinkSync(tmp);
  });
  it('the agent gets it only for 3D apps with movement; the runtime file is always Vertal\'s', () => {
    expect(wantsCollision3d('um jogo 3D com three.js onde o personagem anda pela floresta')).toBe(true);
    expect(wantsCollision3d('a todo list with three columns that move')).toBe(false);
    expect(wantsCollision3d('qualquer coisa', [COLLISION3D_RUNTIME_PATH])).toBe(true);
    expect(collisionPromptBlock()).toContain('lib/vertalCollision');
    const proposed = new Map([['src/Scene.tsx', { content: 'import { VertalColliders } from "./lib/vertalCollision";' }]]);
    expect(applyCollision3d(proposed, []).added).toBe(true);
    expect(proposed.get(COLLISION3D_RUNTIME_PATH)!.content).toBe(COLLISION3D_RUNTIME);
    const own = new Map([[COLLISION3D_RUNTIME_PATH, { content: 'export const x = 1;' }]]);
    expect(applyCollision3d(own, [COLLISION3D_RUNTIME_PATH]).replaced).toBe(true);
    expect(own.get(COLLISION3D_RUNTIME_PATH)!.content).toBe(COLLISION3D_RUNTIME);
    expect(applyCollision3d(new Map([['src/App.tsx', { content: 'export default 1' }]]), []).added).toBe(false);
  });
  it('Vertal Chat rule + trigger words', () => {
    expect(APP_KIT_CHAT_RULES).toMatch(/Colisão 3D \(fase 7b\)/);
    expect(wantsAppKitChat(['o menino passa por meio da árvore'])).toBe(true);
    expect(wantsAppKitChat(['bom dia'])).toBe(false);
  });
});
