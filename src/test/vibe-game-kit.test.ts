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
import { completenessNudge, missingPromisedFiles } from '../../supabase/functions/_shared/vibeGameKit/completeness';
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
    expect(r.added.filter((p) => p.startsWith('src/game/')).sort()).toEqual(['src/game/assets.ts', 'src/game/chapters/part1.ts', 'src/game/config.ts', 'src/game/story.ts', 'src/game/world.ts']);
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

describe('Vertal Game Kit 3D v2: visual realista, imagens geradas, playtest e brief (2026-12-09)', () => {
  const WORLD = `import type { WorldDef } from "../engine/types";
export const world: WorldDef = { size: 50, props: [
  { id: "casa_joao", kind: "house", at: [10, 10], size: [8, 5, 7], rotation: 0 },
  { kind: "tree", at: [0, 0] },
], characters: [
  { id: "joao", name: "Joãozinho", role: "Curious boy.", look: { height: 1.32, skin: "#c98a5a", hair: "#5a3a22", shirt: "#c8402a", pants: "#3a5a8a", hat: "cap", hatColor: "#c8402a", bandage: true } },
  { id: "bento", name: "Seu Bento", look: { height: 1.82, skin: "#b07a52", hair: "#e8e4dc", hairStyle: "bald", shirt: "#c8bca0", pants: "#5a4a3a", hat: "felt", hatColor: "#6a4a32", beard: true, beardColor: "#eeeeee", coat: "#6b5a44", cane: true, sack: true, hunch: 0.5 } },
], spots: { praca: [0, -10], frente_casa: [10, 15] } };`;

  it('motor v2: texturas PBR, pós-processamento, playtest, self-test, retrato 3D e câmera com raio', () => {
    const paths = GAME_KIT_FILES.map((f) => f.path);
    expect(paths).toEqual(expect.arrayContaining(['src/engine/textures.ts', 'src/engine/playtest.ts', 'src/game/assets.ts']));
    const game = GAME_KIT_FILES.find((f) => f.path === 'src/engine/game.ts')!.content;
    expect(game).toContain('UnrealBloomPass'); expect(game).toContain('GTAOPass'); expect(game).toContain('rayHit'); expect(game).toContain('runSelfTest'); expect(game).toContain('portraitOf');
    expect(GAME_KIT_FILES.find((f) => f.path === 'src/engine/version.ts')!.content).toMatch(/[234]\.\d\.0/);
    const styles = GAME_KIT_FILES.find((f) => f.path === 'src/engine/styles.ts')!.content;
    expect(styles).toContain('.vgk-hud.talking .vgk-help'); // dica de controles some durante o diálogo
  });

  it('assets.ts é do Vertal: o modelo não escreve; entra vazio em projeto que já tinha jogo', () => {
    const tree = GAME_KIT_FILES.map((f) => f.path).filter((p) => p !== 'src/game/assets.ts');
    const proposed = new Map<string, { content: string }>([['src/game/assets.ts', { content: 'hack' }]]);
    const r = applyGameKit(proposed, tree, `export const VGK_TEMPLATE = "${GAME_KIT_HASH}";`);
    expect(r.dropped).toContain('src/game/assets.ts');
    expect(proposed.get('src/game/assets.ts')!.content).toContain('/*VGK_ASSETS*/');
  });

  it('lê os personagens sem rodar o código e planeja só os retratos/capa que faltam', async () => {
    const { readCharacters, planGameAssets, describeLook } = await import('../../supabase/functions/_shared/vibeGameKit/assets');
    const chars = readCharacters(WORLD);
    expect(chars.map((c) => c.id)).toEqual(['joao', 'bento']);
    expect(describeLook(WORLD.slice(WORLD.indexOf('{ height: 1.82')))).toMatch(/old man.*felt fedora.*cane.*sack/);
    const cfg = 'export const config = { title: "X", artStyle: "ink storybook", art: { portraits: { joao: "https://a/b.jpg" } } }';
    const jobs = planGameAssets({ world: WORLD, config: cfg, assets: null });
    expect(jobs.map((j) => j.id)).toEqual(['bento', 'cover']);
    expect(jobs[0].prompt).toContain('ink storybook');
    expect(planGameAssets({ world: WORLD, config: cfg.replace('portraits: {', 'cover: "https://c/d.jpg", portraits: {'), assets: null }).map((j) => j.id)).toEqual(['bento']);
  });

  it('gera as imagens, grava assets.ts e mantém as que já existem', async () => {
    const { generateGameAssets, readAssetsFile, renderAssetsFile, planGameAssets } = await import('../../supabase/functions/_shared/vibeGameKit/assets');
    const jobs = planGameAssets({ world: WORLD, config: 'export const config = { title: "X" }', assets: renderAssetsFile({ portraits: { joao: 'https://x/j.jpg' } }) });
    expect(jobs.map((j) => j.id)).toEqual(['bento', 'cover']);
    const res = await generateGameAssets(jobs, { portraits: { joao: 'https://x/j.jpg' } }, async (_p, size) => (size === '768x768' ? 'https://img/bento.jpg' : null));
    expect(res.made).toEqual(['bento']); expect(res.failed).toEqual(['cover']);
    const file = renderAssetsFile(res.data);
    expect(readAssetsFile(file).portraits).toEqual({ joao: 'https://x/j.jpg', bento: 'https://img/bento.jpg' });
    const out = ts.transpileModule(file, { reportDiagnostics: true, compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext } });
    expect(out.diagnostics ?? []).toEqual([]);
  });

  it('passo de imagens: flag desligada não faz nada; ligada chama o gerador como o usuário', async () => {
    const { gameAssetsStep } = await import('../../supabase/functions/_shared/vibeGameKit/assetsStep');
    const proposed = new Map<string, { content: string }>([['src/game/world.ts', { content: WORLD }], ['src/game/config.ts', { content: 'export const config = { title: "X", art: { cover: "https://c/c.jpg" } }' }]]);
    const events: Array<Record<string, unknown>> = [];
    const off = await gameAssetsStep({ userId: OTHER, token: 't', proposed, tree: [], read: async () => '', send: (e) => events.push(e), env: {} });
    expect(off).toBeNull(); expect(events).toEqual([]);
    const calls: string[] = [];
    const fetchImpl = (async (url: string, init?: RequestInit) => { calls.push(`${url} ${(init?.headers as Record<string, string>).Authorization}`); return new Response(JSON.stringify({ image_url: 'https://img/p.jpg' })); }) as unknown as typeof fetch;
    const on = await gameAssetsStep({ userId: LAERCIO, token: 'tok', proposed, tree: [], read: async () => '', send: (e) => events.push(e), env: { SUPABASE_URL: 'https://s' }, fetchImpl });
    expect(on!.made.sort()).toEqual(['bento', 'joao']);
    expect(calls[0]).toBe('https://s/functions/v1/creative-image Bearer tok');
    expect(proposed.get('src/game/assets.ts')!.content).toContain('https://img/p.jpg');
  });

  it('playtest estático: destino dentro da casa vira pedido de correção; spot na frente passa', () => {
    const bad = new Map<string, { content: string }>([
      ['src/game/world.ts', { content: WORLD }],
      ['src/game/chapters/part1.ts', { content: 'import type { ChapterPart } from "../../engine/types";\nexport const part1: ChapterPart = { dialogues: {}, chapters: [{ id: "c1", number: 1, title: "A", time: "dusk", playerAt: "casa_joao", cast: [{ who: "bento", at: "casa_joao" }], steps: [{ type: "goto", at: "casa_joao", objective: "Go home" }] }] };' }],
    ]);
    const msgs = (gameKitProblems(bad)['src/game/chapters/part1.ts'] ?? []).join(' | ');
    expect(msgs).toMatch(/playtest: goto "casa_joao"/);
    expect(msgs).toMatch(/playtest: "bento" começa/);
    const good = new Map(bad); good.set('src/game/chapters/part1.ts', { content: bad.get('src/game/chapters/part1.ts')!.content.split('casa_joao').join('frente_casa') });
    expect(gameKitProblems(good)['src/game/chapters/part1.ts'] ?? []).toEqual([]);
  });

  it('Vertal Chat v2: brief do jogo e ficha (story-to-game)', async () => {
    const { gameBrief, gameBriefBlock, GAME_KIT_CHAT_RULES } = await import('../../supabase/functions/_shared/vibeGameKit/core');
    expect(gameBrief(['faz um jogo 3D']).missing.length).toBeGreaterThanOrEqual(2);
    expect(gameBriefBlock(['faz um jogo 3D'])).toMatch(/entrevista/);
    const full = gameBrief(['Jogo 3D do meu livro infantil para crianças de 7 a 12 anos, em inglês, 12 capítulos']);
    expect(full.missing).toEqual([]);
    expect(GAME_KIT_CHAT_RULES).toContain('GAME SPEC');
    expect(gameKitPromptBlock({ existing: false })).toContain('GAME SPEC');
    expect(gameKitPromptBlock({ existing: false })).toContain('artStyle');
  });
});

