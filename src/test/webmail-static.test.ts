import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { pwaNavigateFallbackDenylist } from '@/config/staticSeoPages'

describe('Vertal Webmail estático (client-side)', () => {
  const html = readFileSync('public/webmail/index.html', 'utf8')
  const priv = readFileSync('public/webmail/privacy/index.html', 'utf8')
  it('usa o cliente OAuth separado e fala só com o Google', () => {
    expect(html).toContain('839265143702-sdqoafnbv8l4gc1pn66dlb31nltv86tv.apps.googleusercontent.com')
    expect(html).toContain('connect-src')
    expect(html).toContain('https://gmail.googleapis.com')
    expect(html).not.toContain('supabase.co')
    expect(html).not.toContain('__WM_')
  })
  it('política de privacidade com Uso Limitado', () => {
    expect(priv).toContain('Limited Use')
    expect(priv).not.toContain('__WM_')
  })
  it('service worker não troca /webmail pelo app React', () => {
    const deny = pwaNavigateFallbackDenylist([])
    expect(deny.some((r) => r.test('/webmail/'))).toBe(true)
    expect(deny.some((r) => r.test('/webmail/privacy/'))).toBe(true)
  })
})
