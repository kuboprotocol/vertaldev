// Banner de cookies por categoria (decisão de 27/12/2026): Essenciais sempre; Análise, Publicidade e
// Dados de uso agregados para parceiros só com escolha. Recusar é possível e não bloqueia o site;
// a escolha vale até mudar a versão do texto. Aceitar cookies nunca liga compartilhamento de internet.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Lib = typeof import('@/lib/vertal-consent')

function clearCookies() {
  for (const c of document.cookie.split(';')) {
    const n = c.split('=')[0].trim()
    if (n) document.cookie = `${n}=; Max-Age=0; Path=/`
  }
}

async function freshLib(): Promise<Lib> {
  vi.resetModules()
  return import('@/lib/vertal-consent')
}

const banner = () => document.getElementById('vertal-consent')
const button = (label: string) =>
  [...(banner()?.querySelectorAll('button') ?? [])].find((b) => b.textContent === label) as HTMLButtonElement | undefined

describe('vertal-consent por categoria', () => {
  beforeEach(() => {
    clearCookies()
    document.body.innerHTML = ''
    Object.defineProperty(navigator, 'languages', { value: ['pt-BR'], configurable: true })
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: false, configurable: true })
  })
  afterEach(() => {
    document.getElementById('vertal-consent')?.remove()
  })

  it('mostra Aceitar tudo, Só essenciais e Personalizar; nada opcional ligado antes da escolha', async () => {
    const L = await freshLib()
    L.mountConsentBanner({ privacyHref: '/cookies' })
    expect(banner()).toBeTruthy()
    expect(banner()!.getAttribute('role')).toBe('region') // não é modal: o site continua usável
    expect(button('Aceitar tudo')).toBeTruthy()
    expect(button('Só essenciais')).toBeTruthy()
    expect(button('Personalizar')).toBeTruthy()
    expect(banner()!.querySelector('a')!.getAttribute('href')).toBe('/cookies')
    expect(L.getPrefs()).toBeNull()
    for (const c of L.CATEGORIES) expect(L.hasConsent(c)).toBe(false)
  })

  it('Só essenciais grava a recusa com versão e data e não pergunta de novo', async () => {
    const L = await freshLib()
    L.mountConsentBanner({ privacyHref: '/cookies' })
    button('Só essenciais')!.click()
    expect(banner()).toBeNull()
    const p = L.getPrefs()!
    expect(p).toMatchObject({ version: L.CONSENT_TEXT_VERSION, analytics: false, ads: false, data_partners: false })
    expect(Date.parse(p.at)).toBeGreaterThan(0)
    expect(document.cookie).toContain('vertal_consent=denied')
    L.mountConsentBanner({ privacyHref: '/cookies' })
    expect(banner()).toBeNull()
  })

  it('Aceitar tudo liga as três categorias e o cookie antigo (Análise)', async () => {
    const L = await freshLib()
    const ads = vi.fn()
    const analytics = vi.fn()
    L.onConsent('ads', ads)
    L.onConsentGranted(analytics)
    L.mountConsentBanner({ privacyHref: '/cookies' })
    button('Aceitar tudo')!.click()
    expect(ads).toHaveBeenCalledTimes(1)
    expect(analytics).toHaveBeenCalledTimes(1)
    expect(L.hasConsent('data_partners')).toBe(true)
    expect(document.cookie).toContain('vertal_consent=granted')
  })

  it('Personalizar: categorias desmarcadas; salva só o que a pessoa marcou', async () => {
    const L = await freshLib()
    const ads = vi.fn()
    L.onConsent('ads', ads)
    L.mountConsentBanner({ privacyHref: '/cookies' })
    button('Personalizar')!.click()
    const list = document.getElementById('vertal-consent-prefs')!
    expect(list.hidden).toBe(false)
    const essential = document.getElementById('vtc-essential') as HTMLInputElement
    expect(essential.checked && essential.disabled).toBe(true)
    for (const c of L.CATEGORIES) expect((document.getElementById(`vtc-${c}`) as HTMLInputElement).checked).toBe(false)
    ;(document.getElementById('vtc-analytics') as HTMLInputElement).checked = true
    button('Salvar escolhas')!.click()
    expect(L.getPrefs()).toMatchObject({ analytics: true, ads: false, data_partners: false })
    expect(ads).not.toHaveBeenCalled()
  })

  it('texto novo (versão diferente) = pergunta de novo e o aceite antigo deixa de valer', async () => {
    const L = await freshLib()
    document.cookie = 'vertal_prefs=2026-01-01~a1~p1~d1~1767225600; Path=/'
    document.cookie = 'vertal_consent=granted; Path=/'
    expect(L.getPrefs()).toBeNull()
    expect(L.hasConsent('analytics')).toBe(false)
    expect(document.cookie).not.toContain('vertal_consent=granted')
    L.mountConsentBanner({ privacyHref: '/cookies' })
    expect(banner()).toBeTruthy()
  })

  it('reabrir (Preferências) mostra a lista com o que está salvo e permite revogar', async () => {
    const L = await freshLib()
    L.acceptAll()
    L.exposeConsentGlobal('/cookies')
    ;(window as unknown as { VertalConsent: { open: () => void } }).VertalConsent.open()
    expect((document.getElementById('vtc-ads') as HTMLInputElement).checked).toBe(true)
    ;(document.getElementById('vtc-ads') as HTMLInputElement).checked = false
    ;(document.getElementById('vtc-data_partners') as HTMLInputElement).checked = false
    button('Salvar escolhas')!.click()
    expect(L.getPrefs()).toMatchObject({ analytics: true, ads: false, data_partners: false })
  })

  it('Global Privacy Control: tudo desligado e sem banner', async () => {
    Object.defineProperty(navigator, 'globalPrivacyControl', { value: true, configurable: true })
    const L = await freshLib()
    L.mountConsentBanner({ privacyHref: '/cookies' })
    expect(banner()).toBeNull()
    expect(L.hasConsent('analytics')).toBe(false)
  })

  it('servidor: lê a categoria do cookie da versão atual; Sec-GPC desliga', async () => {
    const L = await freshLib()
    const cookie = `vertal_prefs=${L.encodePrefs({ version: L.CONSENT_TEXT_VERSION, analytics: true, ads: false, data_partners: true, at: '2026-12-27T12:00:00.000Z' })}`
    const h = (extra: Record<string, string> = {}) => (n: string) => ({ cookie, ...extra })[n.toLowerCase()] ?? null
    expect(L.consentGrantedFromHeaders(h())).toBe(true)
    expect(L.categoryGrantedFromHeaders(h(), 'ads')).toBe(false)
    expect(L.categoryGrantedFromHeaders(h(), 'data_partners')).toBe(true)
    expect(L.categoryGrantedFromHeaders(h({ 'sec-gpc': '1' }), 'data_partners')).toBe(false)
    expect(L.readPrefsCookie('vertal_prefs=2025-01-01~a1~p1~d1~1')).toBeNull()
  })

  it('texto do banner em pt, es e en cita a troca e nunca fala em compartilhar internet', async () => {
    const L = await freshLib()
    for (const lang of ['pt', 'es', 'en'] as const) {
      const t = L.BANNER_COPY[lang]
      expect(t.text.toLowerCase()).toMatch(/cashback/)
      expect(`${t.text} ${t.data_partners.desc}`.toLowerCase()).not.toMatch(/banda|bandwidth|internet ociosa|vertal node/)
    }
  })
})

