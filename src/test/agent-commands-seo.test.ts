// @vitest-environment node
// SEO da página "Comandos /, conectores guiados e memória que aprende" + conteúdo estático de /docs.
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { AGENT_DOCS, AGENT_DOCS_PATHS, agentCommandsLive, isAgentCommandsSeoEnabled } from '@/config/agentCommandsDocs'
import { DESCRIPTION_MAX, DOCS_FAQ, DOCS_OVERVIEW, ROUTE_SEO, TITLE_MAX } from '@/config/seo'
import { agentDocsFile, agentDocsUrls, renderAgentDocsPage, renderAgentDocsPages } from '../../vite-plugins/agentCommandsDocs'
import { prerenderPages, renderSitemap, sitemapUrls } from '../../vite-plugins/seo'

const ORIGIN = 'https://vertal.dev'
const INDEX = readFileSync(path.resolve(__dirname, '../../index.html'), 'utf8').split('%SITE_ORIGIN%').join(ORIGIN)

afterEach(() => {
  delete process.env.VERTAL_AGENT_COMMANDS_SEO
})

describe('página de comandos, conectores e memória (en / pt-BR / es)', () => {
  const pages = renderAgentDocsPages({ origin: ORIGIN })

  it('uma página por idioma, com canonical, hreflang (x-default = inglês) e texto inteiro no HTML', () => {
    expect(pages.size).toBe(3)
    for (const c of AGENT_DOCS) {
      const html = pages.get(agentDocsFile(c))!
      expect(html).toContain(`<html lang="${c.lang}">`)
      expect(html).toContain(`<link rel="canonical" href="${ORIGIN}${c.path}" />`)
      expect(html).toContain(`hreflang="x-default" href="${ORIGIN}${AGENT_DOCS_PATHS.en}"`)
      expect(html).toContain('<meta property="og:image"')
      expect(html).toContain('name="twitter:card"')
      expect(html).toContain(`<h1>`)
      for (const s of c.sections) expect(html).toContain(s.id)
      expect(html).not.toContain('<script type="module"') // estática: não depende de JavaScript
    }
  })

  it('JSON-LD válido com TechArticle, FAQPage, BreadcrumbList e SoftwareApplication', () => {
    for (const html of pages.values()) {
      const types: string[] = []
      for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) types.push(JSON.parse(m[1])['@type'])
      expect(types).toEqual(['TechArticle', 'FAQPage', 'BreadcrumbList', 'SoftwareApplication'])
    }
  })

  it('não promete o que não está no ar: selo "em breve" até ligar VITE_VERTAL_COMMANDS', () => {
    const en = AGENT_DOCS[0]
    expect(renderAgentDocsPage(en, { origin: ORIGIN })).toContain(en.soon)
    expect(renderAgentDocsPage(en, { origin: ORIGIN, live: true })).not.toContain(en.soon)
    expect(agentCommandsLive({ VITE_VERTAL_COMMANDS: 'true' })).toBe(true)
    expect(agentCommandsLive({})).toBe(false)
  })

  it('títulos e descrições dentro dos limites e sem nomes de concorrentes', () => {
    for (const c of AGENT_DOCS) {
      const html = pages.get(agentDocsFile(c))!
      const title = html.match(/<title>([^<]*)<\/title>/)![1]
      expect(title.length).toBeLessThanOrEqual(TITLE_MAX)
      expect(html.match(/<meta name="description" content="([^"]*)"/)![1].length).toBeLessThanOrEqual(DESCRIPTION_MAX + 10)
      expect(html).not.toMatch(/lovable|replit|cursor|bolt\.new/i)
    }
  })

  it('sitemap traz as 3 URLs; interruptor tira', () => {
    const xml = renderSitemap(ORIGIN, '2026-11-28', false)
    for (const u of agentDocsUrls(ORIGIN)) expect(xml).toContain(`<loc>${u}</loc>`)
    expect(xml).not.toContain('xhtml') // continua sem xhtml com o CRM desligado (hreflang fica no <head>)
    process.env.VERTAL_AGENT_COMMANDS_SEO = 'false'
    expect(isAgentCommandsSeoEnabled()).toBe(false)
    expect(sitemapUrls(ORIGIN)).not.toContain(`${ORIGIN}${AGENT_DOCS_PATHS.en}`)
  })
})

describe('/docs pré-renderizado com conteúdo e FAQ', () => {
  it('docs.html tem resumo das seções, FAQPage e título com os termos buscados', () => {
    const html = prerenderPages(INDEX, ORIGIN).get('docs.html')!
    expect(html).toContain('<h1>')
    for (const d of DOCS_OVERVIEW) expect(html).toContain(d.title.replace(/&/g, '&amp;'))
    expect(html).toContain('"@type":"FAQPage"')
    expect(html).toContain(`href="${ORIGIN}/docs/ai-agent-commands"`)
    expect(ROUTE_SEO['/docs'].title).toMatch(/AI app builder/)
    expect(ROUTE_SEO['/docs'].title.length).toBeLessThanOrEqual(TITLE_MAX)
    expect(DOCS_FAQ.length).toBeGreaterThanOrEqual(3)
  })
})
