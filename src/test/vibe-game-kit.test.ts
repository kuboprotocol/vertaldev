// @vitest-environment node
import { describe, expect, it } from 'vitest';
import ts from 'typescript';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyGameKit,
  GAME_KIT_ENGINE_PATHS,
  GAME_KIT_FILES,
  GAME_KIT_HASH,
  gameKitAllowed,
  gameKitConfig,
  gameKitProblems,
  gameKitPromptBlock,
  wantsGameKit,
} from '../../supabase/functions/_shared/vibeGameKit/index';
// @ts-expect-error módulo .mjs sem tipos
import { collect, render } from '../../scripts/game-kit/build-template.mjs';

const LAERCIO = '5441b397-7be8-44fc-87e8-8057fdb79a0e';
const OTHER = '11111111-2222-3333-4444-555555555555';

describe('Vertal Game Kit 3D', () => {
  it('template.generated.ts está em dia com templates/vibe-game-3d', () => {
    const file = path.resolve(__dirname, '../../supabase/functions/_shared/vibeGameKit/template.generated.ts');
    expect(fs.readFileSync(file, 'utf8')).toBe(render(collect()));
  });

  it('todo arquivo TS do motor compila (sem erro de sintaxe)', () => {
    for (const f of GAME_KIT_FILES.filter((x) => x.path.endsWith('.ts'))) {
      const out = ts.transpileModule(f.content, { reportDiagnostics: true, fileName: f.path, compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext } });
      expect(out.diagnostics ?? [], f.path).toEqual([]);
    }
  });

  it('flag: padrão só o Laércio; false desliga; all libera', () => {
    expect(gameKitAllowed(gameKitConfig({}), LAERCIO)).toBe(true);
    expect(gameKitAllowed(gameKitConfig({}), OTHER)).toBe(false);
    expect(gameKitAllowed(gameKitConfig({ VERTAL_VIBE_GAME_KIT_ENABLED: 'false' }), LAERCIO)).toBe(false);
    expect(gameKitAllowed(gameKitConfig({ VERTAL_VIBE_GAME_KIT_ENABLED: 'all' }), OTHER)).toBe(true);
    expect(gameKitAllowed(gameKitConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIBE_GAME_KIT_USER_IDS: [OTHER] }) }), OTHER)).toBe(true);
    expect(gameKitAllowed(gameKitConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_VIBE_GAME_KIT_USER_IDS: [OTHER] }) }), LAERCIO)).toBe(false);
  });

  it('detecta pedido de jogo 3D de história e projeto que já usa o kit', () => {
    expect(wantsGameKit('Crie um jogo 3D baseado no meu livro, com capítulos e personagens', [])).toBe(true);
    expect(wantsGameKit('Make a third-person adventure game in English', [])).toBe(true);
    expect(wantsGameKit('Faça um jogo da velha', [])).toBe(false);
    expect(wantsGameKit('Crie um jogo 2D de plataforma com Phaser', [])).toBe(false);
    expect(wantsGameKit('Crie uma landing page para minha loja', [])).toBe(false);
    expect(wantsGameKit('muda a cor da casa do Bento', ['src/engine/version.ts', 'src/game/world.ts'])).toBe(true);
  });

  it('projeto novo: motor + exemplo entram; arquivos do motor escritos pelo modelo e código solto saem', () => {
    const proposed = new Map<string, { content: string }>([
      ['src/game/story.ts', { content: 'export const story = {}' }],
      ['src/engine/game.ts', { content: 'hack' }],
      ['src/App.tsx', { content: 'x' }],
      ['package.json', { content: '{}' }],
    ]);
    const r = applyGameKit(proposed, [], null);
    expect(r.dropped).toEqual(expect.arrayContaining(['src/engine/game.ts', 'src/App.tsx', 'package.json']));
    for (const p of GAME_KIT_ENGINE_PATHS) expect(proposed.has(p)).toBe(true);
    expect(proposed.get('src/engine/game.ts')!.content).not.toBe('hack');
    expect(proposed.get('src/game/story.ts')!.content).toBe('export const story = {}'); // o do modelo fica
    expect(proposed.has('src/game/chapters/part1.ts')).toBe(false); // exemplo não entra quando há jogo
    expect(proposed.get('src/engine/version.ts')!.content).toContain(GAME_KIT_HASH);
  });

  it('projeto com o kit em dia: nada é regravado', () => {
    const tree = GAME_KIT_FILES.map((f) => f.path);
    const proposed = new Map<string, { content: string }>([['src/game/world.ts', { content: 'export const world = {}' }]]);
    const r = applyGameKit(proposed, tree, `export const VGK_TEMPLATE = "${GAME_KIT_HASH}";`);
    expect(r.added).toEqual([]);
    expect([...proposed.keys()]).toEqual(['src/game/world.ts']);
  });

  it('auto-revisão dos dados do jogo', () => {
    const files = new Map<string, { content: string }>([
      ['src/game/story.ts', { content: 'const story = 1; document.body.innerHTML = ""' }],
      ['src/game/config.ts', { content: 'export const config = { art: { cover: "https://example.com/x.png" } }' }],
    ]);
    const p = gameKitProblems(files);
    expect(p['src/game/story.ts'].join(' ')).toMatch(/export const story/);
    expect(p['src/game/story.ts'].join(' ')).toMatch(/lógica/);
    expect(p['src/game/config.ts'].join(' ')).toMatch(/URL/);
  });

  it('o bloco do prompt traz o formato dos dados e a lista do motor', () => {
    const b = gameKitPromptBlock({ existing: false });
    expect(b).toContain('export interface StoryDef');
    expect(b).toContain('src/engine/game.ts');
    expect(b).toContain('part1');
  });
});