// VIBE_GAME_KIT v2.1: arquivos pedidos/prometidos que não vieram são pedidos de novo (só eles).
describe('Vertal Game Kit 3D v2.1 · completude', () => {
  const tree = ['index.html', 'src/engine/game.ts', 'src/game/config.ts', 'src/game/world.ts', 'src/game/story.ts', 'src/game/assets.ts',
    'src/game/chapters/part1.ts', 'src/game/chapters/part2.ts', 'src/game/chapters/part3.ts', 'src/game/chapters/part4.ts', 'src/game/chapters/part5.ts', 'src/game/chapters/part6.ts'];
  it('"rewrite all of src/game/ (… part1..part6)" sem as partes → pede as 6 partes', () => {
    const miss = missingPromisedFiles({ texts: ['Keep the story; rewrite all of src/game/ (config, world, story, chapters part1..part6).'], proposed: ['src/game/config.ts', 'src/game/world.ts', 'src/game/story.ts'], tree });
    expect(miss).toEqual(['src/game/chapters/part1.ts', 'src/game/chapters/part2.ts', 'src/game/chapters/part3.ts', 'src/game/chapters/part4.ts', 'src/game/chapters/part5.ts', 'src/game/chapters/part6.ts']);
    expect(completenessNudge(miss)).toContain('part6.ts');
  });
  it('nunca pede motor nem assets gerados; nada faltando → vazio', () => {
    expect(missingPromisedFiles({ texts: ['refaça todo src/game/ e src/engine/game.ts'], proposed: tree.filter((p) => p.startsWith('src/game/') && p !== 'src/game/assets.ts'), tree })).toEqual([]);
  });
  it('caminho citado pelo agente ("I will update src/game/chapters/part3.ts") e não entregue → pedido', () => {
    expect(missingPromisedFiles({ texts: ['I will update src/game/chapters/part3.ts next.'], proposed: [], tree })).toEqual(['src/game/chapters/part3.ts']);
  });
  it('motor v2.1: rostos, câmera de diálogo, fade, tamanho de texto', () => {
    const src = (p: string) => GAME_KIT_FILES.find((f) => f.path === p)!.content;
    expect(src('src/engine/version.ts')).toMatch(/[234]\.\d\.0/);
    expect(src('src/engine/characters.ts')).toContain('export function setExpression');
    expect(src('src/engine/game.ts')).toContain('dialogueShot(');
    expect(src('src/engine/game.ts')).toContain('this.marker.visible = false; // the objective marker never shows');
    expect(src('src/engine/ui.ts')).toContain('applyText(');
    expect(src('src/engine/save.ts')).toContain('textSize');
  });
});
