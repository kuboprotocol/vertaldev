import { describe, expect, it } from 'vitest'
import { gitMoonNoticeLang, gitMoonQuotaNotice } from './quotaNotice'

describe('gitMoonNoticeLang', () => {
  it('usa o idioma do perfil antes do navegador', () => {
    expect(gitMoonNoticeLang('en-US', 'pt-BR')).toBe('en')
    expect(gitMoonNoticeLang('es-MX', 'en-US')).toBe('es')
  })

  it('cai para o navegador quando o perfil não tem idioma', () => {
    expect(gitMoonNoticeLang(null, 'en-GB')).toBe('en')
    expect(gitMoonNoticeLang('', 'es')).toBe('es')
  })

  it('usa pt-BR quando nada bate com os idiomas suportados', () => {
    expect(gitMoonNoticeLang('fr-FR', 'de-DE')).toBe('pt-BR')
    expect(gitMoonNoticeLang(undefined, undefined)).toBe('pt-BR')
  })

  it('devolve o texto do idioma escolhido', () => {
    expect(gitMoonQuotaNotice(null, 'en')).toMatch(/GitMoon tokens/)
    expect(gitMoonQuotaNotice('pt-BR', null)).toMatch(/GitMoon/)
  })
})
