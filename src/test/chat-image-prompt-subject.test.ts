/**
 * Porta do rascunho #173 (2026-11-16): pedir "uma imagem de um sapo" no Vertal Chat às vezes
 * saía com uma mulher. A regra da ferramenta image manda manter o SUJEITO pedido.
 */
import { describe, expect, it } from 'vitest'
import { buildAgentSystemPrompt } from '../../supabase/functions/_shared/chatAgent'

describe('Vertal Chat · prompt de imagem mantém o sujeito', () => {
  it('a regra da ferramenta image fala do sujeito e proíbe trocar por pessoa', () => {
    const p = buildAgentSystemPrompt({ secretNames: [] })
    const line = p.split('\n').find((l) => l.includes('{"tool":"image"'))
    expect(line).toBeTruthy()
    expect(line).toContain('SUJEITO pedido')
    expect(line).toMatch(/nunca troque por pessoa/)
    expect(line).toContain('TODOS os detalhes pedidos')
  })
})
