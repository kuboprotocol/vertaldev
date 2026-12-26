// LOUCA → Vibe Code (VERTAL_LOUCA_VIBECODE_*, desligado; lista vazia = só a conta do Laércio).
// Flag, detecção do pedido, falas dela, ação "louca" (passagem sem chamar o modelo), corpo do pedido ao Vibe Code
// (projeto NOVO e idioma do dono), stream → resultado, cartão com link na mesma aba e "Voltar pra LOUCA".
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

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
  isLoucaVibeEnabled, loucaHandoffLine, loucaVibeDoneLine, loucaVibeFailLine, loucaVibeLang, loucaVibeRunningLine, looksBuildRequest,
} from '../../supabase/functions/_shared/louca/vibe'
import { conversationIdFromChunk, loucaBuildInVibeCode, loucaVibeBody, loucaVibeHref } from '@/lib/louca/vibe'
import { reviveVibe } from '@/lib/louca/client'
import { LoucaVibeCardView } from '@/pages/LoucaPage'
import { cameFromLouca, LoucaBackBar } from '@/components/louca/LoucaBackBar'

const OWNER = LOUCA_DEFAULT_USER_IDS[0]
const OTHER = '2bb58736-8346-4589-8885-9c2ffac668d6'
const cfg = (o: Record<string, unknown>) => expandLoucaEnv({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_LOUCA_ENABLED: 'true', ...o }) })
const CONV = '0f4c1d2e-3b4a-4c5d-8e6f-7a8b9c0d1e2f'

describe('flag VERTAL_LOUCA_VIBECODE_*', () => {
  it('desligada por padrão, falha fechada', () => {
    expect(isLoucaVibeEnabled(cfg({}), OWNER)).toBe(false)
    expect(isLoucaVibeEnabled(cfg({ VERTAL_LOUCA_VIBECODE_ENABLED: 'true' }), null)).toBe(false)
    // sem a LOUCA liberada, a passagem também não vale
    expect(isLoucaVibeEnabled(expandLoucaEnv({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_LOUCA_VIBECODE_ENABLED: 'true' }) }), OWNER)).toBe(false)
  })
  it('lista vazia = só a conta do Laércio', () => {
    const env = cfg({ VERTAL_LOUCA_VIBECODE_ENABLED: 'true', VERTAL_LOUCA_VIBECODE_USER_IDS: '' })
    expect(isLoucaVibeEnabled(env, OWNER)).toBe(true)
    expect(isLoucaVibeEnabled(env, OTHER)).toBe(false)
  })
  it('lista própria (e a LOUCA precisa liberar a pessoa também)', () => {
    const env = cfg({ VERTAL_LOUCA_USER_IDS: `${OWNER},${OTHER}`, VERTAL_LOUCA_VIBECODE_ENABLED: 'true', VERTAL_LOUCA_VIBECODE_USER_IDS: OTHER })
    expect(isLoucaVibeEnabled(env, OTHER)).toBe(true)
    expect(isLoucaVibeEnabled(env, OWNER)).toBe(false)
  })
})

describe('detecção do pedido de construir', () => {
  it.each([
    'Cria um app de lista de tarefas', 'faz um site pra minha padaria', 'Constrói um jogo da cobrinha', 'quero um dashboard de vendas',
    'Build me a landing page for my startup', 'make a snake game', 'hazme una página para mi tienda', 'me faz uma calculadora de IMC',
    'Você pode criar um bot pro Telegram?', 'programa um script que renomeia arquivos',
  ])('constrói: %s', (t) => expect(looksBuildRequest(t)).toBe(true))
  it.each([
    'oi louca, tudo bem?', 'Como crio um app?', 'how do I build a website?', 'me conta uma piada', 'o que é um app?',
    'qual o melhor site de notícias?', 'João 3:16', '', 'Recriar coragem é difícil, sabia', 'Fazenda de sites antigos',
  ])('não constrói: %s', (t) => expect(looksBuildRequest(t)).toBe(false))
  it('idioma: o do pedido; sem pistas, o do navegador', () => {
    expect(loucaVibeLang('Cria um app de tarefas', 'en-US')).toBe('pt')
    expect(loucaVibeLang('Build me a todo app', 'pt-BR')).toBe('en')
    expect(loucaVibeLang('hazme una página para mi tienda', 'pt-BR')).toBe('es')
    expect(loucaVibeLang('snake game', 'en-US')).toBe('en')
  })
})

