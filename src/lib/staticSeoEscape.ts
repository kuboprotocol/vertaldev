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
import { LOCALE_PREFIX_RE, normalizeStaticPath } from '@/config/staticSeoPages'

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

/**
 * Página estática publicada DEPOIS do service worker do visitante (ex.: a documentação do Vertal Trade AI,
 * 2026-12-09): o app antigo não a conhece, então `STATIC_SEO_PATHS` não ajuda. Aqui o 404 pergunta à rede
 * (fetch comum não passa pelo fallback de navegação do service worker): se o servidor devolve HTML que
 * não é o app (sem `id="root"`), é uma página estática de verdade e vale recarregar pela rede.
 */
export const SPA_SHELL_MARKER = 'id="root"'

export async function isStaticPageOnNetwork(
  pathname: string,
  fetchImpl: typeof fetch | undefined = typeof fetch !== 'undefined' ? fetch : undefined,
  timeoutMs = 4000,
): Promise<boolean> {
  if (!fetchImpl) return false
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null
  try {
    const res = await fetchImpl(pathname, {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: { accept: 'text/html' },
      signal: ctrl?.signal,
    })
    if (!res.ok) return false
    if (!(res.headers.get('content-type') ?? '').includes('text/html')) return false
    const body = await res.text()
    return body.length > 0 && !body.includes(SPA_SHELL_MARKER)
  } catch {
    return false
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * Para o 404: página conhecida → recarrega já; senão pergunta à rede e, se for página estática, recarrega
 * (uma vez por endereço por sessão, como antes). Devolve true quando vai recarregar.
 */
export async function escapeIfStaticOnNetwork(
  pathname: string,
  search: string,
  deps: StaticSeoEscapeDeps & { fetchImpl?: typeof fetch } = {},
): Promise<boolean> {
  const path = normalizeStaticPath(pathname)
  const storage = deps.storage === undefined ? sessionStore() : deps.storage
  if (!storage) return false
  try {
    if (storage.getItem(STATIC_SEO_ESCAPE_KEY + path) !== null) return false
  } catch {
    return false
  }
  if (!(await isStaticPageOnNetwork(pathname, deps.fetchImpl))) return false
  return escapeToStaticPage(pathname, search, { ...deps, storage, paths: new Set([path]) })
}

/**
 * App nativo (Capacitor): o servidor local devolve o index.html para todo endereço, então a página
 * estática nunca chega. Documentação e páginas traduzidas abrem no site público.
 */
export function nativeStaticPageUrl(pathname: string, origin: string, paths: ReadonlySet<string> = STATIC_SEO_PATHS): string | null {
  const path = normalizeStaticPath(pathname)
  if (path === '/' || path === '/docs') return null
  if (paths.has(path) || LOCALE_PREFIX_RE.test(path) || path.startsWith('/docs/')) return `${origin}${path}`
  return null
}
