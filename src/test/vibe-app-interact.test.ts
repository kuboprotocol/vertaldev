// @vitest-environment jsdom
// Vertal Dev · fase 10 (absorção do motor 4.1 "brincar com os personagens"): vertalInteract para qualquer app 3D.
import { describe, expect, it, vi } from 'vitest';
import {
  actionsFor, bondOf, Ball, CatchGame, checkInteractions, ClapGame, companionsReact, followSlot, followSpeed, Interactions, isKidSafe,
  INTERACT_ACTS, JumpRopeGame, nearestMate, react, REACTIONS, Rope, solidFrom, stepFollowers, UNSAFE_ACTS, type Follower, type Mate,
} from '../../templates/vertal-app-kit/vertalInteract';
import { createCharacter } from '../../templates/vertal-app-kit/vertalCharacters';
import { APP_HELPERS, applyHelpers, helperEnabled, helperRuntime, helpersPromptBlock, wantedHelpers } from '../../supabase/functions/_shared/vibeAppKit/appKit39';
import { FAST_APP_HELPERS } from '../../supabase/functions/_shared/vibeFastBuild';
import { APP_KIT_CHAT_RULES, wantsAppKitChat } from '../../supabase/functions/_shared/vibeAppKit/chat';
import { GAME_KIT_CHAT_RULES, gameBrief, gameBriefBlock, INTERACTION_QUESTION } from '../../supabase/functions/_shared/vibeGameKit/core';
import { COLLISION3D_RUNTIME } from '../../supabase/functions/_shared/vibeAppKit/collision3d';

const spyChar = () => ({ gesture: vi.fn(), emotion: vi.fn() });
const mate = (over: Partial<Mate> = {}): Mate => ({ id: 'bia', name: 'Bia', pos: { x: 1, y: 0, z: 0 }, kid: true, ...over });

