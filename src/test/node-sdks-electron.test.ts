// Camada de provedores do Vertal Node (native/node-sdks/electron). Os SDKs reais não estão no
// repositório: os testes injetam módulos falsos via `loadModule`.
import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const { createAdapter, PROVIDER_IDS, PROVIDERS } = require('../../native/node-sdks/electron/adapters')
const { makeConfig, DEFAULT_PROVIDER } = require('../../native/node-sdks/electron/config')
const { setupVertalNode } = require('../../native/node-sdks/electron/main')

type Adapter = {
  id: string
  enabled: boolean
  init: (o: Record<string, unknown>) => Promise<void>
  requestConsent: (o?: Record<string, unknown>) => Promise<boolean>
  isOptedIn: () => Promise<boolean>
  isRunning: () => Promise<boolean>
  start: () => Promise<void>
  stop: () => Promise<void>
  optOut: () => Promise<void>
  onChange: (cb: (s: unknown) => void) => void
}

function memoryStore() {
  const data: Record<string, unknown> = {}
  return { get: (k: string) => data[k], set: (k: string, v: unknown) => void (data[k] = v), data }
}

// Espelha a API pública do @cashraven/electron 4.1.4 (index.d.ts do cr-sdk-electron.zip).
function fakeCashRaven({ accept = true } = {}) {
  type Inst = {
    opts: unknown
    consent: 'not_responded' | 'accepted' | 'declined' | 'revoked'
    running: boolean
    started: number
    stopped: number
    optedOut: number
    disposed: boolean
    optIn: () => void
  }
  const instances: Inst[] = []
  const eventHandlers: (() => void)[] = []
  class CashRaven {
    opts: unknown
    consent: Inst['consent'] = 'not_responded'
    running = false
    started = 0
    stopped = 0
    optedOut = 0
    disposed = false
    constructor(opts: unknown) {
      this.opts = opts
      instances.push(this as unknown as Inst)
    }
    optIn() {
      this.consent = 'accepted'
    }
    optOut() {
      this.consent = 'revoked'
      this.optedOut += 1
    }
    consentStatus() {
      return this.consent
    }
    isOptedIn() {
      return this.consent === 'accepted'
    }
    isRunning() {
      return this.running
    }
    start() {
      this.started += 1
      this.running = true
    }
    stop() {
      this.stopped += 1
      this.running = false
    }
    status() {
      return this.running ? 'SHARING' : 'STOPPED'
    }
    authStatus() {
      return { state: 'idle', code: 'idle', message: '', transient: true }
    }
    onEvent(handler: () => void) {
      eventHandlers.push(handler)
      return () => void eventHandlers.splice(eventHandlers.indexOf(handler), 1)
    }
    dispose() {
      this.disposed = true
    }
  }
  // showConsent: no aceite o próprio SDK chama optIn().
  const showConsent = vi.fn(async (client: Inst) => {
    if (accept) client.optIn()
    return accept
  })
  return { mod: { CashRaven, showConsent }, instances, showConsent, eventHandlers }
}

function fakeHoneygain() {
  const state = { isOptedIn: false, isRunning: false }
  class HgSdk {
    opts: unknown
    get isOptedIn() {
      return state.isOptedIn
    }
    get isRunning() {
      return state.isRunning
    }
    constructor(opts: unknown) {
      this.opts = opts
    }
    async requestConsent() {
      state.isOptedIn = true
    }
    async start() {
      state.isRunning = true
    }
    async stop() {
      state.isRunning = false
    }
    async optOut() {
      state.isOptedIn = false
      state.isRunning = false
    }
    on() {}
  }
  return { mod: { HgSdk }, state }
}

describe('node-sdks/electron — registro de provedores', () => {
  it('lista honeygain e cashraven ligados e os pendentes como stubs desligados', () => {
    expect(PROVIDER_IDS).toEqual(['honeygain', 'cashraven', 'pawns', 'bright', 'infatica', 'earnfm'])
    // Honeygain: código intacto e selecionável, mas marcado como aguardando aprovação.
    expect(PROVIDERS.honeygain).toMatchObject({ enabled: true, pending: 'aguardando aprovação' })
    expect(PROVIDERS.cashraven.pending).toBeUndefined()
    for (const id of ['pawns', 'bright', 'infatica', 'earnfm']) {
      const a: Adapter = createAdapter(id, { loadModule: () => { throw new Error('não deveria carregar') } })
      expect(a.enabled).toBe(false)
    }
  })

  it('recusa provedor desconhecido', () => {
    expect(() => createAdapter('foo')).toThrow(/NODE_SDK_PROVIDER inválido/)
  })

  it('stub desligado nunca inicia', async () => {
    const a: Adapter = createAdapter('pawns')
    await expect(a.start()).rejects.toThrow(/desativado/)
    expect(await a.isRunning()).toBe(false)
  })

  it('só carrega o pacote do provedor escolhido', () => {
    const loadModule = vi.fn()
    createAdapter('cashraven', { loadModule })
    expect(loadModule).not.toHaveBeenCalled() // carregado só no init()
  })
})