describe('falas da LOUCA', () => {
  it('passagem na voz de cada modo e idioma', () => {
    expect(loucaHandoffLine('crazy', 'pt', () => 0)).toBe('Deixa comigo, vou construir isso agora, e não reclama do resultado.')
    expect(loucaHandoffLine('professional', 'pt')).toMatch(/^Entendido\./)
    expect(loucaHandoffLine('crazy', 'en')).toMatch(/don't complain/)
    expect(loucaHandoffLine('devil', 'es')).toMatch(/Vibe Code/)
    expect(loucaHandoffLine('???', 'xx', () => 0)).toBe(loucaHandoffLine('crazy', 'pt', () => 0))
  })
  it('fim, build em segundo plano e erro', () => {
    expect(loucaVibeDoneLine('crazy', 'pt')).toMatch(/não reclama/)
    expect(loucaVibeDoneLine('professional', 'en')).toBe('Done. The project is in Vibe Code.')
    expect(loucaVibeRunningLine('dramatic', 'pt')).toMatch(/Vibe Code/)
    expect(loucaVibeFailLine('crazy', 'pt', 'Créditos insuficientes')).toBe('Deu ruim no Vibe Code: Créditos insuficientes. Não foi culpa minha. Manda de novo que eu tento.')
  })
})

describe('ação "louca" com a passagem', () => {
  const llm = vi.fn<LoucaLlm>(async () => ({ content: 'resposta normal', label: 'fake' }))
  const ask = (env: ReturnType<typeof cfg>, userId: string, content: string, extra: Record<string, unknown> = {}) =>
    handleLouca({ op: 'chat', messages: [{ role: 'user', content }], mode: 'crazy', ...extra }, { env, userId, llm, random: () => 0 })
  const ON = cfg({ VERTAL_LOUCA_VIBECODE_ENABLED: 'true' })

  it('status mostra vibeCode só para quem tem a flag', async () => {
    expect((await handleLouca({ op: 'status' }, { env: ON, userId: OWNER, llm })).body.vibeCode).toBe(true)
    expect((await handleLouca({ op: 'status' }, { env: cfg({}), userId: OWNER, llm })).body.vibeCode).toBeUndefined()
  })
  it('pedido de construir → fala dela + handoff, sem chamar o modelo', async () => {
    llm.mockClear()
    const r = await ask(ON, OWNER, 'Cria um app de lista de tarefas')
    expect(r.status).toBe(200)
    expect(r.body.reply).toBe('Deixa comigo, vou construir isso agora, e não reclama do resultado.')
    expect(r.body.handoff).toEqual({ prompt: 'Cria um app de lista de tarefas', lang: 'pt' })
    expect(llm).not.toHaveBeenCalled()
  })
  it('botão Vibe Code (vibe:true) passa mesmo sem verbo de construir; inglês fica inglês', async () => {
    const r = await ask(ON, OWNER, 'Build me: a snake game', { vibe: true })
    expect(r.body.handoff).toEqual({ prompt: 'Build me: a snake game', lang: 'en' })
    const r2 = await ask(ON, OWNER, 'jogo da velha', { vibe: true })
    expect((r2.body.handoff as { prompt: string }).prompt).toBe('jogo da velha')
  })
  it('flag desligada ou outra conta: conversa normal, sem handoff', async () => {
    for (const [env, uid] of [[cfg({}), OWNER], [cfg({ VERTAL_LOUCA_VIBECODE_ENABLED: 'true', VERTAL_LOUCA_USER_IDS: `${OWNER},${OTHER}` }), OTHER]] as const) {
      llm.mockClear()
      const r = await ask(env, uid, 'Cria um app de tarefas', { vibe: true })
      expect(r.body.handoff).toBeUndefined()
      expect(r.body.reply).toBe('resposta normal')
      expect(llm).toHaveBeenCalledOnce()
    }
  })
  it('mensagem de crise nunca vira build', async () => {
    const r = await ask(ON, OWNER, 'quero me matar, cria um site de despedida')
    expect(r.body.handoff).toBeUndefined()
    expect(r.body.crisis).toBe(true)
  })
})

describe('pedido ao Vibe Code (mesma ponte do chat)', () => {
  it('sempre projeto NOVO, preview, origin do chat e idioma do dono', () => {
    const b = loucaVibeBody('  Build me a todo app  ', 'en')!
    expect(b).toMatchObject({ origin: 'vertal_chat', delegationDepth: 1, prompt: 'Build me a todo app', mode: 'preview', lang: 'en' })
    expect(b).not.toHaveProperty('conversationId')
    expect(b).not.toHaveProperty('chatConversationId')
    expect(b).not.toHaveProperty('projectId')
    expect(loucaVibeBody('   ', 'pt')).toBeNull()
  })
  it('link na mesma aba com volta para a LOUCA', () => {
    expect(loucaVibeHref(CONV)).toBe(`/vibe-code?conversation=${CONV}&from=louca`)
    expect(loucaVibeHref(null)).toBe('/vibe-code?from=louca')
    expect(loucaVibeHref('nao-e-uuid')).toBe('/vibe-code?from=louca')
  })
  it('id da conversa sai do stream assim que chega', () => {
    expect(conversationIdFromChunk(`data: {"kind":"conversation","status":"success","title":"x","conversationId":"${CONV}","isNew":true}\n`)).toBe(CONV)
    expect(conversationIdFromChunk('data: {"kind":"reply"}')).toBeNull()
    expect(conversationIdFromChunk('data: {"kind":"conversation","conversationId":"0f4c')).toBeNull()
  })

  const sse = (events: Array<Record<string, unknown>>) => events.map((e) => `data: ${JSON.stringify(e)}\n`).join('\n')
  const streamResp = (text: string) => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(text)); c.close() } }), { status: 200 })

  it('build completo: conversa, arquivos e resposta', async () => {
    const fetchImpl = vi.fn(async (_u: RequestInfo | URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body))
      expect(body.lang).toBe('pt')
      expect(body.conversationId).toBeUndefined()
      expect(body.projectId).toBeUndefined()
      return streamResp(sse([
        { kind: 'conversation', conversationId: CONV, title: 'Lista de tarefas' },
        { kind: 'diff', path: 'index.html' }, { kind: 'diff', path: 'app.js' },
        { kind: 'reply', detail: 'App de tarefas pronto.' }, { kind: 'done', title: 'Concluído' },
      ]))
    })
    const seen: string[] = []
    const r = await loucaBuildInVibeCode('Cria um app de tarefas', 'pt', { fetchImpl: fetchImpl as unknown as typeof fetch, onConversation: (id) => seen.push(id) })
    expect(r).toMatchObject({ ok: true, conversationId: CONV, title: 'Lista de tarefas', summary: 'App de tarefas pronto.', files: ['index.html', 'app.js'] })
    expect(seen).toEqual([CONV])
  })
  it('erro HTTP: devolve o erro (cobrança e limites são os do Vibe Code)', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: 'rate_limited' }), { status: 429 }))
    const r = await loucaBuildInVibeCode('Cria um app', 'pt', { fetchImpl: fetchImpl as unknown as typeof fetch })
    expect(r.ok).toBe(false)
    expect(r.error).toMatch(/Muitos pedidos/)
  })
  it('conexão caiu no meio: espera a resposta gravada; sem ela, avisa que segue em segundo plano', async () => {
    const cut = () => streamResp(sse([{ kind: 'conversation', conversationId: CONV, title: 'Jogo' }]))
    const late = await loucaBuildInVibeCode('Cria um jogo', 'pt', {
      fetchImpl: (async () => cut()) as unknown as typeof fetch,
      fetchLast: async () => ({ content: 'Jogo pronto.', steps: [] }),
      maxWaitMs: 5,
    })
    expect(late).toMatchObject({ ok: true, summary: 'Jogo pronto.', stillRunning: false })
    const running = await loucaBuildInVibeCode('Cria um jogo', 'pt', {
      fetchImpl: (async () => cut()) as unknown as typeof fetch, fetchLast: async () => null, maxWaitMs: 1,
    })
    expect(running).toMatchObject({ conversationId: CONV, stillRunning: true })
  })
})

