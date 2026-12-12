// @vitest-environment node
// VIBE_GAME_KIT fase 10 C (11/12/2026): contratos exatos no Vibe Code rápido. Teste ao vivo "Parquinho da Bia" (fase 10 B):
// os grupos paralelos chutavam a API dos ajudantes (new CatchGame() → g.state.passes undefined; actionsFor() como {id,label};
// colliders.solids(); catchGame.start()) e as props entre os próprios arquivos (Joystick, Scene). Agora cada grupo recebe o
// .d.ts exato + exemplo, e a checagem depois do build manda corrigir antes do Preview.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HELPER_API } from '../../supabase/functions/_shared/vibeAppKit/helperApi.generated';
import {
  appCastFieldProblems, appContractProblems, appEventProblems, appEventsOf, contractProblems, fixHelperMissingImports, helperMissingImports, helperSpecFrom, HELPER_PATHS, HELPER_USAGE, helperApiBlock, helperCallProblems, helperOfSpec, matchBracket, splitTop,
} from '../../supabase/functions/_shared/vibeAppKit/helperApi';
import { APP_HELPERS, helperRuntime } from '../../supabase/functions/_shared/vibeAppKit/appKit39';
import { COLLISION3D_EXPORTS, COLLISION3D_RUNTIME } from '../../supabase/functions/_shared/vibeAppKit/collision3d';
import {
  FAST_APP_HELPERS, FAST_EVENTS_PLAN_RULE, FAST_NO_CAST_RULE, fastInterfacesBlock, fastGroupInstruction, fastHelpersGroupRule, fastPlanInstruction, fastRepairInstruction, loadVibeFastConfig, parseFastPlan, runVibeFastBuild, type FastPlan,
} from '../../supabase/functions/_shared/vibeFastBuild';
import { API_OUT, collisionSource, renderApi, typecheckSnippets } from '../../scripts/app-kit/helper-api.mjs';

const files = (o: Record<string, string>) => new Map(Object.entries(o).map(([p, c]) => [p, { content: c }]));

describe('helper API (generated)', () => {
  it('helperApi.generated.ts is up to date with the runtimes', () => {
    expect(fs.readFileSync(API_OUT, 'utf8')).toBe(renderApi());
  }, 60_000);
  it('covers every injected helper, with the same exports the kit declares', () => {
    for (const h of Object.values(APP_HELPERS)) {
      const api = HELPER_API[h.runtime];
      expect(api, h.runtime).toBeTruthy();
      const values = Object.entries(api.shape).filter(([, e]) => e.kind !== 'type').map(([n]) => n).sort();
      expect(values).toEqual([...h.exports].sort());
      expect(HELPER_PATHS[h.path]).toBe(h.runtime);
    }
    const col = Object.entries(HELPER_API.vertalCollision.shape).filter(([, e]) => e.kind !== 'type').map(([n]) => n);
    for (const e of COLLISION3D_EXPORTS) expect(col).toContain(e);
  });
  it('vertalCollision is built from the same source the edge function writes', () => {
    expect(COLLISION3D_RUNTIME.endsWith(collisionSource())).toBe(true);
  });
  it('shapes carry arity and fields vs methods (the live crashes)', () => {
    const ia = HELPER_API.vertalInteract.shape;
    expect(ia.CatchGame.members?.state).toMatchObject({ call: false });
    expect(ia.CatchGame.members?.start).toBeUndefined();
    expect(ia.actionsFor.returns).toBe('InteractAct[]');
    expect(HELPER_API.vertalCollision.shape.VertalColliders.members?.solids).toMatchObject({ call: false });
    expect(HELPER_API.vertalInteract.dts).toContain('export class CatchGame');
    expect(HELPER_API.vertalInteract.dts).not.toContain('.vi-acts{'); // long CSS literal trimmed to `string`
  });
  it('every usage example type-checks against the real runtimes', () => {
    expect(Object.keys(HELPER_USAGE).sort()).toEqual(Object.values(HELPER_PATHS).sort());
    expect(typecheckSnippets(HELPER_USAGE)).toEqual([]);
  }, 60_000);
  it('the checker catches what the compiler catches in a wrong snippet (sanity)', () => {
    const errs = typecheckSnippets({ bad: 'import { VertalColliders } from "./vertalCollision";\nnew VertalColliders().solids();' });
    expect(errs.join(' ')).toMatch(/not callable|no call signatures/i);
  }, 60_000);
});

