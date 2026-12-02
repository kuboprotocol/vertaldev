import { describe, expect, it } from 'vitest'
import { appNameFrom, buildFirstAppNotice, firstName, pickLang } from '../../supabase/functions/_shared/firstAppNotice'

const input = {
  name: 'Laercio Borges',
  appName: 'SunkAI',
  gitmoonUrl: 'https://gitmoon.dev/api/auth/vertal/start?next=/dashboard',
  githubUrl: 'https://vertal.dev/connectors/github',
  freeTokens: 2500,
}

describe('first app notice', () => {
  it('pt-BR text has the required points', () => {
    const n = buildFirstAppNotice({ ...input, lang: 'pt-BR' })
    expect(n.subject).toBe('Seu primeiro app no Vertal Dev: SunkAI')
    expect(n.text).toContain('Olá, Laercio!')
    expect(n.text).toContain('GitMoon, o repositório oficial')
    expect(n.text).toContain('conectar o seu GitHub')
    expect(n.text).not.toContain('Vertal App')
    expect(n.text).toContain('2.500 tokens grátis')
    expect(n.text).toContain('o uso é pago')
    expect(n.html).toContain('href="https://gitmoon.dev/api/auth/vertal/start?next=/dashboard"')
  })
  it('English text', () => {
    const n = buildFirstAppNotice({ ...input, lang: 'en' })
    expect(n.subject).toBe('Your first app on Vertal Dev: SunkAI')
    expect(n.text).toContain('2,500 free tokens')
    expect(n.text).toContain('Usage beyond that is paid')
  })
  it('Vertal App sentence only when vertalAppReady', () => {
    expect(buildFirstAppNotice({ ...input, lang: 'pt-BR', vertalAppReady: true }).text).toContain('já vale no GitMoon e no Vertal App')
    expect(buildFirstAppNotice({ ...input, lang: 'en', vertalAppReady: true }).text).toContain('works on GitMoon and Vertal App')
    expect(buildFirstAppNotice({ ...input, lang: 'en' }).text).not.toContain('Vertal App')
  })
  it('escapes html and picks names/langs', () => {
    expect(buildFirstAppNotice({ ...input, appName: '<b>x</b>', lang: 'en' }).html).not.toContain('<b>x</b>')
    expect(firstName('a@b.com')).toBe('')
    expect(appNameFrom('Projeto', '<html><title>SunkAI — Gere vídeos</title>')).toBe('SunkAI')
    expect(appNameFrom('Projeto', '')).toBe('Projeto')
    expect(pickLang([null, 'pt-BR'], 'x@gmail.com')).toBe('pt-BR')
    expect(pickLang([null], 'x@uol.com.br')).toBe('pt-BR')
    expect(pickLang([null], 'x@gmail.com')).toBe('en')
    expect(pickLang(['en'], 'x@uol.com.br')).toBe('en')
  })
})
