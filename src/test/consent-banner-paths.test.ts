// Regressão (07/12/2026): o banner de cookies do vertal.dev cobria o campo de
// digitação do Dona Maria Pix no celular.
import { describe, expect, it } from 'vitest'
import { hidesConsentBanner } from '@/lib/vertalPixel'

describe('hidesConsentBanner', () => {
  it('esconde no Dona Maria Pix e nos apps dos clientes', () => {
    expect(hidesConsentBanner('/creative/dona-maria-pix')).toBe(true)
    expect(hidesConsentBanner('/creative/dona-maria-pix/abc')).toBe(true)
    expect(hidesConsentBanner('/app/x')).toBe(true)
  })
  it('mostra no resto do site', () => {
    expect(hidesConsentBanner('/')).toBe(false)
    expect(hidesConsentBanner('/pricing')).toBe(false)
    expect(hidesConsentBanner('/creative/chat')).toBe(false)
  })
})
