// LOUCA → navegador na nuvem (VERTAL_LOUCA_NAVIGATOR_*, desligado; lista vazia = só a conta do Laércio).
// Flag, detecção do pedido de navegar, falas dela, ação "louca" (passagem sem chamar o modelo, só quando a tela mostra
// o cartão), cartão do Vertal Navigator (o mesmo do Vibe Code) e o cartão rodando que vira "cancelado" ao recarregar.
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: { getSession: vi.fn(async () => ({ data: { session: { access_token: 'tok' } } })) },
    functions: { invoke: vi.fn() },
    from: vi.fn(),
  },
}))

import { expandLoucaEnv, LOUCA_DEFAULT_USER_IDS } from '../../supabase/functions/_shared/louca/config'
import { handleLouca, type LoucaLlm } from '../../supabase/functions/_shared/louca/handler'
import {
  isLoucaNavigatorEnabled, loucaAskLang, loucaBrowseAsk, loucaBrowseLang, loucaBrowseLine, loucaBrowseUrl,
} from '../../supabase/functions/_shared/louca/navigator'
import { reviveVibe, type LoucaChatMsg } from '@/lib/louca/client'
import { loucaNavCard, loucaRunNavigator } from '@/lib/louca/navigator'

const OWNER = LOUCA_DEFAULT_USER_IDS[0]
const OTHER = '2bb58736-8346-4589-8885-9c2ffac668d6'
const cfg = (o: Record<string, unknown>) => expandLoucaEnv({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_LOUCA_ENABLED: 'true', ...o }) })
const ON = { VERTAL_LOUCA_NAVIGATOR_ENABLED: 'true' }

describe('flag VERTAL_LOUCA_NAVIGATOR_*', () => {
  it('desligada por padrão, falha fechada', () => {
    expect(isLoucaNavigatorEnabled(cfg({}), OWNER)).toBe(false)
    expect(isLoucaNavigatorEnabled(cfg(ON), null)).toBe(false)
    expect(isLoucaNavigatorEnabled(expandLoucaEnv({ VERTAL_GPU_CONFIG: JSON.stringify(ON) }), OWNER)).toBe(false)
  })
  it('lista vazia = só a conta do Laércio; "*" = todos que a LOUCA libera', () => {
    expect(isLoucaNavigatorEnabled(cfg(ON), OWNER)).toBe(true)
    expect(isLoucaNavigatorEnabled(cfg(ON), OTHER)).toBe(false)
    const all = cfg({ ...ON, VERTAL_LOUCA_USER_IDS: '*', VERTAL_LOUCA_NAVIGATOR_USER_IDS: '*' })
    expect(isLoucaNavigatorEnabled(all, OTHER)).toBe(true)
  })
})

describe('detecção do pedido de navegar', () => {
  it.each([
    ['/navegar abra example.com e leia o título', 'https://example.com'],
    ['Abra example.com e me diga o título da página', 'https://example.com'],
    ['open https://en.wikipedia.org/wiki/Brazil and read the first line', 'https://en.wikipedia.org/wiki/Brazil'],
    ['entre no site da receita federal e veja o horário', undefined],
  ])('navega: %s', (t, url) => {
    const r = loucaBrowseAsk(t)
    expect(r).not.toBeNull()
    expect(r?.url).toBe(url)
  })
  it.each([
    'qual a diferença entre vertal.dev e lovable.dev?', 'crie um site para minha padaria', 'me zoa um pouquinho',
    'meu email é fulano@gmail.com', '/navegar', 'João 3:16',
  ])('não navega: %s', (t) => expect(loucaBrowseAsk(t)).toBeNull())
  it('url e idioma do pedido', () => {
    expect(loucaBrowseUrl('veja example.com.')).toBe('https://example.com')
    expect(loucaAskLang('open example.com and tell me the title')).toBe('en')
    expect(loucaBrowseLang('example.com', 'es-ES')).toBe('es')
    expect(loucaBrowseLang('Abra example.com e me diga o título', 'en-US')).toBe('pt')
  })
  it('falas por modo e idioma', () => {
    expect(loucaBrowseLine('professional', 'pt')).toBe('Entendido. Abrindo o navegador na nuvem; acompanhe ao vivo abaixo.')
    expect(loucaBrowseLine('angel', 'en')).toMatch(/sweetheart/)
    expect(loucaBrowseLine('???', 'es')).toMatch(/navegador/)
  })
})