describe('node-sdks/electron — Cash Raven (API 4.1.4)', () => {
  it('consentimento primeiro: não inicia sem aceite', async () => {
    const fake = fakeCashRaven({ accept: false })
    const a: Adapter = createAdapter('cashraven', { loadModule: () => fake.mod })
    await a.init({ apiKey: 'k', uid: 'desk-1', store: memoryStore() })
    expect(await a.requestConsent({})).toBe(false)
    await expect(a.start()).rejects.toThrow(/sem consentimento/)
    expect(fake.instances[0].started).toBe(0)
  })

  it('aceite → start → status → optOut, com o estado sempre lido do SDK', async () => {
    const fake = fakeCashRaven()
    const store = memoryStore()
    const a: Adapter = createAdapter('cashraven', { loadModule: () => fake.mod })
    await a.init({ apiKey: 'k', uid: 'desk-1', store, appId: 'dev.vertal.node' })
    expect(fake.instances[0].opts).toEqual({ developerKey: 'k', uid: 'desk-1', appId: 'dev.vertal.node' })
    expect(await a.isOptedIn()).toBe(false)
    expect(await a.requestConsent({ parent: 'win' })).toBe(true)
    expect(fake.showConsent).toHaveBeenCalledWith(fake.instances[0], { parent: 'win' })
    // Já aceitou: não abre a tela de novo.
    expect(await a.requestConsent({ parent: 'win' })).toBe(true)
    expect(fake.showConsent).toHaveBeenCalledTimes(1)
    await a.start()
    expect(await a.isRunning()).toBe(true)
    expect(await a.status()).toEqual({ status: 'SHARING', authCode: null })
    expect(store.data).toEqual({}) // nada de cópia local do consentimento
    await a.optOut()
    expect(fake.instances[0].optedOut).toBe(1)
    expect(await a.isOptedIn()).toBe(false)
    expect(await a.isRunning()).toBe(false)
  })

  it('pausado continua "aceito" (consentStatus), sem pedir consentimento de novo', async () => {
    const fake = fakeCashRaven()
    const a: Adapter = createAdapter('cashraven', { loadModule: () => fake.mod })
    await a.init({ apiKey: 'k', uid: 'desk-1' })
    fake.instances[0].consent = 'accepted'
    expect(await a.requestConsent({})).toBe(true)
    expect(fake.showConsent).not.toHaveBeenCalled()
  })

  it('chave recusada aparece em status().authCode', async () => {
    const fake = fakeCashRaven()
    const a: Adapter = createAdapter('cashraven', { loadModule: () => fake.mod })
    await a.init({ apiKey: 'k', uid: 'desk-1' })
    const inst = fake.instances[0] as unknown as { authStatus: () => unknown; status: () => string }
    inst.authStatus = () => ({ state: 'rejected', code: 'unknown_key', message: 'x', transient: false })
    inst.status = () => 'ERROR'
    expect(await a.status()).toEqual({ status: 'ERROR', authCode: 'unknown_key' })
  })

  it('eventos do SDK (onEvent) avisam o onChange; dispose libera o cliente', async () => {
    const fake = fakeCashRaven()
    const a = createAdapter('cashraven', { loadModule: () => fake.mod }) as Adapter & { dispose: () => Promise<void> }
    await a.init({ apiKey: 'k', uid: 'desk-1' })
    const seen: unknown[] = []
    a.onChange((st) => seen.push(st))
    fake.eventHandlers[0]()
    expect(seen).toEqual([{ optedIn: false, running: false }])
    await a.dispose()
    expect(fake.instances[0].disposed).toBe(true)
    expect(fake.eventHandlers).toHaveLength(0)
  })

  it('exige developer key', async () => {
    const a: Adapter = createAdapter('cashraven', { loadModule: () => fakeCashRaven().mod })
    await expect(a.init({ apiKey: '', uid: 'x' })).rejects.toThrow(/developer key ausente/)
  })
})

