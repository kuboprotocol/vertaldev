// Picucho → Vibe Code: usa a MESMA ponte do Vertal Chat (runVibeCode, origin vertal_chat, preview). Nada muda no motor.
// O projeto criado segue o caminho normal do Vibe Code (projetos salvos vão para o GitMoon quando o envio
// automático da conta está ligado).
import { runVibeCode } from '@/lib/chatAgent/runAction'
import { vibeCodeHref } from '@/lib/chatAgent/vibeBridge'

export interface VibeHandoff { ok: boolean; conversationId?: string; href?: string; summary: string; files: string[] }

export async function sendToVibeCode(prompt: string, userId: string, onProgress?: (label: string) => void): Promise<VibeHandoff> {
  const out = await runVibeCode(
    { tool: 'vibe_code', op: 'start', prompt: prompt.slice(0, 16_000), resume: true },
    {
      userId,
      artifacts: [],
      newId: () => `picucho-${Date.now()}`,
      approveApi: async () => false,
      appBlockedReason: () => null,
      chargeAppEdit: async () => undefined,
      setChatOnly: () => undefined,
      chatConversationId: null,
      onProgress,
    },
  )
  const art = out.artifact && out.artifact.kind === 'vibe' ? out.artifact : null
  if (!art) return { ok: false, summary: out.error ?? out.result.summary, files: [] }
  return { ok: out.result.ok, conversationId: art.conversationId, href: vibeCodeHref(art.conversationId), summary: art.summary, files: art.files }
}
