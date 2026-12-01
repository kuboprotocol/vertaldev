import { describe, expect, it } from 'vitest'
import { PRESENCE_PING_MS } from './VrcPresence'

describe('VrcPresence', () => {
  it('pinga a cada 30 s, abaixo do teto de 60 s que o servidor conta por ping', () => {
    expect(PRESENCE_PING_MS).toBe(30_000)
    expect(PRESENCE_PING_MS).toBeLessThan(60_000)
  })
})
