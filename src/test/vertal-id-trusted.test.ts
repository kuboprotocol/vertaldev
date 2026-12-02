import { describe, expect, it } from 'vitest'
import { isTrustedRequest, trustedClientOf } from '@/lib/vertalId/trusted'

const GM = '12ad2b9c-e826-4cfe-a4de-3681b2a6ca93'
const base = {
  authorization_id: 'a1',
  redirect_uri: 'https://gitmoon.dev/api/auth/vertal/callback',
  scope: 'openid email profile',
  client: { id: GM, name: 'GitMoon' },
}

describe('Vertal ID trusted clients', () => {
  it('approves GitMoon with the exact callback and scopes', () => {
    expect(isTrustedRequest(base)).toBe(true)
    expect(isTrustedRequest({ ...base, client: { client_id: GM } })).toBe(true)
    expect(trustedClientOf(base)?.name).toBe('GitMoon')
  })
  it('approves Vertal App only with its exact callback', () => {
    const VA = '225647e5-0d25-4d8e-9751-00251d9ac771'
    const va = { ...base, client: { id: VA }, redirect_uri: 'https://vertal.app/api/public/auth/vertal/callback' }
    expect(isTrustedRequest(va)).toBe(true)
    expect(trustedClientOf(va)?.name).toBe('Vertal App')
    expect(isTrustedRequest({ ...va, redirect_uri: 'https://gitmoon.dev/api/auth/vertal/callback' })).toBe(false)
  })
  it('refuses other redirect uris, extra scopes, missing openid, unknown clients', () => {
    expect(isTrustedRequest({ ...base, redirect_uri: 'https://evil.com/cb' })).toBe(false)
    expect(isTrustedRequest({ ...base, scope: 'openid email phone' })).toBe(false)
    expect(isTrustedRequest({ ...base, scope: 'email profile' })).toBe(false)
    expect(isTrustedRequest({ ...base, client: { id: 'other' } })).toBe(false)
    expect(isTrustedRequest({ ...base, authorization_id: undefined })).toBe(false)
    expect(trustedClientOf({ ...base, client: { id: 'toString' } })).toBe(null)
  })
})
