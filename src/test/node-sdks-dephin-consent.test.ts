// Aceite único do Dephin no Vertal Node (native/node-sdks/electron/dephin-consent.js + gate em main.js).
import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'

const require = createRequire(import.meta.url)
const { createDephinConsent, covers, STORE_KEY, DISMISS_KEY, TEXT_VERSION_KEY } = require('../../native/node-sdks/electron/dephin-consent')
const { setupVertalNode } = require('../../native/node-sdks/electron/main')
const { makeConfig } = require('../../native/node-sdks/electron/config')

const GW = 'https://gw.example'
const SITE_REF = 'vc_' + 'S'.repeat(24)
// Mesmo formato do gateway (vertal-ai-grid gateway/src/consent/share-consent.ts, TEXT_VERSION 2026-12-27).
const TEXT = {
  pt: {
    label: 'Compartilhar a internet que este aparelho não usa e ganhar créditos Vertal',
    detail: 'Ao tocar em "Aceitar e ativar"... terceiros... dados móveis... desligar a qualquer momento no interruptor "Compartilhar internet".',
    partners: 'Ver parceiros',
    accept: 'Aceitar e ativar',
    later: 'Agora não',
    toggle: 'Compartilhar internet',
  },
  en: { label: "Share this device's unused internet and earn Vertal credits", detail: 'By tapping...', partners: 'See partners', accept: 'Accept and turn on', later: 'Not now', toggle: 'Share internet' },
}
const LIST = {
  version: '2026-12-25',
  text_version: '2026-12-27',
  scope: 'bandwidth',
  partners: [{ id: 'earnfm', name: 'EarnFM', operator: 'TeraShift GmbH', country: 'CH', shares: ['bandwidth'] }],
  text: TEXT,
  grant_sources: ['app'],
}

type Post = { body: Record<string, unknown>; headers: Record<string, string> }
type Init = { method?: string; body?: string; headers?: Record<string, string> }
type FakeAdapter = {
  id: string
  enabled: boolean
  optedIn: boolean
  running: boolean
  consentAsked: number
  init: () => Promise<void>
  requestConsent: () => Promise<boolean>
  isOptedIn: () => Promise<boolean>
  isRunning: () => Promise<boolean>
  start: ReturnType<typeof vi.fn>
  stop: () => Promise<void>
  optOut: () => Promise<void>
  onChange: () => void
}

function memoryStore() {
  const data: Record<string, unknown> = {}
  return { get: (k: string) => data[k], set: (k: string, v: unknown) => void (data[k] = v), data }
}

/** Gateway falso: lista, recibo do site e gravações. */
function fakeGateway({ online = true, siteGranted = true, list = LIST as Record<string, unknown> } = {}) {
  const posts: Post[] = []
  const fetchImpl = vi.fn(async (url: string, init?: Init) => {
    if (!online) throw new Error('offline')
    const path = url.slice(GW.length)
    if (path === '/v1/share-consent/partners') return { ok: true, json: async () => list }
    if (path.startsWith('/v1/share-consent/ref/')) {
      return { ok: true, json: async () => ({ granted: siteGranted, needs_reconsent: !siteGranted }) }
    }
    if (path === '/v1/share-consent' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>
      posts.push({ body, headers: init.headers ?? {} })
      return { ok: true, json: async () => ({ ref: 'vc_' + String(posts.length).padStart(24, 'r'), action: body.action, recorded_at: '2026-12-25T18:30:00Z' }) }
    }
    return { ok: false, json: async () => ({}) }
  })
  return { fetchImpl, posts }
}

function fakeAdapter({ accept = true, optedIn = false } = {}) {
  const a: FakeAdapter = {
    id: 'earnfm',
    enabled: true,
    optedIn,
    running: false,
    consentAsked: 0,
    init: vi.fn(async () => {}),
    requestConsent: vi.fn(async () => {
      a.consentAsked += 1
      if (accept) a.optedIn = true
      return accept
    }),
    isOptedIn: async () => a.optedIn,
    isRunning: async () => a.running,
    start: vi.fn(async () => {
      if (!a.optedIn) throw new Error('sem consentimento')
      a.running = true
    }),
    stop: vi.fn(async () => void (a.running = false)),
    optOut: vi.fn(async () => {
      a.optedIn = false
      a.running = false
    }),
    onChange: () => {},
  }
  return a
}

