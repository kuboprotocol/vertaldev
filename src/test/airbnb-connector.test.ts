// @vitest-environment node
// Conector Airbnb (Vertal Chat): flags, pedido → link, robots.txt, leitura das páginas, regra do servidor
// (uma página por pedido, cache, limite, cobrança e estorno) e prompt do agente. Doc: docs/AIRBNB-CONECTOR.md
import { describe, expect, it } from 'vitest'
import { AIRBNB_OWNER_IDS, airbnbAllowed, airbnbConfig } from '../../supabase/functions/_shared/airbnb/config'
import {
  AIRBNB_TEXT,
  airbnbQueryLabel,
  airbnbWebIndexQuery,
  buildAirbnbListingUrl,
  buildAirbnbSearchUrl,
  detectAirbnbLang,
  extractFromText,
  normalizeAirbnbQuery,
  normalizeDate,
  parseAirbnbSearchMarkdown,
  parseAirbnbWebIndex,
  parseAmount,
  robotsAllows,
  type AirbnbQuery,
} from '../../supabase/functions/_shared/airbnb/search'
import { airbnbAccessResponse, runAirbnbSearch, type AirbnbServerDeps } from '../../supabase/functions/_shared/airbnb/server'
import { AIRBNB_TOOL_PROMPT, parseAirbnbAction, wantsAirbnb } from '../../supabase/functions/_shared/airbnb/chatTool'
import { TOOL_COSTS, buildAgentSystemPrompt, parseAgentAction } from '../../supabase/functions/_shared/chatAgent'

const LAERCIO = AIRBNB_OWNER_IDS[0]
const OTHER = '11111111-2222-3333-4444-555555555555'
const TODAY = '2026-12-06'

// Trecho real do robots.txt do airbnb.com (grupo "*", conferido em 2026-12-06).
const ROBOTS = `User-agent: GPTBot
Disallow: /

User-agent: *
Allow: /calendar/ical/
Disallow: /book/
Disallow: /rooms/*/photos
Disallow: /s/guidebooks
Disallow: /s/*/*
Disallow: /s?
Disallow: /s/*?
`

const q = (over: Partial<AirbnbQuery> = {}): AirbnbQuery => ({ place: 'Florianópolis, SC', lang: 'pt', amenities: [], ...over })

describe('flags (VERTAL_GPU_CONFIG)', () => {
  it('desligado por padrão; ligado = só o Laércio; "*" = todos; avulso vence o JSON', () => {
    expect(airbnbAllowed(airbnbConfig({}), LAERCIO)).toBe(false)
    const on = airbnbConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_AIRBNB_ENABLED: true }) })
    expect(airbnbAllowed(on, LAERCIO)).toBe(true)
    expect(airbnbAllowed(on, OTHER)).toBe(false)
    expect(airbnbAllowed(airbnbConfig({ VERTAL_AIRBNB_ENABLED: 'true', VERTAL_AIRBNB_USER_IDS: '*' }), OTHER)).toBe(true)
    expect(airbnbAllowed(airbnbConfig({ VERTAL_AIRBNB_ENABLED: 'false', VERTAL_GPU_CONFIG: '{"VERTAL_AIRBNB_ENABLED":true}' }), LAERCIO)).toBe(false)
  })

  it('modo read por padrão, link quando pedido; preço padrão 1 crédito', () => {
    expect(airbnbConfig({}).mode).toBe('read')
    expect(airbnbConfig({ VERTAL_AIRBNB_MODE: 'link' }).mode).toBe('link')
    expect(airbnbConfig({ VERTAL_AIRBNB_MODE: 'scrape' }).mode).toBe('read')
    expect(airbnbConfig({}).credits).toBe(1)
    expect(airbnbConfig({ VERTAL_AIRBNB_CREDITS: '0' }).credits).toBe(0)
    expect(airbnbConfig({ VERTAL_AIRBNB_CREDITS: '999' }).credits).toBe(100)
  })

  it('rota de acesso: 404 fora da lista', () => {
    expect(airbnbAccessResponse(airbnbConfig({}), LAERCIO).status).toBe(404)
    const r = airbnbAccessResponse(airbnbConfig({ VERTAL_AIRBNB_ENABLED: 'true', VERTAL_AIRBNB_MODE: 'link' }), LAERCIO)
    expect(r).toEqual({ status: 200, body: { enabled: true, mode: 'link', credits: 1 } })
  })
})

