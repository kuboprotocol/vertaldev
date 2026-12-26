// LOUCA → agente de jogos (GAME_AGENTS). Pedido de construir que é um jogo (o servidor marca handoff.game) vai para a
// capacidade compartilhada de jogos (creative-router tool "gamekit", agente "louca"): Vibe Code de sempre com o Vertal
// Game Kit + self-test do servidor. Créditos: os do Vibe Code de sempre (contas admin do Laércio não pagam, como hoje).
// Allowlist: a da LOUCA (VERTAL_LOUCA_VIBECODE_*) + VERTAL_GAME_AGENT_*; fora dela o servidor responde 404 e a tela cai
// na passagem de sempre (loucaBuildInVibeCode).
import { callGameAgent, createGameAndWait, type CallGameAgent } from '@/lib/gameAgent/client'
import type { LoucaVibeResult } from './vibe'

export async function loucaBuildGame(
  prompt: string,
  lang: 'pt' | 'en' | 'es',
  hooks: { onProgress?: (label: string) => void; onConversation?: (id: string) => void; call?: CallGameAgent; maxMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<LoucaVibeResult & { notAllowed?: boolean; check?: { passed: boolean; problems: string[] } }> {
  const call = hooks.call ?? callGameAgent
  const b = await createGameAndWait({ brief: prompt, lang }, { agent: 'louca', call, onProgress: hooks.onProgress, maxMs: hooks.maxMs, sleep: hooks.sleep })
  if (!b.conversationId) return { ok: false, summary: '', files: [], error: b.error, notAllowed: b.error === 'not_found' }
  hooks.onConversation?.(b.conversationId)
  if (b.state === 'running') return { ok: true, conversationId: b.conversationId, summary: '', files: b.files, stillRunning: true }
  if (!b.ok) return { ok: false, conversationId: b.conversationId, summary: '', files: b.files, error: (b.reply ?? b.error ?? '').slice(0, 300) }
  let check: { passed: boolean; problems: string[] } | undefined
  if (b.projectId) {
    const c = await call('check', { project: b.projectId }, 'louca')
    if (c.ok) check = { passed: !!c.passed, problems: ((c.problems as string[]) ?? []).slice(0, 8) }
  }
  const selftest = check ? (check.passed ? '\n\nSelf-test: ok.' : `\n\nSelf-test: ${check.problems.length} problema(s) — ${check.problems.slice(0, 3).join(' | ')}`) : ''
  return { ok: true, conversationId: b.conversationId, summary: `${(b.reply ?? '').slice(0, 1600)}${selftest}`, files: b.files, ...(check ? { check } : {}) }
}