function fakeApp() {
  return { getPath: () => '/tmp/vertal-test', getLocale: () => 'pt-BR', on: vi.fn() }
}
function fakeIpc() {
  const handlers: Record<string, (...a: unknown[]) => unknown> = {}
  return { handle: (ch: string, fn: (...a: unknown[]) => unknown) => void (handlers[ch] = fn), handlers }
}
const config = { provider: () => 'earnfm', apiKey: () => 'k', providerApproved: () => true, heartbeatIntervalMs: 1e9, enableLogging: false }

function setup({ gw = fakeGateway(), adapter = fakeAdapter() as FakeAdapter & { setHostConsentScreen?: (s: unknown) => void }, dialogAnswer = true } = {}) {
  const store = memoryStore()
  const showDialog = vi.fn(async (opts: { fromSite?: boolean; screen?: { title: string; body: string; accept: string; later: string } }) => Boolean(opts) && dialogAnswer)
  const dephin = createDephinConsent({ gatewayUrl: GW, store, locale: 'pt-BR', fetchImpl: gw.fetchImpl, showDialog })
  const node = setupVertalNode({ app: fakeApp(), ipcMain: fakeIpc(), getWindow: () => null, config, adapter, store, dephin })
  return { node, adapter, gw, store, showDialog, dephin }
}

describe('dephin-consent.js', () => {
  it('escopo: aceite cobre o escopo atual; escopo novo exige aceite de novo', () => {
    expect(covers('bandwidth', 'bandwidth')).toBe(true)
    expect(covers('bandwidth', 'bandwidth,storage')).toBe(false)
    expect(covers(null, 'bandwidth')).toBe(false)
  })

  it('só https', () => {
    expect(() => createDephinConsent({ gatewayUrl: 'http://gw.example', store: memoryStore() })).toThrow(/https/)
  })

  it('subject do aparelho é aleatório (vd_...) e não é o deviceId', () => {
    const store = memoryStore()
    const d = createDephinConsent({ gatewayUrl: GW, store, fetchImpl: fakeGateway().fetchImpl })
    expect(d.subject()).toMatch(/^vd_[0-9a-f]{36}$/)
    expect(createDephinConsent({ gatewayUrl: GW, store, fetchImpl: fakeGateway().fetchImpl }).subject()).toBe(d.subject())
  })
})