describe('vertalInteract: context actions + reactions (kid-safe)', () => {
  it('offers passing the ball when the app made a Ball but called actionsFor(mate) with no context (live test fase 10)', async () => {
    const fresh = await import('../../templates/vertal-app-kit/vertalInteract?fresh-ball');
    expect(fresh.actionsFor(mate())).not.toContain('pass');
    new fresh.Ball();
    expect(fresh.actionsFor(mate()).slice(0, 2)).toEqual(['pass', 'kick']);
    // fase 10 C (run6): the app sent hasBall:false before the first pass and "passar a bola" never showed — a friend can
    // always start passing a ball that exists; kicking still needs the ball in hand
    expect(fresh.actionsFor(mate(), { hasBall: false })).toContain('pass');
    expect(fresh.actionsFor(mate(), { hasBall: false })).not.toContain('kick');
  });
  it('offers the right actions by bond, pose and game; nothing aggressive exists', () => {
    expect(bondOf({ id: 'mae', name: 'Mãe' })).toBe('family');
    expect(bondOf({ id: 'leo', kid: true })).toBe('friend');
    expect(bondOf({ id: 'seu-ze', kid: false })).toBe('other');
    expect(actionsFor(mate())).toEqual(['highfive', 'hug', 'wave', 'clap', 'hide']);
    expect(actionsFor(mate({ id: 'guarda', name: 'Guarda', kid: false }))).toEqual(['wave']);
    expect(actionsFor(mate({ game: 'ball' }))[0]).toBe('ball');
    expect(actionsFor(mate({ game: 'jumprope' }))[0]).toBe('rope');
    expect(actionsFor(mate(), { hasBall: true }).slice(0, 2)).toEqual(['pass', 'kick']);
    expect(actionsFor(mate({ pose: 'sleep' }))).toEqual([]);
    expect(actionsFor(mate(), { sitting: true })).toEqual(['stand', 'wave']);
    for (const bad of UNSAFE_ACTS) { expect(isKidSafe(bad)).toBe(false); expect(INTERACT_ACTS as string[]).not.toContain(bad); expect(REACTIONS).not.toHaveProperty(bad); }
    const m = mate({ character: spyChar() }); expect(react('push', m).act).toBe('wave'); // an unsafe ask becomes a wave
  });
  it('the mate answers with face + gesture (vertalCharacters) and a bubble; the player answers too', () => {
    const c = createCharacter({}); const g = vi.spyOn(c, 'gesture'), e = vi.spyOn(c, 'emotion'); const pl = spyChar();
    const r = react('highfive', mate({ character: c }), { lang: 'pt-BR', seed: 0, player: pl });
    expect(r).toMatchObject({ act: 'highfive', text: 'Toca aqui!', gesture: 'highfive', emotion: 'joy' });
    expect(g).toHaveBeenCalledWith('highfive'); expect(e).toHaveBeenCalledWith('joy'); expect(pl.gesture).toHaveBeenCalledWith('highfive');
    expect(nearestMate({ x: 0, z: 0 }, [mate({ id: 'far', pos: { x: 5, z: 0 } }), mate()])?.id).toBe('bia');
  });
  it('chips: E does the first action, digits pick, tap works, the bubble shows', () => {
    const root = document.createElement('div'); document.body.appendChild(root);
    const onAct = vi.fn(); const ui = new Interactions({ root, lang: 'pt', onAct, toScreen: () => ({ x: 100, y: 50 }) });
    const m = mate({ character: spyChar() });
    ui.update(0.016, { x: 0, z: 0 }, [m]);
    const chips = root.querySelectorAll('.vi-acts button'); expect(chips.length).toBe(4); expect(chips[0].textContent).toContain('Toca aqui com Bia');
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' })); expect(onAct).toHaveBeenLastCalledWith('highfive', m, expect.anything());
    document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit3' })); expect(onAct).toHaveBeenLastCalledWith('wave', m, expect.anything());
    (chips[1] as HTMLButtonElement).click(); expect(onAct).toHaveBeenLastCalledWith('hug', m, expect.anything());
    ui.update(0.016, { x: 0, z: 0 }, [m]);
    expect(root.querySelector('.vi-bubble')?.classList.contains('on')).toBe(true);
    expect((root.querySelector('.vi-bubble') as HTMLElement).style.transform).toContain('translate(100px, 50px)');
    expect(ui.facts).toMatchObject({ tried: 3, answered: 3 });
    ui.update(0.016, { x: 9, z: 9 }, [m]); expect(root.querySelector('.vi-acts')?.classList.contains('on')).toBe(false);
    ui.dispose(); expect(root.querySelector('.vi-acts')).toBeNull();
  });
});

