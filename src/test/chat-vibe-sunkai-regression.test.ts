import { describe, it, expect } from 'vitest'
import { deepseekCompat } from '../../supabase/functions/_shared/deepseekCompat'
import { attachChatProject, lastChatAppProjectId, sanitizeVertalAiReply } from '../../supabase/functions/_shared/vertalAiChat'
import { parseVibeCodeAction } from '../../supabase/functions/_shared/chatAgent'
import { historyContent } from '@/lib/chatAgent/artifacts'
import { vibeCodeRequestBody } from '@/lib/chatAgent/vibeBridge'

const DS = 'https://api.deepseek.com/chat/completions'
const PID = '6c8b09cb-1f5f-46c3-929b-1c3a4532cf22'
const env = (v?: string) => (k: string) => (k === 'DEEPSEEK_COMPAT' ? v : undefined)

describe('DeepSeek: thinking por padrão (chat vazio / Vibe Code cortado em 6000)', () => {
  it('deepseek-chat volta a ser sem raciocínio', () => {
    expect(deepseekCompat(DS, 'deepseek-chat', 3500, env())).toEqual({ thinking: { type: 'disabled' } })
  })
  it('deepseek-reasoner ganha folga para o raciocínio, sem encolher a resposta', () => {
    const out = deepseekCompat(DS, 'deepseek-reasoner', 6000, env())
    expect(out.reasoning_effort).toBe('low')
    expect(out.max_tokens).toBe(18000)
    expect((deepseekCompat(DS, 'deepseek-reasoner', 60000, env()).max_tokens as number)).toBeLessThanOrEqual(65536)
  })
  it('não toca em outros provedores nem com DEEPSEEK_COMPAT=off', () => {
    expect(deepseekCompat('https://openrouter.ai/api/v1/chat/completions', 'deepseek-chat', 3500, env())).toEqual({})
    expect(deepseekCompat(DS, 'deepseek-chat', 3500, env('off'))).toEqual({})
  })
})

describe('Chat → Vibe Code: projeto atual não se perde (caso SunkAI)', () => {
  const appNote = historyContent('Vou construir o SunkAI agora', {
    artifacts: [{ id: 'a1', kind: 'app', title: 'Build "SunkAI" — app', html: '<html></html>', prompt: 'Build SunkAI', projectId: PID }],
    panels: [], errors: [],
  } as never)

  it('a nota do app no histórico leva o projectId', () => {
    expect(appNote).toContain(`projectId ${PID}`)
    expect(lastChatAppProjectId(['oi', appNote])).toBe(PID)
  })
  it('vibe_code sem projectId recebe o do último app; status fica igual', () => {
    const { actions, attached } = attachChatProject(
      [{ tool: 'vibe_code', op: 'continue', prompt: 'deploy', conversationId: 'be182c23-06d0-4394-88da-4c4c2ee4a4cd' }, { tool: 'vibe_code', op: 'status', prompt: '' }, { tool: 'web_search', query: 'x' }],
      PID,
    )
    expect(attached).toBe(1)
    expect((actions[0] as Record<string, unknown>).projectId).toBe(PID)
    expect((actions[1] as Record<string, unknown>).projectId).toBeUndefined()
    expect(attachChatProject([{ tool: 'vibe_code', op: 'start', prompt: 'x' }], null).attached).toBe(0)
  })
  it('o contrato aceita projectId e o pedido ao Vibe Code leva o projeto', () => {
    const a = parseVibeCodeAction({ tool: 'vibe_code', op: 'start', prompt: 'Continue o SunkAI', project_id: PID })!
    expect(a).toMatchObject({ projectId: PID })
    expect(vibeCodeRequestBody(a)).toMatchObject({ projectId: PID, prompt: 'Continue o SunkAI' })
    expect(parseVibeCodeAction({ tool: 'vibe_code', op: 'start', prompt: 'App x', projectId: 'nao-e-uuid' })).not.toHaveProperty('projectId')
  })
})

describe('Resposta com artefato falso', () => {
  it('"[artefato: …]" sem id também sai e a resposta não finge sucesso', () => {
    const out = sanitizeVertalAiReply('[artefato: github create_repo sunkai private]', { mode: 'active' })
    expect(out).not.toContain('[artefato')
    expect(out).toMatch(/nenhuma ferramenta rodou/)
  })
  it('resposta só com artefato falso não vira "a Vertal AI já está conectada"', () => {
    const out = sanitizeVertalAiReply('[artefato a3: aplicativo "SunkAI"]', { mode: 'active' })
    expect(out).not.toMatch(/já está conectada/)
  })
})
