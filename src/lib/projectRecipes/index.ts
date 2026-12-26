/**
 * Receitas de projeto (PROJECT_RECIPES) para a tela: uma fonte só. A documentação (/docs) lê o mesmo catálogo que o
 * agente do Vertal Chat e do Vibe Code recebe no servidor (supabase/functions/_shared/projectRecipes).
 */
export { PROJECT_RECIPES, type ProjectRecipe, type RecipeStatus } from '../../../supabase/functions/_shared/projectRecipes/catalog';
export { TV_MODELS, TV_OS_LABEL, LAUNCHER_OS, type TvModel, type TvOs } from '../../../supabase/functions/_shared/projectRecipes/tvModels';

import { TV_MODELS, LAUNCHER_OS } from '../../../supabase/functions/_shared/projectRecipes/tvModels';

/** Fabricantes agrupados para a documentação: quem aceita a tela limpa como app e quem recebe a versão web. */
export function tvBrandsBySupport(): { launcher: string[]; web: string[] } {
  const launcher = new Set<string>();
  const web = new Set<string>();
  for (const t of TV_MODELS) (LAUNCHER_OS.has(t.os) ? launcher : web).add(t.brand);
  return { launcher: [...launcher].sort((a, b) => a.localeCompare(b)), web: [...web].sort((a, b) => a.localeCompare(b)) };
}
