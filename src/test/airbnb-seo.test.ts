// @vitest-environment node
// Landings públicas "buscar Airbnb com IA" (pt-BR, en, es). Doc: docs/AIRBNB-CONECTOR.md
import { afterEach, describe, expect, it } from 'vitest'
import { DESCRIPTION_MAX, TITLE_MAX } from '@/config/seo'
import {
  AIRBNB_SEO_CHAT_PATH,
  AIRBNB_SEO_COPY,
  AIRBNB_SEO_EN,
  AIRBNB_SEO_ES,
  AIRBNB_SEO_PT,
  airbnbSeoSignupPath,
  isAirbnbSeoEnabled,
} from '@/config/airbnbSeo'
import { AIRBNB_CHAT_ROUTE } from '@/lib/airbnb/flags'
import { pwaNavigateFallbackDenylist } from '@/config/staticSeoPages'
import { airbnbSeoFile, renderAirbnbSeoPages } from '../../vite-plugins/airbnbSeo'
import { renderSitemap, staticSeoPagePaths } from '../../vite-plugins/seo'
import { VIGIA_MESAS_SEO_COPY } from '@/config/vigiaMesasSeo'
import { vigiaMesasSeoFile } from '../../vite-plugins/vigiaMesasSeo'

const ORIGIN = 'https://vertal.dev'