describe('Vertal Chat: jogo 3D vai para o Vibe Code com o kit', () => {
  it('regra só entra quando a conversa pede jogo 3D', async () => {
    const { wantsGameKitChat, GAME_KIT_CHAT_RULES } = await import('../../supabase/functions/_shared/vibeGameKit/core');
    expect(wantsGameKitChat(['oi', 'quero um jogo 3D do meu livro em inglês'])).toBe(true);
    expect(wantsGameKitChat(['crie um site para a padaria'])).toBe(false);
    expect(GAME_KIT_CHAT_RULES).toMatch(/vibe_code/);
  });
});

describe('engine guard (VIBE_GAME_KIT)', () => {
  it('toda linha nova do kit no motor tem o marcador', async () => {
    // @ts-expect-error módulo .mjs sem tipos
    const { checkEngine } = await import('../../scripts/vertal-code-ai/engine-guard.mjs');
    let res: string[] = [];
    try { const r = checkEngine('origin/main'); res = Array.isArray(r) ? r : r.violations; } catch { return; } // sem origin/main (checkout raso): o teste do guard geral cobre
    expect(res.filter((v: string) => /vibe-code-agent|creative-router|chatAgent/.test(v))).toEqual([]);
  });
});

describe('Vertal Game Kit 3D: plano rápido e exemplo (2026-12-09)', () => {
  it('exemplo entra inteiro em projeto novo (config, world, story e part1)', async () => {
    const r = applyGameKit(new Map(), [], null);
    expect(r.added.filter((p) => p.startsWith('src/game/')).sort()).toEqual(['src/game/chapters/part1.ts', 'src/game/config.ts', 'src/game/story.ts', 'src/game/world.ts']);
  });
  it('plano rápido do kit: regra de dados e só src/game/*', async () => {
    const { fastPlanInstruction, gameKitPlanFiles, isGameKitPlan } = await import('../../supabase/functions/_shared/vibeFastBuild');
    expect(isGameKitPlan(GAME_KIT_ENGINE_PATHS)).toBe(true);
    expect(isGameKitPlan(['src/App.tsx'])).toBe(false);
    expect(fastPlanInstruction(GAME_KIT_ENGINE_PATHS)).toContain('VERTAL GAME KIT 3D');
    expect(fastPlanInstruction([])).not.toContain('VERTAL GAME KIT 3D');
    expect(gameKitPlanFiles([{ path: 'src/App.tsx' }, { path: 'src/game/world.ts' }, { path: 'src/game/chapters/part1.ts' }, { path: 'src/lib/story.ts' }]).map((f) => f.path)).toEqual(['src/game/world.ts', 'src/game/chapters/part1.ts']);
  });
  it('index.html do kit não bloqueia zoom (acessibilidade)', () => {
    const html = GAME_KIT_FILES.find((f) => f.path === 'index.html')?.content ?? '';
    expect(html).not.toMatch(/user-scalable=no|maximum-scale=1/);
  });
});

