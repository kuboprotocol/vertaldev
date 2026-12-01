import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const rpc = vi.fn()

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }))
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }))

import VrcPresence, { PRESENCE_PING_MS } from './VrcPresence'

/** Igual ao builder do supabase-js: só tem .then (sem .catch). */
function thenable(result: Promise<unknown>) {
  return { then: (ok: (v: unknown) => unknown, fail?: (e: unknown) => unknown) => result.then(ok, fail) }
}

afterEach(() => rpc.mockReset())

describe('VrcPresence', () => {
  it('pinga a cada 30 s, abaixo do teto de 60 s que o servidor conta por ping', () => {
    expect(PRESENCE_PING_MS).toBe(30_000)
    expect(PRESENCE_PING_MS).toBeLessThan(60_000)
  })

  it('não quebra o app quando o rpc devolve um thenable sem .catch', () => {
    rpc.mockReturnValue(thenable(Promise.resolve({ data: null, error: null })))
    expect(() => render(<VrcPresence />)).not.toThrow()
    expect(rpc).toHaveBeenCalledWith('reward_engine_presence_ping', { _visible: true })
  })

  it('engole falha de rede do ping', async () => {
    rpc.mockReturnValue(thenable(Promise.reject(new Error('offline'))))
    expect(() => render(<VrcPresence />)).not.toThrow()
    await new Promise((r) => setTimeout(r, 0))
  })
})
