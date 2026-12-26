/**
 * Receitas de projeto — lado do servidor (PROJECT_RECIPES; ver docs/VERTAL-RECEITAS-DE-PROJETO.md).
 *
 * Usado pelo Vertal Chat (creative-router) e pelo Vibe Code (vibe-code-agent): lê a flag e devolve a mensagem de DADOS
 * das receitas (ou null). Sem banco, sem rede. Nunca lança: qualquer erro vira null e o agente segue como antes.
 *
 * Flags (Supabase → Edge Functions → Secrets; nenhuma é obrigatória):
 * - VERTAL_PROJECT_RECIPES: ligada por padrão; off/false/0 desliga sem deploy.
 * - VERTAL_PROJECT_RECIPES_USER_IDS: vazio ou "*" = todos; lista separada por vírgula = só esses usuários.
 */
import { recipeMessage, recipePlan, type RecipeSurface } from './core.ts';

type Env = Record<string, string | undefined>;

export interface ProjectRecipesConfig {
  enabled: boolean;
  /** null = todos os usuários. */
  userIds: Set<string> | null;
}

export function loadProjectRecipesConfig(env: Env): ProjectRecipesConfig {
  const flag = String(env.VERTAL_PROJECT_RECIPES ?? '').trim().toLowerCase();
  const enabled = !(flag === 'off' || flag === 'false' || flag === '0');
  const raw = String(env.VERTAL_PROJECT_RECIPES_USER_IDS ?? '').trim();
  const userIds = !raw || raw === '*' ? null : new Set(raw.split(',').map((s) => s.trim()).filter(Boolean));
  return { enabled, userIds };
}

export function projectRecipesAllowed(cfg: ProjectRecipesConfig, userId: string | null | undefined): boolean {
  if (!cfg.enabled) return false;
  return cfg.userIds === null || (!!userId && cfg.userIds.has(userId));
}

/** Mensagem de DADOS das receitas para o agente (null = nada muda). `context` = últimas falas do cliente. */
export function projectRecipesMessage(
  env: Env,
  userId: string | null | undefined,
  lastUserText: string,
  input: { surface: RecipeSurface; context?: string; log?: (m: string) => void },
): { role: 'user'; content: string } | null {
  try {
    if (!projectRecipesAllowed(loadProjectRecipesConfig(env), userId)) return null;
    const text = String(lastUserText ?? '').trim();
    if (!text) return null;
    const plan = recipePlan(text, { surface: input.surface, context: input.context });
    const msg = recipeMessage(plan);
    if (msg) input.log?.(`[project-recipes] ${input.surface}: ${plan.catalog ? 'catalog ' : ''}${plan.matches.map((m) => m.recipe.id).join(', ')}${plan.tvModels.length ? ` tv:${plan.tvModels.length}` : ''}`);
    return msg;
  } catch {
    return null;
  }
}
