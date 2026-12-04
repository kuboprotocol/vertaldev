/**
 * Rascunho do /builder (VERTAL FLOW AI), guardado na aba (sessionStorage).
 *
 * Antes do primeiro "salvar", a conversa e o código só existiam na memória da tela: se a tela remontava
 * (ou a página recarregava) a pessoa voltava para um builder vazio. Agora cada aba guarda:
 *  - `new`  → o projeto ainda não salvo, preso à entrada do histórico (location.key) onde ele começou.
 *             Voltar/recarregar essa entrada reabre a conversa; "Novo projeto" (outra entrada) começa do zero.
 *  - `<id>` → um projeto já salvo, para não perder a resposta que estava chegando (ou uma resposta só de conversa,
 *             que não grava no banco) quando a página recarrega.
 * Se a página recarregou no meio da resposta, o texto que já tinha chegado continua na tela (`interrupted`).
 * Por aba: outra aba não vê. Nada aqui chama o modelo nem muda prompts/roteamento.
 */
import { useEffect, useRef } from 'react'
import type { Msg } from '@/lib/streamChat'

const PREFIX = 'vertal-builder:draft:v1'
const MAX_AGE_MS = 24 * 60 * 60 * 1000
const WRITE_DELAY_MS = 400

export const BUILDER_DRAFT_INTERRUPTED =
  'A resposta foi interrompida quando a página recarregou. O que já tinha chegado está acima. Envie de novo para continuar.'

export type BuilderDraft = {
  v: 1
  projectId: string | null
  /** Entrada do histórico onde o rascunho não salvo começou (location.key do React Router). */
  locationKey?: string
  userId?: string | null
  messages: Msg[]
  generatedCode: string
  /** A resposta ainda estava chegando na última gravação. */
  interrupted: boolean
  savedAt: number
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

function defaultStore(): Store | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null
  } catch {
    return null // modo privado/bloqueado: o builder funciona, só não lembra
  }
}

export function builderDraftKey(projectId: string | null): string {
  return `${PREFIX}:${projectId || 'new'}`
}

function isMsg(m: unknown): m is Msg {
  return !!m && typeof m === 'object' && ((m as Msg).role === 'user' || (m as Msg).role === 'assistant') && typeof (m as Msg).content === 'string'
}

function parse(raw: string | null, now: number): BuilderDraft | null {
  if (!raw) return null
  try {
    const d = JSON.parse(raw) as BuilderDraft
    if (!d || d.v !== 1 || !Array.isArray(d.messages) || !d.messages.every(isMsg) || d.messages.length === 0) return null
    if (typeof d.savedAt !== 'number' || now - d.savedAt > MAX_AGE_MS) return null
    return { ...d, generatedCode: typeof d.generatedCode === 'string' ? d.generatedCode : '', interrupted: !!d.interrupted }
  } catch {
    return null
  }
}

export function readBuilderDraft(projectId: string | null, store: Store | null = defaultStore(), now = Date.now()): BuilderDraft | null {
  try {
    return parse(store?.getItem(builderDraftKey(projectId)) ?? null, now)
  } catch {
    return null
  }
}

/** Rascunho NÃO salvo desta entrada do histórico (mesma aba, mesma location.key), ou null. */
export function readNewBuilderDraft(locationKey: string | undefined, userId?: string | null, store: Store | null = defaultStore(), now = Date.now()): BuilderDraft | null {
  const d = readBuilderDraft(null, store, now)
  if (!d || d.projectId) return null
  if ((d.locationKey || '') !== (locationKey || '')) return null
  if (userId && d.userId && d.userId !== userId) return null
  return d
}

export function writeBuilderDraft(draft: Omit<BuilderDraft, 'v' | 'savedAt'>, store: Store | null = defaultStore(), now = Date.now()): void {
  if (!draft.messages.length) return
  const full: BuilderDraft = { v: 1, savedAt: now, ...draft }
  const key = builderDraftKey(draft.projectId)
  try {
    store?.setItem(key, JSON.stringify(full))
  } catch {
    // Cota cheia (código grande): guarda pelo menos a conversa.
    try {
      store?.setItem(key, JSON.stringify({ ...full, generatedCode: '' }))
    } catch {
      /* só nesta visita */
    }
  }
}

export function clearBuilderDraft(projectId: string | null, store: Store | null = defaultStore()): void {
  try {
    store?.removeItem(builderDraftKey(projectId))
  } catch {
    /* nada */
  }
}

/** Primeiro "salvar": o rascunho `new` passa a ser o do projeto `<id>`. */
export function moveBuilderDraftToProject(projectId: string, store: Store | null = defaultStore(), now = Date.now()): void {
  const d = readBuilderDraft(null, store, now)
  clearBuilderDraft(null, store)
  if (d) writeBuilderDraft({ ...d, projectId, locationKey: undefined }, store, now)
}

/**
 * Ao abrir /builder/<id>: o banco manda, a não ser que esta aba tenha mais mensagens do mesmo projeto
 * (resposta que estava chegando, ou resposta só de conversa que não grava). Devolve o que mostrar.
 */
export function mergeSavedWithDraft(
  projectId: string,
  saved: { messages: Msg[]; generatedCode: string },
  store: Store | null = defaultStore(),
  now = Date.now(),
): { messages: Msg[]; generatedCode: string; interrupted: boolean; fromDraft: boolean } {
  const d = readBuilderDraft(projectId, store, now)
  if (!d || d.projectId !== projectId || d.messages.length <= saved.messages.length) return { ...saved, interrupted: false, fromDraft: false }
  return { messages: d.messages, generatedCode: d.generatedCode || saved.generatedCode, interrupted: d.interrupted, fromDraft: true }
}

/**
 * Grava o rascunho da aba enquanto a pessoa usa o builder: com um pequeno atraso a cada mudança, na hora
 * quando a resposta termina, quando a página vai sair (pagehide/beforeunload, inclusive recarga forçada)
 * e quando a tela desmonta.
 */
export function useBuilderDraftPersistence(state: {
  projectId: string | null
  locationKey?: string
  userId?: string | null
  messages: Msg[]
  generatedCode: string
  isLoading: boolean
}): void {
  const latest = useRef(state)
  latest.current = state
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const flush = useRef(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    const s = latest.current
    if (!s.messages.length) return
    writeBuilderDraft({
      projectId: s.projectId,
      locationKey: s.projectId ? undefined : s.locationKey,
      userId: s.userId ?? null,
      messages: s.messages,
      generatedCode: s.generatedCode,
      interrupted: s.isLoading,
    })
  })

  useEffect(() => {
    if (!state.messages.length) return
    if (timer.current) clearTimeout(timer.current)
    // Fim da resposta grava na hora, para não ficar marcado como "interrompida".
    if (!state.isLoading) { flush.current(); return }
    timer.current = setTimeout(() => flush.current(), WRITE_DELAY_MS)
  }, [state.messages, state.generatedCode, state.projectId, state.isLoading])

  useEffect(() => {
    const onLeave = () => flush.current()
    window.addEventListener('pagehide', onLeave)
    window.addEventListener('beforeunload', onLeave)
    return () => {
      window.removeEventListener('pagehide', onLeave)
      window.removeEventListener('beforeunload', onLeave)
      onLeave()
    }
  }, [])
}
