/**
 * Saída do 404 do React para as páginas de SEO estáticas (ver src/config/staticSeoPages.ts).
 *
 * Quem tem o service worker ANTIGO (sem as páginas na denylist) recebe o index.html do app ao abrir, por
 * exemplo, /monitoramento-de-mesas-restaurante, e o React cai no 404. Aqui, se o endereço é uma página
 * estática conhecida: desregistra o service worker (o app registra de novo na próxima visita, já na versão
 * nova) e recarrega o endereço indo à rede, onde o Worker serve o HTML estático.
 *
 * Sem laço: no máximo uma tentativa por endereço por sessão (sessionStorage). Se mesmo assim cair no 404,
 * mostra o 404 normal.
 */
import { normalizeStaticPath } from '@/config/staticSeoPages'

declare const __VERTAL_STATIC_SEO_PATHS__: string[] | undefined

/** Páginas estáticas na raiz, injetadas no build pelo vite.config.ts (vazio nos testes). */
export const STATIC_SEO_PATHS: ReadonlySet<string> = new Set(
  typeof __VERTAL_STATIC_SEO_PATHS__ !== 'undefined' ? __VERTAL_STATIC_SEO_PATHS__ : [],
)

export const STATIC_SEO_ESCAPE_KEY = 'vtl:static-seo-escape:'

/** Parâmetro que força a ida à rede (cache-busting) na recarga. */
export const STATIC_SEO_RELOAD_PARAM = '_sw'

type MiniStorage = Pick<Storage, 'getItem' | 'setItem'>

export interface StaticSeoEscapeDeps {
  paths?: ReadonlySet<string>
  storage?: MiniStorage | null
  serviceWorker?: Pick<ServiceWorkerContainer, 'getRegistrations'> | null
  replace?: (url: string) => void
  now?: () => number
}

function sessionStore(): MiniStorage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null
  } catch {
    return null
  }
}

/** true quando o endereço é uma página estática e ainda não tentamos recarregar nesta sessão. */
export function shouldEscapeToStaticPage(
  pathname: string,
  { paths = STATIC_SEO_PATHS, storage = sessionStore() }: StaticSeoEscapeDeps = {},
): boolean {
  const path = normalizeStaticPath(pathname)
  if (!paths.has(path)) return false
  // Sem sessionStorage não dá para garantir que não haverá laço: não tenta.
  if (!storage) return false
  try {
    return storage.getItem(STATIC_SEO_ESCAPE_KEY + path) === null
  } catch {
    return false
  }
}

/** Endereço da recarga: mesma página e query, mais `_sw=<agora>`. */
export function staticReloadUrl(pathname: string, search: string, now: number): string {
  const params = new URLSearchParams(search)
  params.set(STATIC_SEO_RELOAD_PARAM, String(now))
  return `${pathname}?${params.toString()}`
}

/**
 * Marca a tentativa, desregistra o service worker e recarrega a página pela rede.
 * Devolve false (e não faz nada) quando não deve tentar.
 */
export async function escapeToStaticPage(
  pathname: string,
  search: string,
  deps: StaticSeoEscapeDeps = {},
): Promise<boolean> {
  const storage = deps.storage === undefined ? sessionStore() : deps.storage
  if (!storage || !shouldEscapeToStaticPage(pathname, { paths: deps.paths, storage })) return false
  try {
    storage.setItem(STATIC_SEO_ESCAPE_KEY + normalizeStaticPath(pathname), '1')
  } catch {
    return false
  }
  const sw =
    deps.serviceWorker === undefined
      ? typeof navigator !== 'undefined' && 'serviceWorker' in navigator
        ? navigator.serviceWorker
        : null
      : deps.serviceWorker
  try {
    const regs = (await sw?.getRegistrations()) ?? []
    await Promise.all(regs.map((r) => r.unregister().catch(() => false)))
  } catch {
    // Mesmo sem conseguir desregistrar, a recarga com o parâmetro novo ainda pode chegar à rede.
  }
  const replace = deps.replace ?? ((url: string) => window.location.replace(url))
  replace(staticReloadUrl(pathname, search, (deps.now ?? Date.now)()))
  return true
}
