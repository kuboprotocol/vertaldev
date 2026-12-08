// Regressão (07/12/2026): o extrato do /dashboard mostrava chaves cruas
// ("creative_agent_chat", "refund:creative_music_gen", "navigator_minutes").
import { describe, expect, it } from 'vitest'
import { creditCategoryLabel, creditReasonLabel } from '@/lib/creditLabels'

describe('creditLabels', () => {
  it('troca chaves conhecidas por rótulos em inglês', () => {
    expect(creditReasonLabel('creative_agent_chat')).toBe('Creative agent chat')
    expect(creditReasonLabel('navigator_minutes')).toBe('Vertal Chat browser time')
    expect(creditReasonLabel('Créditos diários do plano')).toBe('Daily plan credits')
    expect(creditCategoryLabel('creative_refund')).toBe('Refund')
  })
  it('reembolso e chaves desconhecidas ficam legíveis', () => {
    expect(creditReasonLabel('refund:creative_music_gen')).toBe('Refund: Music generation')
    expect(creditReasonLabel('some_new_thing')).toBe('Some new thing')
    expect(creditCategoryLabel('brand_new_cat')).toBe('Brand new cat')
    expect(creditReasonLabel('')).toBe('Credits')
  })
  it('nenhum rótulo conhecido mostra underscore', () => {
    for (const k of ['vertal_ai_api:usage', 'reward:rewarded_video', 'vibe_code_agent:apply', 'admin_grant']) {
      expect(creditReasonLabel(k)).not.toMatch(/_/)
    }
  })
})
