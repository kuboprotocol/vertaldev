// Picucho · correções do teste ao vivo de 09/12/2026 (regressões): idioma do pedido manda, edição mantém o texto
// literal, ?tab=enxame, pedido do app Picucho no #vibe=, cartões "A ou B?" e o app Picucho como cliente primário.
import { describe, expect, it } from 'vitest'
import { designSystemPrompt, editElementPrompt, LANG_HINT, spacePrompt } from '../../supabase/functions/_shared/picucho/prompts'
import { parseClarify } from '@/lib/picucho/clarify'
import { tabFromSearch, vibeHandoffFromHash } from '@/lib/picucho/config'
import { isTrustedRequest, TRUSTED_VERTAL_CLIENTS } from '@/lib/vertalId/trusted'

describe('idioma: o pedido manda, não o navegador', () => {
  it('navegador em inglês não força a tela em inglês', () => {
    const hint = LANG_HINT('en-US')
    expect(hint).toMatch(/MESMO idioma em que o pedido/)
    expect(hint).toMatch(/português → Brasil, R\$/)
    expect(designSystemPrompt({ rapid: true, maxScreens: 1, lang: 'en-US' })).toMatch(/MESMO idioma/)
    expect(spacePrompt({ lang: 'en-US', hasData: true })).toMatch(/MESMO idioma/)
  })
  it('edição de elemento nunca traduz o texto pedido nem troca a tag', () => {
    const p = editElementPrompt({ lang: 'en-US' })
    expect(p).toMatch(/EXATAMENTE como ele escreveu: nunca traduza/)
    expect(p).toMatch(/Mantenha a tag do elemento selecionado/)
  })
})

describe('endereço e app próprio', () => {
  it('?tab=enxame (e outros nomes em português) abre a aba certa', () => {
    expect(tabFromSearch('?tab=enxame')).toBe('swarm')
    expect(tabFromSearch('?tab=swarm')).toBe('swarm')
    expect(tabFromSearch('?tab=Conectores')).toBe('connectors')
    expect(tabFromSearch('?tab=vigílias')).toBe('vigilias')
    expect(tabFromSearch('?tab=nada')).toBe('agent')
  })
  it('lê o pedido do app Picucho no fragmento, com limite', () => {
    expect(vibeHandoffFromHash('#vibe=' + encodeURIComponent('Painel de vendas'))).toBe('Painel de vendas')
    expect(vibeHandoffFromHash('')).toBeNull()
    expect(vibeHandoffFromHash('#x=1')).toBeNull()
    expect(vibeHandoffFromHash('#vibe=' + 'a'.repeat(20_000))?.length).toBe(16_000)
  })
  it('Picucho é cliente primário só com o endereço de volta exato', () => {
    const id = '07842cf7-afc6-4501-9589-7d741fcfbf50'
    expect(TRUSTED_VERTAL_CLIENTS[id]?.name).toBe('Picucho')
    const base = { authorization_id: 'a', client: { id }, scope: 'openid email profile' }
    expect(isTrustedRequest({ ...base, redirect_uri: 'https://picucho.vertal.dev/auth/callback' })).toBe(true)
    expect(isTrustedRequest({ ...base, redirect_uri: 'https://evil.example/auth/callback' })).toBe(false)
  })
})

describe('cartões de escolha em pergunta de uma linha', () => {
  it('"A ou B?" vira botões', () => {
    const c = parseClarify('Bom plano.\nVocê prefere vender só online ou também ter loja física?')
    expect(c).toHaveLength(1)
    expect(c[0].choices.map((x) => x.label)).toEqual(['vender só online', 'também ter loja física'])
  })
  it('lista com vírgulas e mais de uma pergunta', () => {
    const c = parseClarify('Duas coisas mudam o desenho. Sua marca é feminina, masculina ou unissex? E o ticket fica abaixo de R$ 100 ou acima?')
    expect(c[0].choices.map((x) => x.label)).toEqual(['feminina', 'masculina', 'unissex'])
    expect(c[1].choices.map((x) => x.label)).toEqual(['abaixo de R$ 100', 'acima'])
  })
  it('lista com marcadores continua igual (recomendada marcada)', () => {
    const c = parseClarify('Qual?\n- A\n- B (recomendado)')
    expect(c[0].choices.find((x) => x.recommended)?.label).toBe('B')
  })
  it('sem pergunta de escolha não inventa cartão', () => {
    expect(parseClarify('Pronto, criei a página. Quer que eu publique?')).toEqual([])
  })
})
