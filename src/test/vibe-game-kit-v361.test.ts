// Vertal Game Kit 3D v3.6.1 (2026-12-10): Auto-QA judges only settled frames, severity/confidence, dedupe, own vision first.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GAME_KIT_FILES } from '../../supabase/functions/_shared/vibeGameKit/template.generated';
import { checkFrame, Director } from '../../templates/vibe-game-3d/src/engine/director';
import { dedupeProblems, handleGameQa, isAutoFix, parseVerdict } from '../../supabase/functions/_shared/vibeGameKit/qa';
import { VGK_QUOTA_DEFAULTS } from '../../supabase/functions/_shared/vibeGameKit/quota';
import { autoVisionProblems } from '@/components/vibe-preview/GameSelfTest';
import { readFileSync } from 'node:fs';

const file = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)?.content ?? '';
const flat = { insideAny: () => false, rayHit: (_o: THREE.Vector3, _d: THREE.Vector3, max: number) => max, height: () => 0 };
const person = (id: string, x: number, z: number, visible = true) => ({ id, name: id, pos: new THREE.Vector3(x, 0, z), height: 1.6, pose: 'stand', visible });
function cam(pos: [number, number, number], look: [number, number, number], fov = 40) {
  const c = new THREE.PerspectiveCamera(fov, 16 / 9, 0.1, 500); c.position.set(...pos); c.lookAt(...look); return c;
}
const img = 'data:image/jpeg;base64,' + 'A'.repeat(40);

