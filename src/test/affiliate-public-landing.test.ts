// Regressão (07/12/2026): /affiliate-program mandava visitante deslogado para /auth;
// agora mostra uma landing pública (link compartilhável).
import { describe, expect, it } from 'vitest'
import { hasPublicLanding } from '@/components/ProtectedRoute'

describe('ProtectedRoute public landing', () => {
  it('só /affiliate-program tem landing pública', () => {
    expect(hasPublicLanding('/affiliate-program')).toBe(true)
    expect(hasPublicLanding('/affiliate-program/')).toBe(true)
    expect(hasPublicLanding('/dashboard')).toBe(false)
    expect(hasPublicLanding('/secrets')).toBe(false)
  })
})
