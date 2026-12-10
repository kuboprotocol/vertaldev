// LOUCA → Vibe Code (cliente). Reaproveita a MESMA ponte do Vertal Chat (vibeBridge: corpo do pedido com origin
// "vertal_chat" e mode "preview", leitura do stream, espera do build longo) e chama o vibe-code-agent de sempre.
// Nada muda no motor. Diferenças em relação ao chat, de propósito:
//   - sempre projeto NOVO: sem conversationId, sem chatConversationId e sem projectId (evita os bugs de reaproveitar
//     o projeto velho: shouldSeedFromProjectApp / attachChatProject / VIBE_CONTINUITY);
//   - idioma explícito (o do pedido do dono), não o da última conversa do Vertal Chat.
// Créditos: os de sempre do Vibe Code (cobrados no servidor). GitMoon: o envio automático de sempre do Vibe Code.
import { supabase } from '@/integrations/supabase/client'
import {
  readStreamText, summarizeVibeStream, VIBE_CODE_ROUTE, vibeCodeRequestBody, vibeHttpError, vibeStreamTruncated,
  waitForVibeResult,
} from '@/lib/chatAgent/vibeBridge'
import { createVibeProgressParser } from '@/lib/chatAgent/personaV3Client'
import { isVibeConversationId } from '@/lib/chatAgent/contract'
import type { LoucaVibeLang } from '../../../supabase/functions/_shared/louca/vibe'

export const LOUCA_FROM_PARAM = 'from'
export const LOUCA_FROM_VALUE = 'louca'

/** Abre a conversa no Vibe Code na MESMA aba (WebView do APK não abre pop-up), com o caminho de volta para a LOUCA. */
export function loucaVibeHref(conversationId?: string | null): string {
  const q = new URLSearchParams()
  if (conversationId && isVibeConversationId(conversationId)) q.set('conversation', conversationId)
  q.set(LOUCA_FROM_PARAM, LOUCA_FROM_VALUE)
  return `${VIBE_CODE_ROUTE}?${q.toString()}`
}

/** Corpo do pedido: a ponte do chat, sem nada que reaproveite projeto/conversa antigos. */
export function loucaVibeBody(prompt: string, lang: LoucaVibeLang): Record<string, unknown> | null {
  const text = prompt.trim().slice(0, 16_000)
  if (!text) return null
  return vibeCodeRequestBody({ tool: 'vibe_code', op: 'start', prompt: text, resume: true }, null, lang)
}

/** Acha o id da conversa no stream assim que ele chega (o cartão já ganha o link antes do fim). */
export function conversationIdFromChunk(buf: string): string | null {
  for (const line of buf.split(/\r?\n/)) {
    if (!line.startsWith('data: ') || !line.includes('"conversation"')) continue
    try {
      const evt = JSON.parse(line.slice(6)) as { kind?: unknown; conversationId?: unknown }
      if (evt.kind === 'conversation' && isVibeConversationId(evt.conversationId)) return evt.conversationId.toLowerCase()
    } catch { /* linha ainda incompleta */ }
  }
  return null
}

export interface LoucaVibeResult {
  ok: boolean
  conversationId?: string
  title?: string
  summary: string
  files: string[]
  stillRunning?: boolean
  error?: string
}

export interface LoucaVibeHooks {
  onProgress?: (label: string) => void
  onConversation?: (id: string) => void
  fetchImpl?: typeof fetch
  /** Testes: resposta já gravada na conversa (build que seguiu em segundo plano). */
  fetchLast?: (conversationId: string, sinceIso: string) => Promise<{ content: string; steps: unknown } | null>
  maxWaitMs?: number
}

const agentUrl = () => `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/vibe-code-agent`

async function lastReply(conversationId: string, sinceIso: string) {
  const { data } = await supabase
    .from('vibe_messages' as never)
    .select('content, steps')
    .eq('conversation_id', conversationId)
    .eq('role', 'assistant')
    .gte('created_at', sinceIso)
    .order('created_at', { ascending: false })
    .limit(1)
  return ((data ?? []) as unknown as Array<{ content: string; steps: unknown }>)[0] ?? null
}

export async function loucaBuildInVibeCode(prompt: string, lang: LoucaVibeLang, hooks: LoucaVibeHooks = {}): Promise<LoucaVibeResult> {
  const body = loucaVibeBody(prompt, lang)
  if (!body) return { ok: false, summary: '', files: [], error: 'Pedido vazio.' }
  const { data: auth } = await supabase.auth.getSession()
  const token = auth?.session?.access_token
  if (!token) return { ok: false, summary: '', files: [], error: 'Sua sessão expirou. Entre novamente.' }

  const progress = hooks.onProgress ? createVibeProgressParser(hooks.onProgress) : undefined
  let seen = ''
  let earlyId: string | null = null
  const onChunk = (chunk: string) => {
    progress?.(chunk)
    if (earlyId) return
    seen = (seen + chunk).slice(-16_000)
    const id = conversationIdFromChunk(seen)
    if (id) { earlyId = id; hooks.onConversation?.(id) }
  }

  const startedIso = new Date(Date.now() - 5_000).toISOString()
  let raw = ''
  try {
    const resp = await (hooks.fetchImpl ?? fetch)(agentUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
      body: JSON.stringify(body),
    })
    if (!resp.ok) return { ok: false, summary: '', files: [], error: vibeHttpError(resp.status, await resp.text().catch(() => '')) }
    raw = (await readStreamText(resp, onChunk)).text
  } catch {
    if (!raw && !earlyId) return { ok: false, summary: '', files: [], error: 'Não consegui falar com o Vibe Code agora.' }
  }

  const out = summarizeVibeStream(raw)
  const conversationId = out.conversationId ?? earlyId ?? undefined
  if (out.error && !out.reply) return { ok: false, conversationId, summary: '', files: out.files, error: out.error }
  if (!conversationId) return { ok: false, summary: '', files: [], error: 'O Vibe Code não abriu uma conversa para este projeto.' }

  let stillRunning = false
  if (vibeStreamTruncated(out)) {
    const late = await waitForVibeResult({
      fetchLast: () => (hooks.fetchLast ?? lastReply)(conversationId, startedIso),
      ...(hooks.maxWaitMs !== undefined ? { maxMs: hooks.maxWaitMs, pollMs: Math.max(1, Math.min(5_000, hooks.maxWaitMs)) } : {}),
    })
    if (late) {
      out.reply = late.reply
      for (const f of late.files) if (!out.files.includes(f)) out.files.push(f)
    } else stillRunning = true
  }
  return {
    ok: !out.error,
    conversationId,
    title: out.title,
    summary: (out.reply || out.done || '').slice(0, 2000),
    files: out.files.slice(0, 40),
    stillRunning,
  }
}