describe('vertalInteract: companions, ball, rope, mini-games', () => {
  it('companions follow beside/behind (never in one line), keep up when the player runs, and slide along solids', () => {
    const a = followSlot({ x: 0, z: 0 }, 0, 0), b = followSlot({ x: 0, z: 0 }, 0, 1);
    expect(a.z).toBeLessThan(0); expect(Math.sign(a.x)).toBe(-Math.sign(b.x));
    expect(followSpeed(1, 1.6)).toBe(0); expect(followSpeed(10, 1.6)).toBeLessThanOrEqual(5.4);
    const list: Follower[] = [0, 1].map((k) => ({ mate: mate({ id: `f${k}`, pos: { x: k, y: 0, z: -2 } }), speed: 0, yaw: 0, stuck: 0 }));
    const leader = { pos: { x: 0, y: 0, z: 0 }, yaw: 0, speed: 4 };
    let gaps: number[] = [];
    for (let i = 0; i < 400; i++) { leader.pos.z += 4 / 60; gaps = stepFollowers(1 / 60, leader, list); }
    for (const g of gaps) expect(g).toBeLessThan(4);
    // a wall in the way: the mover keeps them out of it
    const solids = { free: (x: number, z: number) => !(Math.abs(x) < 0.5 && Math.abs(z - 2) < 0.5), move: vi.fn((p: { x: number; z: number }, dx: number, dz: number) => { if (solids.free(p.x + dx, p.z + dz)) { p.x += dx; p.z += dz; } }) };
    stepFollowers(1 / 60, { pos: { x: 0, z: 6 }, yaw: 0 }, list, solids); expect(solids.move).toHaveBeenCalled();
    const c = spyChar(); list[0].mate.character = c; expect(companionsReact(list, 'goal', 'pt')).toBe('Por ali!'); expect(c.gesture).toHaveBeenCalledWith('point');
  });
  it('ball: arcs, bounces, rolls to a stop, never ends inside a solid, is caught near a hand', () => {
    const b = new Ball(); b.throwTo({ x: 0, y: 1, z: 0 }, { x: 4, y: 1, z: 0 }, 0.9);
    let t = 0; while (t < 0.9) { b.step(1 / 60); t += 1 / 60; }
    expect(Math.hypot(b.pos.x - 4, b.pos.y - 1)).toBeLessThan(0.25);
    expect(b.catchable({ x: 4, y: 1, z: 0 }, { x: 4, y: 0, z: 0 })).toBe(true);
    const k = new Ball(); const solid = solidFrom({ free: (x: number) => x < 3, move: () => {} });
    k.kickTo({ x: 0, y: 0, z: 0 }, { x: 6, y: 0, z: 0 });
    for (let i = 0; i < 600 && k.step(1 / 60, () => 0, solid); i++);
    expect(k.facts.bounces).toBeGreaterThan(0); expect(k.pos.x).toBeLessThan(3); expect(k.facts.clips).toBe(0);
  });
  it('rope: ends in the hands, sweeps the ground without going under it, jumper hops when it passes', () => {
    const r = new Rope(); let low = 9, hopped = false;
    for (let i = 0; i < 120; i++) { r.update(1 / 60, { x: -1.5, y: 0.9, z: 0 }, { x: 1.5, y: 0.9, z: 0 }); low = Math.min(low, r.low); if (Math.cos(r.angle) < -0.9 && r.hop() > 0.1) hopped = true; }
    expect(r.points()).toHaveLength(21); expect(r.points()[0]).toMatchObject({ x: -1.5, y: 0.9 });
    expect(low).toBeGreaterThanOrEqual(0.01); expect(low).toBeLessThan(0.05); expect(r.sweeps).toBeGreaterThan(0); expect(hopped).toBe(true);
  });
  it('mini-games: catch (assisted) keeps a streak, jump rope counts jumps, clapping scores on the beat', () => {
    const friend = mate({ character: spyChar() });
    const g = new CatchGame(friend, { assist: true }); const P = { hand: { x: 0, y: 1, z: 0 }, feet: { x: 0, y: 0, z: 0 } }, F = { hand: { x: 3, y: 1, z: 0 }, feet: { x: 3, y: 0, z: 0 } };
    const ev: string[] = []; for (let i = 0; i < 60 * 8; i++) { const e = g.update(1 / 60, P, F); if (e) ev.push(e); }
    expect(ev).toContain('friend_caught'); expect(ev).toContain('caught'); expect(g.result().best).toBeGreaterThanOrEqual(3); expect(g.misses).toBe(0);
    const j = new JumpRopeGame({ assist: true }); let jumps = 0; for (let i = 0; i < 60 * 5; i++) if (j.update(1 / 60, { x: -1.5, y: 0.9, z: 0 }, { x: 1.5, y: 0.9, z: 0 }) === 'jump') jumps++;
    expect(jumps).toBeGreaterThan(2); expect(j.misses).toBe(0);
    const c = new ClapGame(friend, 0.6, 0.16); c.update(0.6); expect(c.clap()).toBe(true); expect(c.clap()).toBe(false); c.update(0.3); expect(c.clap()).toBe(false);
  });
  it('self-check reports friends left behind and silent actions as [interact] errors', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const out = checkInteractions({ followers: [{ mate: mate({ pos: { x: 20, z: 0 } }), speed: 0, yaw: 0, stuck: 0 }], leader: { x: 0, z: 0 } });
    expect(out[0]).toMatch(/companion "bia"/); expect(err).toHaveBeenCalledWith(expect.stringMatching(/^\[interact\]/)); err.mockRestore();
  });
});

