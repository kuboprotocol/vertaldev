import { describe, expect, it } from 'vitest'
import {
  CHAT_COMPARISONS,
  CHAT_LANDINGS,
  CHAT_LANDING_PATHS,
  COMPARISON_UI,
  isVertalChatSeoEnabled,
  vertalChatSeoPaths,
} from '@/config/vertalChatSeo'
import { VERTAL_CHAT_COMPARISON_LINKS, VERTAL_CHAT_LANDING } from '@/config/vertalChatSeoLinks'
import { DESCRIPTION_MAX, TITLE_MAX } from '@/config/seo'
import { pwaNavigateFallbackDenylist } from '@/config/staticSeoPages'
import { chatLegacyRedirectScript, renderVertalChatSeoPages } from '../../vite-plugins/vertalChatSeo'
import { renderSitemap, sitemapUrls, staticSeoPagePaths } from '../../vite-plugins/seo'

const ORIGIN = 'https://vertal.dev'
const pages = renderVertalChatSeoPages(ORIGIN)

const allCopy = [
  ...CHAT_LANDINGS.map((l) => ({ title: l.title, description: l.description })),
  ...CHAT_COMPARISONS.flatMap((c) => [c.copy.en, c.copy['pt-BR']]),
]

describe('Vertal Chat SEO pages', () => {
  it('has the landing in en, pt-BR and es and every comparison in en and pt-BR', () => {
    expect(pages.size).toBe(3 + CHAT_COMPARISONS.length * 2)
    expect(pages.has('chat.html')).toBe(true)
    expect(pages.has('chat-ia.html')).toBe(true)
    expect(pages.has('es/chat-ia.html')).toBe(true)
    for (const id of ['chatgpt', 'claude', 'codex', 'deepseek', 'hermes', 'adaptive']) {
      expect(CHAT_COMPARISONS.some((c) => c.id === id)).toBe(true)
    }
  })

  it('keeps titles and descriptions within what search engines show', () => {
    for (const c of allCopy) {
      expect(c.title.length, c.title).toBeLessThanOrEqual(TITLE_MAX)
      expect(c.description.length, c.description).toBeLessThanOrEqual(DESCRIPTION_MAX)
    }
  })

  it('gives every page canonical, hreflang with x-default, OG/Twitter and the three JSON-LD types', () => {
    for (const [file, html] of pages) {
      const path = `/${file.replace(/\.html$/, '')}`
      expect(html, file).toContain(`<link rel="canonical" href="${ORIGIN}${path}" />`)
      expect(html, file).toContain('hreflang="x-default"')
      expect(html, file).toContain('hreflang="en"')
      expect(html, file).toContain('property="og:title"')
      expect(html, file).toContain('name="twitter:card"')
      expect(html, file).toContain('"@type":"SoftwareApplication"')
      expect(html, file).toContain('"@type":"FAQPage"')
      expect(html, file).toContain('"@type":"BreadcrumbList"')
      expect(html, file).toMatch(/<h1>[^<]+<\/h1>/)
      expect(html, file).toContain('name="robots" content="index, follow')
    }
  })

  it('carries a trademark notice on every page', () => {
    for (const c of CHAT_COMPARISONS) {
      for (const lang of ['en', 'pt-BR'] as const) {
        const html = pages.get(`${c.paths[lang].slice(1)}.html`)!
        expect(html).toContain(COMPARISON_UI[lang].trademark(c.name, c.maker))
        expect(html).toContain('rel="nofollow noopener noreferrer"')
      }
    }
    for (const l of CHAT_LANDINGS) expect(pages.get(`${l.path.slice(1)}.html`)).toContain(l.trademark.slice(0, 40))
  })

  it('avoids hype words and competitor prices', () => {
    const text = JSON.stringify([CHAT_LANDINGS, CHAT_COMPARISONS]).toLowerCase()
    for (const word of ['revolution', 'game-changer', 'cutting-edge', 'seamless', 'unleash', 'supercharge', '#1', 'best-in-class', 'world-class', '10x']) {
      expect(text, word).not.toContain(word)
    }
    expect(text).not.toMatch(/(us\$|\$)\s?\d/)
  })

  it('only /chat sends signed-in users (or app links with parameters) to /builder', () => {
    expect(pages.get('chat.html')).toContain(chatLegacyRedirectScript())
    expect(pages.get('chat-ia.html')).not.toContain('location.replace')
    expect(pages.get('es/chat-ia.html')).not.toContain('location.replace')
    expect(chatLegacyRedirectScript()).toContain('/builder')
    expect(chatLegacyRedirectScript()).toContain('utm_source')
  })

  it('CTA goes to sign-up and back to the chat', () => {
    expect(pages.get('chat.html')).toContain('/auth?mode=signup&amp;lang=en&amp;redirect=%2Fbuilder')
    expect(pages.get('chat-ia.html')).toContain('/auth?mode=signup&amp;lang=pt&amp;redirect=%2Fbuilder')
  })

  it('keeps the light link list in sync with the copy', () => {
    expect(VERTAL_CHAT_LANDING).toEqual(CHAT_LANDING_PATHS)
    expect(VERTAL_CHAT_COMPARISON_LINKS.map((c) => [c.id, c.en, c['pt-BR']])).toEqual(
      CHAT_COMPARISONS.map((c) => [c.id, c.paths.en, c.paths['pt-BR']]),
    )
  })

  it('is on by default and can be turned off', () => {
    expect(isVertalChatSeoEnabled({})).toBe(true)
    expect(isVertalChatSeoEnabled({ VERTAL_CHAT_SEO: 'false' })).toBe(false)
  })

  it('adds every page to the sitemap and keeps them out of the PWA fallback', () => {
    const urls = sitemapUrls(ORIGIN)
    for (const p of vertalChatSeoPaths()) expect(urls).toContain(`${ORIGIN}${p}`)
    expect(renderSitemap(ORIGIN, '2026-12-05')).toContain(`<loc>${ORIGIN}/chat</loc>`)
    const paths = staticSeoPagePaths()
    expect(paths).toContain('/chat')
    expect(paths).toContain('/alternativa-ao-chatgpt')
    const deny = pwaNavigateFallbackDenylist(paths)
    for (const p of ['/chat', '/chat-ia', '/es/chat-ia', '/chatgpt-alternative', '/alternativa-ao-hermes-agent']) {
      expect(deny.some((re) => re.test(p)), p).toBe(true)
    }
    // /builder continua com o app (não vira página estática).
    expect(deny.some((re) => re.test('/builder'))).toBe(false)
  })
})