describe('Vertal Node com NODE_SDK_REQUIRE_DEPHIN_CONSENT', () => {
  it('desligado por padrão na config; ligado pede a URL do gateway', () => {
    expect(makeConfig({}, {}).requireDephinConsent()).toBe(false)
    const c = makeConfig({ NODE_SDK_REQUIRE_DEPHIN_CONSENT: '1' }, {})
    expect(c.requireDephinConsent()).toBe(true)
    expect(() => c.dephinGatewayUrl()).toThrow(/VERTAL_DEPHIN_GATEWAY_URL/)
  })

  it('a tela mostra o texto do gateway (título, texto e botões), sem texto próprio do app', async () => {
    const { node, showDialog } = setup()
    await node.activate()
    const sc = showDialog.mock.calls[0][0].screen!
    expect(sc.title).toBe(TEXT.pt.label)
    expect(sc.body).toBe(TEXT.pt.detail)
    expect([sc.accept, sc.later]).toEqual(['Aceitar e ativar', 'Agora não'])
  })

  it('parceiro com tela própria no SDK: tela do Dephin e depois a do parceiro; grava o aceite e liga', async () => {
    const { node, adapter, gw, showDialog } = setup()
    const s = await node.activate()
    expect(showDialog).toHaveBeenCalledTimes(1)
    expect(adapter.consentAsked).toBe(1)
    expect(gw.posts).toHaveLength(1)
    expect(gw.posts[0].body).toMatchObject({ app: 'vertalnode', source: 'app', action: 'grant', lang: 'pt', partners_version: LIST.version, text_version: LIST.text_version })
    expect(gw.posts[0].body.linked_ref).toBeUndefined()
    expect(gw.posts[0].headers.Origin).toBeUndefined()
    expect(adapter.running).toBe(true)
    expect(s.dephinConsent).toBe(true)
    expect(s.toggleLabel).toBe('Compartilhar internet')
  })

  it('parceiro sem tela própria (EarnFM): UM toque, o adapter mostra a tela do Dephin', async () => {
    const adapter = fakeAdapter() as FakeAdapter & { setHostConsentScreen: ReturnType<typeof vi.fn> }
    adapter.setHostConsentScreen = vi.fn()
    const { node, gw, showDialog } = setup({ adapter })
    await node.activate()
    expect(showDialog).not.toHaveBeenCalled()
    expect(adapter.consentAsked).toBe(1)
    expect(adapter.setHostConsentScreen.mock.calls[0][0]).toMatchObject({ title: TEXT.pt.label, body: TEXT.pt.detail, accept: 'Aceitar e ativar', later: 'Agora não', full: `${TEXT.pt.label}\n${TEXT.pt.detail}` })
    expect(gw.posts).toHaveLength(1)
    expect(adapter.running).toBe(true)
  })

  it('opt-in antigo do site (recibo vc_): entra como linked_ref', async () => {
    const { node, adapter, gw } = setup()
    await node.confirmFromSite(SITE_REF)
    expect(adapter.consentAsked).toBe(1)
    expect(gw.posts[0].body.linked_ref).toBe(SITE_REF)
    expect(adapter.running).toBe(true)
  })

  it('recibo do site revogado ou inválido não entra como linked_ref', async () => {
    const { node, gw } = setup({ gw: fakeGateway({ siteGranted: false }) })
    await node.confirmFromSite(SITE_REF)
    expect(gw.posts[0].body.linked_ref).toBeUndefined()
    const other = setup()
    await other.node.confirmFromSite('vc_x')
    expect(other.gw.fetchImpl.mock.calls.some((c: unknown[]) => String(c[0]).includes('/ref/'))).toBe(false)
  })

  it('gateway sem texto: não mostra tela nem liga', async () => {
    const { node, adapter, gw } = setup({ gw: fakeGateway({ list: { ...LIST, text: undefined } }) })
    const s = await node.activate()
    expect(s.error).toBe('dephin_text_missing')
    expect(gw.posts).toHaveLength(0)
    expect(adapter.start).not.toHaveBeenCalled()
  })

  it('recusar no app não grava aceite e não liga', async () => {
    const { node, adapter, gw } = setup({ adapter: fakeAdapter({ accept: false }) })
    await node.activate()
    expect(gw.posts).toHaveLength(0)
    expect(adapter.start).not.toHaveBeenCalled()
  })

  it('parceiro já aceito antes (atualização do app): só a tela do Dephin, um toque', async () => {
    const { node, adapter, gw, showDialog } = setup({ adapter: fakeAdapter({ optedIn: true }) })
    await node.confirmFromSite(SITE_REF)
    expect(showDialog).toHaveBeenCalledTimes(1)
    expect(showDialog.mock.calls[0][0]).toMatchObject({ fromSite: true })
    expect(adapter.consentAsked).toBe(0)
    expect(gw.posts[0].body.linked_ref).toBe(SITE_REF)
    expect(adapter.running).toBe(true)
  })

  it('"Agora não" no aviso do Dephin: não liga nem com o parceiro aceito', async () => {
    const { node, adapter, gw } = setup({ adapter: fakeAdapter({ optedIn: true }), dialogAnswer: false })
    await node.activate()
    expect(gw.posts).toHaveLength(0)
    expect(adapter.start).not.toHaveBeenCalled()
  })

  it('sem gateway não liga (sem registro auditável não há compartilhamento)', async () => {
    const { node, adapter } = setup({ gw: fakeGateway({ online: false }) })
    const s = await node.activate()
    expect(s.error).toBe('dephin_gateway_unreachable')
    expect(adapter.start).not.toHaveBeenCalled()
  })

  it('não retoma sozinho sem o aceite do Dephin, mesmo com o parceiro aceito', async () => {
    const { adapter, node } = setup({ adapter: fakeAdapter({ optedIn: true }) })
    await node.ready
    await new Promise((r) => setTimeout(r, 0))
    expect(adapter.start).not.toHaveBeenCalled()
  })

  it('desligar revoga o aceite do Dephin e grava a revogação', async () => {
    const { node, gw, store } = setup()
    await node.activate()
    await node.optOut()
    expect(gw.posts.at(-1)?.body).toMatchObject({ action: 'revoke', source: 'app' })
    const saved = store.get(STORE_KEY) as { action: string; revokePending?: boolean }
    expect(saved.action).toBe('revoke')
    expect(saved.revokePending).toBe(false)
  })

  it('parceiro novo que muda o que é compartilhado pede de novo', async () => {
    const gw = fakeGateway()
    const { node, store, dephin } = setup({ gw })
    await node.activate()
    expect(dephin.granted()).toBe(true)
    store.set('dephin.scope', 'bandwidth,storage')
    expect(dephin.granted()).toBe(false)
  })

  it('texto novo no gateway (text_version): o aceite antigo deixa de valer', async () => {
    const { node, store, dephin } = setup()
    await node.activate()
    expect(dephin.granted()).toBe(true)
    store.set(TEXT_VERSION_KEY, '2027-02-01')
    expect(dephin.granted()).toBe(false)
  })
})