describe('vertalInteract wired into Vibe Code, Vertal Chat and the game brief', () => {
  it('asks → helper (+ characters), runtime, prompt, fast plan, kill switches', () => {
    expect(APP_HELPERS.interact.path).toBe('src/lib/vertalInteract.ts');
    expect(wantedHelpers('um parque 3D onde o jogador brinca com os personagens')).toEqual(expect.arrayContaining(['characters', 'interact']));
    expect(wantedHelpers('jogo 3D num parque: jogar bola com um amigo e pular corda')).toContain('interact');
    expect(wantedHelpers('formulário com um botão acenar')).not.toContain('interact');
    expect(wantedHelpers('lista de compras')).not.toContain('interact');
    expect(wantedHelpers('parque 3D, brincar com os personagens', [], { VERTAL_VIBE_APP_INTERACT_ENABLED: 'false' })).not.toContain('interact');
    expect(helperEnabled({ VERTAL_VGK_KILL: 'interact' }, 'interact')).toBe(false);
    expect(helperEnabled({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIBE_APP_INTERACT_ENABLED: 'off' }) }, 'interact')).toBe(false);
    expect(helperEnabled({}, 'interact')).toBe(true);
    expect(helperRuntime('interact')).toMatch(/export class Interactions/);
    expect(helpersPromptBlock(['characters', 'interact'])).toMatch(/Brincar com os personagens/);
    expect(helpersPromptBlock(['interact'])).toMatch(/lib\/vertalCollision/);
    const prop = new Map([['src/App.tsx', { content: 'import { Interactions } from "./lib/vertalInteract";' }]]);
    expect(applyHelpers(prop, [])).toContain('interact'); expect(prop.get('src/lib/vertalInteract.ts')?.content).toMatch(/class CatchGame/);
    expect(applyHelpers(new Map([['src/App.tsx', { content: 'import { Interactions } from "./lib/vertalInteract";' }]]), [], { VERTAL_VGK_KILL: 'interact' })).toEqual([]);
    expect(FAST_APP_HELPERS['src/lib/vertalInteract.ts'].exports).toEqual(APP_HELPERS.interact.exports);
    expect(COLLISION3D_RUNTIME).toMatch(/class VertalColliders/); // the solids the followers slide along
  });
  it('every export named in the helper lists exists in the runtime', () => {
    const src = helperRuntime('interact');
    for (const name of APP_HELPERS.interact.exports) expect(src).toMatch(new RegExp(`export (const|function|class) ${name}\\b`));
  });
  it('Vertal Chat rule and the game brief interview question', () => {
    expect(APP_KIT_CHAT_RULES).toMatch(/brincar com os personagens do Vertal/);
    expect(wantsAppKitChat(['quero um app 3D pra brincar com os personagens'])).toBe(true);
    expect(INTERACTION_QUESTION).toBe('Como o jogador deve interagir com os personagens?');
    expect(GAME_KIT_CHAT_RULES).toContain(INTERACTION_QUESTION);
    expect(gameBriefBlock(['Jogo 3D infantil em português sobre a história da Bia'])).toContain(INTERACTION_QUESTION);
    expect(gameBrief(['jogo 3D, o jogador pode abraçar a avó e jogar bola']).have).toHaveProperty('interaction');
    expect(gameBriefBlock(['jogo 3D, o jogador pode abraçar a avó e jogar bola'])).not.toContain(INTERACTION_QUESTION);
  });
});

