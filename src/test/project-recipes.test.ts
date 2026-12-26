// @vitest-environment node
// Receitas de projeto do Vertal Chat (PROJECT_RECIPES): os 20 projetos do vídeo + 100 linhas de Smart TV para a tela limpa.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROJECT_RECIPES, RECIPE_BY_ID } from '../../supabase/functions/_shared/projectRecipes/catalog';
import { LAUNCHER_OS, TV_MODELS, TV_OS_LABEL, TV_OS_STEPS } from '../../supabase/functions/_shared/projectRecipes/tvModels';
import {
  detectTvModels,
  matchRecipes,
  normalizeRecipeText,
  PROJECT_RECIPES_CLOSE,
  PROJECT_RECIPES_OPEN,
  recipeMessage,
  recipePlan,
  wantsBuild,
  wantsRecipeCatalog,
} from '../../supabase/functions/_shared/projectRecipes/core';
import { loadProjectRecipesConfig, projectRecipesAllowed, projectRecipesMessage } from '../../supabase/functions/_shared/projectRecipes/server';
import { interpret } from '../../supabase/functions/_shared/universalInput/interpret';
import { universalAgentMessage, universalAgentPlan } from '../../supabase/functions/_shared/universalInput/agentTool';
import { PROJECT_RECIPES_FLAGGED, PROJECT_RECIPES_LINE, projectRecipesAllow } from '../../scripts/vertal-code-ai/engine-guard.mjs';

