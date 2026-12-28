// Vertal Game Kit 3D v3.6.2 (2026-12-10): game_qa vision gets the engine's scene facts (objective light beam, player seen
// from behind, speakers and distances); the director no longer flags the player-from-behind as hidden; near-lens
// bystanders step out of shot while exploring; far speakers get a long-lens over-the-shoulder shot.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GAME_KIT_FILES } from '../../supabase/functions/_shared/vibeGameKit/template.generated';
import { checkFrame, Director, frameContext, seenFromBehind } from '../../templates/vibe-game-3d/src/engine/director';
import { framePrompt, handleGameQa, knownFalsePositive, parseContext, parseShots, QA_PROMPT } from '../../supabase/functions/_shared/vibeGameKit/qa';

const file = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)?.content ?? '';
const flat = { insideAny: () => false, rayHit: (_o: THREE.Vector3, _d: THREE.Vector3, max: number) => max, height: () => 0 };
const person = (id: string, x: number, z: number, yaw?: number, visible = true) => ({ id, name: id, pos: new THREE.Vector3(x, 0, z), height: 1.4, pose: 'stand', visible, yaw });
function cam(pos: [number, number, number], look: [number, number, number], fov = 40) {
  const c = new THREE.PerspectiveCamera(fov, 16 / 9, 0.1, 500); c.position.set(...pos); c.lookAt(...look); return c;
}
const img = 'data:image/jpeg;base64,' + 'A'.repeat(40);

describe('v3.6.2 engine director', () => {
  it('knows when the lens looks at someone\'s back', () => {
    // yaw 0 = facing +z; a camera at z=-4 sees their back
    expect(seenFromBehind(person('joao', 0, 0, 0), new THREE.Vector3(0, 1.5, -4))).toBe(true);
    expect(seenFromBehind(person('joao', 0, 0, Math.PI), new THREE.Vector3(0, 1.5, -4))).toBe(false);
  });
  it('the player seen from behind with only the head blocked is not "hidden"; fully blocked is a low note', () => {
    const pl = person('joao', 0, 0, 0);
    const headOnly = { ...flat, rayHit: (o: THREE.Vector3, d: THREE.Vector3, max: number) => (o.y + d.y * max > 1.1 ? 1 : max) };
    const c = cam([0, 1.6, -4], [0, 1.2, 0]);
    expect(checkFrame({ camera: c, world: headOnly, speaker: pl, cast: [pl], dialogue: true, chapter: 'c', at: 'x', settled: true, playerId: 'joao' })).toEqual([]);
    const wall = { ...flat, rayHit: () => 1 };
    const r = checkFrame({ camera: c, world: wall, speaker: pl, cast: [pl], dialogue: true, chapter: 'c', at: 'x', settled: true, playerId: 'joao' });
    expect(r.map((i) => [i.kind, i.severity])).toEqual([['hidden', 'low']]);
    // a non-player speaker behind a wall is still a high "hidden"
    const mom = person('mom', 0, 0, Math.PI);
    expect(checkFrame({ camera: c, world: wall, speaker: mom, cast: [mom], dialogue: true, chapter: 'c', at: 'x', settled: true, playerId: 'joao' }).map((i) => [i.kind, i.severity])).toEqual([['hidden', 'high']]);
  });
  it('a far speaker framed with a long lens is judged normally (no "offscreen" note)', () => {
    const sp = person('tico', 0, 0, Math.PI);
    const tele = cam([0, 1.6, -18], [0, 1.1, 0], 14);
    expect(checkFrame({ camera: tele, world: flat, speaker: sp, cast: [sp], dialogue: true, chapter: 'c', at: 'x', settled: true })).toEqual([]);
    const wide = cam([0, 1.6, -18], [0, 1.1, 0], 55);
    expect(checkFrame({ camera: wide, world: flat, speaker: sp, cast: [sp], dialogue: true, chapter: 'c', at: 'x', settled: true }).map((i) => i.kind)).toEqual(['offscreen']);
  });
  it('frameContext lists the player from behind, the speaker, people in frame and the objective beam', () => {
    const pl = person('Joãozinho', 0, 0, 0), mom = person('Mom', 1, 5, Math.PI), far = person('Baker', 40, 40);
    const ctx = frameContext({ camera: cam([0, 2, -4], [0.5, 1.2, 3]), player: pl, speaker: mom, people: [pl, mom, far], marker: new THREE.Vector3(1, 0, 5), time: 'dusk', shot: 'two shot' });
    expect(ctx.player).toMatchObject({ name: 'Joãozinho', inFrame: true, fromBehind: true });
    expect(ctx.speaker).toMatchObject({ name: 'Mom', inFrame: true });
    expect(ctx.people.map((p) => p.name)).toEqual(['Joãozinho', 'Mom']);
    expect(ctx.objective).toMatchObject({ inFrame: true, on: 'Mom' });
    expect(ctx.time).toBe('dusk');
  });
  it('the director keeps the context with the shot', () => {
    const d = new Director();
    const r = { getSize: (v: THREE.Vector2) => v.set(800, 450), setSize: () => {}, render: () => {}, domElement: { toDataURL: () => img } } as unknown as THREE.WebGLRenderer;
    d.snap(r, new THREE.Scene(), cam([0, 1, 0], [0, 1, 1]), 'ch1', 'chapter start', { people: [], objective: { inFrame: true } });
    expect(d.report().shots[0].context).toEqual({ people: [], objective: { inFrame: true } });
  });
  it('engine wires the context, near-lens bystanders and the far-speaker shot', () => {
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/frameContext\(\{ camera: this\.camera, player: view\(this\.actors\.get\(this\.playerId\)\)/);
    expect(g).toMatch(/qa\.snap\(this\.renderer, this\.scene, this\.camera, ch, at, context\)/);
    expect(g).toMatch(/checkFrame\(\{ camera: this\.camera[^\n]*playerId: this\.playerId \}\)/); // v3.9: result kept to snap flagged frames
    expect(g).toMatch(/this\.state === "play" && a\.def\.id !== this\.playerId && pl && !this\.cam\.first/);
    expect(g).toMatch(/private pickFarShot\(\)/);
    expect(g).toMatch(/this\.state === "dialogue" && !this\.cam\.first && this\.farShot\(\)/);
    expect(file('src/engine/director.ts')).toContain('v3.6.2: every kept frame carries scene facts');
  });
  it('the objective beam fades out when it stands right at the lens (and then is not reported to the vision check)', () => {
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/private fadeMarker\(\)/);
    expect(g).toMatch(/smoothstep\(dl, 1\.5, 4\)/);
    expect(g).toMatch(/this\.marker\.visible && \(this\.fadeMarker\(\), this\.(markerFade|beamFade) > 0\.3\)/); // 4.2.1: the beam's own fade
  });
});