describe('Vertal Node: tela na primeira abertura (firstRun)', () => {
  it('primeira abertura: mostra a tela uma vez; aceito, nunca mais pergunta', async () => {
    const { node, showDialog, adapter } = setup()
    await node.firstRun()
    expect(showDialog).toHaveBeenCalledTimes(1)
    expect(adapter.running).toBe(true)
    await node.firstRun()
    await node.firstRun()
    expect(showDialog).toHaveBeenCalledTimes(1)
  })

  it('"Agora não" na primeira abertura: lembrado para este texto, não pergunta sozinho de novo', async () => {
    const { node, showDialog, store, adapter } = setup({ dialogAnswer: false })
    await node.firstRun()
    expect(showDialog).toHaveBeenCalledTimes(1)
    expect(store.get(DISMISS_KEY)).toBe(LIST.text_version)
    await node.firstRun()
    expect(showDialog).toHaveBeenCalledTimes(1)
    expect(adapter.start).not.toHaveBeenCalled()
    // o botão/interruptor (pedido explícito) ainda abre a tela
    await node.activate()
    expect(showDialog).toHaveBeenCalledTimes(2)
  })

  it('texto do gateway mudou depois do "Agora não": pergunta uma vez de novo', async () => {
    const { node, showDialog, store } = setup({ dialogAnswer: false })
    await node.firstRun()
    store.set(DISMISS_KEY, '2026-01-01')
    await node.firstRun()
    expect(showDialog).toHaveBeenCalledTimes(2)
  })

  it('quem desligou no interruptor não é perguntado de novo ao abrir', async () => {
    const { node, showDialog } = setup()
    await node.firstRun()
    await node.optOut()
    await node.firstRun()
    expect(showDialog).toHaveBeenCalledTimes(1)
  })

  it('sem o Dephin exigido, firstRun não mostra nada', async () => {
    const adapter = fakeAdapter()
    const node = setupVertalNode({ app: fakeApp(), ipcMain: fakeIpc(), getWindow: () => null, config, adapter, store: memoryStore() })
    await node.firstRun()
    expect(adapter.consentAsked).toBe(0)
  })
})
