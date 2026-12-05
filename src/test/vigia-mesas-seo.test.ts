import { afterEach, describe, expect, it } from 'vitest'
import { DESCRIPTION_MAX, TITLE_MAX } from '@/config/seo'
import {
  VIGIA_MESAS_SEO_COPY,
  VIGIA_MESAS_SEO_EN,
  VIGIA_MESAS_SEO_ES,
  VIGIA_MESAS_SEO_PT,
  VIGIA_MESAS_TOOL_PATH,
  isVigiaMesasSeoEnabled,
  vigiaMesasSignupPath,
} from '@/config/vigiaMesasSeo'
import { VIGIA_MESAS_ROUTE } from '@/lib/vigiaMesas/flags'
import { isVigiaMesasRedirect } from '@/lib/vigiaMesas/redirect'
import { renderVigiaMesasSeoPages, vigiaMesasSeoFile } from '../../vite-plugins/vigiaMesasSeo'
import { renderSitemap, sitemapUrls } from '../../vite-plugins/seo'
import { vertalNodeSeoFile } from '../../vite-plugins/vertalNodeSeo'
import { VERTAL_NODE_SEO_COPY } from '@/config/vertalNodeSeo'

const ORIGIN = 'https://vertal.dev'

describe('Vigia de Mesas · landing pública de SEO', () => {
  afterEach(() => {
    delete process.env.VERTAL_VIGIA_MESAS_SEO
  })

  it('ligada por padrão; VERTAL_VIGIA_MESAS_SEO=false desliga', () => {
    expect(isVigiaMesasSeoEnabled({})).toBe(true)
    expect(isVigiaMesasSeoEnabled({ VERTAL_VIGIA_MESAS_SEO: 'false' })).toBe(false)
    expect(isVigiaMesasSeoEnabled({ VERTAL_VIGIA_MESAS_SEO: '0' })).toBe(false)
  })

  it('caminho da ferramenta igual ao da rota do app', () => {
    expect(VIGIA_MESAS_TOOL_PATH).toBe(VIGIA_MESAS_ROUTE)
  })

  it('título/descrição no limite, FAQ e buscas pedidas', () => {
    for (const c of VIGIA_MESAS_SEO_COPY) {
      expect(c.title.length, c.lang).toBeLessThanOrEqual(TITLE_MAX)
      expect(c.description.length, c.lang).toBeLessThanOrEqual(DESCRIPTION_MAX)
      expect(c.faq.length).toBeGreaterThanOrEqual(5)
    }
    for (const q of ['câmera com IA para restaurante', 'monitorar mesas restaurante', 'controle de mesas restaurante', 'tempo de espera garçom', 'sistema de mesas com câmera']) {
      expect(VIGIA_MESAS_SEO_PT.searches).toContain(q)
    }
    expect(VIGIA_MESAS_SEO_EN.searches).toContain('AI restaurant table monitoring')
  })

  it('só afirmações verdadeiras: garçom é estimativa, sem notas, sem promessas absolutas', () => {
    const pt = JSON.stringify(VIGIA_MESAS_SEO_PT)
    expect(pt).toMatch(/estimativa/)
    expect(JSON.stringify(VIGIA_MESAS_SEO_EN)).toMatch(/estimate/)
    expect(JSON.stringify(VIGIA_MESAS_SEO_ES)).toMatch(/estimación/)
    for (const c of VIGIA_MESAS_SEO_COPY) {
      const all = JSON.stringify(c)
      expect(all).not.toMatch(/100%|garantid|guarantee|garantiz|melhor do mundo|best in the world|\d+\s*(mil|k)\s*(usu|restaur|users)/i)
    }
    const html = [...renderVigiaMesasSeoPages(ORIGIN).values()].join('')
    expect(html).not.toContain('aggregateRating')
    expect(html).not.toContain('"review"')
  })

  it('HTML estático com canonical, hreflang recíproco, OG e JSON-LD', () => {
    const pages = renderVigiaMesasSeoPages(ORIGIN)
    expect(pages.size).toBe(3)
    for (const c of VIGIA_MESAS_SEO_COPY) {
      const html = pages.get(vigiaMesasSeoFile(c))!
      expect(html).toContain(`<html lang="${c.lang}">`)
      expect(html).toContain(`<link rel="canonical" href="${ORIGIN}${c.path}" />`)
      for (const o of VIGIA_MESAS_SEO_COPY) expect(html).toContain(`hreflang="${o.lang}" href="${ORIGIN}${o.path}"`)
      expect(html).toContain(`hreflang="x-default" href="${ORIGIN}${VIGIA_MESAS_SEO_PT.path}"`)
      expect(html).toContain('property="og:title"')
      for (const type of ['WebPage', 'FAQPage', 'BreadcrumbList', 'SoftwareApplication']) expect(html).toContain(`"@type":"${type}"`)
      expect(html).toContain(`href="${ORIGIN}${vigiaMesasSignupPath(c).replace(/&/g, '&amp;')}"`)
      expect(html).not.toMatch(/linear-gradient|transition:\s*all/)
    }
    expect(pages.has('monitoramento-de-mesas-restaurante.html')).toBe(true)
    expect(pages.has('en/ai-restaurant-table-monitoring.html')).toBe(true)
    expect(pages.has('es/monitoreo-de-mesas-restaurante.html')).toBe(true)
  })

  it('não colide com outras páginas estáticas', () => {
    const node = new Set(VERTAL_NODE_SEO_COPY.map(vertalNodeSeoFile))
    for (const c of VIGIA_MESAS_SEO_COPY) expect(node.has(vigiaMesasSeoFile(c))).toBe(false)
    const urls = sitemapUrls(ORIGIN)
    for (const c of VIGIA_MESAS_SEO_COPY) expect(urls).not.toContain(`${ORIGIN}${c.path}`) // entram só pelas entradas com hreflang
  })

  it('sitemap: com o CRM ligado (produção) leva hreflang; sem ele, URLs simples; desligada, nada', () => {
    const on = renderSitemap(ORIGIN, '2026-12-05', true, true)
    expect(on).toContain('xmlns:xhtml')
    for (const c of VIGIA_MESAS_SEO_COPY) expect(on).toContain(`<loc>${ORIGIN}${c.path}</loc>`)
    expect(on).toContain(`hreflang="es" href="${ORIGIN}${VIGIA_MESAS_SEO_ES.path}"`)
    const plain = renderSitemap(ORIGIN, '2026-12-05', false, true)
    expect(plain).not.toContain('xhtml')
    for (const c of VIGIA_MESAS_SEO_COPY) expect(plain).toContain(`<loc>${ORIGIN}${c.path}</loc>`)
    for (const crm of [true, false]) expect(renderSitemap(ORIGIN, '2026-12-05', crm, false)).not.toContain(VIGIA_MESAS_SEO_PT.path)
  })

  it('cadastro volta para a ferramenta, no idioma certo', () => {
    expect(vigiaMesasSignupPath(VIGIA_MESAS_SEO_PT)).toBe('/auth?redirect=%2Fcreative%2Fvigia-mesas&mode=signup&lang=pt')
    expect(vigiaMesasSignupPath(VIGIA_MESAS_SEO_EN)).toBe('/auth?redirect=%2Fcreative%2Fvigia-mesas%3Flang%3Den&mode=signup&lang=en')
    expect(vigiaMesasSignupPath(VIGIA_MESAS_SEO_ES)).toContain('lang=es')
  })

  it('tela de login aceita o retorno só com a flag ligada e só para a ferramenta', () => {
    const on = { VITE_VERTAL_VIGIA_MESAS: 'true' }
    expect(isVigiaMesasRedirect('/creative/vigia-mesas', on)).toBe(true)
    expect(isVigiaMesasRedirect('/creative/vigia-mesas?lang=en', on)).toBe(true)
    expect(isVigiaMesasRedirect('/creative/vigia-mesas-x', on)).toBe(false)
    expect(isVigiaMesasRedirect('https://evil.com/creative/vigia-mesas', on)).toBe(false)
    expect(isVigiaMesasRedirect('/creative/vigia-mesas', { VITE_VERTAL_VIGIA_MESAS: '' })).toBe(false)
  })
})
