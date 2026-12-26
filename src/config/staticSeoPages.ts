/**
 * Páginas de SEO em HTML estático servidas pelo Worker (geradas no build por vite-plugins/seo.ts) e o
 * service worker do PWA.
 *
 * O service worker (vite-plugin-pwa / Workbox) responde toda navegação com o index.html do app, menos os
 * endereços da `navigateFallbackDenylist`. Uma página estática na raiz que não estava nessa lista (ex.:
 * /monitoramento-de-mesas-restaurante, /crm-gratis) abria o React, que não tem a rota e mostrava o 404,
 * para quem já tinha o service worker instalado (visitante que volta, celular). A lista sai do mesmo
 * lugar que grava as páginas (`staticSeoPagePaths()`), então página nova de SEO já entra sozinha.
 *
 * Este arquivo não importa nada do Node: é usado no vite.config.ts e no app (NotFound).
 */
import { LOCALE_CODES } from './locales'

/** Prefixos de idioma (/en, /es/…): já ficam fora do fallback por uma regra própria. */
export const LOCALE_PREFIX_RE = new RegExp(`^/(${LOCALE_CODES.join('|')})(/|$)`)

const escapeRe = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Tira a barra final (menos da home) para comparar endereços. */
export function normalizeStaticPath(pathname: string): string {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname
  return p || '/'
}

/** Páginas estáticas que ficam na raiz (sem prefixo de idioma). */
export function rootLevelStaticPaths(paths: readonly string[]): string[] {
  return [...new Set(paths.map(normalizeStaticPath))]
    .filter((p) => p !== '/' && !LOCALE_PREFIX_RE.test(p))
    .sort()
}

/**
 * Uma regra da denylist que casa exatamente com cada página (com ou sem barra final, com ou sem
 * query string: o Workbox testa `pathname + search`). Lista vazia → nenhuma regra.
 */
export function staticPagesDenylistRegex(paths: readonly string[]): RegExp | null {
  const root = rootLevelStaticPaths(paths)
  if (root.length === 0) return null
  return new RegExp(`^(?:${root.map(escapeRe).join('|')})/?(?:\\?.*)?$`)
}

/**
 * `navigateFallbackDenylist` do service worker (vite.config.ts): navegações que NÃO caem no index.html
 * do app e vão à rede.
 */
export function pwaNavigateFallbackDenylist(staticPaths: readonly string[]): RegExp[] {
  const staticRe = staticPagesDenylistRegex(staticPaths)
  return [
    // Arquivos com extensão (verificação do Naver, sitemap.xml, robots.txt).
    /\/[^/]+\.[a-z0-9]+$/i,
    // Páginas de SEO traduzidas (/es, /ja/alternativas/...): HTML estático servido pelo Worker.
    LOCALE_PREFIX_RE,
    // /photocraft/ é o editor WebAssembly (public/photocraft), não uma rota do app: sem isso, o iframe
    // do Design Premium recebe o index.html do React e o app carrega dentro dele.
    /^\/photocraft(\/|$)/,
    // Landing estática do Vertal Vibe Pay (vibe-pay.html, gerada no build).
    /^\/vibe-pay(\/|$)/,
    // URLs antigas (/vibe-bank, /vertal-vibe-bank): o Worker responde 301 para /vibe-pay.
    /^\/(vertal-)?vibe-bank(\/|$)/,
    // figCraft: mesmo motivo do photocraft (editor WebAssembly em public/figcraft).
    /^\/figcraft(\/|$)/,
    // Vertal Webmail (public/webmail, Gmail no navegador, client-side): página estática, nunca o index.html do React.
    /^\/webmail(\/|$)/,
    // API do Worker (ex.: /api/spotify/callback, volta do OAuth do Spotify): precisa chegar ao servidor.
    /^\/api(\/|$)/,
    // "KYC no celular" (/k/<token>): sempre da rede, para valer o Permissions-Policy camera=(self) do Worker
    // (o index.html do cache do service worker traz camera=() e a câmera do celular não abriria).
    /^\/k\//,
    // Páginas de SEO estáticas na raiz (/monitoramento-de-mesas-restaurante, /crm-gratis…), geradas
    // pelo build. Sem isso o React abria o endereço e mostrava o 404.
    ...(staticRe ? [staticRe] : []),
  ]
}
