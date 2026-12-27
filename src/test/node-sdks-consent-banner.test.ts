// @vitest-environment jsdom
// Aceite do Vertal Node dentro da janela (consent-ui.js + renderer/dephinConsentBanner.js): visual do aviso de
// cookies, resumo + "rolo" com o texto completo e os parceiros; diálogo nativo de reserva sem banner montado.
import { createRequire } from 'node:module'
import { describe, expect, it, vi } from 'vitest'
import { mountDephinConsentBanner } from '../../native/node-sdks/electron/renderer/dephinConsentBanner.js'

const require = createRequire(import.meta.url)
const { createConsentUi } = require('../../native/node-sdks/electron/consent-ui')
const { createDephinConsent } = require('../../native/node-sdks/electron/dephin-consent')
const { setupVertalNode } = require('../../native/node-sdks/electron/main')

const GW = 'https://gw.example'
const LIST = {
  version: '2026-12-25',
  text_version: '2026-12-27',
  scope: 'bandwidth',
  partners: [{ id: 'earnfm', name: 'EarnFM', operator: 'TeraShift GmbH', country: 'CH', shares: ['bandwidth'], privacy_url: 'https://earn.fm/en/privacy' }],
  text: {
    pt: { label: 'Compartilhar a internet', detail: 'Parágrafo um.\n\nParágrafo dois.', accept: 'Aceitar e ativar', later: 'Agora não', toggle: 'Compartilhar internet' },
    en: { label: 'Share internet', detail: 'One.\n\nTwo.', accept: 'Accept and turn on', later: 'Not now', toggle: 'Share internet' },
  },
  grant_sources: ['app'],
}

/** ipcMain + janela falsos: o "renderer" é uma função que recebe o que o main manda. */
function fakeElectron() {
  const on: Record<string, (e: unknown, m?: unknown) => void> = {}
  const handlers: Record<string, (...a: unknown[]) => unknown> = {}
  const sent: { ch: string; payload: unknown }[] = []
  const destroyed: (() => void)[] = []
  const webContents = {
    isDestroyed: () => false,
    send: (ch: string, payload: unknown) => sent.push({ ch, payload }),
    once: (ev: string, cb: () => void) => ev === 'destroyed' && destroyed.push(cb),
  }
  const win = { isDestroyed: () => false, webContents }
  const ipcMain = {
    on: (ch: string, fn: (e: unknown, m?: unknown) => void) => void (on[ch] = fn),
    handle: (ch: string, fn: (...a: unknown[]) => unknown) => void (handlers[ch] = fn),
  }
  const ready = () => on['vertal-node:consent-ui-ready']({ sender: webContents })
  const answer = (id: number, accepted: boolean) => on['vertal-node:consent-answer']({ sender: webContents }, { id, accepted })
  return { ipcMain, win, sent, handlers, ready, answer, destroy: () => destroyed.forEach((f) => f()) }
}

const flush = () => new Promise((r) => setTimeout(r, 0))