describe('pedido → filtros → link do Airbnb', () => {
  it('monta o link com datas, hóspedes, preço, tipo e comodidades', () => {
    const n = normalizeAirbnbQuery(
      { place: 'Florianópolis, SC', checkin: '2026-12-20', checkout: '2026-12-27', adults: 2, price_max: 600, type: 'entire', amenities: ['wifi', 'piscina'] },
      { today: TODAY, text: 'casa inteira em floripa com piscina, 2 adultos e 1 criança até R$ 600' },
    )
    expect(n.ok).toBe(true)
    if (!n.ok) return
    expect(n.query).toMatchObject({ lang: 'pt', adults: 2, children: 1, priceMax: 600, currency: 'BRL', roomType: 'entire', amenities: ['wifi', 'pool'] })
    expect(buildAirbnbSearchUrl(n.query)).toBe(
      'https://www.airbnb.com.br/s/Florian%C3%B3polis--SC/homes?checkin=2026-12-20&checkout=2026-12-27&adults=2&children=1&price_max=600&room_types%5B%5D=Entire%20home%2Fapt&amenities%5B%5D=4&amenities%5B%5D=7&currency=BRL',
    )
    expect(airbnbQueryLabel(n.query)).toBe('Florianópolis, SC · 20–27 dez · 3 hóspedes · até R$ 600')
    expect(buildAirbnbListingUrl('123456', n.query)).toBe('https://www.airbnb.com.br/rooms/123456?check_in=2026-12-20&check_out=2026-12-27&adults=2&children=1')
  })

  it('inglês vai para airbnb.com; espanhol também', () => {
    const en = normalizeAirbnbQuery({ place: 'Lisbon, Portugal' }, { today: TODAY, text: 'find a cheap place to stay in Lisbon for 2 people' })
    expect(en.ok && en.query.lang).toBe('en')
    expect(en.ok && buildAirbnbSearchUrl(en.query)).toBe('https://www.airbnb.com/s/Lisbon--Portugal/homes?adults=2')
    expect(detectAirbnbLang('busca alojamiento barato en Cancún para dos personas')).toBe('es')
    expect(detectAirbnbLang('acha hospedagem barata em Floripa')).toBe('pt')
  })

  it('datas no passado, invertidas ou incompletas saem (busca segue sem datas)', () => {
    const past = normalizeAirbnbQuery({ place: 'Rio', checkin: '2026-11-01', checkout: '2026-11-05' }, { today: TODAY })
    expect(past.ok && past.query.checkin).toBeUndefined()
    expect(past.ok && past.notes).toEqual(['dates_dropped'])
    const inverted = normalizeAirbnbQuery({ place: 'Rio', checkin: '2026-12-27', checkout: '2026-12-20' }, { today: TODAY })
    expect(inverted.ok && inverted.query.checkin).toBeUndefined()
    const half = normalizeAirbnbQuery({ place: 'Rio', checkin: '2026-12-27' }, { today: TODAY })
    expect(half.ok && half.notes).toEqual(['dates_incomplete'])
  })

  it('datas em formatos comuns e valores com milhar', () => {
    expect(normalizeDate('20/12', TODAY)).toBe('2026-12-20')
    expect(normalizeDate('5 de janeiro', TODAY)).toBe('2027-01-05')
    expect(normalizeDate('2026-02-30', TODAY)).toBeUndefined()
    expect(parseAmount('1.200')).toBe(1200)
    expect(parseAmount('1,200')).toBe(1200)
    expect(parseAmount('350,50')).toBe(350.5)
  })

  it('sem destino = pergunta para onde (nada é buscado)', () => {
    const n = normalizeAirbnbQuery({}, { today: TODAY, text: 'quero uma hospedagem barata' })
    expect(n).toEqual({ ok: false, error: 'missing_place', lang: 'pt' })
  })

  it('texto do pedido completa só o que faltou', () => {
    expect(extractFromText('4 pessoas sendo 2 crianças, entre R$ 200 e R$ 400, com cachorro')).toMatchObject({ adults: 2, children: 2, pets: 1, price_min: '200', price_max: '400', currency: 'BRL' })
    const n = normalizeAirbnbQuery({ place: 'Gramado', adults: 3 }, { today: TODAY, text: '2 adultos' })
    expect(n.ok && n.query.adults).toBe(3)
  })

  it('caracteres que quebrariam o caminho viram espaço', () => {
    expect(buildAirbnbSearchUrl(q({ place: 'São Paulo/SP?x=1#a' }))).toMatch(/^https:\/\/www\.airbnb\.com\.br\/s\/S%C3%A3o-Paulo-SP-x%3D1-a\/homes$/)
  })
})

