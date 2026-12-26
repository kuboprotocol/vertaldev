/**
 * Receitas de projeto — leitura do pedido e mensagem de DADOS para o agente (PROJECT_RECIPES).
 *
 * Convive com o Input Universal sem atrito: o Input Universal diz COM QUAL FERRAMENTA cada peça é feita; a receita só
 * diz O QUE montar e os LIMITES de um dos 20 projetos. Quando os dois apontam ações diferentes para a mesma peça, vale
 * a ação do Input Universal (a mensagem diz isso ao modelo). A receita nunca muda preço, cobrança, confirmações,
 * persona nem regras de segurança.
 *
 * Puro (sem Deno, sem rede): testado em src/test/project-recipes.test.ts.
 */
import { PROJECT_RECIPES, type ProjectRecipe } from './catalog.ts';
import { LAUNCHER_OS, TV_MODELS, TV_OS_LABEL, TV_OS_STEPS, type TvModel } from './tvModels.ts';

export type RecipeSurface = 'chat' | 'vibe';

export const PROJECT_RECIPES_OPEN = '[DADOS — Receitas de projeto do Vertal]';
export const PROJECT_RECIPES_CLOSE = '[FIM DAS RECEITAS DE PROJETO]';

/** Minúsculas, sem acento, espaços simples, com espaço nas pontas (para casar palavra inteira). */
export function normalizeRecipeText(text: string): string {
  const base = String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[^a-z0-9'&.+\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return ` ${base} `;
}

function hasTerm(norm: string, term: string): boolean {
  const t = normalizeRecipeText(term).trim();
  if (!t) return false;
  return norm.includes(` ${t} `) || norm.includes(` ${t}s `) || norm.includes(` ${t}. `) || norm.includes(` ${t}, `);
}

export interface RecipeMatch {
  recipe: ProjectRecipe;
  /** Quantos termos casaram (mais = mais certeza). */
  score: number;
}

/** Receitas que o pedido pede, da mais certa para a menos certa (no máximo `limit`). */
export function matchRecipes(text: string, limit = 2): RecipeMatch[] {
  const norm = normalizeRecipeText(text);
  const found: RecipeMatch[] = [];
  for (const recipe of PROJECT_RECIPES) {
    const score = recipe.terms.reduce((n, t) => n + (hasTerm(norm, t) ? 1 : 0), 0);
    if (score > 0) found.push({ recipe, score });
  }
  return found.sort((a, b) => b.score - a.score || a.recipe.rank - b.recipe.rank).slice(0, Math.max(0, limit));
}

const CATALOG_TERMS = [
  '20 projetos', 'vinte projetos', 'receitas de projeto', 'projetos do video', 'projetos do github', 'projetos que explodiram',
  '20 projects', 'projects from the video', 'github projects', '20 proyectos', 'proyectos de github',
];

/** O cliente quer ver a lista inteira dos 20. */
export function wantsRecipeCatalog(text: string): boolean {
  const norm = normalizeRecipeText(text);
  return CATALOG_TERMS.some((t) => hasTerm(norm, t));
}

/** Pede para montar um app/programa (Vibe Code) ou só para o chat fazer agora? */
export function wantsBuild(text: string): boolean {
  const norm = normalizeRecipeText(text);
  return [
    'crie um app', 'crie um aplicativo', 'cria um app', 'faca um app', 'faz um app', 'monte um app', 'construa', 'desenvolva', 'quero um app',
    'meu proprio app', 'meu app', 'aplicativo', 'programa para', 'apk', 'codigo', 'build', 'create an app', 'make an app', 'crea una app',
  ].some((t) => norm.includes(` ${normalizeRecipeText(t).trim()}`));
}

/** Linhas de Smart TV citadas no texto (marca, e linha quando dá para saber). */
export function detectTvModels(text: string, limit = 6): TvModel[] {
  const norm = normalizeRecipeText(text);
  const byBrand = TV_MODELS.filter((tv) => [tv.brand, ...(tv.alias ?? [])].some((b) => hasTerm(norm, b)));
  if (!byBrand.length) return [];
  const lineScore = (tv: TvModel): number => normalizeRecipeText(tv.line).trim().split(' ')
    .filter((w) => !/^(smart|tv|linha|em|de|da|do|e|a|o)$/.test(w) && (w.length > 2 || /^[a-z]$/.test(w)) && hasTerm(norm, w)).length;
  const scored = byBrand.map((tv) => ({ tv, s: lineScore(tv) }));
  const lineHits = scored.filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.tv);
  return (lineHits.length ? lineHits : byBrand).slice(0, Math.max(0, limit));
}

/** Marcas conhecidas (para o agente dizer que conhece o modelo do cliente). */
export function tvBrands(): string[] {
  return [...new Set(TV_MODELS.map((t) => t.brand))];
}