describe('catálogo dos 20 projetos', () => {
  it('tem as 20 posições do vídeo, sem repetir id', () => {
    expect(PROJECT_RECIPES).toHaveLength(20);
    expect(PROJECT_RECIPES.map((r) => r.rank).sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(new Set(PROJECT_RECIPES.map((r) => r.id)).size).toBe(20);
    expect(RECIPE_BY_ID['tv-home'].inspiredBy).toBe('Aerial');
    expect(RECIPE_BY_ID['live-globe'].rank).toBe(1);
  });
  it('toda receita tem o que fazer, como montar, limites e termos sem acento', () => {
    for (const r of PROJECT_RECIPES) {
      expect(r.doNow.length).toBeGreaterThan(20);
      expect(r.build.length).toBeGreaterThan(20);
      expect(r.limits.length).toBeGreaterThan(0);
      expect(r.titleEn && r.whatEn).toBeTruthy();
      for (const t of r.terms) expect(normalizeRecipeText(t).trim()).toBe(t.toLowerCase().trim());
    }
  });
  it('limites que não podem faltar: jogo original, dados públicos e versão própria', () => {
    expect(RECIPE_BY_ID['voxel-game'].limits.join(' ')).toMatch(/nunca recriar jogo existente/);
    expect(RECIPE_BY_ID['live-globe'].limits.join(' ')).toMatch(/sem câmeras ao vivo, sem rastrear pessoas/);
    expect(RECIPE_BY_ID['build-your-version'].limits.join(' ')).toMatch(/nada de copiar marca/);
    expect(RECIPE_BY_ID['download-manager'].limits.join(' ')).toMatch(/DRM/);
  });
});

describe('100 linhas de Smart TV', () => {
  it('são 100, sem repetir marca + linha, e todo sistema tem rótulo e passo a passo', () => {
    expect(TV_MODELS).toHaveLength(100);
    expect(new Set(TV_MODELS.map((t) => `${t.brand}|${t.line}`)).size).toBe(100);
    for (const t of TV_MODELS) {
      expect(TV_OS_LABEL[t.os]).toBeTruthy();
      expect(TV_OS_STEPS[t.os]).toBeTruthy();
    }
    expect(new Set(TV_MODELS.map((t) => t.brand)).size).toBeGreaterThanOrEqual(50);
  });
  it('acha a marca e a linha que o cliente citou', () => {
    const tcl = detectTvModels('minha TV é uma TCL linha C');
    expect(tcl[0].brand).toBe('TCL');
    expect(tcl[0].line).toMatch(/linha C/);
    expect(detectTvModels('tenho uma samsung neo qled')[0]).toMatchObject({ brand: 'Samsung', line: 'Neo QLED', os: 'tizen' });
    expect(detectTvModels('Britania de 50 polegadas')[0].brand).toBe('Britânia');
    expect(detectTvModels('não tenho TV')).toEqual([]);
  });
  it('só Android TV e Google TV aceitam a tela limpa como app', () => {
    expect([...LAUNCHER_OS].sort()).toEqual(['android_tv', 'google_tv']);
    expect(TV_OS_STEPS.roku).toMatch(/não dá/);
  });
});

describe('leitura do pedido', () => {
  it('liga a receita certa em pt, en e es', () => {
    expect(matchRecipes('quero tirar a propaganda da minha smart tv')[0].recipe.id).toBe('tv-home');
    expect(matchRecipes('converter pdf para texto limpo')[0].recipe.id).toBe('doc-to-text');
    expect(matchRecipes('make a flight tracker on a 3d globe')[0].recipe.id).toBe('live-globe');
    expect(matchRecipes('quiero mi propia version de esta app')[0].recipe.id).toBe('build-your-version');
    expect(matchRecipes('preciso de uma alternativa ao capcut')[0].recipe.id).toBe('video-editor');
  });
  it('não liga com conversa comum (sem falso positivo)', () => {
    for (const t of ['como funciona o plano pago?', 'clonar minha voz', 'oi, tudo bem?', 'faz uma imagem de um gato', 'Ariel mandou um abraço']) {
      expect(matchRecipes(t)).toEqual([]);
    }
  });
  it('lista dos 20 e pedido de app', () => {
    expect(wantsRecipeCatalog('me mostra os 20 projetos do vídeo')).toBe(true);
    expect(wantsRecipeCatalog('faz um logo')).toBe(false);
    expect(wantsBuild('crie um app de diário de treino')).toBe(true);
    expect(wantsBuild('monte minha ficha de treino da semana')).toBe(false);
  });
  it('continuação: "é uma TCL" depois de falar da tela da TV traz o modelo', () => {
    const plan = recipePlan('é uma TCL linha P', { surface: 'chat', context: 'quero uma tela inicial limpa na tv sem propaganda' });
    expect(plan.matches[0].recipe.id).toBe('tv-home');
    expect(plan.tvModels[0].brand).toBe('TCL');
  });
});

describe('mensagem de DADOS', () => {
  it('pedido comum → null (o agente segue igual)', () => {
    expect(recipeMessage(recipePlan('oi', { surface: 'chat' }))).toBeNull();
  });
  it('TV citada: traz o caminho do sistema e diz quando não troca a tela', () => {
    const msg = recipeMessage(recipePlan('quero uma tela limpa na minha smart tv LG OLED', { surface: 'chat' }))!;
    expect(msg.content.startsWith(PROJECT_RECIPES_OPEN)).toBe(true);
    expect(msg.content.endsWith(PROJECT_RECIPES_CLOSE)).toBe(true);
    expect(msg.content).toMatch(/LG OLED evo: webOS/);
    expect(msg.content).toMatch(/Nenhum desses modelos aceita trocar a tela inicial/);
  });
  it('TV sem marca: pede marca e modelo e diz quantas linhas conhece', () => {
    const msg = recipeMessage(recipePlan('quero tirar a propaganda da minha smart tv', { surface: 'chat' }))!;
    expect(msg.content).toMatch(/conhece 100 linhas/);
  });
  it('lista dos 20 cabe na mensagem', () => {
    const msg = recipeMessage(recipePlan('quais são os 20 projetos que você faz?', { surface: 'chat' }))!;
    expect(msg.content).toMatch(/^1\. Globo 3D/m);
    expect(msg.content).toMatch(/^20\. Tela inicial limpa/m);
    expect(msg.content.length).toBeLessThanOrEqual(4000);
    expect(msg.content.endsWith(PROJECT_RECIPES_CLOSE)).toBe(true);
  });
  it('Vibe Code recebe só como montar', () => {
    const msg = recipeMessage(recipePlan('crie um app gerenciador de tarefas', { surface: 'vibe' }))!;
    expect(msg.content).toMatch(/No Vibe Code: \{"tool":"vibe_code"/);
    expect(msg.content).not.toMatch(/Fazer agora/);
  });
  it('sem atrito com o Input Universal: mensagens separadas e a regra de prioridade', () => {
    const text = 'edite meu video e coloque legenda, alternativa ao capcut';
    const ui = universalAgentMessage(universalAgentPlan(text, { surface: 'chat' }));
    const rec = recipeMessage(recipePlan(text, { surface: 'chat' }))!;
    expect(rec.content).toMatch(/use a ação dele/);
    if (ui) expect(ui.content).not.toContain(PROJECT_RECIPES_OPEN);
    expect(rec.content).not.toContain('[DADOS — Input Universal');
    // o intérprete do Input Universal continua lendo o pedido do mesmo jeito
    expect(interpret(text).needs.length).toBeGreaterThan(0);
  });
});

describe('flag', () => {
  it('ligada por padrão; off desliga; lista de usuários', () => {
    expect(projectRecipesAllowed(loadProjectRecipesConfig({}), 'u1')).toBe(true);
    expect(projectRecipesAllowed(loadProjectRecipesConfig({ VERTAL_PROJECT_RECIPES: 'off' }), 'u1')).toBe(false);
    const only = loadProjectRecipesConfig({ VERTAL_PROJECT_RECIPES_USER_IDS: 'a, b' });
    expect(projectRecipesAllowed(only, 'a')).toBe(true);
    expect(projectRecipesAllowed(only, 'c')).toBe(false);
    expect(projectRecipesMessage({ VERTAL_PROJECT_RECIPES: 'off' }, 'u1', 'smart tv sem propaganda', { surface: 'chat' })).toBeNull();
    expect(projectRecipesMessage({}, 'u1', 'smart tv sem propaganda', { surface: 'chat' })).not.toBeNull();
  });
});

describe('engine guard (só linhas novas marcadas PROJECT_RECIPES no motor)', () => {
  const root = path.resolve(__dirname, '../..');
  it('lista fechada e as linhas marcadas no Chat e no Vibe Code', () => {
    expect(PROJECT_RECIPES_FLAGGED).toEqual(['supabase/functions/creative-router/index.ts', 'supabase/functions/vibe-code-agent/index.ts']);
    const count = (f: string) => readFileSync(path.join(root, f), 'utf8').split('\n').filter((l) => PROJECT_RECIPES_LINE.test(l)).length;
    expect(count('supabase/functions/creative-router/index.ts')).toBe(3);
    expect(count('supabase/functions/vibe-code-agent/index.ts')).toBe(3);
  });
  it('projectRecipesAllow só tira linhas novas do recurso nesses arquivos', () => {
    const v = [
      'supabase/functions/creative-router/index.ts: linha nova fora do x: const projectRecipesMsg = 1',
      'supabase/functions/creative-router/index.ts: linha nova fora do x: const outra = 1',
      'supabase/functions/_shared/chatAgent.ts: linha nova fora do x: PROJECT_RECIPES',
      'supabase/functions/vibe-code-agent/index.ts: linha existente removida/alterada: PROJECT_RECIPES',
    ];
    expect(projectRecipesAllow([...v])).toEqual([v[1], v[2], v[3]]);
  });
});