describe('helperApiBlock + fast-build prompts', () => {
  it('gives exact d.ts + an example for each helper, by name or path', () => {
    const b = helperApiBlock(['src/lib/vertalInteract.ts', 'vertalCollision']);
    expect(b).toContain('API EXATA');
    expect(b).toContain('constructor(friend?: Mate');
    expect(b).toContain('solids: Solid[]');
    expect(b).toContain('Exemplo de uso correto (vertalInteract)');
    expect(helperApiBlock([])).toBe('');
    expect(helperApiBlock(['src/App.tsx'])).toBe('');
  });
  it('group rule of a helper plan now carries the exact API; collision is a Vertal helper too', () => {
    const g = fastHelpersGroupRule(['src/lib/vertalInteract.ts', 'src/lib/vertalCollision.ts']);
    expect(g).toContain('export class VertalColliders');
    expect(g).toContain('get state()');
    expect(FAST_APP_HELPERS['src/lib/vertalCollision.ts'].exports).toEqual(COLLISION3D_EXPORTS);
    expect(fastPlanInstruction(['src/lib/vertalCollision.ts'])).toContain('AJUDANTES DO VERTAL');
  });
  it('plan asks for an interface list; groups get it; parse keeps only plan files', () => {
    expect(fastPlanInstruction([])).toContain('"interfaces"');
    const plan = parseFastPlan(JSON.stringify({
      thought: 't', summary: 's', contract: 'c',
      files: [{ path: 'src/App.tsx', purpose: 'app', size: 'm' }, { path: 'src/components/Joystick.tsx', purpose: 'joy', size: 's' }],
      interfaces: [{ path: 'src/components/Joystick.tsx', exports: 'export function Joystick(props: { onMove: (x: number, y: number) => void }): JSX.Element' }, { path: 'src/ghost.ts', exports: 'x' }],
    }))!;
    expect(plan.interfaces).toEqual([{ path: 'src/components/Joystick.tsx', exports: expect.stringContaining('onMove') }]);
    const gi = fastGroupInstruction(plan, [plan.files[0]]);
    expect(gi).toContain('INTERFACES ENTRE OS ARQUIVOS');
    expect(gi).toContain('onMove: (x: number, y: number) => void');
  });
  it('repair instruction carries extra context; config switch defaults on', () => {
    expect(fastRepairInstruction('a.ts', ['x'], 'code', 'API EXATA …')).toContain('API EXATA');
    expect(loadVibeFastConfig({}).contractCheck).toBe(true);
    expect(loadVibeFastConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIBE_FAST_CONTRACT_CHECK: 'false' }) }).contractCheck).toBe(false);
  });
});

