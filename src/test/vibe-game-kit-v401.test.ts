// @vitest-environment node
// Vertal Game Kit 3D v4.0.1 (fase 9 B, 2026-12-11): people together (play, chat, friendly argument → making up), more dialogue
// angles (three-shot, alternating shoulders, kid-eye-level), Auto-QA for frozen characters / missing friends / overlaps.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { ARGUE_BEATS, arguePhase, ballArc, KIND_GESTURES, GESTURES } from '../../templates/vibe-game-3d/src/engine/life';
import { frozenIssue, friendMissingIssue, overlapIssue, issueText } from '../../templates/vibe-game-3d/src/engine/director';
import { VGK_PATCH } from '../../templates/vibe-game-3d/src/engine/version';
import { GAME_KIT_FILES } from '../../supabase/functions/_shared/vibeGameKit/template.generated';

const file = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)?.content ?? '';

describe('v4.0.1 people together', () => {
  it('patch 4.0.1 in the generated template', () => { expect(VGK_PATCH).toMatch(/^4\.(0\.1|[1-9]\d*\.\d+)$/); /* v4.1 keeps 4.0.1 */ expect(file('src/engine/version.ts')).toMatch(/4\.0\.1/); });
  it('a friendly argument always ends making up, then friends again', () => {
    expect(ARGUE_BEATS.map((b) => b.phase)).toEqual(['argue', 'sulk', 'sorry', 'makeup', 'friends']);
    expect(arguePhase(0)).toBe('argue'); expect(arguePhase(10)).toBe('sulk'); expect(arguePhase(15)).toBe('sorry'); expect(arguePhase(18)).toBe('makeup'); expect(arguePhase(60)).toBe('friends');
  });
  it('kid-safe: arguments use words, crossed arms, turning away and a palm held up — no hitting gesture exists', () => {
    expect(Object.keys(GESTURES)).not.toEqual(expect.arrayContaining(['hit'])); for (const k of ['punch', 'slap', 'hit', 'shove', 'grab']) expect(GESTURES).not.toHaveProperty(k);
    for (const g of KIND_GESTURES) expect(GESTURES).toHaveProperty(g);
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/never closer than an arm's length while B still says "leave me be"/);
    expect(g).toMatch(/running round in a ring and laughing \(no chasing anyone down\)/);
  });
  it('ball flies in a soft arc and lands in the other hand', () => {
    const a = new THREE.Vector3(0, 1, 0), b = new THREE.Vector3(3, 1, 0);
    expect(ballArc(a, b, 0).distanceTo(a)).toBeLessThan(1e-6); expect(ballArc(a, b, 1).distanceTo(b)).toBeLessThan(1e-6);
    expect(ballArc(a, b, 0.5).y).toBeCloseTo(1.9, 5);
  });
  it('engine wiring: groups from play/chat/argue behaviours, paused for the talk on screen, types', () => {
    const g = file('src/engine/game.ts'), t = file('src/engine/types.ts');
    expect(t).toMatch(/type: "play"; game\?: "ball" \| "tag" \| "jumprope" \| "hideseek" \| "clap"( \| "swing")?; with\?: string\[\]/); // v4.2 adds "swing"
    expect(t).toMatch(/type: "argue"; with: string; makeUp\?: "highfive" \| "hug"/);
    expect(g).toMatch(/this\.formGroups\(\); \/\/ v4\.0/); expect(g).toMatch(/this\.updateGroups\(dt\); \/\/ v4\.0 social groups/);
    expect(g).toMatch(/private groupPaused\(g: Group\)/);
  });
  it('shot director: three-shot for groups, alternating shoulders, kid-eye-level close-ups, higher angle over hats', () => {
    const g = file('src/engine/game.ts');
    expect(g).toMatch(/grp\.length >= 3 && \(n === 1 \|\| n % 4 === 0\) \? "three" : "two"/);
    expect(g).toMatch(/shot \/ reverse shot alternate shoulders/);
    expect(g).toMatch(/from the kid's eye level, looking up/);
    expect(g).toMatch(/for \(const el of \[0\.2, 0\.42\]\)/);
  });
  it('Auto-QA: frozen, friend missing (cast → high, voice only → low), overlap', () => {
    expect(frozenIssue('ch1', 'Seu Bento', 6.2)).toMatchObject({ kind: 'frozen', severity: 'high', at: 'on screen and still for 6 s' });
    expect(friendMissingIssue('ch4', 'Lia', true).severity).toBe('high'); expect(friendMissingIssue('ch3', 'Dad', false).severity).toBe('low');
    const o = overlapIssue('ch12', 'Tico', 'Pedrinho', 'step 2', 0.31); expect(o.who).toBe('Tico + Pedrinho'); expect(issueText(o)).toMatch(/stand inside each other/);
    const g = file('src/engine/game.ts'); expect(g).toMatch(/st > 4 && this\.inView\(a\.pos, 0\)/); expect(g).toMatch(/life: \{ frozen: frozen\.size/);
  });
  it('faces stay readable: speakers settle a fidget at their line, no fidgets inside a talk, face up while talking, bearded speakers from lip level, the OTS shoulder never covers the lips', () => {
    const g = file('src/engine/game.ts'), l = file('src/engine/life.ts');
    expect(g).toMatch(/settle\(sp\.rig\); gesture\(sp\.rig, feel\.gesture, 0\.15\)/);
    expect(g).toMatch(/!\(this\.state === "dialogue" && this\.dlgWho\.has\(a\.def\.id\)\)/);
    expect(l).toMatch(/whoever is talking keeps the face up/);
    expect(g).toMatch(/sp\.def\.look\?\.beard \? 0\.04 : 0\.25/);
    expect(g).toMatch(/if \(!this\.mouthClearFrom\(pos, aim, sp\)\) continue;/);
    expect(g).toMatch(/private separate\(dt: number\)/);
  });
});
