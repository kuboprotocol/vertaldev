import { afterEach, describe, expect, it } from 'vitest'
import { DESCRIPTION_MAX, TITLE_MAX } from '@/config/seo'
import { VERTAL_NODE_SEO_COPY, VERTAL_NODE_SEO_EN, VERTAL_NODE_SEO_PT, isVertalNodeSeoEnabled } from '@/config/vertalNodeSeo'
import { renderVertalNodeSeoPages, vertalNodeSeoFile } from '../../vite-plugins/vertalNodeSeo'
import { sitemapUrls } from '../../vite-plugins/seo'

const ORIGIN = 'https://vertal.dev'

describe('Vertal Node · página de SEO (ganhar créditos compartilhando internet)', () => {
  afterEach(() => {
    delete process.env.VERTAL_NODE_SEO
  })

  it('fica desligada por padrão e só liga com VERTAL_NODE_SEO=true', () => {
    expect(isVertalNodeSeoEnabled({})).toBe(false)
    expect(isVertalNodeSeoEnabled({ VERTAL_NODE_SEO: '' })).toBe(false)
    expect(isVertalNodeSeoEnabled({ VERTAL_NODE_SEO: 'false' })).toBe(false)
    expect(isVertalNodeSeoEnabled({ VERTAL_NODE_SEO: 'true' })).toBe(true)
    expect(isVertalNodeSeoEnabled({ VERTAL_NODE_SEO: '1' })).toBe(true)
  })

  it('desligada, o sitemap não muda; ligada, entra pt-BR e en', () => {
    const off = sitemapUrls(ORIGIN)
    expect(off).not.toContain(`${ORIGIN}${VERTAL_NODE_SEO_PT.path}`)
    process.env.VERTAL_NODE_SEO = 'true'
    const on = sitemapUrls(ORIGIN)
    expect(on).toContain(`${ORIGIN}${VERTAL_NODE_SEO_PT.path}`)
    expect(on).toContain(`${ORIGIN}${VERTAL_NODE_SEO_EN.path}`)
    expect(on.length).toBe(off.length + 2)
  })

  it('título e descrição cabem no limite e cobrem as buscas pedidas', () => {
    for (const c of VERTAL_NODE_SEO_COPY) {
      expect(c.title.length, c.lang).toBeLessThanOrEqual(TITLE_MAX)
      expect(c.description.length, c.lang).toBeLessThanOrEqual(DESCRIPTION_MAX)
      expect(c.faq.length).toBeGreaterThanOrEqual(5)
    }
    const pt = VERTAL_NODE_SEO_PT.searches.join(' | ')
    for (const q of ['ganhar recompensa compartilhando internet', 'vender banda larga', 'ganhar dinheiro com SDK de banda', 'compartilhar internet e ganhar créditos']) {
      expect(pt).toContain(q)
    }
    expect(VERTAL_NODE_SEO_EN.searches).toContain('earn rewards sharing bandwidth')
  })

  it('texto juridicamente seguro: não acusa ninguém de roubo nem promete o impossível', () => {
    for (const c of VERTAL_NODE_SEO_COPY) {
      const all = JSON.stringify(c)
      expect(all).not.toMatch(/roub|steal|stole|theft/i)
      expect(all).not.toMatch(/ningu[eé]m na terra|nobody on earth/i)
      // Pode dizer que NÃO é renda garantida; não pode prometer segurança total nem lucro garantido.
      expect(all).not.toMatch(/100% (seguro|safe)|lucro garantido|guaranteed (profit|earnings)/i)
      // O IP visível tem que estar dito (está na tela de consentimento da Cash Raven).
      expect(all).toMatch(/IP/)
    }
  })

  it('gera HTML estático com canonical, hreflang, OG e JSON-LD (FAQPage etc.)', () => {
    const pages = renderVertalNodeSeoPages(ORIGIN)
    expect(pages.size).toBe(2)
    const pt = pages.get(vertalNodeSeoFile(VERTAL_NODE_SEO_PT))!
    expect(pt).toContain('<html lang="pt-BR">')
    expect(pt).toContain(`<link rel="canonical" href="${ORIGIN}/ganhar-compartilhando-internet" />`)
    expect(pt).toContain(`hreflang="en" href="${ORIGIN}/en/earn-rewards-sharing-bandwidth"`)
    expect(pt).toContain('hreflang="x-default"')
    for (const type of ['WebPage', 'FAQPage', 'BreadcrumbList', 'SoftwareApplication']) {
      expect(pt).toContain(`"@type":"${type}"`)
    }
    expect(pt).not.toContain('aggregateRating')
    expect(pt).toContain('https://cashraven.io/ethics')
    expect(pt).toContain('<h1>')
    const en = pages.get('en/earn-rewards-sharing-bandwidth.html')!
    expect(en).toContain('<html lang="en">')
  })
})
