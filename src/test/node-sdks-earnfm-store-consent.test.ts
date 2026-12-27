// EarnFM storeConsent amarrado ao aceite único do Dephin (Vertal Node desktop).
// Suporte EarnFM (chamado 2647, 2026-12-27) + guia oficial (sdk-docs.earn.fm, Node.js e Consent API):
//   initialize() → storeConsent(consentText, consentTextHash, action, metadata) === true → startSdk()
//   'revoke' quando o usuário recusa ou desliga.
import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const { createEarnFmAdapter, consentText, STORE_KEY: EARNFM_STORE_KEY } = require('../../native/node-sdks/electron/adapters/earnfm')
const { createDephinConsent, STORE_KEY: DEPHIN_STORE_KEY } = require('../../native/node-sdks/electron/dephin-consent')
const { setupVertalNode } = require('../../native/node-sdks/electron/main')

type Call = { method: string; args: unknown[] }

function memoryStore() {
  const data: Record<string, unknown> = {}
  return { get: (k: string) => data[k], set: (k: string, v: unknown) => void (data[k] = v), data }
}

/** SDK falso da EarnFM (FleetSdk). `withStoreConsent: false` simula um SDK antigo sem a API. */
function fakeFleet({ initOk = true, storeOk = true as unknown, withStoreConsent = true } = {}) {
  const calls: Call[] = []
  class FleetSdk {
    status = 0
    async initialize() {
      calls.push({ method: 'initialize', args: [] })
      return initOk
    }
    async startSdk() {
      calls.push({ method: 'startSdk', args: [] })
      this.status = 2
      return true
    }
    async stopSdk() {
      calls.push({ method: 'stopSdk', args: [] })
      this.status = 0
      return true
    }
    getStatus() {
      return { current_status: this.status, error: null }
    }
  }
  if (withStoreConsent) {
    ;(FleetSdk.prototype as unknown as Record<string, unknown>).storeConsent = async function (...args: unknown[]) {
      calls.push({ method: 'storeConsent', args })
      return storeOk
    }
  }
  return { mod: FleetSdk, calls }
}

const INIT = { apiKey: 'k', uid: 'desk-1', userDataDir: '/data', locale: 'pt-BR' }
const methods = (calls: Call[]) => calls.map((c) => (c.method === 'storeConsent' ? `storeConsent:${String(c.args[2])}` : c.method))

describe('EarnFM: ordem initialize → storeConsent(grant) → startSdk', () => {
  it('sem Dephin: o grant com o texto exato do diálogo vai logo antes de cada startSdk', async () => {
    const fake = fakeFleet()
    const a = createEarnFmAdapter({ loadModule: () => fake.mod, showConsentDialog: async () => true })
    await a.init({ ...INIT, store: memoryStore() })
    expect(await a.requestConsent()).toBe(true)
    await a.start()
    const m = methods(fake.calls)
    expect(m[0]).toBe('initialize')
    expect(m.slice(-2)).toEqual(['storeConsent:grant', 'startSdk'])
    const grant = fake.calls[fake.calls.length - 2]
    expect(grant.args[0]).toBe(consentText('pt-BR').full)
    expect(grant.args[1]).toBeNull()
  })

  it('aceite local antigo (antes do registro): o start registra o grant antes de iniciar', async () => {
    const fake = fakeFleet()
    const store = memoryStore()
    store.set(EARNFM_STORE_KEY, { status: 'granted', hash: consentText('pt-BR').hash })
    const a = createEarnFmAdapter({ loadModule: () => fake.mod })
    await a.init({ ...INIT, store })
    await a.start()
    expect(methods(fake.calls)).toEqual(['initialize', 'storeConsent:grant', 'startSdk'])
  })

  it('storeConsent não devolve true: não inicia e diz o motivo', async () => {
    for (const storeOk of [false, null, 'ok']) {
      const fake = fakeFleet({ storeOk })
      const store = memoryStore()
      store.set(EARNFM_STORE_KEY, { status: 'granted', hash: consentText('pt-BR').hash })
      const a = createEarnFmAdapter({ loadModule: () => fake.mod })
      await a.init({ ...INIT, store })
      await expect(a.start()).rejects.toThrow(/não registrou o consentimento/)
      expect(fake.calls.some((c) => c.method === 'startSdk')).toBe(false)
      expect((await a.status()).authCode).toBe('earnfm_consent_not_recorded')
    }
  })

  it('SDK sem storeConsent: nunca inicia e o erro é claro', async () => {
    const fake = fakeFleet({ withStoreConsent: false })
    const store = memoryStore()
    store.set(EARNFM_STORE_KEY, { status: 'granted', hash: consentText('pt-BR').hash })
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const a = createEarnFmAdapter({ loadModule: () => fake.mod, showConsentDialog: async () => true })
    await a.init({ ...INIT, store })
    expect(errSpy).toHaveBeenCalledWith(expect.stringMatching(/earnfm_store_consent_missing/))
    await expect(a.start()).rejects.toThrow(/storeConsent\(\).*earnfm_store_consent_missing/)
    await expect(a.requestConsent()).rejects.toThrow(/earnfm_store_consent_missing/)
    expect(methods(fake.calls)).toEqual(['initialize'])
    expect((await a.status()).authCode).toBe('earnfm_store_consent_missing')
    errSpy.mockRestore()
  })
})

