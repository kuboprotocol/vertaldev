/**
 * Publicar jogo (itch.io + Steam). VITE_GAME_PUBLISH=true liga a tela /publicar-jogo, o botão no Vibe Code
 * e a ação do Vertal Chat no build; VITE_GAME_PUBLISH_USER_IDS escolhe quem vê (vazio = só a conta do Laércio;
 * "*" = todos, decisão dele). O servidor tem flag própria (VERTAL_GAME_PUBLISH_* / Vault game_publish_*;
 * padrão: só a conta do Laércio). Ver docs/PUBLICAR-JOGO.md.
 */
export const GAME_PUBLISH_ROUTE = '/publicar-jogo'
export const ITCH_CONNECTOR_ROUTE = '/connectors/itchio/setup'
export const GAME_PUBLISH_OWNER_IDS = ['5441b397-7be8-44fc-87e8-8057fdb79a0e'] // Laércio

type Env = Record<string, string | boolean | undefined>

export function isGamePublishEnabled(env: Env = import.meta.env as Env): boolean {
  return /^(1|true|yes|on|sim)$/i.test(String(env?.VITE_GAME_PUBLISH ?? '').trim())
}

export function gamePublishAllowed(userId: string | null | undefined, env: Env = import.meta.env as Env): boolean {
  if (!isGamePublishEnabled(env) || !userId) return false
  const raw = String(env?.VITE_GAME_PUBLISH_USER_IDS ?? '').trim()
  const ids = (raw || GAME_PUBLISH_OWNER_IDS.join(','))
    .split(/[\s,;]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
  return ids.includes('*') || ids.includes(String(userId).toLowerCase())
}

export function gamePublishUrl(opts: { project?: string | null; store?: 'itch' | 'steam' | 'desktop' | 'android' | 'web' | null } = {}): string {
  const q = new URLSearchParams()
  if (opts.project) q.set('project', opts.project)
  if (opts.store) q.set('store', opts.store)
  const s = q.toString()
  return s ? `${GAME_PUBLISH_ROUTE}?${s}` : GAME_PUBLISH_ROUTE
}