describe('ação "louca" com o navegador', () => {
  const llm: LoucaLlm = vi.fn(async () => ({ content: 'resposta do modelo' }))
  const msg = (content: string) => [{ role: 'user', content }]
  it('com a flag e a tela que mostra o cartão: passagem sem chamar o modelo', async () => {
    const r = await handleLouca({ op: 'chat', messages: msg('Abra example.com e me diga o título'), mode: 'professional', navigator: true }, { env: cfg(ON), userId: OWNER, llm, random: () => 0 })
    expect(r.status).toBe(200)
    expect(r.body.navigator).toEqual({ task: 'Abra example.com e me diga o título', url: 'https://example.com', lang: 'pt' })
    expect(r.body.reply).toMatch(/^Entendido\./)
    expect(llm).not.toHaveBeenCalled()
  })
  it('status anuncia o navegador só com a flag', async () => {
    expect((await handleLouca({ op: 'status' }, { env: cfg(ON), userId: OWNER, llm })).body.navigator).toBe(true)
    expect((await handleLouca({ op: 'status' }, { env: cfg({}), userId: OWNER, llm })).body.navigator).toBeUndefined()
  })
  it('sem navigator:true (app próprio pelo proxy), sem a flag, outra conta ou crise: conversa normal', async () => {
    for (const [body, env, uid] of [
      [{ op: 'chat', messages: msg('Abra example.com e me diga o título') }, cfg(ON), OWNER],
      [{ op: 'chat', messages: msg('Abra example.com e me diga o título'), navigator: true }, cfg({}), OWNER],
      [{ op: 'chat', messages: msg('Abra example.com e me diga o título'), navigator: true }, cfg({ ...ON, VERTAL_LOUCA_USER_IDS: `${OWNER},${OTHER}` }), OTHER],
    ] as const) {
      const r = await handleLouca(body as Record<string, unknown>, { env, userId: uid, llm: async () => ({ content: 'oi' }), random: () => 0 })
      expect(r.body.navigator).toBeUndefined()
      expect(r.body.reply).toBe('oi')
    }
  })
  it('pedido de construir continua indo para o Vibe Code', async () => {
    const r = await handleLouca({ op: 'chat', messages: msg('Cria um site para minha padaria'), navigator: true }, {
      env: cfg({ ...ON, VERTAL_LOUCA_VIBECODE_ENABLED: 'true' }), userId: OWNER, llm, random: () => 0,
    })
    expect(r.body.navigator).toBeUndefined()
    expect(r.body.handoff).toBeTruthy()
  })
})

describe('cartão do Vertal Navigator na LOUCA', () => {
  it('roda a tarefa com o navegador de sempre e guarda a resposta no cartão', async () => {
    const seen: string[] = []
    const run = vi.fn(async (_t: string, _u?: string, opts?: { onStart?: (t: { id: string }) => void }) => {
      opts?.onStart?.({ id: 'task-1' } as never)
      return { ok: true, message: 'O título é "Example Domain".', steps: 3, url: 'https://example.com/' }
    })
    const c = await loucaRunNavigator({ task: 'Abra example.com', url: 'https://example.com', lang: 'pt' }, (x) => seen.push(x.state), { run: run as never })
    expect(run).toHaveBeenCalledWith('Abra example.com', 'https://example.com', expect.objectContaining({ origin: 'louca' }))
    expect(c.state).toBe('done')
    expect(c.answer).toBe('O título é "Example Domain".')
    expect(c.finalUrl).toBe('https://example.com/')
    expect(seen[0]).toBe('running')
  })
  it('falha vira cartão "failed" com a mensagem', async () => {
    const c = await loucaRunNavigator({ task: 'x site', lang: 'pt' }, () => {}, { run: (async () => { throw new Error('Créditos insuficientes') }) as never })
    expect(c.state).toBe('failed')
    expect(c.answer).toBe('Créditos insuficientes')
  })
  it('cartão rodando quando a página fechou vira "cancelado" ao recarregar', () => {
    const m: LoucaChatMsg = { id: '1', role: 'assistant', content: 'x', nav: loucaNavCard({ task: 'Abra example.com', lang: 'pt' }) }
    expect(reviveVibe(m).nav?.state).toBe('cancelled')
  })
})