describe('AdSense só com Publicidade', () => {
  it('index.html não carrega o script de anúncios direto', async () => {
    const fs = await import('node:fs')
    const html = fs.readFileSync(require('node:path').resolve(__dirname, '../../index.html'), 'utf8')
    expect(html).not.toMatch(/<script[^>]+adsbygoogle\.js/)
    expect(html).toContain('google-adsense-account')
  })
  it('loadAdSense injeta uma vez', async () => {
    const { loadAdSense } = await import('@/lib/adsense')
    document.getElementById('vertal-adsense')?.remove()
    expect(loadAdSense()).toBe(true)
    expect(loadAdSense()).toBe(false)
    expect((document.getElementById('vertal-adsense') as HTMLScriptElement).src).toContain('adsbygoogle.js')
  })
})

describe('política /cookies', () => {
  it('pt e en têm as mesmas seções, as quatro categorias e a mesma versão do banner', async () => {
    const { COOKIE_POLICY, COOKIE_POLICY_VERSION, policyLang } = await import('@/config/cookiePolicy')
    const { CONSENT_TEXT_VERSION } = await import('@/lib/vertal-consent')
    expect(COOKIE_POLICY_VERSION).toBe(CONSENT_TEXT_VERSION)
    expect(COOKIE_POLICY.pt.sections.length).toBe(COOKIE_POLICY.en.sections.length)
    const cats = COOKIE_POLICY.pt.sections.find((s) => s.id === 'categorias')!.items!
    expect(cats.map((c) => c.title)).toHaveLength(4)
    const all = JSON.stringify(COOKIE_POLICY.pt)
    expect(all).toMatch(/art\. 5º, II/)
    expect(all).toMatch(/nunca liga o compartilhamento/i)
    expect(policyLang('?lang=en', ['pt-BR'])).toBe('en')
    expect(policyLang('', ['pt-BR'])).toBe('pt')
    expect(policyLang('', ['de-DE'])).toBe('en')
  })
})
