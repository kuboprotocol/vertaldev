// Regressão (07/12/2026): /secrets mostrava chaves coladas no nome/descrição.
import { describe, expect, it } from 'vitest'
import { looksSecret, maskSecretLike } from '@/lib/secretMask'

describe('maskSecretLike', () => {
  it('esconde tokens com cara de segredo', () => {
    const cases = [
      'sk-proj-abcdefghijklmnop1234567890',
      'sk_live_51Hx9kAbCdEfGhIjKlMnOp',
      'ghp_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
      'AKIAIOSFODNN7EXAMPLE',
      'AIzaSyD-1234567890abcdefghijklmnopqrs',
      'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
      '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
    ]
    for (const c of cases) {
      const out = maskSecretLike(`My key ${c} here`)
      expect(out, c).not.toContain(c)
      expect(out).toContain('••')
      expect(looksSecret(c)).toBe(true)
    }
  })
  it('não mexe em nomes normais', () => {
    for (const n of ['OpenAI production', 'OPENAI_API_KEY', 'Stripe key for checkout', 'STRIPE_SECRET_KEY', 'Resend 2026']) {
      expect(maskSecretLike(n)).toBe(n)
    }
    expect(maskSecretLike(null)).toBe('')
  })
})