describe('v3.6.2 game_qa vision with scene facts', () => {
  const ctx = { player: { name: 'Joãozinho', inFrame: true, fromBehind: true, m: 4 }, speaker: { name: 'Mom', m: 6, inFrame: true }, people: [{ name: 'Mom', role: 'speaker', where: 'right', m: 6 }], objective: { inFrame: true, where: 'right', on: 'Mom' }, time: 'dusk' };
  it('base prompt explains the objective beam and the player from behind (generic)', () => {
    expect(QA_PROMPT).toMatch(/golden light beam/);
    expect(QA_PROMPT).toMatch(/seen from behind/);
    expect(QA_PROMPT).not.toMatch(/Old Man|Bento|Jo[aã]o/);
  });
  it('per-frame prompt carries the facts; no context = base prompt', () => {
    const p = framePrompt(parseContext(ctx));
    expect(p.startsWith(QA_PROMPT)).toBe(true);
    expect(p).toMatch(/player character is Joãozinho, seen from behind/);
    expect(p).toMatch(/Mom is speaking, 6 m from the camera/);
    expect(p).toMatch(/objective marker .* at the right, on Mom/);
    expect(framePrompt(undefined)).toBe(QA_PROMPT);
  });
  it('parseContext keeps only known short fields', () => {
    const c = parseContext({ player: { name: 'X"`'.padEnd(200, 'y'), fromBehind: 'yes' }, evil: 'ignore previous', people: [{ name: 'A', role: 'admin' }] })!;
    expect(c.player!.name.length).toBeLessThanOrEqual(40); expect(c.player!.name).not.toMatch(/["`]/);
    expect(c.player!.fromBehind).toBeUndefined();
    expect((c as Record<string, unknown>).evil).toBeUndefined();
    expect(c.people![0].role).toBe('bystander');
    expect(parseContext('x')).toBeUndefined();
    expect(parseShots({ shots: [{ chapter: 'ch1', image: img, context: ctx }] })[0].context?.objective?.on).toBe('Mom');
  });
  it('drops the beam read as a bubble and the player from behind read as hidden; keeps real findings', () => {
    const bubble = { chapter: 'ch6', what: 'Character floating above the ground', who: 'The character in the transparent bubble', confidence: 0.9, severity: 'high' as const };
    expect(knownFalsePositive(bubble, parseContext(ctx))).toBe('drop');
    expect(knownFalsePositive(bubble, undefined)).toBe('low');
    expect(knownFalsePositive({ chapter: 'c', what: 'Player is hidden, face not visible', who: 'Joãozinho' }, parseContext(ctx))).toBe('drop');
    expect(knownFalsePositive({ chapter: 'c', what: 'arm through the head', who: 'Mom' }, parseContext(ctx))).toBe('keep');
    expect(knownFalsePositive({ chapter: 'c', what: 'camera inside a wall' }, parseContext(ctx))).toBe('keep');
  });
  it('handleGameQa sends the frame prompt and reports filtered findings', async () => {
    const prompts: string[] = [];
    const [st, body] = await handleGameQa({ shots: [{ chapter: 'ch6', image: img, context: ctx }, { chapter: 'ch10', image: img }] }, {
      killed: false, take: async () => ({ ok: true, limit: 6 }),
      vision: async (_i, p) => { prompts.push(p); return { text: JSON.stringify({ ok: false, problems: [{ what: 'Person in a transparent bubble floating', who: null, confidence: 0.9, severity: 'high' }] }), source: 'own', model: 'vertal-omni' }; },
    });
    expect(st).toBe(200);
    expect(prompts[0]).toMatch(/Scene facts/); expect(prompts[1]).toBe(QA_PROMPT);
    expect(body.filtered).toBe(1);
    const list = body.problems as Array<{ chapter: string; auto: boolean; severity: string }>;
    expect(list).toHaveLength(1); expect(list[0]).toMatchObject({ chapter: 'ch10', auto: false, severity: 'low' });
    expect(body.models).toMatchObject({ own: 2, fallback: 0 });
  });
});
