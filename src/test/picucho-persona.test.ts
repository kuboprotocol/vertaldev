// Picucho persona v2 + Estúdio "enhance" (09/12/2026).
import { describe, expect, it } from 'vitest'
import { handlePicucho, type PicuchoLlm } from '../../supabase/functions/_shared/picucho/handler'
import { normalizePlan } from '../../supabase/functions/_shared/picucho/parse'
import { btwPrompt, enhancePrompt, PERSONA, planPrompt } from '../../supabase/functions/_shared/picucho/prompts'

const ME = '00000000-0000-4000-8000-000000000001'
const ON = { VERTAL_PICUCHO_ENABLED: 'true', VERTAL_PICUCHO_USER_IDS: ME }
const llm = (content: string, seen?: Array<string>): PicuchoLlm => async (_t, msgs) => { seen?.push(msgs[0].content); return { content } }

describe('Picucho persona v2', () => {
  it('é carinhoso, contra corrupção, não inventa e fala o idioma do usuário', () => {
    expect(PERSONA).toMatch(/Carinhoso/)
    expect(PERSONA).toMatch(/contra a corrupção/)
    expect(PERSONA).toMatch(/Nunca invente fatos/)
    expect(PERSONA).toMatch(/ilegal/)
    expect(PERSONA).toMatch(/mesmo idioma/)
    expect(planPrompt({ connectors: [] })).toContain(PERSONA)
    expect(btwPrompt()).toContain(PERSONA)
  })
  it('plan aceita studio e swarm e respostas mais longas', () => {
    expect(normalizePlan({ kind: 'studio', reply: 'x' }, 'p').kind).toBe('studio')
    expect(normalizePlan({ kind: 'swarm' }, 'p').kind).toBe('swarm')
    expect(normalizePlan({ kind: 'answer', reply: 'a'.repeat(2000) }, 'p').reply.length).toBe(1600)
  })
  it('enhance devolve o prompt melhorado sem aspas', async () => {
    const seen: string[] = []
    const r = await handlePicucho({ op: 'enhance', prompt: 'gato', kind: 'video' }, { env: ON, userId: ME, llm: llm('"Um gato laranja pulando"', seen) })
    expect(r.status).toBe(200)
    expect(r.body.prompt).toBe('Um gato laranja pulando')
    expect(seen[0]).toMatch(/vídeo curto/)
    expect((await handlePicucho({ op: 'enhance', prompt: '' }, { env: ON, userId: ME, llm: llm('x') })).status).toBe(400)
    expect(enhancePrompt('avatar')).toMatch(/fala natural/)
  })
})