describe('robots.txt', () => {
  it('a página de resultados /s/<lugar>/homes é proibida no grupo "*"', () => {
    expect(robotsAllows(ROBOTS, '/s/Florian%C3%B3polis--SC/homes?checkin=2026-12-20')).toBe(false)
    expect(robotsAllows(ROBOTS, '/s/Rio/homes')).toBe(false)
    expect(robotsAllows(ROBOTS, '/rooms/123')).toBe(true)
    expect(robotsAllows(ROBOTS, '/rooms/123/photos')).toBe(false)
    expect(robotsAllows(ROBOTS, '/calendar/ical/x')).toBe(true)
  })

  it('grupo com o nome do agente vence o "*"', () => {
    expect(robotsAllows(ROBOTS, '/rooms/1', 'GPTBot')).toBe(false)
    expect(robotsAllows(`User-agent: VertalBot\nAllow: /s/\n\nUser-agent: *\nDisallow: /s/*/*`, '/s/Rio/homes')).toBe(true)
    expect(robotsAllows('', '/s/Rio/homes')).toBe(true)
  })
})

const SEARCH_MD = `
Over 1,000 places in Florianópolis

[![Image 1: Casa com piscina](https://a0.muscache.com/im/pictures/aaa.jpg)](https://www.airbnb.com.br/rooms/111111111?adults=2)
[Casa com piscina perto da praia](https://www.airbnb.com.br/rooms/111111111?adults=2)
Casa inteira · 3 quartos
4,92 (128)
R$ 540 noite · R$ 3.780 no total

[![Image 2](https://a0.muscache.com/im/pictures/bbb.jpg)](https://www.airbnb.com.br/rooms/222222222)
[Apartamento na Lagoa](https://www.airbnb.com.br/rooms/222222222)
★4.8
R$ 310 / noite

[Studio sem foto](https://www.airbnb.com.br/rooms/333333333)
`