describe('consent-ui.js', () => {
  it('sem banner montado: usa o diálogo de reserva', async () => {
    const fx = fakeElectron()
    const fallback = vi.fn(async () => true)
    const ui = createConsentUi({ ipcMain: fx.ipcMain, getWindow: () => fx.win, fallback })
    expect(ui.ready()).toBe(false)
    await expect(ui.show({ screen: { title: 't', body: 'b', accept: 'a', later: 'l' } })).resolves.toBe(true)
    expect(fallback).toHaveBeenCalled()
    expect(fx.sent).toHaveLength(0)
  })

  it('com banner: manda título, corpo, resumo e parceiros e espera o clique', async () => {
    const fx = fakeElectron()
    const ui = createConsentUi({ ipcMain: fx.ipcMain, getWindow: () => fx.win })
    fx.ready()
    const p = ui.show({
      screen: { title: 'T', body: 'B', accept: 'Aceitar e ativar', later: 'Agora não' },
      partners: LIST.partners,
      ui: { summary: 'Resumo', details: 'Ver detalhes', hide: 'Fechar detalhes', partners: 'Parceiros', privacy: 'Política' },
    })
    const msg = fx.sent[0].payload as { id: number; summary: string; partners: { name: string; privacy_url: string }[] }
    expect(fx.sent[0].ch).toBe('vertal-node:consent-show')
    expect(msg.summary).toBe('Resumo')
    expect(msg.partners[0]).toMatchObject({ name: 'EarnFM', privacy_url: 'https://earn.fm/en/privacy' })
    fx.answer(msg.id + 99, true) // resposta de outra pergunta: ignorada
    fx.answer(msg.id, false)
    await expect(p).resolves.toBe(false)
  })

  it('uma pergunta por vez; janela fechada com a pergunta aberta = recusa', async () => {
    const fx = fakeElectron()
    const ui = createConsentUi({ ipcMain: fx.ipcMain, getWindow: () => fx.win })
    fx.ready()
    const s = { screen: { title: 'T', body: 'B', accept: 'a', later: 'l' } }
    const p1 = ui.show(s)
    const p2 = ui.show(s)
    expect(p2).toBe(p1)
    fx.destroy()
    await expect(p1).resolves.toBe(false)
  })

  it('link de privacidade só https', () => {
    const fx = fakeElectron()
    const ui = createConsentUi({ ipcMain: fx.ipcMain, getWindow: () => fx.win })
    fx.ready()
    void ui.show({ screen: { title: 'T', body: 'B', accept: 'a', later: 'l' }, partners: [{ name: 'X', privacy_url: 'javascript:alert(1)' }] })
    expect((fx.sent[0].payload as { partners: { privacy_url: string }[] }).partners[0].privacy_url).toBe('')
  })
})

describe('Vertal Node: aceite no banner (main.js)', () => {
  function setup() {
    const fx = fakeElectron()
    const data: Record<string, unknown> = {}
    const store = { get: (k: string) => data[k], set: (k: string, v: unknown) => void (data[k] = v) }
    const fetchImpl = vi.fn(async (url: string, init?: { method?: string }) => {
      const path = url.slice(GW.length)
      if (path === '/v1/share-consent/partners') return { ok: true, json: async () => LIST }
      if (path === '/v1/share-consent' && init?.method === 'POST') return { ok: true, json: async () => ({ ref: 'vc_' + 'r'.repeat(24), recorded_at: 'now' }) }
      return { ok: false, json: async () => ({}) }
    })
    const nativeDialog = vi.fn(async () => true)
    const dephin = createDephinConsent({ gatewayUrl: GW, store, locale: 'pt-BR', fetchImpl, showDialog: nativeDialog })
    const adapter = {
      id: 'earnfm', enabled: true, optedIn: false, running: false,
      init: async () => {}, requestConsent: vi.fn(async () => true), isOptedIn: async () => adapter.optedIn, isRunning: async () => adapter.running,
      start: vi.fn(async () => void (adapter.running = true)), stop: async () => {}, optOut: async () => {}, onChange: () => {},
    }
    const app = { getPath: () => '/tmp/vertal-test', getLocale: () => 'pt-BR', on: vi.fn() }
    const config = { provider: () => 'earnfm', apiKey: () => 'k', providerApproved: () => true, heartbeatIntervalMs: 1e9, enableLogging: false }
    setupVertalNode({ app, ipcMain: fx.ipcMain, getWindow: () => fx.win, config, adapter, store, dephin })
    return { fx, adapter, nativeDialog }
  }

  it('banner montado: a tela sai no banner (não no diálogo nativo) e o clique liga', async () => {
    const { fx, adapter, nativeDialog } = setup()
    fx.ready()
    const done = fx.handlers['vertal-node:activate']({}, {}) as Promise<{ running: boolean }>
    for (let i = 0; i < 20 && !fx.sent.some((s) => s.ch === 'vertal-node:consent-show'); i++) await flush()
    const show = fx.sent.find((s) => s.ch === 'vertal-node:consent-show')!.payload as { id: number; title: string; body: string; accept: string; summary: string }
    expect(show).toMatchObject({ title: LIST.text.pt.label, body: LIST.text.pt.detail, accept: 'Aceitar e ativar' })
    expect(show.summary.length).toBeGreaterThan(0)
    fx.answer(show.id, true)
    await done
    expect(nativeDialog).not.toHaveBeenCalled()
    expect(adapter.start).toHaveBeenCalled()
  })

  it('"Agora não" no banner não liga nada', async () => {
    const { fx, adapter } = setup()
    fx.ready()
    const done = fx.handlers['vertal-node:activate']({}, {}) as Promise<unknown>
    for (let i = 0; i < 20 && !fx.sent.some((s) => s.ch === 'vertal-node:consent-show'); i++) await flush()
    const show = fx.sent.find((s) => s.ch === 'vertal-node:consent-show')!.payload as { id: number }
    fx.answer(show.id, false)
    await done
    expect(adapter.start).not.toHaveBeenCalled()
  })
})