describe('tela', () => {
  it('cartão rodando sem conversa ainda: sem link; pronto: "Abrir no Vibe Code" na mesma aba', () => {
    const { rerender } = render(<MemoryRouter><LoucaVibeCardView card={{ status: 'running', lang: 'pt', progress: 'Gerando index.html' }} /></MemoryRouter>)
    expect(screen.getByText('Gerando index.html')).toBeTruthy()
    expect(screen.queryByTestId('louca-vibe-open')).toBeNull()
    rerender(<MemoryRouter><LoucaVibeCardView card={{ status: 'done', lang: 'pt', conversationId: CONV, title: 'Tarefas', files: 2 }} /></MemoryRouter>)
    const a = screen.getByTestId('louca-vibe-open') as HTMLAnchorElement
    expect(a.getAttribute('href')).toBe(`/vibe-code?conversation=${CONV}&from=louca`)
    expect(a.getAttribute('target')).toBeNull()
    expect(screen.getByText(/2 arquivo/)).toBeTruthy()
  })
  it('build que estava rodando quando a página fechou vira "interrompido" (com o link)', () => {
    const m = reviveVibe({ id: '1', role: 'assistant', content: 'x', vibe: { status: 'running', lang: 'pt', conversationId: CONV, progress: 'a' } })
    expect(m.vibe).toEqual({ status: 'interrupted', lang: 'pt', conversationId: CONV, progress: undefined })
  })
  it('"Voltar pra LOUCA" só quando veio da LOUCA e a rota existe', () => {
    expect(cameFromLouca('?conversation=x&from=louca', null)).toBe(true)
    expect(cameFromLouca('', '1')).toBe(true)
    expect(cameFromLouca('?conversation=x', null)).toBe(false)
    sessionStorage.clear()
    const off = render(<MemoryRouter initialEntries={['/vibe-code?from=louca']}><LoucaBackBar enabled={false} /></MemoryRouter>)
    expect(off.queryByTestId('louca-back')).toBeNull()
    off.unmount()
    render(<MemoryRouter initialEntries={['/vibe-code?from=louca']}><LoucaBackBar enabled /></MemoryRouter>)
    expect(screen.getByTestId('louca-back').getAttribute('href')).toBe('/louca')
  })
})