describe('páginas lidas → hospedagens', () => {
  it('página de resultados do Airbnb: nome, preço e total como mostrados, nota, foto', () => {
    const l = parseAirbnbSearchMarkdown(SEARCH_MD, q({ checkin: '2026-12-20', checkout: '2026-12-27', adults: 2 }))
    expect(l).toHaveLength(3)
    expect(l[0]).toMatchObject({
      id: '111111111',
      name: 'Casa com piscina perto da praia',
      price: 'R$ 540 noite',
      total: 'R$ 3.780 no total',
      rating: '4.92',
      reviews: 128,
      photo: 'https://a0.muscache.com/im/pictures/aaa.jpg',
      url: 'https://www.airbnb.com.br/rooms/111111111?check_in=2026-12-20&check_out=2026-12-27&adults=2',
    })
    expect(l[1]).toMatchObject({ id: '222222222', name: 'Apartamento na Lagoa', price: 'R$ 310 noite', rating: '4.8', photo: 'https://a0.muscache.com/im/pictures/bbb.jpg' })
    expect(l[2].price).toBeUndefined()
    expect(l[2].photo).toBeUndefined()
  })

  it('no máximo 6', () => {
    const md = Array.from({ length: 9 }, (_, i) => `[Lugar ${i + 1}](https://www.airbnb.com/rooms/${100000 + i})`).join('\n\n')
    expect(parseAirbnbSearchMarkdown(md, q())).toHaveLength(6)
  })

  it('buscador: só anúncios airbnb.*/rooms/<id>, sem preço', () => {
    const ddg = [
      '## [Condo in Florianópolis · ★4.93 · 2 bedrooms - Airbnb](https://duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.airbnb.com%2Frooms%2F555555555&rut=x)',
      '[Entire condo hosted by Ana. Pool, wifi and parking near the beach in Florianópolis.](https://duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.airbnb.com%2Frooms%2F555555555)',
      '',
      '## [Florianópolis Vacation Rentals - Airbnb](https://duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.airbnb.com%2Fflorianopolis-brazil%2Fstays)',
      '[Find and book unique accommodations on Airbnb in Florianópolis today.](https://duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.airbnb.com%2Fflorianopolis-brazil%2Fstays)',
    ].join('\n')
    const l = parseAirbnbWebIndex(ddg, q({ lang: 'en' }))
    expect(l).toHaveLength(1)
    expect(l[0]).toMatchObject({ id: '555555555', name: 'Condo in Florianópolis · ★4.93 · 2 bedrooms', rating: '4.93', url: 'https://www.airbnb.com/rooms/555555555' })
    expect(l[0].price).toBeUndefined()
    expect(airbnbWebIndexQuery(q({ roomType: 'entire' }))).toBe('site:airbnb.com rooms Florianópolis, SC casa inteira')
  })
})

// ─── Servidor com fakes ──────────────────────────────────────────────────────

function fakeDeps(over: Partial<AirbnbServerDeps> & { robots?: string | null; pages?: Record<string, string | null> } = {}) {
  const calls = { fetchText: [] as string[], read: [] as string[], charge: [] as string[], refund: [] as string[], cacheSet: [] as string[] }
  const cache = new Map<string, string>()
  const deps: AirbnbServerDeps = {
    cfg: airbnbConfig({ VERTAL_AIRBNB_ENABLED: 'true' }),
    today: TODAY,
    fetchText: async (url) => { calls.fetchText.push(url); return over.robots === null ? null : { status: 200, text: over.robots ?? ROBOTS } },
    readMarkdown: async (url) => {
      calls.read.push(url)
      const pages = over.pages ?? {}
      for (const [k, v] of Object.entries(pages)) if (url.includes(k)) return v
      return null
    },
    cacheGet: async (k) => cache.get(k) ?? null,
    cacheSet: async (k, v) => { calls.cacheSet.push(k); cache.set(k, v) },
    rateLimit: async () => true,
    charge: async (_u, _c, key) => { calls.charge.push(key); return { ok: true, charged: true, key } },
    refund: async (_u, _c, key) => { calls.refund.push(key) },
    hash: async (s) => `${s.length}-${s.slice(-16).replace(/\W/g, '')}`,
    now: () => 1_765_000_000_000,
    ...over,
  }
  return { deps, calls, cache }
}

const ACTION = { action: { tool: 'airbnb_search', place: 'Florianópolis, SC', checkin: '2026-12-20', checkout: '2026-12-27', adults: 2 } }
const DDG_MD = '## [Casa no Campeche · ★4.9 - Airbnb](https://duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.airbnb.com.br%2Frooms%2F777777777)\n[Casa inteira com quintal no Campeche, perto da praia.](https://duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.airbnb.com.br%2Frooms%2F777777777)'

