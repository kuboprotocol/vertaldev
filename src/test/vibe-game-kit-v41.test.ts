// @vitest-environment node
// Vertal Game Kit 3D v4.1 (fase 10 A, 2026-12-11): the player plays with the characters — context actions, friends that follow
// at a kid's pace, a real jump rope and a ball with physics, Auto-QA for silent actions / lagging friends / props in solids.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { actionsFor, BallBody, bondOf, followSlot, followSpeed, REACTIONS, reactionText, actLabel, Rope, PLAY_ACTS } from '../../templates/vibe-game-3d/src/engine/play';
import { GESTURES, KIND_GESTURES } from '../../templates/vibe-game-3d/src/engine/life';
import { companionLagIssue, issueText, playSilentIssue, propClipIssue } from '../../templates/vibe-game-3d/src/engine/director';
import { VGK_PATCH, VGK_VERSION } from '../../templates/vibe-game-3d/src/engine/version';
import { GAME_KIT_FILES } from '../../supabase/functions/_shared/vibeGameKit/template.generated';
import { I18N_KEYS, I18N_TABLES } from '../../templates/vibe-game-3d/src/engine/i18n';

const file = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)?.content ?? '';
const calm = { hasBall: false, sitting: false, calm: true, sneaking: false, carrying: false };