describe('v3.6.1 Auto-QA (engine director)', () => {
  it('an off-screen voice (speaker not visible, nobody near) is not an "empty" frame', () => {
    const sp = person('mom', 0, 0, false);
    expect(checkFrame({ camera: cam([0, 1.5, 30], [0, 1.5, 60]), world: flat, speaker: sp, cast: [sp], dialogue: true, chapter: 'c', at: 'x' })).toEqual([]);
  });
  it('still flags "empty" when a visible person nearby is out of the frame', () => {
    const sp = person('mom', 0, 0, false), pl = person('joao', 0, 2);
    expect(checkFrame({ camera: cam([0, 1.5, 4], [0, 1.5, 20]), world: flat, speaker: sp, cast: [sp, pl], dialogue: true, chapter: 'c', at: 'x' }).map((i) => i.kind)).toEqual(['empty']);
  });
  it('unsettled frames are low severity; low issues go to notes, not to Fix errors', () => {
    const walled = { ...flat, insideAny: () => true };
    const d = new Director();
    d.add(checkFrame({ camera: cam([0, 1.5, 3], [0, 1.4, 0]), world: walled, speaker: null, cast: [], dialogue: false, chapter: 'ch1', at: 'chapter start', settled: false }));
    const r = d.report();
    expect(r.issues).toEqual([]); expect(r.notes.map((i) => i.kind)).toEqual(['camera-in-wall']);
  });
  it('a speaker far away is a low "offscreen" note; a wall at the face is not "hidden"', () => {
    const sp = person('tico', 0, 0), pl = person('joao', 30, 30);
    const r = checkFrame({ camera: cam([30, 3, 34], [30, 1.4, 30]), world: flat, speaker: sp, cast: [sp, pl], dialogue: true, chapter: 'c', at: 'x', settled: true });
    expect(r.map((i) => [i.kind, i.severity])).toEqual([['offscreen', 'low']]);
    const sp2 = person('bento', 0, 0); const wallAtFace = { ...flat, rayHit: (_o: THREE.Vector3, _d: THREE.Vector3, max: number) => max - 0.4 };
    expect(checkFrame({ camera: cam([0, 1.5, 3], [0, 1.4, 0]), world: wallAtFace, speaker: sp2, cast: [sp2], dialogue: true, chapter: 'c', at: 'x' })).toEqual([]);
  });
  it('the same problem on the same person in several chapters is reported once with the chapters', () => {
    const d = new Director();
    const i = (chapter: string) => ({ kind: 'face-cut' as const, chapter, who: 'Tico', at: 'line 1', hint: 'h', severity: 'high' as const });
    d.add([i('ch2')]); d.add([i('ch3')]); d.add([i('ch7')]);
    const r = d.report();
    expect(r.issues).toHaveLength(1);
    expect(r.issues[0].text).toBe('[autoqa] chapters "ch2", "ch3", "ch7": Tico\'s face is cut off / out of the frame. Fix: h.');
  });
  it('engine waits for the camera to settle, cuts at chapter start and keeps lenses out of walls', () => {
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/private settleCamera\(/);
    expect(g).toMatch(/if \(!this\.settleCamera\(\)\) \{ qa\.skipped\+\+; return; \}/);
    expect(g).toMatch(/private establishingOffset\(/);
    expect(g).toMatch(/this\.camCut = true; this\.estOff = null; this\.shot = null;/);
    expect(g).toMatch(/if \(this\.world\.insideAny\(this\.camPos, 0\.12\)\)/);
    expect(g).toMatch(/notes: qaOut\.notes, skipped: qaOut\.skipped/);
    expect(g).toMatch(/a two-shot frames whoever is talking now/);
    expect(g).toMatch(/a voice from someone not on screen/);
    expect(g).toMatch(/distanceToSquared\(body\) < \(onShot \? 0\.2 : 0\.8\)/);
  });
});

describe('v3.6.1 game_qa vision: confidence, dedupe, own model first', () => {
  it('reads confidence/severity and only confident high findings are auto', () => {
    const [p] = parseVerdict('{"ok":false,"problems":[{"what":"camera inside a wall","who":null,"fix":"move","confidence":0.92,"severity":"high"}]}', 'ch10');
    expect(p.confidence).toBeCloseTo(0.92); expect(isAutoFix(p)).toBe(true);
    expect(isAutoFix({ chapter: 'c', what: 'feet clip', confidence: 0.5, severity: 'high' })).toBe(false);
    expect(isAutoFix({ chapter: 'c', what: 'x', confidence: 0.9, severity: 'low' })).toBe(false);
    expect(isAutoFix({ chapter: 'c', what: 'x' })).toBe(false);
  });
  it('dedupes the same finding across chapters', () => {
    const out = dedupeProblems([{ chapter: 'ch3', what: 'character floating above ground' }, { chapter: 'ch5', what: 'Character floating above the ground' }, { chapter: 'ch6', what: 'sign unreadable' }]);
    expect(out).toHaveLength(2); expect(out[0].chapters).toEqual(['ch3', 'ch5']);
  });
  it('reports which model answered; the first frame wakes the own GPU', async () => {
    const warm: boolean[] = [];
    const vision = async (_i: string, _p: string, o?: { warm?: boolean }) => { warm.push(!!o?.warm); return { text: '{"ok":true}', source: 'own' as const, model: 'vertal-omni' }; };
    const [st, out] = await handleGameQa({ shots: [{ chapter: 'a', image: img }, { chapter: 'b', image: img }] }, { killed: false, take: async () => ({ ok: true, limit: 6 }), vision });
    expect(st).toBe(200); expect(out.models).toEqual({ own: 2, fallback: 0, none: 0, names: ['vertal-omni'] }); expect(warm).toEqual([true, false]);
  });
  it('server: own model only; paid reserve is opt-in and quota-counted', () => {
    const s = readFileSync('supabase/functions/_shared/vibeGameKit/qaServer.ts', 'utf8');
    expect(s).toMatch(/allowPaid: false/);
    expect(s).toMatch(/VERTAL_VGK_QA_PAID_FALLBACK/);
    expect(s).toMatch(/"qa_vision_paid"/);
    expect(s).not.toMatch(/order: "fallback_first", ownTimeoutMs/);
    expect(VGK_QUOTA_DEFAULTS.qa_vision_paid).toBe(24);
  });
  it('Vibe Code sends only auto vision findings to Corrigir erros', () => {
    expect(autoVisionProblems([{ text: 'a', auto: true }, { text: 'b', auto: false }, { text: 'c' }]).map((p) => p.text)).toEqual(['a', 'c']);
  });
});