describe('node-sdks/electron — Bright (sem SDK Electron)', () => {
  it('desktop fica como stub desligado e nunca carrega pacote', async () => {
    const loadModule = vi.fn()
    const a: Adapter = createAdapter('bright', { loadModule })
    expect(a.enabled).toBe(false)
    await expect(a.init({ apiKey: 'x' })).rejects.toThrow(/desativado/)
    expect(loadModule).not.toHaveBeenCalled()
  })
})

describe('node-sdks/electron — Honeygain', () => {
  it('mantém o fluxo antigo (requestConsent nativo, start, optOut)', async () => {
    const fake = fakeHoneygain()
    const a: Adapter = createAdapter('honeygain', { loadModule: () => fake.mod })
    await a.init({ apiKey: 'k' })
    await expect(a.start()).rejects.toThrow(/sem consentimento/)
    expect(await a.requestConsent()).toBe(true)
    await a.start()
    expect(await a.isRunning()).toBe(true)
    await a.optOut()
    expect(await a.isOptedIn()).toBe(false)
  })
})

describe('node-sdks/electron — config', () => {
  it('provedor padrão cashraven (Honeygain religável por config) e chave por provedor, sem vazar valor no erro', () => {
    const c = makeConfig({ CASHRAVEN_API_KEY_DESKTOP: 'secret-value' })
    expect(DEFAULT_PROVIDER).toBe('cashraven')
    expect(c.provider()).toBe('cashraven')
    expect(makeConfig({ NODE_SDK_PROVIDER: 'Honeygain' }).provider()).toBe('honeygain')
    expect(c.appId()).toBeUndefined()
    expect(makeConfig({ VERTAL_NODE_APP_ID: ' dev.vertal.node ' }).appId()).toBe('dev.vertal.node')
    expect(c.apiKey('cashraven')).toBe('secret-value')
    expect(() => c.apiKey('honeygain')).toThrow(/HONEYGAIN_API_KEY$/)
    try {
      makeConfig({ HONEYGAIN_API_KEY: '' }).apiKey('cashraven')
    } catch (e) {
      expect(String(e)).not.toMatch(/secret-value/)
    }
  })
})

describe('node-sdks/electron — main (heartbeat com provider)', () => {
  it('envia provider no heartbeat para vertal-node-heartbeat', async () => {
    const fake = fakeCashRaven()
    const handlers: Record<string, (...a: unknown[]) => unknown> = {}
    const fetchMock = vi.fn(async () => ({ status: 200, json: async () => ({ ok: true, credited: true }) }))
    vi.stubGlobal('fetch', fetchMock)
    const config = {
      ...makeConfig({
        NODE_SDK_PROVIDER: 'cashraven',
        CASHRAVEN_API_KEY_DESKTOP: 'k',
        VERTAL_SUPABASE_URL: 'https://x.supabase.co',
        VERTAL_SUPABASE_ANON_KEY: 'anon',
      }),
    }
    const appHandlers: Record<string, () => void> = {}
    const node = setupVertalNode({
      app: { on: (ev: string, fn: () => void) => void (appHandlers[ev] = fn), getPath: () => '/tmp' },
      ipcMain: { handle: (ch: string, fn: (...a: unknown[]) => unknown) => void (handlers[ch] = fn) },
      getWindow: () => null,
      config,
      loadModule: () => fake.mod,
      store: memoryStore(),
    })
    expect(node.provider).toBe('cashraven')
    const st = (await handlers['vertal-node:activate']()) as { optedIn: boolean; running: boolean }
    expect(st).toMatchObject({ provider: 'cashraven', optedIn: true, running: true, sdkStatus: { status: 'SHARING', authCode: null } })
    node.setAccessToken('tok')
    await node.heartbeat()
    const calls = fetchMock.mock.calls as unknown as [string, { body: string }][]
    const [url, init] = calls[calls.length - 1]
    expect(url).toBe('https://x.supabase.co/functions/v1/vertal-node-heartbeat')
    expect(JSON.parse(init.body)).toMatchObject({ provider: 'cashraven', platform: 'desktop', opted_in: true, running: true })
    node.setAccessToken(null)
    appHandlers['before-quit']()
    await Promise.resolve()
    expect(fake.instances[0].disposed).toBe(true) // Cash Raven: dispose() ao sair
    vi.unstubAllGlobals()
  })
})