describe('v4.1 the player plays with the characters', () => {
  it('version 4.1 and play.ts in the generated template', () => {
    expect(VGK_VERSION).toMatch(/^4\.[1-9]\d*\.0$/); expect(VGK_PATCH).toMatch(/^4\.[1-9]\d*\.\d+$/); // v4.2 keeps every 4.1 feature
    expect(file('src/engine/play.ts')).toMatch(/export class BallBody/); expect(file('src/engine/game.ts')).toMatch(/private playCheck\(/);
  });
  it('context actions: hug only for family and friends, high-five for kid friends, everyone gets a wave', () => {
    expect(actionsFor({ bond: 'other', kid: false, pose: 'stand', sleeping: false }, calm)).toEqual(['wave']);
    expect(actionsFor({ bond: 'family', kid: false, pose: 'stand', sleeping: false }, calm)).toEqual(['hug', 'wave']);
    const kid = actionsFor({ bond: 'friend', kid: true, pose: 'stand', sleeping: false }, calm);
    expect(kid.slice(0, 3)).toEqual(['highfive', 'hug', 'wave']); expect(kid).toContain('clap'); expect(kid).toContain('hide');
    expect(actionsFor({ bond: 'friend', kid: true, pose: 'stand', sleeping: false }, { ...calm, calm: false })).not.toContain('hide'); // only where it fits the story
    expect(actionsFor({ bond: 'friend', kid: true, pose: 'stand', sleeping: false, game: 'ball' }, calm)[0]).toBe('ball');
    expect(actionsFor({ bond: 'friend', kid: true, pose: 'stand', sleeping: false, game: 'jumprope' }, calm)[0]).toBe('rope');
    expect(actionsFor({ bond: 'other', kid: false, pose: 'sit', sleeping: false }, calm)).toEqual(['sit', 'wave']);
    expect(actionsFor({ bond: 'friend', kid: true, pose: 'stand', sleeping: true }, calm)).toEqual([]);
    expect(actionsFor({ bond: 'friend', kid: true, pose: 'stand', sleeping: false }, { ...calm, sneaking: true })).toEqual([]);
  });
  it('bond from data, else from id / name / role', () => {
    expect(bondOf({ id: 'mom', name: 'Mom' }, false, true, false)).toBe('family');
    expect(bondOf({ id: 'grandma', name: 'Grandma' }, false, true, false)).toBe('family');
    expect(bondOf({ id: 'lia', name: 'Lia' }, true, true, false)).toBe('friend');
    expect(bondOf({ id: 'bento', name: 'Seu Bento' }, false, true, false)).toBe('other');
    expect(bondOf({ id: 'bento', name: 'Seu Bento', bond: 'friend' }, false, true, false)).toBe('friend');
  });
  it('every action has a kind answer in three languages and a label; no rough action exists', () => {
    for (const a of PLAY_ACTS) { expect(REACTIONS[a].text.en.length).toBeGreaterThan(0); expect(REACTIONS[a].text.pt.length).toBeGreaterThan(0); expect(REACTIONS[a].text.es.length).toBeGreaterThan(0); expect(actLabel(a, 'Lia', 'pt')).not.toMatch(/\{n\}/); }
    expect(reactionText('highfive', 'pt-BR', 3)).toMatch(/Toca aqui|Isso|Boa/);
    for (const k of ['push', 'shove', 'grab', 'chase', 'catchPerson', 'tackle']) expect(PLAY_ACTS).not.toContain(k);
    for (const g of ['turnrope', 'pat']) { expect(GESTURES).toHaveProperty(g); expect(KIND_GESTURES).toContain(g); }
  });
  it('ball physics: a throw reaches the other hand, bounces lose energy, it rolls to a stop and never sinks into the ground', () => {
    const b = new BallBody(new THREE.Mesh());
    const from = new THREE.Vector3(0, 0.9, 0), to = new THREE.Vector3(3, 0.9, 0); b.throwTo(from, to, 0.9);
    const ground = () => 0, solid = () => false;
    let t = 0, minD = 9; while (t < 0.9) { b.step(1 / 60, ground, solid); t += 1 / 60; minD = Math.min(minD, b.pos.distanceTo(to)); }
    expect(minD).toBeLessThan(0.15); expect(b.catchable(to, new THREE.Vector3(3, 0, 0))).toBe(true);
    for (let i = 0; i < 600; i++) { b.step(1 / 60, ground, solid); expect(b.pos.y).toBeGreaterThanOrEqual(b.r - 1e-6); }
    expect(b.facts.bounces).toBeGreaterThan(0); expect(b.vel.length()).toBeLessThan(0.1);
  });
  it('a kicked ball rolls along the ground to the friend; a wall sends it back', () => {
    const b = new BallBody(new THREE.Mesh()); b.kickTo(new THREE.Vector3(0, 0.11, 0), new THREE.Vector3(4, 0, 0));
    let near = 9; for (let i = 0; i < 300; i++) { b.step(1 / 60, () => 0, () => false); near = Math.min(near, Math.hypot(b.pos.x - 4, b.pos.z)); }
    expect(near).toBeLessThan(0.5);
    const w = new BallBody(new THREE.Mesh()); w.throwTo(new THREE.Vector3(0, 1, 0), new THREE.Vector3(5, 1, 0), 0.8);
    for (let i = 0; i < 200; i++) w.step(1 / 60, () => 0, (x) => x > 2);
    expect(w.pos.x).toBeLessThanOrEqual(2.2);
  });
  it('jump rope: a real rope between two hands, over the jumper, brushing (never under) the ground; the jumper is up when it passes', () => {
    const r = new Rope(new THREE.MeshBasicMaterial());
    const A = new THREE.Vector3(-1.45, 0.7, 0), B = new THREE.Vector3(1.45, 0.7, 0);
    let top = -9, low = 9, upWhenLow = true;
    for (let i = 0; i < 240; i++) { r.update(1 / 60, A, B, 0.9, 0, false); const mid = r.pts[Math.floor(r.pts.length / 2)]; top = Math.max(top, mid.y); low = Math.min(low, r.low); if (r.low < 0.02 && Math.cos(r.angle) < -0.95 && r.hop(0.2) < 0.05) upWhenLow = false; }
    expect(top).toBeGreaterThan(1.5); expect(low).toBeGreaterThanOrEqual(0.0149); expect(upWhenLow).toBe(true); expect(r.sweeps).toBeGreaterThan(0);
    r.mesh.geometry.computeBoundingSphere(); expect(r.mesh.geometry.boundingSphere!.radius).toBeGreaterThan(1.2); // the tube follows the rope (arc lengths not cached)
    expect(r.pts[0].distanceTo(A)).toBeLessThan(1e-6); expect(r.pts[r.pts.length - 1].distanceTo(B)).toBeLessThan(1e-6);
  });
  it('companions: beside/behind the player (two never in one line), a child keeps pace with a walking and a running player', () => {
    const p = new THREE.Vector3(0, 0, 0);
    const a = followSlot(p, 0, 0, 1.6), b = followSlot(p, 0, 1, 1.6);
    expect(a.z).toBeLessThan(0); expect(b.z).toBeLessThan(0); expect(Math.abs(a.x - b.x)).toBeGreaterThan(1.2);
    expect(followSpeed(1.0, 1.6, true, false, 3.1)).toBe(0);
    expect(followSpeed(2.6, 1.6, true, false, 3.1)).toBeGreaterThan(3.1); expect(followSpeed(9, 1.6, true, false, 5.2)).toBeGreaterThan(5.2);
    expect(followSpeed(9, 1.6, false, true, 5.2)).toBeLessThan(3); // elders walk
  });
  it('Auto-QA: silent action (high), lagging friend (low → high past 9 m), prop in a solid (high)', () => {
    expect(playSilentIssue('ch1', 'Lia', 'hug')).toMatchObject({ kind: 'play-silent', severity: 'high' });
    expect(companionLagIssue('ch7', 'Tico', 6.5).severity).toBe('low'); expect(companionLagIssue('ch7', 'Tico', 12).severity).toBe('high');
    expect(issueText(propClipIssue('ch4', 'jump rope', 'jump rope'))).toMatch(/went inside something solid/);
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/play: \{ \.\.\.play, failed: play\.failed\.slice\(0, 20\), maxGap/);
    expect(g).toMatch(/const pc = this\.playCheck\(ch\)/);
  });
  it('engine wiring: team step, bond, chips + bubble, the game waits while a friend answers, i18n', () => {
    const g = file('src/engine/game.ts'), t = file('src/engine/types.ts');
    expect(t).toMatch(/type: "team"; join\?: string\[\]; leave\?: string\[\]/); expect(t).toMatch(/bond\?: "family" \| "friend" \| "other"/);
    expect(g).toMatch(/if \(s\.type === "team"\)/); expect(g).toMatch(/this\.showActs\(pt, story\)/); expect(g).toMatch(/their game waits a moment/);
    for (const k of ['You caught the ball!', 'That way!', '{name} is counting… go hide!']) { expect(I18N_KEYS).toContain(k); expect(I18N_TABLES.es).toHaveProperty(k); }
  });
});