describe('vertalInteract: generated apps must use the runtime (live test 2026-12-11)', () => {
  it('prompt and fast plan say to use stepFollowers / Ball / CatchGame / actionsFor+react instead of own code', () => {
    for (const t of [helpersPromptBlock(['interact']), FAST_APP_HELPERS['src/lib/vertalInteract.ts'].use]) {
      expect(t).toMatch(/OBRIGATÓRIO/); for (const k of ['stepFollowers', 'Ball', 'CatchGame', 'actionsFor', 'react']) expect(t).toContain(k);
    }
  });
});

describe('vertalInteract: ids in the app\'s own words never crash (live test 2026-12-11: actLabel("acenar") threw)', () => {
  it('maps pt/es/en ids, keeps unsafe ones a wave, labels without a name', async () => {
    const { toAct, actLabel: label, reactionText: say, react: answer } = await import('../../templates/vertal-app-kit/vertalInteract');
    expect(['acenar', 'toca', 'abraco', 'abraçar', 'bola', 'passar', 'corda', 'palmas', 'esconde-esconde', 'high_five', 'Hug'].map(toAct)).toEqual(['wave', 'highfive', 'hug', 'hug', 'ball', 'pass', 'rope', 'clap', 'hide', 'highfive', 'hug']);
    for (const bad of ['empurrar', 'push', 'grab', 'catch_person', 'chase', 'kick_person', undefined, 42]) expect(toAct(bad)).toBe('wave');
    expect(label('acenar')).toBe('Acenar'); expect(label('toca', 'Bia')).toBe('Toca aqui com Bia'); expect(label('abraco', '', 'en')).toBe('Hug');
    expect(say('bola')).toBeTruthy(); expect(answer('agarrar', { id: 'x', pos: { x: 0, z: 0 } }).act).toBe('wave');
  });
});

describe('vertalInteract: fast plan rule', () => {
  it('tells the plan not to write its own simulation and to use the Vertal action ids', async () => {
    const { fastHelpersPlanRule } = await import('../../supabase/functions/_shared/vibeFastBuild');
    expect(fastHelpersPlanRule(['src/lib/vertalInteract.ts'])).toMatch(/não planeje simulação.*wave, highfive, hug/);
    expect(fastHelpersPlanRule(['src/lib/vertalPhoto.ts'])).not.toMatch(/simulação/);
  });
});

describe('vertalInteract forgives how generated apps call it (live test 2026-12-11, "Parquinho da Bia" run 3)', () => {
  it('stepFollowers with plain mates + solidFrom(...) function; Ball.step with a { y } ground; throwTo(target, T); ball.position', async () => {
    const I = await import('../../templates/vertal-app-kit/vertalInteract');
    const bia = { id: 'bia', name: 'Bia', pos: { x: 3, y: 0, z: 0 }, kid: true, bond: 'friend' as const };
    const colliders = { free: (x: number, z: number) => !(Math.hypot(x - 1.5, z) < 0.6), move: () => {} };
    const solidos = I.solidFrom(colliders);
    const player = { pos: { x: 0, y: 0, z: 0 }, yaw: 0, speed: 4 };
    for (let i = 0; i < 300; i++) { player.pos.z += 4 / 60; expect(() => I.stepFollowers(1 / 60, player, [bia], solidos)).not.toThrow(); }
    expect(Math.hypot(bia.pos.x - player.pos.x, bia.pos.z - player.pos.z)).toBeLessThan(4);
    expect(I.stepFollowers(1 / 60, player.pos, bia, colliders)).toHaveLength(1);
    expect(I.companionsReact([bia], 'done')).toBeTruthy();
    const b = new I.Ball(); b.hold({ x: 0, y: 1, z: 0 }); b.throwTo({ x: 3, y: 0.9, z: 0 }, 1.1);
    for (let i = 0; i < 120; i++) expect(() => b.step(1 / 60, { y: 0.22 } as never, solidos)).not.toThrow();
    expect(b.position).toBe(b.pos); expect(Number.isFinite(b.pos.x)).toBe(true); expect(b.pos.y).toBeGreaterThanOrEqual(b.r - 1e-6);
    expect(() => b.step(1 / 60, 0, undefined)).not.toThrow();
  });
});
