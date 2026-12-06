// Conector Airbnb · lado do cliente: ação do chat → cartão, fallback com o link, cartão em Conectores e flag.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const invoke = vi.fn()
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }))

import { airbnbActionLabel, localLinkResult, parseAirbnbResponse, runAirbnbSearchAction } from '@/lib/airbnb/runAirbnb'
import { isAirbnbConnectorEnabled, isAirbnbRedirect } from '@/lib/airbnb/flags'
import { airbnbConnector, withAirbnbConnector } from '@/lib/airbnb/connector'
import { KIND_LABEL, artifactSourceText } from '@/lib/chatAgent/artifacts'

const ACTION = { tool: 'airbnb_search' as const, place: 'Florianópolis, SC', checkin: '2026-12-20', checkout: '2026-12-27', adults: 2 }

describe('resposta do servidor', () => {
  it('aceita só links do Airbnb e fotos do CDN dele; no máximo 6', () => {
    const r = parseAirbnbResponse({
      ok: true,
      lang: 'pt',
      url: 'https://www.airbnb.com.br/s/Florian%C3%B3polis--SC/homes',
      label: 'Florianópolis, SC',
      source: 'airbnb',
      note: 'ok',
      credits: 1,
      listings: [
        { id: '1', name: 'Casa', url: 'https://www.airbnb.com.br/rooms/1', price: 'R$ 300 noite', photo: 'https://a0.muscache.com/im/x.jpg' },
        { id: '2', name: 'Phishing', url: 'https://evil.example/rooms/2' },
        { id: '3', name: 'Foto estranha', url: 'https://www.airbnb.com/rooms/3', photo: 'https://evil.example/x.jpg' },
        ...Array.from({ length: 8 }, (_, i) => ({ id: `x${i}`, name: `L${i}`, url: `https://www.airbnb.com/rooms/9${i}` })),
      ],
    })
    expect(r?.listings).toHaveLength(6)
    expect(r?.listings.map((l) => l.id)).not.toContain('2')
    expect(r?.listings[1].photo).toBeUndefined()
    expect(parseAirbnbResponse({ url: 'https://evil.example/s/x' })).toBeNull()
  })

  it('servidor fora do ar → cartão com o link da busca montado no navegador', () => {
    const r = localLinkResult(ACTION, 'pt', '2026-12-06')
    expect(r?.url).toBe('https://www.airbnb.com.br/s/Florian%C3%B3polis--SC/homes?checkin=2026-12-20&checkout=2026-12-27&adults=2')
    expect(r?.listings).toEqual([])
    expect(r?.mode).toBe('link')
  })
})

describe('ação do chat', () => {
  beforeEach(() => invoke.mockReset())

  it('vira o cartão "stays" e um resumo para o modelo que proíbe inventar preço', async () => {
    invoke.mockResolvedValue({
      data: { ok: true, lang: 'en', url: 'https://www.airbnb.com/s/Lisbon/homes', label: 'Lisbon', source: 'web', listings: [{ id: '5', name: 'Flat', url: 'https://www.airbnb.com/rooms/5' }], note: 'n', credits: 1 },
      error: null,
    })
    const out = await runAirbnbSearchAction({ tool: 'airbnb_search', place: 'Lisbon' }, { newId: () => 'a1', lang: 'en' })
    expect(invoke).toHaveBeenCalledWith('creative-router', expect.objectContaining({ body: expect.objectContaining({ tool: 'airbnb_search' }) }))
    expect(out.artifact).toMatchObject({ id: 'a1', kind: 'stays', title: 'Stays on Airbnb', lang: 'en', source: 'web' })
    expect(out.result.summary).toContain('Nunca invente preço')
    expect(out.needsFollowUp).toBe(true)
  })

  it('erro do servidor → ainda entrega o link (nunca some)', async () => {
    invoke.mockResolvedValue({ data: null, error: new Error('boom') })
    const out = await runAirbnbSearchAction(ACTION, { newId: () => 'a2' })
    expect(out.artifact).toMatchObject({ kind: 'stays', listings: [] })
    expect((out.artifact as { url: string }).url).toMatch(/^https:\/\/www\.airbnb\.com\.br\/s\//)
  })

  it('sem destino → pede o destino ao usuário, sem cartão', async () => {
    invoke.mockResolvedValue({ data: { ok: false, error: 'missing_place', lang: 'pt', note: 'Para onde é a viagem?' }, error: null })
    const out = await runAirbnbSearchAction({ tool: 'airbnb_search', place: 'xx' }, { newId: () => 'a3' })
    expect(out.artifact).toBeUndefined()
    expect(out.result.summary).toContain('Para onde é a viagem?')
  })

  it('rótulo do passo no idioma', () => {
    expect(airbnbActionLabel({ tool: 'airbnb_search', place: 'x', lang: 'es' })).toBe('Buscando alojamientos en Airbnb')
    expect(airbnbActionLabel({ tool: 'airbnb_search', place: 'x' }, 'en')).toBe('Searching stays on Airbnb')
    expect(airbnbActionLabel({ tool: 'airbnb_search', place: 'x' })).toBe('Buscando hospedagens no Airbnb')
  })

  it('artefato no histórico do agente', () => {
    expect(KIND_LABEL.stays).toBe('Hospedagens')
    const text = artifactSourceText({ id: 'a1', kind: 'stays', title: 't', lang: 'pt', url: 'https://www.airbnb.com.br/s/x/homes', label: 'X', source: 'none', listings: [], note: '' })
    expect(text).toContain('https://www.airbnb.com.br/s/x/homes')
  })
})

describe('Conectores e cadastro', () => {
  it('flag do front desligada por padrão', () => {
    expect(isAirbnbConnectorEnabled({})).toBe(false)
    expect(isAirbnbConnectorEnabled({ VITE_VERTAL_AIRBNB: 'true' })).toBe(true)
  })

  it('cartão só com o servidor liberando', () => {
    const list = [{ slug: 'github' }]
    expect(withAirbnbConnector(list, { slug: 'airbnb' }, 'hidden')).toEqual(list)
    expect(withAirbnbConnector(list, { slug: 'airbnb' }, 'checking')).toEqual(list)
    expect(withAirbnbConnector(list, { slug: 'airbnb' }, 'allowed').map((c) => c.slug)).toEqual(['github', 'airbnb'])
    expect(airbnbConnector.logoUrl).toBeUndefined() // sem logo do Airbnb
    expect(airbnbConnector.longDescription).toContain('not affiliated with, sponsored by or endorsed by Airbnb, Inc.')
  })

  it('/auth volta para o Vertal Chat só com a flag, e só para ele', () => {
    const on = { VITE_VERTAL_AIRBNB: 'true' }
    expect(isAirbnbRedirect('/creative/chat', on)).toBe(true)
    expect(isAirbnbRedirect('/creative/chat?x=1', on)).toBe(true)
    expect(isAirbnbRedirect('/creative/chatx', on)).toBe(false)
    expect(isAirbnbRedirect('//evil.com/creative/chat', on)).toBe(false)
    expect(isAirbnbRedirect('/creative/chat', {})).toBe(false)
  })
})