describe('renderer/dephinConsentBanner.js', () => {
  function mount() {
    document.body.innerHTML = ''
    let onShow: (p: unknown) => void = () => {}
    const consent = { ready: vi.fn(), onShow: (cb: (p: unknown) => void) => void (onShow = cb), answer: vi.fn() }
    mountDephinConsentBanner({ consent })
    onShow({
      id: 1, title: 'Título', body: 'Um.\n\nDois.', summary: 'Resumo curto.', accept: 'Aceitar e ativar', later: 'Agora não',
      details: 'Ver detalhes', hide: 'Fechar detalhes', partnersLabel: 'Parceiros', privacyLabel: 'Política de privacidade',
      fromSite: '', partners: [{ name: 'Massive', operator: 'Massive Computing, Inc.', country: 'US', privacy_url: 'https://joinmassive.com/monetization-sdk-privacy-policy' }],
    })
    return consent
  }

  it('fechado: título, resumo e os dois botões; o rolo começa fechado', () => {
    const consent = mount()
    expect(consent.ready).toHaveBeenCalled()
    const box = document.getElementById('vertal-node-consent')!
    expect(box.getAttribute('role')).toBe('region') // não é modal
    expect(box.querySelector('.vtn-t')!.textContent).toBe('Título')
    expect([...box.querySelectorAll('.vtc-b button')].map((b) => b.textContent)).toEqual(['Agora não', 'Aceitar e ativar'])
    expect((box.querySelector('.vtn-roll') as HTMLElement).dataset.open).toBe('0')
    expect(box.querySelector('.vtn-more')!.getAttribute('aria-expanded')).toBe('false')
  })

  it('"Ver detalhes" abre o rolo com o texto completo e os parceiros; clicar de novo fecha', () => {
    mount()
    const more = document.querySelector('.vtn-more') as HTMLButtonElement
    more.click()
    const roll = document.querySelector('.vtn-roll') as HTMLElement
    expect(roll.dataset.open).toBe('1')
    expect(more.textContent).toBe('Fechar detalhes')
    expect([...roll.querySelectorAll('p')].map((p) => p.textContent)).toEqual(['Um.', 'Dois.', 'Parceiros'])
    expect(roll.querySelector('.vtc-p strong')!.textContent).toBe('Massive')
    expect(roll.querySelector('a')!.getAttribute('href')).toBe('https://joinmassive.com/monetization-sdk-privacy-policy')
    more.click()
    expect(roll.dataset.open).toBe('0')
  })

  it('clicar no resumo também abre o rolo; não existe botão "Ver parceiros"', () => {
    mount()
    ;(document.querySelector('.vtn-s') as HTMLElement).click()
    expect((document.querySelector('.vtn-roll') as HTMLElement).dataset.open).toBe('1')
    expect([...document.querySelectorAll('button')].some((b) => /parceiros/i.test(b.textContent || ''))).toBe(false)
  })

  it('cada botão responde uma vez e fecha o banner', () => {
    const consent = mount()
    ;(document.querySelector('.vtc-y') as HTMLButtonElement).click()
    expect(consent.answer).toHaveBeenCalledWith(1, true)
    expect(document.getElementById('vertal-node-consent')).toBeNull()
    const c2 = mount()
    ;(document.querySelector('.vtc-n') as HTMLButtonElement).click()
    expect(c2.answer).toHaveBeenCalledWith(1, false)
  })
})
