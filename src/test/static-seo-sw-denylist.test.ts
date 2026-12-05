/**
 * Páginas de SEO estáticas x service worker do PWA.
 *
 * Bug: /monitoramento-de-mesas-restaurante abria o 404 do React no celular de quem já tinha o service
 * worker instalado, porque o fallback do SPA (NavigationRoute do Workbox) respondia com o index.html.
 * Toda página estática do sitemap precisa ficar fora desse fallback.
 */
import { describe, expect, it, vi } from 'vitest'
import {
  LOCALE_PREFIX_RE,
  normalizeStaticPath,
  pwaNavigateFallbackDenylist,
  rootLevelStaticPaths,
  staticPagesDenylistRegex,
} from '@/config/staticSeoPages'
import {
  STATIC_SEO_ESCAPE_KEY,
  escapeToStaticPage,
  shouldEscapeToStaticPage,
  staticReloadUrl,
} from '@/lib/staticSeoEscape'
import { renderSitemap, staticSeoPagePaths } from '../../vite-plugins/seo'

const ORIGIN = 'https://vertal.dev'

/** A mesma denylist do vite.config.ts. */
const buildDenylist = () => pwaNavigateFallbackDenylist(rootLevelStaticPaths(staticSeoPagePaths()))

/** Como o NavigationRoute do Workbox decide: testa `pathname + search` em cada regra da denylist. */
const denied = (denylist: RegExp[], pathAndSearch: string) => denylist.some((re) => re.test(pathAndSearch))

function sitemapPaths(): string[] {
  const xml = renderSitemap(ORIGIN, '2026-12-05', true, true)
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname)
}

describe('service worker: páginas de SEO estáticas fora do fallback do SPA', () => {
  const denylist = buildDenylist()
  const staticPaths = new Set(staticSeoPagePaths())

  it('a lista sai das páginas que o build grava e inclui as da raiz', () => {
    for (const p of [
      '/monitoramento-de-mesas-restaurante',
      '/crm-gratis',
      '/docs/vertal-crm',
      '/integracoes',
      '/alternativas',
    ]) {
      expect(staticPaths.has(p), p).toBe(true)
    }
    expect(staticPaths.has('/')).toBe(false)
  })

  it('toda página estática do sitemap fica fora do fallback (a home continua no app)', () => {
    const paths = sitemapPaths().filter((p) => p !== '/')
    expect(paths.length).toBeGreaterThan(10)
    const notStatic = paths.filter((p) => !staticPaths.has(normalizeStaticPath(p)))
    expect(notStatic, 'endereço no sitemap sem HTML estático gerado').toEqual([])
    const missing = paths.filter((p) => !denied(denylist, p))
    expect(missing, 'página estática do sitemap que o service worker trocaria pelo app').toEqual([])
    expect(denied(denylist, '/')).toBe(false)
  })

  it('casa com barra final e query string (utm), e só o endereço exato', () => {
    expect(denied(denylist, '/monitoramento-de-mesas-restaurante')).toBe(true)
    expect(denied(denylist, '/monitoramento-de-mesas-restaurante/')).toBe(true)
    expect(denied(denylist, '/monitoramento-de-mesas-restaurante?utm_source=whatsapp')).toBe(true)
    expect(denied(denylist, '/crm-gratis?a=1&b=2')).toBe(true)
    expect(denied(denylist, '/monitoramento-de-mesas-restaurante-x')).toBe(false)
    expect(denied(denylist, '/crm-gratis/algo')).toBe(false)
  })

  it('rotas do app continuam no fallback (abrem offline e sem ir à rede)', () => {
    for (const p of ['/dashboard', '/builder', '/auth', '/creative/vigia-mesas', '/connectors/gmail', '/docs/mcp']) {
      expect(denied(denylist, p), p).toBe(false)
    }
  })

  it('rootLevelStaticPaths tira home e prefixos de idioma', () => {
    expect(rootLevelStaticPaths(['/', '/en/free-crm', '/es', '/crm-gratis/', '/crm-gratis'])).toEqual(['/crm-gratis'])
    expect(LOCALE_PREFIX_RE.test('/en/ai-restaurant-table-monitoring')).toBe(true)
    expect(staticPagesDenylistRegex([])).toBeNull()
  })
})

describe('NotFound: saída para a página estática com service worker antigo', () => {
  const paths = new Set(['/monitoramento-de-mesas-restaurante'])

  function memoryStorage() {
    const data = new Map<string, string>()
    return {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      data,
    }
  }

  it('só para páginas estáticas conhecidas', () => {
    const storage = memoryStorage()
    expect(shouldEscapeToStaticPage('/monitoramento-de-mesas-restaurante', { paths, storage })).toBe(true)
    expect(shouldEscapeToStaticPage('/monitoramento-de-mesas-restaurante/', { paths, storage })).toBe(true)
    expect(shouldEscapeToStaticPage('/nao-existe', { paths, storage })).toBe(false)
    expect(shouldEscapeToStaticPage('/monitoramento-de-mesas-restaurante', { paths, storage: null })).toBe(false)
  })

  it('desregistra o service worker e recarrega pela rede uma vez só por sessão (sem laço)', async () => {
    const storage = memoryStorage()
    const unregister = vi.fn().mockResolvedValue(true)
    const serviceWorker = { getRegistrations: vi.fn().mockResolvedValue([{ unregister }]) }
    const replace = vi.fn()
    const deps = { paths, storage, serviceWorker, replace, now: () => 123 }

    expect(await escapeToStaticPage('/monitoramento-de-mesas-restaurante', '?utm_source=x', deps)).toBe(true)
    expect(unregister).toHaveBeenCalledTimes(1)
    expect(replace).toHaveBeenCalledWith('/monitoramento-de-mesas-restaurante?utm_source=x&_sw=123')
    expect(storage.data.has(STATIC_SEO_ESCAPE_KEY + '/monitoramento-de-mesas-restaurante')).toBe(true)

    // Voltou ao 404 (ex.: Worker fora do ar): não tenta de novo.
    expect(await escapeToStaticPage('/monitoramento-de-mesas-restaurante', '', deps)).toBe(false)
    expect(shouldEscapeToStaticPage('/monitoramento-de-mesas-restaurante', { paths, storage })).toBe(false)
    expect(replace).toHaveBeenCalledTimes(1)
  })

  it('recarrega mesmo se desregistrar falhar', async () => {
    const replace = vi.fn()
    const serviceWorker = { getRegistrations: vi.fn().mockRejectedValue(new Error('x')) }
    const ok = await escapeToStaticPage('/monitoramento-de-mesas-restaurante', '', {
      paths,
      storage: memoryStorage(),
      serviceWorker,
      replace,
      now: () => 1,
    })
    expect(ok).toBe(true)
    expect(replace).toHaveBeenCalledWith('/monitoramento-de-mesas-restaurante?_sw=1')
  })

  it('staticReloadUrl mantém a query', () => {
    expect(staticReloadUrl('/crm-gratis', '', 5)).toBe('/crm-gratis?_sw=5')
    expect(staticReloadUrl('/crm-gratis', '?a=1', 5)).toBe('/crm-gratis?a=1&_sw=5')
  })
})
