/**
 * VIBE_FRESH_PROJECT no navegador (07/12/2026): app novo numa conversa nova ganha projeto próprio no servidor.
 * Aqui só: a conversa aberta segue o projeto novo e as conversas vindas do Vertal Chat aparecem em qualquer projeto.
 * Kill switch ligado por padrão (correção de bug): VITE_VIBE_FRESH_PROJECT=false volta ao comportamento anterior.
 */
export function vibeFreshProjectClientOn(
  env: Record<string, string | boolean | undefined> = import.meta.env as Record<string, string | boolean | undefined>,
): boolean {
  const v = String(env.VITE_VIBE_FRESH_PROJECT ?? "").trim();
  return !/^(0|false|off|no|n[ãa]o)$/i.test(v);
}

/** Filtro extra da lista: a conversa aberta continua na lista mesmo se for de outro projeto (projeto novo). */
export function withOpenConversation(scope: string, openId: string | null | undefined): string {
  return openId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(openId) ? `${scope},id.eq.${openId}` : scope;
}
