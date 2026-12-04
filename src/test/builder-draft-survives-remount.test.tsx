/**
 * Bug (Laércio, 2026-12-04, sequência do #408): no /builder (VERTAL FLOW AI), se a tela remontava ou a página
 * recarregava ANTES do primeiro salvar, a conversa e o código sumiam (builder vazio). Pior: o pedido inicial
 * (location.state.initialPrompt) podia ser enviado de novo, gastando outra geração.
 * Conserto (src/lib/builderDraft.ts + linhas BUILDER_DRAFT em BuilderPage.tsx): a aba guarda o rascunho
 * (mensagens, código e a resposta que estava chegando) e reabre igual; ao salvar, o roteador vai para
 * /builder/<id> sem recarregar do banco nem perder as mensagens.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, act, cleanup, renderHook } from '@testing-library/react'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom'
import {
  BUILDER_DRAFT_INTERRUPTED,
  builderDraftKey,
  mergeSavedWithDraft,
  moveBuilderDraftToProject,
  readBuilderDraft,
  readNewBuilderDraft,
  useBuilderDraftPersistence,
  writeBuilderDraft,
} from '@/lib/builderDraft'

// ---- mocks: só o necessário para montar o BuilderPage sem rede ----
const streamChat = vi.fn()
vi.mock('@/lib/streamChat', () => ({ streamChat: (o: unknown) => streamChat(o), streamClone: vi.fn() }))

const insertSingle = vi.fn()
const loadSingle = vi.fn()
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({
      insert: () => ({ select: () => ({ single: () => insertSingle() }) }),
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
      select: () => ({ eq: () => ({ single: () => loadSingle() }) }),
    }),
    functions: { invoke: vi.fn() },
  },
}))
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u-1' }, isAdmin: false }) }))
vi.mock('@/hooks/useSubscription', () => ({
  useSubscription: () => ({ subscription: { is_active: true, plan: 'pro' }, canEdit: true, editsRemaining: 10, incrementEdit: vi.fn() }),
}))
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }))
vi.mock('@/components/branding/AnimatedLogo', () => ({ default: () => null }))
vi.mock('@/components/builder/TemplateGallery', () => ({ default: () => null }))
vi.mock('@/components/landing/PromptAttachMenu', () => ({ default: () => null }))
vi.mock('@/components/builder/BuilderToolbar', () => ({ default: () => null }))
vi.mock('@/components/builder/CloneDialog', () => ({ default: () => null }))
vi.mock('@/components/builder/AILoadingAnimation', () => ({ default: () => null, detectLanguage: () => 'pt' }))
vi.mock('@/components/builder/FilePreview', () => ({ default: () => null }))
vi.mock('@/components/builder/KuboFlowSelector', () => ({ default: () => null, autoDetectMode: () => 'flow' }))
vi.mock('@/components/builder/PreviewAuditPanel', () => ({ default: () => null }))
vi.mock('@/components/builder/PreviewFrame', () => ({ default: () => null }))
vi.mock('@/components/runway/RunwayDialog', () => ({ default: () => null }))
vi.mock('@/components/vertal-growth/VertalGrowthEntryButton', () => ({ VertalGrowthEntryButton: () => null }))
vi.mock('@/lib/vertalCrm/builderShortcut', () => ({ useVertalCrmGrowthShortcut: () => () => false }))
vi.mock('@/lib/iframePreview', () => ({ subscribePreviewLogs: () => () => {} }))
vi.mock('@/lib/planAccess', () => ({ clampBuilderMode: (m: string) => m }))
vi.mock('@/lib/fileUpload', () => ({ uploadFile: vi.fn(), validateFile: () => null, getAllAllowedTypes: () => [] }))
vi.mock('@/components/builder/chat/BuilderChat', () => ({
  default: ({ messages, error }: { messages: { role: string; content: string }[]; error: string | null }) => (
    <div data-testid="chat">
      {messages.map((m, i) => <p key={i} data-role={m.role}>{m.content}</p>)}
      {error && <p data-testid="turn-error">{error}</p>}
    </div>
  ),
}))

import BuilderPage from '@/pages/BuilderPage'

const PROMPT = 'cria um site de padaria'
const HTML = '```html\n<!DOCTYPE html><html><body>Padaria</body></html>\n```'

function Probe() {
  const loc = useLocation()
  return <span data-testid="path">{loc.pathname}</span>
}

function mountBuilder(entries: Parameters<typeof MemoryRouter>[0]['initialEntries'], initialIndex?: number) {
  return render(
    <MemoryRouter initialEntries={entries} initialIndex={initialIndex}>
      <Routes>
        <Route path="/builder" element={<BuilderPage />} />
        <Route path="/builder/:projectId" element={<BuilderPage />} />
        <Route path="*" element={null} />
      </Routes>
      <Probe />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  cleanup()
  sessionStorage.clear()
  streamChat.mockReset()
  insertSingle.mockReset()
  loadSingle.mockReset()
})

describe('/builder: rascunho não salvo sobrevive a remontar/recarregar', () => {
  it('remonta no meio da resposta: mesma conversa, texto parcial na tela, pedido inicial NÃO é reenviado', async () => {
    streamChat.mockImplementation((o: { onDelta: (c: string) => void }) => {
      o.onDelta('Vou criar o site da padaria')
      return new Promise(() => {}) // a resposta ainda está chegando
    })
    const first = mountBuilder([{ pathname: '/builder', state: { initialPrompt: PROMPT } }])
    await waitFor(() => expect(streamChat).toHaveBeenCalledTimes(1))
    await screen.findByText('Vou criar o site da padaria')

    first.unmount() // a tela remonta (ou a página recarrega) antes do primeiro salvar
    expect(readBuilderDraft(null)?.interrupted).toBe(true)

    mountBuilder([{ pathname: '/builder', state: { initialPrompt: PROMPT } }])
    expect(await screen.findByText(PROMPT)).toBeTruthy()
    expect(screen.getByText('Vou criar o site da padaria')).toBeTruthy()
    expect(screen.getByTestId('turn-error').textContent).toBe(BUILDER_DRAFT_INTERRUPTED)
    await new Promise((r) => setTimeout(r, 200)) // o envio do pedido inicial esperaria 100 ms
    expect(streamChat).toHaveBeenCalledTimes(1) // não gastou outra geração
  })

  it('"Novo projeto" (outra entrada do histórico) começa vazio', async () => {
    writeBuilderDraft({ projectId: null, locationKey: 'outra-entrada', messages: [{ role: 'user', content: 'antigo' }], generatedCode: '', interrupted: false })
    mountBuilder(['/dashboard', '/builder'], 1)
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.queryByText('antigo')).toBeNull()
  })

  it('primeiro salvar: vai para /builder/<id> sem recarregar do banco e sem perder mensagens', async () => {
    insertSingle.mockResolvedValue({ data: { id: 'p-1' }, error: null })
    streamChat.mockImplementation((o: { onDelta: (c: string) => void; onDone: () => void }) => {
      o.onDelta(`Pronto!\n${HTML}`)
      return new Promise<void>((r) => setTimeout(() => { o.onDone(); r() }, 20))
    })
    mountBuilder([{ pathname: '/builder', state: { initialPrompt: PROMPT } }])
    await waitFor(() => expect(screen.getByTestId('path').textContent).toBe('/builder/p-1'))
    expect(loadSingle).not.toHaveBeenCalled()
    expect(screen.getByText(PROMPT)).toBeTruthy()
    await waitFor(() => expect(readBuilderDraft('p-1')?.messages.length).toBe(2))
    expect(readBuilderDraft(null)).toBeNull()
  })

  it('/builder/<id> recarregado no meio da resposta: mostra o que já tinha chegado', async () => {
    const saved = [{ role: 'user' as const, content: PROMPT }, { role: 'assistant' as const, content: HTML }]
    loadSingle.mockResolvedValue({ data: { id: 'p-2', title: 't', generated_code: '<html></html>', messages: saved }, error: null })
    writeBuilderDraft({ projectId: 'p-2', messages: [...saved, { role: 'user', content: 'muda a cor' }, { role: 'assistant', content: 'Mudando a cor para' }], generatedCode: '<html></html>', interrupted: true })
    mountBuilder(['/builder/p-2'])
    expect(await screen.findByText('Mudando a cor para')).toBeTruthy()
    expect(screen.getByTestId('turn-error').textContent).toBe(BUILDER_DRAFT_INTERRUPTED)
  })
})

describe('builderDraft (unidade)', () => {
  it('lê só o rascunho da mesma entrada e do mesmo usuário; ignora vencido', () => {
    const now = 1_000_000
    writeBuilderDraft({ projectId: null, locationKey: 'k1', userId: 'u-1', messages: [{ role: 'user', content: 'oi' }], generatedCode: '', interrupted: false }, sessionStorage, now)
    expect(readNewBuilderDraft('k1', 'u-1', sessionStorage, now)?.messages[0].content).toBe('oi')
    expect(readNewBuilderDraft('k2', 'u-1', sessionStorage, now)).toBeNull()
    expect(readNewBuilderDraft('k1', 'u-2', sessionStorage, now)).toBeNull()
    expect(readNewBuilderDraft('k1', 'u-1', sessionStorage, now + 25 * 60 * 60 * 1000)).toBeNull()
  })

  it('salvar move o rascunho para o id; o banco manda quando tem tudo', () => {
    writeBuilderDraft({ projectId: null, locationKey: 'k1', messages: [{ role: 'user', content: 'oi' }], generatedCode: '<p>', interrupted: false })
    moveBuilderDraftToProject('p-9')
    expect(sessionStorage.getItem(builderDraftKey(null))).toBeNull()
    expect(readBuilderDraft('p-9')?.projectId).toBe('p-9')
    const same = mergeSavedWithDraft('p-9', { messages: [{ role: 'user', content: 'oi' }], generatedCode: '<db>' })
    expect(same).toEqual({ messages: [{ role: 'user', content: 'oi' }], generatedCode: '<db>', interrupted: false, fromDraft: false })
  })

  it('cota cheia: guarda pelo menos a conversa', () => {
    const calls: string[] = []
    const store = {
      getItem: () => null,
      removeItem: () => {},
      setItem: (_k: string, v: string) => { calls.push(v); if (calls.length === 1) throw new Error('QuotaExceededError') },
    }
    writeBuilderDraft({ projectId: null, messages: [{ role: 'user', content: 'oi' }], generatedCode: 'x'.repeat(10), interrupted: false }, store)
    expect(JSON.parse(calls[1]).generatedCode).toBe('')
  })

  it('o hook grava na hora ao sair da página (recarga forçada no meio da resposta)', () => {
    const { rerender } = renderHook((p: { text: string }) =>
      useBuilderDraftPersistence({ projectId: null, locationKey: 'k1', messages: [{ role: 'user', content: 'oi' }, { role: 'assistant', content: p.text }], generatedCode: '', isLoading: true }),
      { initialProps: { text: 'Vou' } })
    rerender({ text: 'Vou criar' })
    act(() => { window.dispatchEvent(new Event('pagehide')) })
    const d = readBuilderDraft(null)
    expect(d?.messages[1].content).toBe('Vou criar')
    expect(d?.interrupted).toBe(true)
  })
})