describe('Busca no Airbnb com IA · landings de SEO', () => {
  afterEach(() => {
    delete process.env.VERTAL_AIRBNB_SEO
  })

  it('interruptor próprio: desligado por padrão até abrir a ferramenta; true liga, false desliga', () => {
    expect(isAirbnbSeoEnabled({})).toBe(false)
    expect(isAirbnbSeoEnabled({ VERTAL_AIRBNB_SEO: 'true' })).toBe(true)
    expect(isAirbnbSeoEnabled({ VERTAL_AIRBNB_SEO: 'false' })).toBe(false)
    expect(isAirbnbSeoEnabled({ VERTAL_AIRBNB_SEO: '0' })).toBe(false)
  })

  it('o cadastro volta para o Vertal Chat (mesma rota do app), no idioma da página', () => {
    expect(AIRBNB_SEO_CHAT_PATH).toBe(AIRBNB_CHAT_ROUTE)
    expect(airbnbSeoSignupPath(AIRBNB_SEO_PT)).toBe('/auth?redirect=%2Fcreative%2Fchat&mode=signup&lang=pt')
    expect(airbnbSeoSignupPath(AIRBNB_SEO_EN)).toContain('lang=en')
    expect(airbnbSeoSignupPath(AIRBNB_SEO_ES)).toContain('lang=es')
  })

  it('título/descrição no limite, FAQ e as buscas pedidas', () => {
    for (const c of AIRBNB_SEO_COPY) {
      expect(c.title.length, c.lang).toBeLessThanOrEqual(TITLE_MAX)
      expect(c.description.length, c.lang).toBeLessThanOrEqual(DESCRIPTION_MAX)
      expect(c.faq.length).toBeGreaterThanOrEqual(5)
    }
    for (const s of ['buscar Airbnb com IA', 'Airbnb chat', 'achar hospedagem Airbnb barata']) expect(AIRBNB_SEO_PT.searches).toContain(s)
    expect(AIRBNB_SEO_EN.searches).toContain('Airbnb search AI')
    expect(AIRBNB_SEO_ES.searches).toContain('buscar Airbnb con IA')
  })

  it('marca: aviso de não afiliação em todas, sem logo, sem parceria, sem preço inventado', () => {
    expect(AIRBNB_SEO_PT.trademark).toContain('Vertal não é afiliada, patrocinada ou endossada pela Airbnb, Inc.')
    expect(AIRBNB_SEO_EN.trademark).toContain('not affiliated with, sponsored by or endorsed by Airbnb, Inc.')
    expect(AIRBNB_SEO_ES.trademark).toContain('no está afiliada, patrocinada ni respaldada por Airbnb, Inc.')
    const html = [...renderAirbnbSeoPages(ORIGIN).values()]
    for (const page of html) {
      expect(page).toMatch(/Airbnb, Inc\./)
      expect(page).not.toMatch(/airbnb[^"]*\.(svg|png|jpg|webp)/i) // nenhum logo/imagem do Airbnb
      expect(page).not.toMatch(/#FF5A5F|#FF385C/i) // nem as cores da marca
      expect(page).not.toMatch(/parceir[oa] oficial|official partner|socio oficial|em parceria com o Airbnb|in partnership with Airbnb/i)
      expect(page).not.toContain('aggregateRating')
    }
    for (const c of AIRBNB_SEO_COPY) {
      const all = JSON.stringify(c)
      expect(all).not.toMatch(/100%|garantid|guarantee|garantiz|mais barato do|cheapest guaranteed|\d+\s*(mil|k)\s*(anúnc|listings|usu|users)/i)
    }
  })

  it('HTML estático com canonical, hreflang recíproco, OG e JSON-LD (FAQ)', () => {
    const pages = renderAirbnbSeoPages(ORIGIN)
    expect(pages.size).toBe(3)
    for (const c of AIRBNB_SEO_COPY) {
      const html = pages.get(airbnbSeoFile(c))!
      expect(html).toContain(`<html lang="${c.lang}">`)
      expect(html).toContain(`<link rel="canonical" href="${ORIGIN}${c.path}" />`)
      for (const o of AIRBNB_SEO_COPY) expect(html).toContain(`hreflang="${o.lang}" href="${ORIGIN}${o.path}"`)
      expect(html).toContain(`hreflang="x-default" href="${ORIGIN}${AIRBNB_SEO_PT.path}"`)
      expect(html).toContain('property="og:title"')
      for (const type of ['WebPage', 'FAQPage', 'BreadcrumbList', 'SoftwareApplication']) expect(html).toContain(`"@type":"${type}"`)
      expect(html).toContain(`href="${ORIGIN}${airbnbSeoSignupPath(c).replace(/&/g, '&amp;')}"`)
      expect(html).not.toMatch(/linear-gradient|transition:\s*all/)
    }
    expect(pages.has('buscar-airbnb-com-ia.html')).toBe(true)
    expect(pages.has('en/airbnb-search-ai.html')).toBe(true)
    expect(pages.has('es/buscar-airbnb-con-ia.html')).toBe(true)
  })

  it('não colide com outras páginas estáticas', () => {
    const vigia = new Set(VIGIA_MESAS_SEO_COPY.map(vigiaMesasSeoFile))
    for (const c of AIRBNB_SEO_COPY) expect(vigia.has(airbnbSeoFile(c))).toBe(false)
  })

  it('sitemap: ligado leva as 3 URLs com hreflang; desligado, nada', () => {
    const on = renderSitemap(ORIGIN, '2026-12-06', true, true, true)
    for (const c of AIRBNB_SEO_COPY) expect(on).toContain(`<loc>${ORIGIN}${c.path}</loc>`)
    expect(on).toContain(`hreflang="es" href="${ORIGIN}${AIRBNB_SEO_ES.path}"`)
    const plain = renderSitemap(ORIGIN, '2026-12-06', false, false, true)
    for (const c of AIRBNB_SEO_COPY) expect(plain).toContain(`<loc>${ORIGIN}${c.path}</loc>`)
    expect(plain).not.toContain('xhtml')
    expect(renderSitemap(ORIGIN, '2026-12-06', true, true, false)).not.toContain(AIRBNB_SEO_PT.path)
  })

  it('ligadas, entram na lista de páginas estáticas e o PWA não as cobre com o app', () => {
    process.env.VERTAL_AIRBNB_SEO = 'true'
    const paths = staticSeoPagePaths()
    expect(paths).toContain('/buscar-airbnb-com-ia')
    expect(paths).toContain('/en/airbnb-search-ai')
    const deny = pwaNavigateFallbackDenylist(paths)
    expect(deny.some((re) => re.test('/buscar-airbnb-com-ia'))).toBe(true)
    expect(deny.some((re) => re.test('/en/airbnb-search-ai'))).toBe(true)
    delete process.env.VERTAL_AIRBNB_SEO
    expect(staticSeoPagePaths()).not.toContain('/buscar-airbnb-com-ia')
  })
})