describe('EarnFM com a fonte do aceite do Dephin (setConsentSource)', () => {
  const DEPHIN = { text: 'Compartilhar minha internet com o Dephin e parceiros (opcional)\nParte da internet...', ref: 'vc_' + 'a'.repeat(24), text_version: '2026-12-25', partners_version: '2026-12-25', lang: 'pt' }

  it('toque no diálogo não manda grant; o start manda o texto do Dephin e só então inicia', async () => {
    const fake = fakeFleet()
    const a = createEarnFmAdapter({ loadModule: () => fake.mod, showConsentDialog: async () => true })
    await a.init({ ...INIT, store: memoryStore() })
    a.setConsentSource(async () => DEPHIN)
    expect(await a.requestConsent()).toBe(true)
    expect(fake.calls.some((c) => c.method === 'storeConsent')).toBe(false)
    await a.start()
    expect(methods(fake.calls)).toEqual(['initialize', 'storeConsent:grant', 'startSdk'])
    const [text, hash, action, meta] = fake.calls[1].args as [string, null, string, Record<string, unknown>]
    expect(text).toBe(DEPHIN.text)
    expect(hash).toBeNull()
    expect(action).toBe('grant')
    expect(meta).toMatchObject({ vertal_device: 'desk-1', consent: 'dephin', dephin_ref: DEPHIN.ref, dephin_text_version: '2026-12-25', dephin_lang: 'pt' })
  })

  it('sem aceite do Dephin valendo (null): nem grant nem start', async () => {
    const fake = fakeFleet()
    const a = createEarnFmAdapter({ loadModule: () => fake.mod, showConsentDialog: async () => true })
    await a.init({ ...INIT, store: memoryStore() })
    a.setConsentSource(async () => null)
    await a.requestConsent()
    await expect(a.start()).rejects.toThrow(/sem aceite do Dephin/)
    expect(methods(fake.calls)).toEqual(['initialize'])
    expect((await a.status()).authCode).toBe('dephin_consent_missing')
  })

  it('desligar manda revoke com o mesmo texto e para', async () => {
    const fake = fakeFleet()
    const a = createEarnFmAdapter({ loadModule: () => fake.mod, showConsentDialog: async () => true })
    await a.init({ ...INIT, store: memoryStore() })
    a.setConsentSource(async () => DEPHIN)
    await a.requestConsent()
    await a.start()
    await a.optOut()
    expect(methods(fake.calls).slice(-2)).toEqual(['stopSdk', 'storeConsent:revoke'])
    expect(fake.calls[fake.calls.length - 1].args[0]).toBe(DEPHIN.text)
    expect(await a.isRunning()).toBe(false)
  })
})

// ── Ponta a ponta: main.js + dephin-consent.js + adapter EarnFM real + gateway falso ───────────────
const GW = 'https://gw.example'
const SHARE_TEXT = {
  pt: { label: 'Compartilhar minha internet com o Dephin e parceiros (opcional)', detail: 'Parte da internet que você não usa passa a ser usada por empresas parceiras.', partners: 'Ver parceiros' },
  es: { label: 'Compartir mi internet con Dephin y socios (opcional)', detail: 'Parte de la internet...', partners: 'Ver socios' },
  en: { label: 'Share my internet with Dephin and partners (optional)', detail: 'Part of the internet you do not use...', partners: 'See partners' },
}

function gateway({ textVersionNow = '2026-12-25' } = {}) {
  const state = { last: null as null | { action: string; text_version: string }, online: true, textVersionNow }
  const posts: Record<string, unknown>[] = []
  const fetchImpl = vi.fn(async (url: string, init?: { method?: string; body?: string }) => {
    if (!state.online) throw new Error('offline')
    const path = url.slice(GW.length)
    if (path === '/v1/share-consent/partners') {
      return { ok: true, json: async () => ({ version: '2026-12-25', text_version: state.textVersionNow, scope: 'bandwidth', partners: [{ id: 'earnfm', name: 'EarnFM', operator: 'TeraShift GmbH' }], text: SHARE_TEXT }) }
    }
    if (path.startsWith('/v1/share-consent/status?subject=vd_')) {
      const l = state.last
      const granted = Boolean(l && l.action === 'grant')
      return { ok: true, json: async () => ({ granted, needs_reconsent: !granted, partners_version: l ? '2026-12-25' : null, text_version: l ? l.text_version : null, scope: l ? 'bandwidth' : null, recorded_at: null }) }
    }
    if (path === '/v1/share-consent' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as { action: string; text_version: string }
      posts.push(body)
      state.last = { action: body.action, text_version: body.text_version }
      return { ok: true, json: async () => ({ ref: 'vc_' + String(posts.length).padStart(24, 'r'), action: body.action, recorded_at: 'x' }) }
    }
    return { ok: false, json: async () => ({}) }
  })
  return { state, posts, fetchImpl }
}

