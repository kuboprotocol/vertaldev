// @vitest-environment node
// Documentação pública do Vertal Trade AI (en / pt-BR / es): HTML estático, JSON-LD, hreflang, sitemap e honestidade.
import { afterEach, describe, expect, it } from 'vitest'
import { TRADE_AI_DOCS, TRADE_AI_DOCS_PATHS, isTradeAiSeoEnabled } from '@/config/tradeAiDocs'
import { DESCRIPTION_MAX, DOCS_OVERVIEW, TITLE_MAX } from '@/config/seo'
import { renderTradeAiDocsPages, tradeAiDocsFile, tradeAiDocsUrls } from '../../vite-plugins/tradeAiDocs'
import { renderSitemap, sitemapUrls, staticSeoPagePaths } from '../../vite-plugins/seo'

const ORIGIN = 'https://vertal.dev'

afterEach(() => {
  delete process.env.VERTAL_TRADE_AI_SEO
})

describe('documentação do Vertal Trade AI (en / pt-BR / es)', () => {
  const pages = renderTradeAiDocsPages({ origin: ORIGIN })

  it('endereços fixos: /docs/trade-ai (x-default), /docs/trade-ai-cripto, /es/docs/trade-ai-cripto', () => {
    expect(TRADE_AI_DOCS_PATHS).toEqual({ en: '/docs/trade-ai', 'pt-BR': '/docs/trade-ai-cripto', es: '/es/docs/trade-ai-cripto' })
    expect([...pages.keys()]).toEqual(['docs/trade-ai.html', 'docs/trade-ai-cripto.html', 'es/docs/trade-ai-cripto.html'])
    expect(tradeAiDocsUrls(ORIGIN)).toEqual([`${ORIGIN}/docs/trade-ai`, `${ORIGIN}/docs/trade-ai-cripto`, `${ORIGIN}/es/docs/trade-ai-cripto`])
  })

  it('uma página por idioma, com canonical, hreflang (x-default = inglês) e texto inteiro no HTML', () => {
    for (const c of TRADE_AI_DOCS) {
      const html = pages.get(tradeAiDocsFile(c))!
      expect(html).toContain(`<html lang="${c.lang}">`)
      expect(html).toContain(`<link rel="canonical" href="${ORIGIN}${c.path}" />`)
      for (const o of TRADE_AI_DOCS) expect(html).toContain(`hreflang="${o.lang}" href="${ORIGIN}${o.path}"`)
      expect(html).toContain(`hreflang="x-default" href="${ORIGIN}${TRADE_AI_DOCS_PATHS.en}"`)
      expect(html).toContain('<h1>Vertal Trade AI</h1>')
      for (const s of [c.intro, c.security, c.fees, c.costs, ...c.sections, c.soon]) expect(html).toContain(`id="${s.id}"`)
      expect(c.flow.steps).toHaveLength(10)
      expect(c.networks.rows).toHaveLength(6)
      expect(html).not.toContain('<script type="module"')
    }
  })

  it('JSON-LD válido: TechArticle, FAQPage e BreadcrumbList', () => {
    for (const html of pages.values()) {
      const types: string[] = []
      for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) types.push(JSON.parse(m[1])['@type'])
      expect(types).toEqual(['TechArticle', 'FAQPage', 'BreadcrumbList'])
    }
  })

  it('honesto: selo de beta privado, aviso de risco, só testnet, taxa 0,10%, Polymarket fora', () => {
    const [en, pt, es] = TRADE_AI_DOCS.map((c) => pages.get(tradeAiDocsFile(c))!)
    expect(pt).toContain('Beta privado / em testes — ainda não disponível para todas as contas')
    expect(es).toContain('Beta privada / en pruebas — todavía no disponible para todas las cuentas')
    expect(en).toContain('Private beta, in testing. Not yet available to all accounts.')
    expect(en).toMatch(/Not investment advice/)
    expect(pt).toMatch(/Não é recomendação de investimento/)
    expect(es).toMatch(/No es asesoría de inversión/)
    expect(en).toContain('0.10%')
    expect(pt).toContain('0,10%')
    expect(en).toMatch(/Mainnet is not available/)
    for (const html of [en, pt, es]) expect(html).toMatch(/Polymarket/)
  })

  it('Fase 4 disponível no beta privado (não mais em "Em breve"); selo de beta continua', () => {
    const ids: Record<string, string[]> = {
      en: ['new-in-beta', 'verifiable-track-record', 'robustness-lab', 'market-signals', 'trade-chat'],
      'pt-BR': ['novo-no-beta', 'historico-verificavel', 'laboratorio-de-robustez', 'sinais-de-mercado', 'trade-chat'],
      es: ['nuevo-en-la-beta', 'historial-verificable', 'laboratorio-de-robustez', 'senales-de-mercado', 'trade-chat'],
    }
    for (const c of TRADE_AI_DOCS) {
      expect(c.sections.map((s) => s.id)).toEqual(expect.arrayContaining(ids[c.lang]))
      const soon = (c.soon.items ?? []).join(' ')
      expect(soon).not.toMatch(/hash|walk-forward|Monte Carlo|liquida/i)
      expect(c.status).toMatch(/beta/i)
    }
  })

  it('Fase 5: primeiros passos, limites e celular disponíveis; e-mail e agendados seguem em "Em breve"; sem console de admin', () => {
    const id: Record<string, string> = { en: 'guided-start', 'pt-BR': 'primeiros-passos', es: 'primeros-pasos' }
    for (const c of TRADE_AI_DOCS) {
      expect(c.sections.map((s) => s.id)).toContain(id[c.lang])
      const soon = (c.soon.items ?? []).join(' ')
      expect(soon).not.toMatch(/introdu/i)
      expect(soon).toMatch(/e-?mail|correo/i)
      expect(JSON.stringify(c)).not.toMatch(/admin|console de beta|beta console/i)
      expect(c.status).toMatch(/beta/i)
    }
  })

  it('Fase 6 disponível no beta privado: análise com fontes, lab v2, risco, ranking, troca na devnet, fontes com saúde', () => {
    const ids: Record<string, string[]> = { en: ['analysis-and-risk', 'solana-devnet-swap'], 'pt-BR': ['analise-e-risco', 'troca-solana-devnet'], es: ['analisis-y-riesgo', 'swap-solana-devnet'] }
    for (const c of TRADE_AI_DOCS) {
      expect(c.sections.map((s) => s.id)).toEqual(expect.arrayContaining(ids[c.lang]))
      const body = JSON.stringify(c.sections)
      expect(body).toMatch(/Orca/)
      expect(body).toMatch(/Binance/)
      expect(body).toMatch(/\[1\]/)
      expect((c.soon.items ?? []).join(' ')).not.toMatch(/Orca|VaR|ranking/i)
      expect(c.status).toMatch(/beta/i)
    }
  })

  it('não publica nomes internos (flags, chaves de configuração, ids)', () => {
    for (const html of pages.values()) {
      expect(html).not.toMatch(/VERTAL_[A-Z_]+|VITE_[A-Z_]+|GPU_CONFIG|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/)
      expect(html).not.toMatch(/\b(CMN|BCB|14\.478)\b/)
      expect(html).not.toMatch(/guaranteed|garantido|garantizado/i)
    }
  })

  it('títulos e descrições dentro dos limites', () => {
    for (const c of TRADE_AI_DOCS) {
      const html = pages.get(tradeAiDocsFile(c))!
      expect(html.match(/<title>([^<]*)<\/title>/)![1].length).toBeLessThanOrEqual(TITLE_MAX)
      expect(c.description.length).toBeLessThanOrEqual(DESCRIPTION_MAX)
    }
  })

  it('sitemap e páginas estáticas trazem as 3 URLs; /docs lista a seção; interruptor tira', () => {
    const xml = renderSitemap(ORIGIN, '2026-12-09', false)
    for (const u of tradeAiDocsUrls(ORIGIN)) expect(xml).toContain(`<loc>${u}</loc>`)
    expect(staticSeoPagePaths()).toEqual(expect.arrayContaining(Object.values(TRADE_AI_DOCS_PATHS)))
    expect(DOCS_OVERVIEW.some((d) => d.id === 'trade-ai')).toBe(true)
    process.env.VERTAL_TRADE_AI_SEO = 'false'
    expect(isTradeAiSeoEnabled()).toBe(false)
    expect(sitemapUrls(ORIGIN)).not.toContain(`${ORIGIN}${TRADE_AI_DOCS_PATHS.en}`)
  })
})