describe('servidor: uma página por pedido, cache, cobrança e estorno', () => {
  it('fora da flag/allowlist → 404 sem rede', async () => {
    const { deps, calls } = fakeDeps({ cfg: airbnbConfig({}) })
    expect((await runAirbnbSearch(deps, LAERCIO, ACTION)).status).toBe(404)
    expect(calls.read).toHaveLength(0)
  })

  it('modo link: só o link, sem rede, sem crédito', async () => {
    const { deps, calls } = fakeDeps({ cfg: airbnbConfig({ VERTAL_AIRBNB_ENABLED: 'true', VERTAL_AIRBNB_MODE: 'link' }) })
    const r = await runAirbnbSearch(deps, LAERCIO, ACTION)
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ ok: true, mode: 'link', source: 'none', listings: [], credits: 0, note: AIRBNB_TEXT.pt.linkOnly })
    expect(String(r.body.url)).toContain('/s/Florian%C3%B3polis--SC/homes?checkin=2026-12-20')
    expect(calls.fetchText).toHaveLength(0)
    expect(calls.read).toHaveLength(0)
    expect(calls.charge).toHaveLength(0)
  })

  it('robots.txt proíbe /s/*/* → NÃO lê o Airbnb; lê UMA página do buscador e cobra 1 crédito', async () => {
    const { deps, calls } = fakeDeps({ pages: { 'duckduckgo.com': DDG_MD } })
    const r = await runAirbnbSearch(deps, LAERCIO, ACTION)
    expect(calls.fetchText).toEqual(['https://www.airbnb.com.br/robots.txt'])
    expect(calls.read).toHaveLength(1)
    expect(calls.read[0]).toMatch(/^https:\/\/html\.duckduckgo\.com\/html\//)
    expect(calls.read.some((u) => u.includes('airbnb.com.br/s/'))).toBe(false)
    expect(r.body).toMatchObject({ source: 'web', credits: 1, note: AIRBNB_TEXT.pt.fromWeb })
    expect((r.body.listings as unknown[]).length).toBe(1)
    expect(calls.charge).toHaveLength(1)
    expect(calls.refund).toHaveLength(0)
  })

  it('robots.txt liberando o caminho → lê a página do Airbnb (uma só)', async () => {
    const { deps, calls } = fakeDeps({ robots: 'User-agent: *\nAllow: /', pages: { 'airbnb.com.br/s/': SEARCH_MD } })
    const r = await runAirbnbSearch(deps, LAERCIO, ACTION)
    expect(calls.read).toHaveLength(1)
    expect(r.body).toMatchObject({ source: 'airbnb', credits: 1, note: AIRBNB_TEXT.pt.fromAirbnb })
    expect((r.body.listings as Array<{ price?: string }>)[0].price).toBe('R$ 540 noite')
  })

  it('sem robots.txt legível = falha fechada (não lê o Airbnb)', async () => {
    const { deps, calls } = fakeDeps({ robots: null, pages: { 'duckduckgo.com': DDG_MD } })
    await runAirbnbSearch(deps, LAERCIO, ACTION)
    expect(calls.read.every((u) => !u.includes('airbnb.com.br/s/'))).toBe(true)
  })

  it('página não lida → só o link, crédito devolvido', async () => {
    const { deps, calls } = fakeDeps({ pages: {} })
    const r = await runAirbnbSearch(deps, LAERCIO, ACTION)
    expect(r.body).toMatchObject({ ok: true, source: 'none', credits: 0, note: AIRBNB_TEXT.pt.unreadable })
    expect(calls.charge).toHaveLength(1)
    expect(calls.refund).toEqual(calls.charge)
  })

  it('página sem anúncios → só o link, crédito devolvido', async () => {
    const { deps, calls } = fakeDeps({ pages: { 'duckduckgo.com': '## [Nada aqui](https://duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com)' } })
    const r = await runAirbnbSearch(deps, LAERCIO, ACTION)
    expect(r.body).toMatchObject({ source: 'none', note: AIRBNB_TEXT.pt.noResults })
    expect(calls.refund).toHaveLength(1)
  })

  it('sem saldo → só o link com o aviso, sem ler nada', async () => {
    const { deps, calls } = fakeDeps({ charge: async () => ({ ok: false, charged: false, insufficient: true }) })
    const r = await runAirbnbSearch(deps, LAERCIO, ACTION)
    expect(r.body.note).toContain(AIRBNB_TEXT.pt.noCredits)
    expect(calls.read).toHaveLength(0)
  })

  it('limite estourado → só o link, sem ler nem cobrar', async () => {
    const { deps, calls } = fakeDeps({ rateLimit: async () => false })
    const r = await runAirbnbSearch(deps, LAERCIO, ACTION)
    expect(r.body.note).toContain(AIRBNB_TEXT.pt.busy)
    expect(calls.read).toHaveLength(0)
    expect(calls.charge).toHaveLength(0)
  })

  it('mesma busca de novo → cache, sem nova leitura e sem nova cobrança', async () => {
    const { deps, calls } = fakeDeps({ pages: { 'duckduckgo.com': DDG_MD } })
    await runAirbnbSearch(deps, LAERCIO, ACTION)
    const again = await runAirbnbSearch(deps, LAERCIO, ACTION)
    expect(again.body).toMatchObject({ cached: true, credits: 0, source: 'web' })
    expect(calls.read).toHaveLength(1)
    expect(calls.charge).toHaveLength(1)
  })

  it('preço 0 = nunca cobra; admin/replay (charged=false) = nada a estornar', async () => {
    const free = fakeDeps({ cfg: airbnbConfig({ VERTAL_AIRBNB_ENABLED: 'true', VERTAL_AIRBNB_CREDITS: '0' }), pages: {} })
    await runAirbnbSearch(free.deps, LAERCIO, ACTION)
    expect(free.calls.charge).toHaveLength(0)
    const admin = fakeDeps({ charge: async () => ({ ok: true, charged: false }), pages: {} })
    await runAirbnbSearch(admin.deps, LAERCIO, ACTION)
    expect(admin.calls.refund).toHaveLength(0)
  })

  it('sem destino → missing_place no idioma do pedido', async () => {
    const { deps } = fakeDeps()
    const r = await runAirbnbSearch(deps, LAERCIO, { action: { tool: 'airbnb_search' }, text: 'find me a cheap place to stay for the weekend' })
    expect(r.body).toEqual({ ok: false, error: 'missing_place', lang: 'en', note: AIRBNB_TEXT.en.missingPlace })
  })

  it('sem datas: a nota pede as datas para mostrar o preço final', async () => {
    const { deps } = fakeDeps({ cfg: airbnbConfig({ VERTAL_AIRBNB_ENABLED: 'true', VERTAL_AIRBNB_MODE: 'link' }) })
    const r = await runAirbnbSearch(deps, LAERCIO, { action: { place: 'Paraty' } })
    expect(r.body.note).toContain(AIRBNB_TEXT.pt.datesMissing)
  })
})