function e2e(gw = gateway()) {
  const store = memoryStore()
  const fake = fakeFleet()
  const adapter = createEarnFmAdapter({ loadModule: () => fake.mod, showConsentDialog: async () => true })
  const dephin = createDephinConsent({ gatewayUrl: GW, store, locale: 'pt-BR', fetchImpl: gw.fetchImpl, showDialog: async () => true })
  const app = { getPath: () => '/tmp/vertal-test', getLocale: () => 'pt-BR', on: vi.fn() }
  const ipcMain = { handle: () => {} }
  const config = { provider: () => 'earnfm', apiKey: () => 'k', providerApproved: () => true, heartbeatIntervalMs: 1e9, enableLogging: false }
  const node = setupVertalNode({ app, ipcMain, getWindow: () => null, config, adapter, store, dephin })
  return { node, fake, gw, store, dephin }
}

describe('Vertal Node: EarnFM recebe o texto do aceite do Dephin registrado no gateway', () => {
  it('ativar: aceite no gateway → storeConsent(texto do Dephin, grant) → startSdk', async () => {
    const { node, fake, gw } = e2e()
    await node.activate()
    expect(gw.posts[0]).toMatchObject({ action: 'grant', source: 'app', lang: 'pt', text_version: '2026-12-25' })
    expect(methods(fake.calls)).toEqual(['initialize', 'storeConsent:grant', 'startSdk'])
    expect(fake.calls[1].args[0]).toBe(`${SHARE_TEXT.pt.label}\n${SHARE_TEXT.pt.detail}`)
    expect((fake.calls[1].args[3] as Record<string, unknown>).dephin_ref).toBe('vc_' + '1'.padStart(24, 'r'))
  })

  it('revogado no gateway (site): syncDephin manda revoke à EarnFM e para', async () => {
    const { node, fake, gw, store } = e2e()
    await node.activate()
    gw.state.last = { action: 'revoke', text_version: '2026-12-25' }
    expect(await node.syncDephin()).toBe(true)
    expect(methods(fake.calls).slice(-2)).toEqual(['stopSdk', 'storeConsent:revoke'])
    expect((store.get(DEPHIN_STORE_KEY) as { action: string }).action).toBe('revoke')
    expect((await node.state()).running).toBe(false)
  })

  it('texto do gateway mudou de versão: não reproduz texto antigo, não inicia', async () => {
    const gw = gateway()
    const { node, fake } = e2e(gw)
    await node.activate()
    await node.pause()
    const n = fake.calls.length
    gw.state.textVersionNow = '2027-01-10'
    await expect(node.sdk.start()).rejects.toThrow(/sem aceite do Dephin/)
    expect(fake.calls.length).toBe(n)
  })

  it('gateway fora do ar: grantedText null e nada inicia', async () => {
    const gw = gateway()
    const { node, dephin, fake } = e2e(gw)
    await node.activate()
    gw.state.online = false
    expect(await dephin.grantedText()).toBeNull()
    const n = fake.calls.length
    await expect(node.sdk.start()).rejects.toThrow(/sem aceite do Dephin/)
    expect(fake.calls.length).toBe(n)
  })

  it('sem aceite no gateway: ativar com o diálogo recusado não chama storeConsent grant nem start', async () => {
    const gw = gateway()
    const store = memoryStore()
    const fake = fakeFleet()
    const adapter = createEarnFmAdapter({ loadModule: () => fake.mod, showConsentDialog: async () => false })
    const dephin = createDephinConsent({ gatewayUrl: GW, store, locale: 'pt-BR', fetchImpl: gw.fetchImpl })
    const node = setupVertalNode({ app: { getPath: () => '/tmp', getLocale: () => 'pt-BR', on: vi.fn() }, ipcMain: { handle: () => {} }, getWindow: () => null, config: { provider: () => 'earnfm', apiKey: () => 'k', providerApproved: () => true, heartbeatIntervalMs: 1e9 }, adapter, store, dephin })
    await node.activate()
    expect(gw.posts).toHaveLength(0)
    expect(methods(fake.calls)).toEqual(['initialize', 'storeConsent:revoke'])
  })
})