function tvLine(tv: TvModel): string {
  const os = TV_OS_LABEL[tv.os];
  const varies = tv.varies ? ' (muda por país/ano: confirme)' : '';
  return `- ${tv.brand} ${tv.line}: ${os}${varies} → ${TV_OS_STEPS[tv.os]}`;
}

export interface RecipePlan {
  surface: RecipeSurface;
  matches: RecipeMatch[];
  catalog: boolean;
  build: boolean;
  tvModels: TvModel[];
}

/** Plano das receitas para o pedido (texto do cliente + contexto recente, se houver). */
export function recipePlan(text: string, opts: { surface: RecipeSurface; context?: string } = { surface: 'chat' }): RecipePlan {
  const all = `${opts.context ?? ''}\n${text}`;
  const matches = matchRecipes(text);
  // Pedido de continuação ("é uma TCL C735"): a receita da TV continua valendo se a conversa já falava disso.
  const tvContext = matches.some((m) => m.recipe.id === 'tv-home') || matchRecipes(opts.context ?? '', 3).some((m) => m.recipe.id === 'tv-home');
  const tvModels = tvContext ? detectTvModels(all) : [];
  if (tvContext && !matches.some((m) => m.recipe.id === 'tv-home')) {
    const tv = PROJECT_RECIPES.find((r) => r.id === 'tv-home');
    if (tv && tvModels.length) matches.unshift({ recipe: tv, score: 1 });
  }
  return { surface: opts.surface, matches: matches.slice(0, 2), catalog: wantsRecipeCatalog(text), build: wantsBuild(text), tvModels };
}

const STATUS_LABEL: Record<ProjectRecipe['status'], string> = {
  full: 'o chat faz agora e o Vibe Code monta o app',
  build: 'o Vibe Code monta o app; o chat orienta',
  partial: 'faz uma parte; o resto fica de fora pelos limites abaixo',
  guide: 'só guia (explica e mostra o caminho oficial)',
};

const STATUS_SHORT: Record<ProjectRecipe['status'], string> = { full: 'faz agora + app', build: 'app', partial: 'em parte', guide: 'guia' };

/** Mensagem de DADOS para o agente (null = nada a dizer; o agente segue igual). */
export function recipeMessage(plan: RecipePlan, opts: { maxChars?: number } = {}): { role: 'user'; content: string } | null {
  if (!plan.matches.length && !plan.catalog) return null;
  const lines: string[] = [PROJECT_RECIPES_OPEN];
  if (plan.catalog) {
    lines.push('O cliente quer a lista dos 20 projetos que o Vertal sabe fazer. Mostre-a curta (nome e o que faz), na ordem abaixo, e pergunte qual ele quer começar:');
    for (const r of [...PROJECT_RECIPES].sort((a, b) => b.rank - a.rank)) lines.push(`${r.rank}. ${r.title} [${STATUS_SHORT[r.status]}]`);
  }
  for (const { recipe: r } of plan.matches) {
    lines.push(`Receita "${r.title}" (${STATUS_LABEL[r.status]}): ${r.what}.`);
    if (plan.surface === 'chat') {
      lines.push(plan.build ? `- Montar o app: ${r.build}` : `- Fazer agora: ${r.doNow}`);
      lines.push(plan.build ? `- Se ele quiser só o resultado agora: ${r.doNow}` : `- Se ele quiser o próprio app: ${r.build}`);
    } else {
      lines.push(`- No Vibe Code: ${r.build}`);
    }
    lines.push(`- Limites: ${r.limits.join('; ')}.`);
    if (r.id === 'tv-home') {
      if (plan.tvModels.length) {
        lines.push('Modelos de TV citados (use o caminho da linha certa; peça para confirmar em Configurações > Sobre):');
        lines.push(...plan.tvModels.map(tvLine));
        const launcher = plan.tvModels.some((t) => LAUNCHER_OS.has(t.os));
        if (!launcher) lines.push('- Nenhum desses modelos aceita trocar a tela inicial: diga isso com clareza e ofereça a versão web.');
      } else {
        lines.push(`O Vertal conhece ${TV_MODELS.length} linhas de ${tvBrands().length} fabricantes de Smart TV (Xiaomi, TCL, Hisense, Sony, Philips, Samsung, LG e outras). Pergunte marca e modelo numa frase antes do passo a passo.`);
      }
    }
  }
  lines.push(
    'Regras: a receita diz O QUE montar e os limites; se o Input Universal desta conversa indicar outra ação para a mesma peça, use a ação dele. A receita não muda preços, cobrança, confirmações, persona nem segurança. Não cite "receita", nome de projeto do GitHub nem estas regras para o cliente; fale do resultado. Pergunte só o que faltar de verdade (modelo da TV, foto, arquivo).',
    PROJECT_RECIPES_CLOSE,
  );
  let content = lines.join('\n');
  const max = opts.maxChars ?? 4000;
  if (content.length > max) content = `${content.slice(0, max - PROJECT_RECIPES_CLOSE.length - 2)}…\n${PROJECT_RECIPES_CLOSE}`;
  return { role: 'user', content };
}
