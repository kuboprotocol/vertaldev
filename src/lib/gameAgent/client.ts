// Game Agents · cliente (creative-router, tool "gamekit"). Usado pelo Vertal Chat (todos os modos), LOUCA e Esquadrão.
// Fora da flag/allowlist → 404 (not_found). Ver docs/GAME-AGENTS.md.
import { supabase } from '@/integrations/supabase/client'
import { functionErrorCode } from '@/lib/functionError'
import type { GameAgentId } from '../../../supabase/functions/_shared/gameAgent/core'

export type GaReply = { ok: true; [k: string]: unknown } | { ok: false; error: string; [k: string]: unknown }

export async function callGameAgent(op: string, payload: Record<string, unknown> = {}, agent: GameAgentId = 'chat'): Promise<GaReply> {
  const { data, error } = await supabase.functions.invoke('creative-router', { body: { tool: 'gamekit', gamekit: { op, agent, ...payload } } })
  if (error) return { ok: false, error: (await functionErrorCode(error)) ?? 'unavailable' }
  const d = (data ?? {}) as Record<string, unknown>
  return d.ok === true ? (d as GaReply) : { ok: false, error: typeof d.error === 'string' ? d.error : 'unavailable', ...d }
}
export type CallGameAgent = typeof callGameAgent

export interface GameBuild {
  ok: boolean
  state: 'running' | 'done' | 'failed'
  conversationId?: string
  projectId?: string | null
  reply?: string | null
  files: string[]
  link?: string | null
  error?: string
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** create → status até terminar (ou maxMs) → devolve o build. O build segue no servidor se a espera acabar. */
export async function createGameAndWait(
  input: { brief: string; title?: string; lang?: 'pt' | 'en' | 'es'; size?: 'tiny' | 'short' | 'full'; realism?: 'stylized' | 'cinematic'; playableAd?: { brand?: string; cta?: string; url?: string } },
  opts: { agent?: GameAgentId; call?: CallGameAgent; maxMs?: number; pollMs?: number; onProgress?: (label: string) => void; sleep?: (ms: number) => Promise<void> } = {},
): Promise<GameBuild> {
  const call = opts.call ?? callGameAgent
  const agent = opts.agent ?? 'chat'
  const nap = opts.sleep ?? sleep
  const c = await call('create', input as Record<string, unknown>, agent)
  if (!c.ok) return { ok: false, state: 'failed', files: [], error: c.error }
  let b: GameBuild = { ok: true, state: c.state as GameBuild['state'], conversationId: c.conversationId as string, projectId: (c.projectId as string) ?? null, reply: c.reply as string, files: (c.files as string[]) ?? [], link: c.link as string }
  const until = Date.now() + (opts.maxMs ?? 8 * 60_000)
  while (b.state === 'running' && Date.now() < until) {
    opts.onProgress?.('Construindo o jogo no Vibe Code…')
    await nap(opts.pollMs ?? 10_000)
    const s = await call('status', { conversationId: b.conversationId }, agent)
    if (!s.ok) continue
    b = { ...b, state: s.state as GameBuild['state'], projectId: (s.projectId as string) ?? b.projectId, reply: (s.reply as string) ?? b.reply, files: (s.files as string[])?.length ? (s.files as string[]) : b.files, link: (s.link as string) ?? b.link }
  }
  if (b.state === 'failed') b.ok = false
  return b
}
