// Vertal ID: apps primários (do próprio Vertal) que entram com a conta Vertal sem a tela "Approve".
// Só aprova sozinho quando TUDO bate: client_id da lista, endereço de volta exatamente o cadastrado e escopos
// dentro dos permitidos. Quem pode usar (só as contas do dono por enquanto) decide o servidor:
// RPC vertal_ecosystem_access() (tabela vertal_ecosystem_config, chave 'vertal_id'). Docs: docs/VERTAL-ID.md

export type TrustedClient = { name: string; redirectUris: string[]; scopes: string[] }

export const TRUSTED_VERTAL_CLIENTS: Record<string, TrustedClient> = {
  // GitMoon (gitmoon.dev) — cliente OAuth criado em 2026-12-02 no kubovibe.
  '12ad2b9c-e826-4cfe-a4de-3681b2a6ca93': {
    name: 'GitMoon',
    redirectUris: [
      'https://gitmoon.dev/api/auth/vertal/callback',
      'https://gitmoom-production.up.railway.app/api/auth/vertal/callback',
    ],
    scopes: ['openid', 'email', 'profile'],
  },
  // Vertal App (vertal.app) — cliente OAuth público (PKCE, sem segredo) criado em 2026-12-02 no kubovibe.
  '225647e5-0d25-4d8e-9751-00251d9ac771': {
    name: 'Vertal App',
    redirectUris: [
      'https://vertal.app/api/public/auth/vertal/callback',
      'https://www.vertal.app/api/public/auth/vertal/callback',
    ],
    scopes: ['openid', 'email', 'profile'],
  },
  // Picucho (picucho.vertal.dev) — app próprio do Picucho, cliente OAuth público (PKCE) criado em 2026-12-09 no kubovibe.
  '07842cf7-afc6-4501-9589-7d741fcfbf50': {
    name: 'Picucho',
    redirectUris: [
      'https://picucho.vertal.dev/auth/callback',
      'https://picucho.pages.dev/auth/callback',
    ],
    scopes: ['openid', 'email', 'profile'],
  },
}

export type ConsentDetails = {
  authorization_id?: string
  redirect_uri?: string
  scope?: string
  client?: { id?: string; client_id?: string; name?: string; client_name?: string }
}

export function trustedClientOf(
  d: ConsentDetails | null | undefined,
  clients: Record<string, TrustedClient> = TRUSTED_VERTAL_CLIENTS,
): TrustedClient | null {
  const id = d?.client?.id ?? d?.client?.client_id ?? ''
  return Object.prototype.hasOwnProperty.call(clients, id) ? clients[id] : null
}

/** true quando o pedido é de um app primário, com endereço de volta e escopos exatos. */
export function isTrustedRequest(
  d: ConsentDetails | null | undefined,
  clients: Record<string, TrustedClient> = TRUSTED_VERTAL_CLIENTS,
): boolean {
  if (!d?.authorization_id) return false
  const c = trustedClientOf(d, clients)
  if (!c) return false
  if (!d.redirect_uri || !c.redirectUris.includes(d.redirect_uri)) return false
  const scopes = String(d.scope ?? '').split(/\s+/).filter(Boolean)
  if (!scopes.includes('openid')) return false
  return scopes.every((s) => c.scopes.includes(s))
}