// ── EarnFM (Fleetshare SDK) ──────────────────────────────────────────────────────────────────────
// Espelha o guia oficial do SDK Node.js (sdk-docs.earn.fm, lido em 2026-12-24): FleetSdk com
// initialize/storeConsent/startSdk/stopSdk (Promise<boolean>), getStatus() → { current_status, error }.
const { createEarnFmAdapter, consentText, STORE_KEY: EARNFM_STORE_KEY } = require('../../native/node-sdks/electron/adapters/earnfm')
const { buildConfig } = require('../../native/node-sdks/electron/scripts/inject-build-config')

function fakeEarnFm({ initOk = true, storeOk = true } = {}) {
  const calls: { method: string; args: unknown[] }[] = []
  const instances: { args: unknown[]; status: number }[] = []
  class FleetSdk {
    args: unknown[]
    status = 0
    constructor(...args: unknown[]) {
      this.args = args
      instances.push(this)
    }
    async initialize() {
      calls.push({ method: 'initialize', args: [] })
      return initOk
    }
    async storeConsent(...args: unknown[]) {
      calls.push({ method: 'storeConsent', args })
      return storeOk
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
    async destroyServer() {
      calls.push({ method: 'destroyServer', args: [] })
    }
  }
  return { mod: FleetSdk, calls, instances }
}

describe('node-sdks/electron — EarnFM (desligado por padrão)', () => {
  it('sem NODE_SDK_EARNFM_APPROVED=1 é stub desligado, mesmo escolhido', async () => {
    const loadModule = vi.fn()
    const a: Adapter = createAdapter('earnfm', { loadModule })
    expect(a.enabled).toBe(false)
    await expect(a.start()).rejects.toThrow(/desativado/)
    expect(loadModule).not.toHaveBeenCalled()
    expect(PROVIDERS.earnfm).toMatchObject({ enabled: false, approvalEnv: 'NODE_SDK_EARNFM_APPROVED' })
    expect(makeConfig({}).providerApproved('earnfm')).toBe(false)
    expect(makeConfig({ NODE_SDK_EARNFM_APPROVED: '0' }).providerApproved('earnfm')).toBe(false)
    expect(makeConfig({ NODE_SDK_EARNFM_APPROVED: '1' }).providerApproved('earnfm')).toBe(true)
    expect(makeConfig({}).providerApproved('cashraven')).toBe(true)
    expect(makeConfig({ EARNFM_API_KEY_DESKTOP: 'k' }).apiKey('earnfm')).toBe('k')
  })

  it('aprovado: adapter real, pacote carregado só no init()', () => {
    const loadModule = vi.fn()
    const a: Adapter = createAdapter('earnfm', { loadModule, approved: true })
    expect(a.enabled).toBe(true)
    expect(loadModule).not.toHaveBeenCalled()
  })

  it('build-config leva a chave e a trava da EarnFM', () => {
    expect(buildConfig({ EARNFM_API_KEY_DESKTOP: ' k ', NODE_SDK_EARNFM_APPROVED: '1' })).toMatchObject({
      EARNFM_API_KEY_DESKTOP: 'k',
      NODE_SDK_EARNFM_APPROVED: '1',
    })
  })
})

describe('node-sdks/electron — EarnFM (adapter)', () => {
  const init = { apiKey: 'k', uid: 'desk-1', userDataDir: '/data', locale: 'pt-BR' }

  it('consentimento primeiro: não inicia sem aceite e o SDK nasce com id pseudônimo e baseDir do app', async () => {
    const fake = fakeEarnFm()
    const a = createEarnFmAdapter({ loadModule: () => fake.mod, showConsentDialog: async () => true })
    await a.init({ ...init, store: memoryStore() })
    expect(fake.instances[0].args).toEqual(['k', 'desk-1', false, '/data/earnfm'])
    expect(await a.isOptedIn()).toBe(false)
    await expect(a.start()).rejects.toThrow(/sem consentimento/)
    expect(fake.calls.map((c) => c.method)).toEqual(['initialize'])
  })

  it('aceite → grant com o texto exato → start → status → optOut com revoke', async () => {
    const fake = fakeEarnFm()
    const dialog = vi.fn(async () => true)
    const store = memoryStore()
    const a = createEarnFmAdapter({ loadModule: () => fake.mod, showConsentDialog: dialog })
    await a.init({ ...init, store })
    const changes: unknown[] = []
    a.onChange((s: unknown) => changes.push(s))

    expect(await a.requestConsent()).toBe(true)
    const text = consentText('pt-BR')
    expect(dialog).toHaveBeenCalledTimes(1)
    expect((dialog.mock.calls[0] as unknown as [{ text: { full: string } }])[0].text.full).toBe(text.full)
    const grant = fake.calls.find((c) => c.method === 'storeConsent')!
    expect(grant.args).toEqual([text.full, null, 'grant', { vertal_device: 'desk-1', consent_version: text.version, lang: 'pt-BR' }])
    expect(store.data[EARNFM_STORE_KEY]).toMatchObject({ status: 'granted', hash: text.hash })
    expect(await a.isOptedIn()).toBe(true)

    await a.start()
    expect(await a.isRunning()).toBe(true)
    expect(await a.status()).toEqual({ status: 'CONNECTED', authCode: null })

    // Já aceitou: não mostra a tela de novo.
    expect(await a.requestConsent()).toBe(true)
    expect(dialog).toHaveBeenCalledTimes(1)

    await a.optOut()
    const last = fake.calls[fake.calls.length - 1]
    expect(last.method).toBe('storeConsent')
    expect(last.args[2]).toBe('revoke')
    expect(fake.calls.some((c) => c.method === 'stopSdk')).toBe(true)
    expect(await a.isOptedIn()).toBe(false)
    expect(await a.isRunning()).toBe(false)
    expect(store.data[EARNFM_STORE_KEY]).toMatchObject({ status: 'revoked', revokePending: false })
    expect(changes.length).toBeGreaterThan(0)
  })

  it('recusa manda revoke, não marca aceite e não inicia', async () => {
    const fake = fakeEarnFm()
    const store = memoryStore()
    const a = createEarnFmAdapter({ loadModule: () => fake.mod, showConsentDialog: async () => false })
    await a.init({ ...init, store })
    expect(await a.requestConsent()).toBe(false)
    expect(fake.calls.find((c) => c.method === 'storeConsent')!.args[2]).toBe('revoke')
    expect(store.data[EARNFM_STORE_KEY]).toMatchObject({ status: 'declined' })
    expect(await a.isOptedIn()).toBe(false)
    expect(fake.calls.some((c) => c.method === 'startSdk')).toBe(false)
  })

  it('se a EarnFM não registrar o aceite, não marca como aceito', async () => {
    const fake = fakeEarnFm({ storeOk: false })
    const store = memoryStore()
    const a = createEarnFmAdapter({ loadModule: () => fake.mod, showConsentDialog: async () => true })
    await a.init({ ...init, store })
    await expect(a.requestConsent()).rejects.toThrow(/não registrou/)
    expect(await a.isOptedIn()).toBe(false)
    expect(store.data[EARNFM_STORE_KEY]).toBeUndefined()
  })

  it('texto de consentimento novo pede o aceite de novo', async () => {
    const fake = fakeEarnFm()
    const store = memoryStore()
    store.set(EARNFM_STORE_KEY, { status: 'granted', hash: 'hash-de-um-texto-antigo' })
    const a = createEarnFmAdapter({ loadModule: () => fake.mod, showConsentDialog: async () => true })
    await a.init({ ...init, store })
    expect(await a.isOptedIn()).toBe(false)
  })

  it('revoke pendente (opt-out sem rede) é reenviado no próximo init', async () => {
    const offline = fakeEarnFm({ storeOk: false })
    const store = memoryStore()
    store.set(EARNFM_STORE_KEY, { status: 'granted', hash: consentText('pt-BR').hash })
    const a = createEarnFmAdapter({ loadModule: () => offline.mod, showConsentDialog: async () => true })
    await a.init({ ...init, store })
    await a.optOut()
    expect(store.data[EARNFM_STORE_KEY]).toMatchObject({ status: 'revoked', revokePending: true })

    const online = fakeEarnFm()
    const b = createEarnFmAdapter({ loadModule: () => online.mod, showConsentDialog: async () => true })
    await b.init({ ...init, store })
    expect(online.calls.map((c) => [c.method, c.args[2]])).toEqual([['initialize', undefined], ['storeConsent', 'revoke']])
    expect(store.data[EARNFM_STORE_KEY]).toMatchObject({ revokePending: false })
  })

  it('initialize() false derruba o init e exige API key e uid', async () => {
    const fake = fakeEarnFm({ initOk: false })
    const a = createEarnFmAdapter({ loadModule: () => fake.mod })
    await expect(a.init({ ...init, store: memoryStore() })).rejects.toThrow(/initialize\(\) falhou/)
    await expect(createEarnFmAdapter({ loadModule: () => fake.mod }).init({ apiKey: '', uid: 'x' })).rejects.toThrow(/API key ausente/)
    await expect(createEarnFmAdapter({ loadModule: () => fake.mod }).init({ apiKey: 'k', uid: '' })).rejects.toThrow(/uid ausente/)
  })

  it('texto: português para pt*, inglês para o resto, hash SHA-256 do texto mostrado', async () => {
    const { createHash } = await import('node:crypto')
    const pt = consentText('pt-BR')
    const en = consentText('en-US')
    expect(pt.lang).toBe('pt-BR')
    expect(consentText('pt-PT').lang).toBe('pt-BR')
    expect(en.lang).toBe('en')
    expect(pt.full).toContain('EarnFM')
    expect(pt.full).toContain('TeraShift GmbH')
    expect(pt.full).toMatch(/dados móveis/)
    expect(pt.full).toMatch(/desligar quando quiser/)
    expect(en.full).toMatch(/mobile data/)
    expect(pt.full.endsWith('[Ativar e apoiar] [Não, obrigado]')).toBe(true)
    expect(pt.hash).toBe(createHash('sha256').update(pt.full, 'utf8').digest('hex'))
  })

  it('Android monta o texto do mesmo jeito (o hash bate)', async () => {
    const { readFileSync } = await import('node:fs')
    const kt = readFileSync(
      require.resolve('../../native/node-sdks/android/app/src/earnfm/java/dev/vertal/node/sdk/EarnFmConsentText.kt'),
      'utf8',
    )
    expect(kt).toContain('val full: String = "$title\\n\\n${body.joinToString("\\n\\n")}\\n\\n[$accept] [$decline]"')
    expect(kt).toContain('if (locale.language.lowercase() == "pt") "pt-BR" else "en"')
  })
})

describe('node-sdks/electron — main com EarnFM', () => {
  const baseEnv = {
    NODE_SDK_PROVIDER: 'earnfm',
    EARNFM_API_KEY_DESKTOP: 'k',
    VERTAL_SUPABASE_URL: 'https://x.supabase.co',
    VERTAL_SUPABASE_ANON_KEY: 'anon',
  }
  const fakeApp = () => {
    const handlers: Record<string, () => void> = {}
    return {
      handlers,
      app: { on: (ev: string, fn: () => void) => void (handlers[ev] = fn), getPath: () => '/user-data', getLocale: () => 'en-US' },
    }
  }

  it('sem aprovação: fica desligado e não carrega o SDK', async () => {
    const loadModule = vi.fn()
    const { app } = fakeApp()
    const node = setupVertalNode({
      app,
      ipcMain: { handle: () => {} },
      getWindow: () => null,
      config: makeConfig(baseEnv, {}),
      loadModule,
      store: memoryStore(),
    })
    expect(node.provider).toBe('earnfm')
    expect(node.sdk.enabled).toBe(false)
    expect(await node.state()).toMatchObject({ provider: 'earnfm', enabled: false, optedIn: false, running: false })
    expect(loadModule).not.toHaveBeenCalled()
  })

  it('aprovado: ativar pede o consentimento, inicia, e sair chama destroyServer()', async () => {
    const fake = fakeEarnFm()
    const { app, handlers } = fakeApp()
    const loadModule = vi.fn((name: string) => {
      if (name === 'earnfm-nodejs-sdk') return fake.mod
      if (name === 'electron') return { dialog: { showMessageBox: async () => ({ response: 0 }) } }
      throw new Error(`inesperado: ${name}`)
    })
    const node = setupVertalNode({
      app,
      ipcMain: { handle: () => {} },
      getWindow: () => null,
      config: makeConfig({ ...baseEnv, NODE_SDK_EARNFM_APPROVED: '1' }, {}),
      loadModule,
      store: memoryStore(),
    })
    expect(node.sdk.enabled).toBe(true)
    const st = await node.activate()
    expect(st).toMatchObject({ provider: 'earnfm', enabled: true, optedIn: true, running: true, sdkStatus: { status: 'CONNECTED' } })
    expect(fake.instances[0].args[3]).toBe('/user-data/earnfm')
    const grant = fake.calls.find((c) => c.method === 'storeConsent')!
    expect(grant.args[2]).toBe('grant')
    expect(String(grant.args[0])).toContain('Enable and support us') // app.getLocale() = en-US
    handlers['before-quit']()
    await new Promise((r) => setTimeout(r, 0))
    expect(fake.calls.some((c) => c.method === 'destroyServer')).toBe(true)
  })
})