describe('agente do Vertal Chat', () => {
  it('ação válida só com destino; campos limpos', () => {
    expect(parseAirbnbAction({ tool: 'airbnb_search' })).toBeNull()
    expect(parseAgentAction({ tool: 'airbnb_search', place: 'Gramado, RS', adults: '4', price_max: 'R$ 300', amenities: ['wifi', 'estacionamento'], pets: true })).toEqual({
      tool: 'airbnb_search', place: 'Gramado, RS', adults: 4, price_max: 300, pets: 1, amenities: ['wifi', 'estacionamento'],
    })
  })

  it('pedido de hospedagem liga a ferramenta; conversa comum não', () => {
    expect(wantsAirbnb(['acha uma hospedagem em Ubatuba pro feriado'])).toBe(true)
    expect(wantsAirbnb(['find me a place to stay in Lisbon'])).toBe(true)
    expect(wantsAirbnb(['busca alojamiento en Cancún'])).toBe(true)
    expect(wantsAirbnb(['tem Airbnb barato em Paraty?'])).toBe(true)
    expect(wantsAirbnb(['cria um app de tarefas'])).toBe(false)
    expect(wantsAirbnb(['stay focused and write the doc'])).toBe(false)
  })

  it('prompt igual ao de antes sem a flag; com ela, ferramenta + regras', () => {
    const off = buildAgentSystemPrompt({ secretNames: [] })
    expect(off).not.toContain('airbnb_search')
    const on = buildAgentSystemPrompt({ secretNames: [], airbnb: true })
    expect(on).toContain(AIRBNB_TOOL_PROMPT)
    expect(on).toContain('Nunca invente preço')
    expect(TOOL_COSTS.airbnb_search).toMatch(/1 crédito/)
  })
})
