/**
 * 404 do app em página estática publicada depois do service worker do visitante.
 *
 * Bug (2026-12-09): a documentação do Vertal Trade AI (/docs/trade-ai, /docs/trade-ai-cripto) abria o
 * 404 do React no celular de quem já tinha o service worker anterior: o index.html em cache não conhecia
 * as páginas novas. Agora o 404 pergunta à rede e recarrega quando o servidor tem a página estática.
 */
import { describe, expect, it, vi } from 'vitest'
import {
  STATIC_SEO_ESCAPE_KEY,
  escapeIfStaticOnNetwork,
  isStaticPageOnNetwork,
  nativeStaticPageUrl,
} from '@/lib/staticSeoEscape'
import { TRADE_AI_DOCS_PATHS } from '@/config/tradeAiDocs'
import { pwaNavigateFallbackDenylist, rootLevelStaticPaths } from '@/config/staticSeoPages'
import { staticSeoPagePaths } from '../../vite-plugins/seo'

const html = (body: string, status = 200, type = 'text/html; charset=utf-8') =>
  vi.fn(async () => new Response(body, { status, headers: { 'content-type': type } })) as unknown as typeof fetch

const STATIC = '<!doctype html><html><body><main><h1>Vertal Trade AI</h1></main></body></html>'
const SHELL = '<!doctype html><html><body><div id="root"></div></body></html>'

function memStorage() {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }
}

describe('404 → página estática na rede', () => {
  it('HTML estático (sem o app) conta como página; o app, 404 ou outro tipo não', async () => {
    expect(await isStaticPageOnNetwork('/docs/trade-ai', html(STATIC))).toBe(true)
    expect(await isStaticPageOnNetwork('/x', html(SHELL))).toBe(false)
    expect(await isStaticPageOnNetwork('/x', html(STATIC, 404))).toBe(false)
    expect(await isStaticPageOnNetwork('/x', html('{}', 200, 'application/json'))).toBe(false)
    const boom = vi.fn(async () => {
      throw new Error('offline')
    }) as unknown as typeof fetch
    expect(await isStaticPageOnNetwork('/x', boom)).toBe(false)
  })

  it('pergunta sem cache e recarrega uma vez só por sessão', async () => {
    const fetchImpl = html(STATIC)
    const storage = memStorage()
    const replace = vi.fn()
    const unregister = vi.fn(async () => true)
    const serviceWorker = { getRegistrations: async () => [{ unregister }] } as never
    const deps = { fetchImpl, storage, replace, serviceWorker, now: () => 42 }
    expect(await escapeIfStaticOnNetwork(TRADE_AI_DOCS_PATHS['pt-BR'], '', deps)).toBe(true)
    expect((fetchImpl as unknown as { mock: { calls: unknown[][] } }).mock.calls[0][1]).toMatchObject({ cache: 'no-store' })
    expect(unregister).toHaveBeenCalled()
    expect(replace).toHaveBeenCalledWith('/docs/trade-ai-cripto?_sw=42')
    expect(storage.m.get(STATIC_SEO_ESCAPE_KEY + '/docs/trade-ai-cripto')).toBe('1')
    // segunda vez na mesma sessão: mostra o 404 normal, sem laço
    expect(await escapeIfStaticOnNetwork(TRADE_AI_DOCS_PATHS['pt-BR'], '', deps)).toBe(false)
    expect(replace).toHaveBeenCalledTimes(1)
  })

  it('endereço que não existe no servidor continua 404 (sem recarga)', async () => {
    const replace = vi.fn()
    expect(await escapeIfStaticOnNetwork('/nao-existe', '', { fetchImpl: html(SHELL), storage: memStorage(), replace })).toBe(false)
    expect(replace).not.toHaveBeenCalled()
  })

  it('app nativo abre a documentação no site público', () => {
    const origin = 'https://vertal.dev'
    for (const p of Object.values(TRADE_AI_DOCS_PATHS)) expect(nativeStaticPageUrl(p, origin, new Set())).toBe(`${origin}${p}`)
    expect(nativeStaticPageUrl('/docs', origin, new Set())).toBeNull()
    expect(nativeStaticPageUrl('/dashboard', origin, new Set())).toBeNull()
  })

  it('as 3 páginas do Trade AI são geradas e ficam fora do fallback do service worker', () => {
    const paths = staticSeoPagePaths()
    const deny = pwaNavigateFallbackDenylist(rootLevelStaticPaths(paths))
    for (const p of Object.values(TRADE_AI_DOCS_PATHS)) {
      expect(paths, p).toContain(p)
      expect(deny.some((re) => re.test(p)), p).toBe(true)
    }
  })
})