describe('helperCallProblems (live crashes of 11/12)', () => {
  it('flags member that does not exist, field called as function, wrong arity, missing export', () => {
    const code = `import { CatchGame, Ball, actionsFor, ActionDef } from "../lib/vertalInteract";
import { VertalColliders } from "../lib/vertalCollision";
const colliders = new VertalColliders(30);
const catchGame = new CatchGame();
export function tick(dt: number) {
  catchGame.start();
  for (const s of colliders.solids()) console.log(s);
  colliders.addCircle(1);
  const ball = new Ball(); ball.kick(1);
}`;
    const p = helperCallProblems('src/hooks/useParque.ts', code);
    expect(p.join('\n')).toMatch(/CatchGame não tem `\.start`/);
    expect(p.join('\n')).toMatch(/VertalColliders\.solids não é função/);
    expect(p.join('\n')).toMatch(/addCircle\(\) recebe 3–5 argumento\(s\), veio com 1/);
    expect(p.join('\n')).toMatch(/Ball não tem `\.kick`/);
    expect(p.join('\n')).toMatch(/não exporta `ActionDef`.*tipos: .*InteractAct/);
  });
  it('flags actionsFor() items read as objects', () => {
    const a = helperCallProblems('src/App.tsx', `import { actionsFor } from "./lib/vertalInteract";
const acts = actionsFor(bia);
export const chips = acts.map((a) => <b key={a.id}>{a.label}</b>);`);
    expect(a.join('\n')).toMatch(/devolve InteractAct\[\].*`\.id`|devolve InteractAct\[\].*`\.label`/);
    const b = helperCallProblems('src/App.tsx', `import { actionsFor, actLabel } from "./lib/vertalInteract";
export const chips = actionsFor(bia).map((a) => actLabel(a, "Bia", "pt") + a.length);`);
    expect(b).toEqual([]);
  });
  it('accepts correct code (the usage examples, refs, typed params, this.fields)', () => {
    for (const [n, ex] of Object.entries(HELPER_USAGE)) expect(helperCallProblems(`src/${n}.tsx`, ex.replace(/"\.\/vertal/g, '"./lib/vertal'))).toEqual([]);
    const ok = `import { useRef } from "react";
import { CatchGame, Ball, type Mate } from "../lib/vertalInteract";
import { VertalColliders } from "../lib/vertalCollision";
class World { solids = new VertalColliders(20); constructor() { this.solids.addBox(0, 0, 2, 1); } }
export function useGame(bia: Mate) {
  const game = useRef<CatchGame | null>(null);
  game.current = new CatchGame(bia, { assist: true });
  const ball = new Ball(0.12);
  function step(dt: number, g: CatchGame) { g.update(dt, { x: 0, z: 0 }, bia.pos); return g.state.passes + ball.pos.y + (game.current?.score ?? 0); }
  return { step, world: new World() };
}`;
    expect(helperCallProblems('src/hooks/useGame.ts', ok)).toEqual([]);
  });
  it('helper specifiers and code-aware scanning', () => {
    expect(helperOfSpec('../lib/vertalInteract')).toBe('vertalInteract');
    expect(helperOfSpec('./vertalCollision.ts')).toBe('vertalCollision');
    expect(helperOfSpec('./lib/vertalAi')).toBeNull();
    expect(splitTop('a, (b, c), "x,y", `t${1, 2}`, { k: 1, j: 2 }')).toHaveLength(5);
    expect(matchBracket('f(a, ")", (b))', 1)).toBe(14);
  });
});

describe('helper export called without import (live run6: stepFollowers is not defined)', () => {
  it('detects it, skips local declarations, and fixes it deterministically', () => {
    expect(helperSpecFrom('src/components/Scene.tsx', 'vertalInteract')).toBe('../lib/vertalInteract');
    expect(helperSpecFrom('src/App.tsx', 'vertalInteract')).toBe('./lib/vertalInteract');
    expect(helperSpecFrom('src/lib/game.ts', 'vertalCollision')).toBe('./vertalCollision');
    const scene = 'import * as THREE from "three";\nimport {\n  Ball,\n  type Mate,\n} from "../lib/vertalInteract";\nexport function tick(dt: number, bia: Mate, p: THREE.Vector3) { stepFollowers(dt, { pos: p }, [bia]); const s = new VertalColliders(10); return new Ball() && s; }';
    const miss = helperMissingImports('src/components/Scene.tsx', scene);
    expect(miss.join('\n')).toMatch(/usa `stepFollowers` de lib\/vertalInteract sem importar/);
    expect(miss.join('\n')).toMatch(/usa `VertalColliders` de lib\/vertalCollision sem importar.*"\.\.\/lib\/vertalCollision"/);
    expect(helperMissingImports('src/a.ts', 'function react(x: string) { return x; }\nexport const y = react("a");')).toEqual([]);
    expect(helperMissingImports('src/a.ts', 'export function f(stepFollowers: () => void) { stepFollowers(); }')).toEqual([]);
    const m = new Map([['src/components/Scene.tsx', { content: scene }]]);
    expect(fixHelperMissingImports(m, (p) => p !== 'src/lib/vertalPhoto.ts').sort()).toEqual(['src/components/Scene.tsx: VertalColliders', 'src/components/Scene.tsx: stepFollowers']);
    expect(helperMissingImports('src/ActionBar.tsx', 'export function ActionBar({ acts, onAction }: { acts: string[]; onAction: (a: string) => void }) { return acts.map((a) => onAction(a)); }')).toEqual([]);
    const fixed = m.get('src/components/Scene.tsx')!.content;
    expect(fixed).toMatch(/import \{\s*Ball,\s*type Mate, stepFollowers \} from "\.\.\/lib\/vertalInteract"/);
    expect(fixed).toContain('import { VertalColliders } from "../lib/vertalCollision";');
    expect(helperMissingImports('src/components/Scene.tsx', fixed)).toEqual([]);
    const off = new Map([['src/x.ts', { content: 'export const k = stepFollowers(0, { x: 0, z: 0 }, []);' }]]);
    expect(fixHelperMissingImports(off, () => false)).toEqual([]);
  });
  it('live run6 fixture: flagged, then clean after the deterministic fix', () => {
    const m = new Map(Object.entries(JSON.parse(fs.readFileSync(`${__dirname}/fixtures/vibe-p10/run6.json`, 'utf8')) as Record<string, string>).map(([p, c]) => [p, { content: c }]));
    expect(JSON.stringify(contractProblems(m))).toMatch(/usa `stepFollowers` de lib\/vertalInteract sem importar/);
    expect(fixHelperMissingImports(m)).toEqual(['src/components/Scene.tsx: stepFollowers']);
    // what was left in run6 after the import fix: the action list went to <ActionBar> as objects (every chip read "Acenar")
    expect(contractProblems(m)).toEqual({ 'src/App.tsx': [expect.stringMatching(/<ActionBar actions=\{actions\}> — ActionBar .* espera InteractAct\[\] .* lista de objetos/)] });
  });
});

describe('appContractProblems (props/imports/hooks between parallel files)', () => {
  it('flags unknown and missing props, named imports and hook keys', () => {
    const out = appContractProblems(files({
      'src/ui/Joystick.tsx': 'interface JoystickProps { onChange: (x: number, y: number) => void; size?: number }\nexport function Joystick({ onChange, size = 90 }: JoystickProps) { return <div /> }',
      'src/scene/Scene.tsx': 'export default function Scene({ onState, onActionRef }: { onState: (s: number) => void; onActionRef?: unknown }) { return null }',
      'src/lib/useGameState.ts': 'export function useGameState() { const [passes] = useState(0); const reset = () => {}; return { passes, reset }; }',
      'src/App.tsx': `import Scene from "./scene/Scene";
import { Joystick, JoystickPad } from "./ui/Joystick";
import { useGameState } from "./lib/useGameState";
export default function App() {
  const { passes, resetPasses } = useGameState();
  return <main><Scene onState={() => {}} controls={ctl} onPass={() => passes > 1} /><Joystick controls={ctl} /></main>;
}`,
    }));
    const app = out['src/App.tsx'].join('\n');
    expect(app).toMatch(/<Scene controls=…> mas Scene \(src\/scene\/Scene\.tsx\) só aceita as props: onState, onActionRef/);
    expect(app).toMatch(/<Scene onPass=…>/);
    expect(app).toMatch(/<Joystick controls=…>/);
    expect(app).toMatch(/<Joystick> sem a prop obrigatória `onChange`/);
    expect(app).toMatch(/não exporta `JoystickPad`/);
    expect(app).toMatch(/useGameState\(\) .* devolve \{ passes, reset \} — não tem `resetPasses`/);
    expect(out['src/ui/Joystick.tsx']).toBeUndefined();
  });
  it('flags an array of objects passed to a prop typed as a list of string ids (live run6)', () => {
    const comp = 'import { type InteractAct } from "../lib/vertalInteract";\ntype Mood = "a" | "b";\nexport interface BarProps { actions: InteractAct[]; moods?: Mood[]; names: string[]; items: { id: string }[] }\nexport function Bar({ actions, moods, names, items }: BarProps) { return null; }';
    const bad = appContractProblems(files({
      'src/components/Bar.tsx': comp,
      'src/App.tsx': `import { Bar } from "./components/Bar";
export default function App() {
  const actions = useMemo(() => {
    const ids = actionsFor(bia);
    return ids.map((id) => ({ id, label: actLabel(id) }));
  }, []);
  const moods = list.map((m) => ({ m }));
  const names = list.map((n) => n.name);
  const items = list.map((x) => ({ id: x }));
  return <Bar actions={actions} moods={moods} names={names} items={items} />;
}`,
    }))['src/App.tsx'].join('\n');
    expect(bad).toMatch(/<Bar actions=\{actions\}> — Bar .* espera InteractAct\[\]/);
    expect(bad).toMatch(/<Bar moods=\{moods\}>/);
    expect(bad).not.toMatch(/names=/);
    expect(bad).not.toMatch(/items=/);
  });
  it('no false alarms: matching props, spreads, open props, generics, React.FC, default re-export', () => {
    const out = appContractProblems(files({
      'src/components/Hud.tsx': 'type HudProps = { passes: number; best?: number };\nexport const Hud: React.FC<HudProps> = ({ passes, best }) => <p>{passes}{best}</p>;',
      'src/components/Btn.tsx': 'interface BtnProps extends React.ButtonHTMLAttributes<HTMLButtonElement> { tone?: string }\nexport function Btn({ tone, ...rest }: BtnProps) { return <button {...rest} /> }',
      'src/components/Card.tsx': 'function Card({ title, children }: { title: string; children?: React.ReactNode }) { return <div>{title}{children}</div> }\nexport default Card;',
      'src/App.tsx': `import { Hud } from "./components/Hud";
import { Btn } from "./components/Btn";
import Card from "./components/Card";
import { useState } from "react";
export default function App() {
  const [h] = useState<HudProps | null>(null); const p = { passes: 1 };
  return <Card title="x"><Hud passes={1} best={2} /><Hud {...p} /><Btn onClick={() => 1 > 0} aria-label="ok" disabled>Oi</Btn></Card>;
}`,
    }));
    expect(out).toEqual({});
  });
  it('the 11/12 live runs: broken ones flagged, the good one clean', () => {
    const live = (name: string) => {
      const p = `${__dirname}/fixtures/vibe-p10/${name}.json`;
      return files(JSON.parse(fs.readFileSync(p, 'utf8')));
    };
    const r5 = contractProblems(live('run5'));
    expect(JSON.stringify(r5)).toMatch(/CatchGame não tem `\.start`/);
    expect(JSON.stringify(r5)).toMatch(/solids não é função/);
    const r4 = contractProblems(live('run4'));
    expect(JSON.stringify(r4)).toMatch(/<Scene controls=…>/);
    expect(JSON.stringify(r4)).toMatch(/<Joystick controls=…>/);
    expect(contractProblems(live('run3g'))).toEqual({});
  });
});

describe('runVibeFastBuild: contract check repairs before Preview', () => {
  const PLAN = JSON.stringify({
    thought: 'parque', summary: 'Parquinho', contract: 'Joystick({ onMove })',
    files: [{ path: 'src/App.tsx', purpose: 'app', size: 'm' }, { path: 'src/game.ts', purpose: 'jogo', size: 's' }],
    interfaces: [{ path: 'src/game.ts', exports: 'export function makeGame(): CatchGame' }],
  });
  const turn = (path: string, content: string) => JSON.stringify({ thought: 'ok', actions: [{ type: 'edit_file', path, content }], final: true });
  const BAD_GAME = 'import { CatchGame } from "./lib/vertalInteract";\nexport const game = new CatchGame();\nexport function passes() { return game.passesCount; }';
  const GOOD_GAME = 'import { CatchGame } from "./lib/vertalInteract";\nexport const game = new CatchGame();\nexport function passes() { return game.state.passes; }';
  const APP = 'import { passes } from "./game";\nexport default function App() { return <p>{passes()}</p>; }';
  const run = (contractCheck: boolean) => {
    const prompts: string[] = []; const steps: Array<Record<string, unknown>> = [];
    return runVibeFastBuild({
      call: async (extra) => {
        const last = String(extra[extra.length - 1].content); prompts.push(last);
        if (/Projeto vazio/.test(last)) return { content: PLAN };
        if (/A auto-revisão achou problemas em src\/game\.ts/.test(last)) return { content: turn('src/game.ts', GOOD_GAME) };
        if (/src\/game\.ts:/.test(last) && /src\/App\.tsx:/.test(last)) return { content: JSON.stringify({ thought: 'ok', actions: [{ type: 'edit_file', path: 'src/App.tsx', content: APP }, { type: 'edit_file', path: 'src/game.ts', content: BAD_GAME }], final: true }) };
        if (/src\/game\.ts:/.test(last)) return { content: turn('src/game.ts', BAD_GAME) };
        return { content: turn('src/App.tsx', APP) };
      },
      send: (s) => steps.push(s), lint: () => [], excluded: ['src/lib/vertalInteract.ts', 'src/lib/vertalCollision.ts'],
      isExcluded: (p) => p.startsWith('src/lib/vertal'), concurrency: 2, contractCheck,
    }).then((res) => ({ res, prompts, steps }));
  };
  it('groups see the exact API + interfaces; a wrong helper member is repaired with the API in the prompt', async () => {
    const { res, prompts, steps } = await run(true);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.files.get('src/game.ts')!.content).toContain('game.state.passes');
    const group = prompts.find((p) => /Agora gere SÓ estes arquivos/.test(p))!;
    expect(group).toContain('export class CatchGame');
    expect(group).toContain('INTERFACES ENTRE OS ARQUIVOS');
    const repair = prompts.find((p) => /auto-revisão achou problemas em src\/game\.ts/.test(p))!;
    expect(repair).toMatch(/CatchGame não tem `\.passesCount`/);
    expect(repair).toContain('API EXATA DOS AJUDANTES');
    expect(steps.some((s) => /Contratos conferidos/.test(String(s.title)))).toBe(true);
  });
  it('switch off → no contract check (as before)', async () => {
    const { res, prompts } = await run(false);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.files.get('src/game.ts')!.content).toContain('passesCount');
    expect(prompts.some((p) => /auto-revisão achou problemas/.test(p))).toBe(false);
  });
});

describe('vertalInteract tolerant constructors (fase 10 C)', () => {
  it('CatchGame works without a friend, state always defined, positions as hands', async () => {
    const src = helperRuntime('interact');
    expect(src).toContain('get state()');
    const mod = await import('../../templates/vertal-app-kit/vertalInteract');
    const g = new mod.CatchGame();
    expect(g.state.passes).toBe(0);
    const g2 = new mod.CatchGame({ assist: true });
    expect(g2.opts.assist).toBe(true);
    let ev: string | null = null; const seen = new Set<string>();
    for (let i = 0; i < 400; i++) { ev = g2.update(1 / 30, { x: 0, y: 0, z: 0 }, { x: 2, y: 0, z: 0 }); if (ev) seen.add(ev); }
    expect(seen.has('throw')).toBe(true);
    expect(seen.has('friend_caught') || seen.has('caught')).toBe(true);
    expect(g2.update(0.016)).toBeNull(); // no positions: no crash
    expect(mod.toAct({ id: 'highfive', label: 'Toca aqui' })).toBe('highfive'); // app passed { id, label } objects
    expect(mod.actionsFor({ id: 'bia', kid: true, bond: 'friend', pos: { x: 0, z: 0 } }, { hasBall: false })).toContain('pass'); // a Ball exists (made above): passing can start
    expect(mod.react({ id: 'pass' } as unknown as string, { id: 'bia', pos: { x: 0, z: 0 } }).act).toBe('pass');
    expect(g2.press()).toBe(false);
  });
});

describe('app events between parallel files (live run7: "Passar a bola" did nothing)', () => {
  it('reads custom events sent/heard, ignores DOM events and comments, follows const names', () => {
    const e = appEventsOf(`
      // window.dispatchEvent(new CustomEvent("commented:out"))
      const ACT = "app:act";
      window.dispatchEvent(new CustomEvent(ACT, { detail: id }));
      window.dispatchEvent(new CustomEvent<string>('app:reset'));
      window.addEventListener("keydown", f); el.addEventListener('pointerdown', g);
      window.addEventListener(\`score:changed\`, h);`);
    expect([...e.sent].sort()).toEqual(['app:act', 'app:reset']);
    expect([...e.heard]).toEqual(['score:changed']);
  });
  it('event sent and never heard → the one imported listener file is asked to listen; heard-only names flagged', () => {
    const out = appEventProblems(files({
      'src/App.tsx': `import { Scene } from "./components/Scene"; import { Joystick } from "./components/Joystick";
        export default function App(){ const act=(id:string)=>window.dispatchEvent(new CustomEvent("park:act",{detail:id})); return <><Scene/><Joystick/></>; }`,
      'src/components/Scene.tsx': `export function Scene(){ useEffect(()=>{ window.addEventListener("keydown",k); window.addEventListener("park:score",s); },[]); const onAct=(a)=>a; return null; }`,
      'src/components/Joystick.tsx': `export function Joystick(){ useEffect(()=>{ window.addEventListener("pointermove",m); },[]); return null; }`,
    }));
    expect(Object.keys(out).sort()).toEqual(['src/components/Scene.tsx']);
    expect(out['src/components/Scene.tsx'].join(' ')).toMatch(/park:act.*addEventListener\("park:act"/);
    expect(out['src/components/Scene.tsx'].join(' ')).toMatch(/ouve o evento `park:score` mas nenhum arquivo/);
  });
  it('no listener candidate → the sender is asked to use props; matched pairs are clean', () => {
    const lone = appEventProblems(files({ 'src/App.tsx': `export default function App(){ window.dispatchEvent(new CustomEvent("x:go")); return null; }` }));
    expect(lone['src/App.tsx'][0]).toMatch(/props\/callback/);
    expect(appEventProblems(files({
      'src/a.ts': `export const go=()=>window.dispatchEvent(new CustomEvent("x:go"));`,
      'src/b.ts': `window.addEventListener("x:go",()=>{});`,
    }))).toEqual({});
  });
  it('live run7 fixture flagged on Scene only; earlier good/bad runs get no event noise; plan has the rule', () => {
    const live = (name: string) => files(JSON.parse(fs.readFileSync(`${__dirname}/fixtures/vibe-p10/${name}.json`, 'utf8')));
    const r7 = contractProblems(live('run7'));
    expect(Object.keys(r7)).toEqual(['src/components/Scene.tsx']);
    expect(r7['src/components/Scene.tsx'].join(' ')).toMatch(/parquinho:act/);
    for (const r of ['run3g', 'run4', 'run5', 'run6']) expect(appEventProblems(live(r))).toEqual({});
    expect(fastPlanInstruction).toBeTypeOf('function');
    expect(FAST_EVENTS_PLAN_RULE).toMatch(/QUEM dispara e QUEM ouve/);
  });
});

describe('field read through a cast that nobody fills (live run8: actions never showed)', () => {
  const types = `export interface GameApi { setInput(x: number, y: number): void; doAction(id: string): void; reset(): void; }`;
  it('asks the file that builds the API object to add the field', () => {
    const out = appCastFieldProblems(files({
      'src/game/types.ts': types,
      'src/App.tsx': `import type { GameApi } from "./game/types"; const api = apiRef.current as (GameApi & { nearBia?: boolean }) | null; const n = api?.nearBia;`,
      'src/Scene.tsx': `import type { GameApi } from "./game/types"; apiRef.current = { setInput(x, y) {}, doAction: (id) => go(id), reset() {} }; actionsFor(bia, { nearBia });`,
    }));
    expect(Object.keys(out)).toEqual(['src/Scene.tsx']);
    expect(out['src/Scene.tsx'][0]).toMatch(/lê `nearBia` do objeto GameApi.*get nearBia\(\)/);
  });
  it('clean when the field is filled (getter, key or assignment) or is in the interface; reader asked when no implementer', () => {
    for (const fill of ['get nearBia() { return near; }', 'nearBia: false,', '']) {
      const scene = `apiRef.current = { setInput(x, y) {}, doAction: (id) => go(id), reset() {}, ${fill} };` + (fill ? '' : ' api.nearBia = true;');
      expect(appCastFieldProblems(files({ 'src/game/types.ts': types, 'src/App.tsx': `import type { GameApi } from "./game/types"; (apiRef.current as GameApi & { nearBia?: boolean }).nearBia;`, 'src/Scene.tsx': scene }))).toEqual({});
    }
    expect(appCastFieldProblems(files({ 'src/game/types.ts': types, 'src/App.tsx': `import type { GameApi } from "./game/types"; (apiRef.current as GameApi & { reset: () => void }).reset();` }))).toEqual({});
    const lone = appCastFieldProblems(files({ 'src/game/types.ts': types, 'src/App.tsx': `import type { GameApi } from "./game/types"; (apiRef.current as GameApi & { near?: boolean }).near;` }));
    expect(lone['src/App.tsx'][0]).toMatch(/Use só o que GameApi tem/);
  });
  it('live run8 fixture flagged on Scene3D (nearBia + hasBall); earlier runs clean; groups get the no-cast rule', () => {
    const live = (name: string) => files(JSON.parse(fs.readFileSync(`${__dirname}/fixtures/vibe-p10/${name}.json`, 'utf8')));
    const r8 = contractProblems(live('run8'));
    expect(Object.keys(r8)).toEqual(['src/components/Scene3D.tsx']);
    expect(r8['src/components/Scene3D.tsx'].join(' ')).toMatch(/`nearBia`, `hasBall`/);
    for (const r of ['run3g', 'run4', 'run5', 'run6', 'run7']) expect(appCastFieldProblems(live(r))).toEqual({});
    expect(fastInterfacesBlock({ interfaces: [{ path: 'src/a.ts', exports: 'export const a = 1' }] })).toContain(FAST_NO_CAST_RULE);
  });
});

describe('helper event strings (live run10: ev === "catch" never true, pass score stuck at 0)', () => {
  const head = `import { CatchGame, JumpRopeGame } from "../lib/vertalInteract";\nconst game = new CatchGame(bia, { assist: true });\nconst rope = new JumpRopeGame();\n`;
  it('generated API lists the exact strings update() returns', () => {
    expect(HELPER_API.vertalInteract.shape.CatchGame.members?.update.returnsOneOf).toEqual(['throw', 'caught', 'friend_caught', 'miss']);
    expect(HELPER_API.vertalInteract.dts).toMatch(/export type CatchEvent = "throw" \| "caught" \| "friend_caught" \| "miss"/);
  });
  it('flags compares with other strings (const, direct, reversed, switch), accepts the real ones', () => {
    const bad = helperCallProblems('src/game/scene.ts', head + `const ev = game.update(dt, a, b, 0, s);\nif (ev === "catch") n++;\nif ('score' == ev) n++;\nif (rope.update(dt, a, b) === "jumped") n++;\nswitch (ev) { case "pass": break; case "caught": break; }`).join(' ');
    for (const w of ['"catch"', '"score"', '"jumped"', '"pass"']) expect(bad).toContain(`nunca ${w}`);
    expect(bad).not.toContain('nunca "caught"');
    const ok = helperCallProblems('src/game/scene.ts', head + `const ev = game.update(dt, a, b, 0, s);\nif (ev === "friend_caught" || ev === 'caught') n++;\nif (ev !== "miss") m();\nif (rope.update(dt, a, b) === "jump") n++;`);
    expect(ok).toEqual([]);
  });
  it('live run10 fixture flagged; run9 (worked live) clean', () => {
    const live = (name: string) => files(JSON.parse(fs.readFileSync(`${__dirname}/fixtures/vibe-p10/${name}.json`, 'utf8')));
    expect(JSON.stringify(contractProblems(live('run10')))).toContain('nunca \\"catch\\"');
    expect(contractProblems(live('run3g'))).toEqual({});
  });
});