describe('Vertal Game Kit 3D: tipos do motor no Vibe rápido (2026-12-09)', () => {
  it('exemplo do kit passa na checagem dos dados', () => {
    const sample = new Map(GAME_KIT_FILES.filter((f) => f.path.startsWith('src/game/')).map((f) => [f.path, { content: f.content }]));
    expect(gameKitProblems(sample)).toEqual({});
  });
  it('tipos próprios, funções e import faltando viram pedido de correção', () => {
    const bad = new Map([
      ['src/game/world.ts', { content: "export interface Spot { name: string }\nexport function art(n: number) { return `x${n}`; }\nexport const world = { spots: {} };" }],
    ]);
    const p = gameKitProblems(bad)['src/game/world.ts'].join(' | ');
    expect(p).toMatch(/type\/interface/);
    expect(p).toMatch(/funções/);
    expect(p).toMatch(/engine\/types/);
    expect(p).toMatch(/`props`/);
  });
  it('cada arquivo do plano rápido do kit recebe os tipos exatos', async () => {
    const { fastGroupInstruction, isGameKitFiles } = await import('../../supabase/functions/_shared/vibeFastBuild');
    const plan = { files: [{ path: 'src/game/world.ts', purpose: 'mundo', size: 'l' as const }], contract: '', thought: '', summary: '', requirements: [], memories: [] };
    expect(isGameKitFiles(plan.files)).toBe(true);
    expect(isGameKitFiles([{ path: 'src/App.tsx' }])).toBe(false);
    expect(fastGroupInstruction(plan, plan.files)).toContain('export interface WorldDef');
    expect(fastGroupInstruction({ ...plan, files: [{ path: 'src/App.tsx', purpose: 'app', size: 'm' as const }] }, [{ path: 'src/App.tsx', purpose: 'app', size: 'm' as const }])).not.toContain('WorldDef');
  });
});

describe('Vertal Game Kit 3D: escolha que continua em outro diálogo (2026-12-09)', () => {
  it('then pode ser o id de outro diálogo; validate acusa id que falta e fala sem texto', async () => {
    const types = GAME_KIT_FILES.find((f) => f.path === 'src/engine/types.ts')!.content;
    expect(types).toContain('then?: Line[] | string;');
    const game = GAME_KIT_FILES.find((f) => f.path === 'src/engine/game.ts')!.content;
    expect(game).toContain('typeof o.then === "string"');
    const v = GAME_KIT_FILES.find((f) => f.path === 'src/engine/validate.ts')!.content;
    expect(v).toContain('choice continues with missing dialogue');
    expect(v).toContain('a line has no text');
  });
  it('texto com "window." na história não vira falso problema', () => {
    const files = new Map([['src/game/chapters/part4.ts', { content: 'import type { ChapterPart } from "../../engine/types";\nexport const part4: ChapterPart = { dialogues: { a: { lines: [{ who: "narrator", text: "He climbs out of the window. Quietly." }] } }, chapters: [] };' }]]);
    expect(gameKitProblems(files)).toEqual({});
  });
});
