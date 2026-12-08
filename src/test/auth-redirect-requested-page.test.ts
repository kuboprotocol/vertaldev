// Regressão (2026-12-08): /auth?redirect=/creative/dona-maria-pix mostrava "/dashboard" no aviso e
// mandava para /dashboard depois do login. Agora qualquer caminho interno seguro é respeitado.
import { describe, expect, it } from 'vitest'
import { isSafeInternalRedirect } from '@/lib/authRedirect'

describe('redirect do /auth', () => {
  it('aceita páginas internas protegidas', () => {
    for (const p of ['/creative/dona-maria-pix', '/affiliate-program', '/creative/chat?c=1', '/crm', '/domains?tab=buy&domain=a.dev'])
      expect(isSafeInternalRedirect(p)).toBe(true)
  })
  it('recusa outro domínio, truques e o próprio /auth', () => {
    for (const p of ['//evil.com', '/\\\\evil.com', 'https://evil.com', 'javascript:alert(1)', '/%2F%2Fevil.com/..', '/a/../b', '/auth', '/auth?redirect=/x', '', '/a b', '/x"onload'])
      expect(isSafeInternalRedirect(p)).toBe(false)
  })
})
