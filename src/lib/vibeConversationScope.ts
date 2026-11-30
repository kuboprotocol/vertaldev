const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Filtro PostgREST (or) da lista de conversas do Vibe Code: as do projeto aberto + as sem projeto.
 * Conversas criadas pelo Vertal Chat ("cria um app…") não têm projeto e sumiam da lista com um projeto aberto.
 * Devolve null quando não há projeto (sem filtro) ou o id não é um UUID (quem chama usa o filtro antigo).
 */
export function vibeConversationScope(projectId?: string | null): string | null {
  if (!projectId || !UUID_RE.test(projectId)) return null;
  return `project_id.eq.${projectId},project_id.is.null`;
}
