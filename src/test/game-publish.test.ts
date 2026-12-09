import { describe, expect, it, vi } from 'vitest'
import JSZip from 'jszip'
import {
  cleanRunnerMessage, exeBaseName, gamePublishAllowed, gamePublishConfig, itchGamesFrom, itchTargetFrom, looksLikeGame,
  runnerClaimsOk, runnerTransitionOk, steamLaunchPaths, steamSettingsFrom, steamVdfs, validItchChannel, validItchKey,
} from '../../supabase/functions/_shared/gamePublish/core'
import { parseGamePublishAction, wantsGamePublish } from '../../supabase/functions/_shared/gamePublish/chatTool'
import { gamePublishAllowed as clientAllowed, gamePublishUrl } from '@/lib/gamePublish/flags'
import { GP_UI, gpErrorText, gpLang } from '@/lib/gamePublish/i18n'
import { runGamePublish } from '@/lib/gamePublish/runGamePublish'
import { gameAssets, gameZip, stripPreviewRuntime } from '@/lib/gamePublish/buildGame'
import { injectRuntime } from '@/lib/vibePreview/buildPreview'

const LAERCIO = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
const OTHER = '11111111-2222-3333-4444-555555555555'

describe('gamePublish · flags do servidor', () => {
  it('padrão: só a conta do Laércio', () => {
    const cfg = gamePublishConfig({})
    expect(gamePublishAllowed(cfg, LAERCIO)).toBe(true)
    expect(gamePublishAllowed(cfg, OTHER)).toBe(false)
  })
  it('false desliga até para ele; all libera todos; lista respeitada', () => {
    expect(gamePublishAllowed(gamePublishConfig({ VERTAL_GAME_PUBLISH_ENABLED: 'false' }), LAERCIO)).toBe(false)
    expect(gamePublishAllowed(gamePublishConfig({}, { enabled: 'off' }), LAERCIO)).toBe(false)
    expect(gamePublishAllowed(gamePublishConfig({}, { enabled: 'all' }), OTHER)).toBe(true)
    expect(gamePublishAllowed(gamePublishConfig({ VERTAL_GAME_PUBLISH_USER_IDS: OTHER }), OTHER)).toBe(true)
    expect(gamePublishAllowed(gamePublishConfig({ VERTAL_GAME_PUBLISH_USER_IDS: OTHER }), LAERCIO)).toBe(false)
  })
  it('lê do VERTAL_GPU_CONFIG e o avulso vence', () => {
    const gpu = JSON.stringify({ VERTAL_GAME_PUBLISH_ENABLED: 'false' })
    expect(gamePublishAllowed(gamePublishConfig({ VERTAL_GPU_CONFIG: gpu }), LAERCIO)).toBe(false)
    expect(gamePublishAllowed(gamePublishConfig({ VERTAL_GPU_CONFIG: gpu, VERTAL_GAME_PUBLISH_ENABLED: 'true' }), LAERCIO)).toBe(true)
  })
})

describe('gamePublish · itch.io', () => {
  it('chave, endereço e canal', () => {
    expect(validItchKey('a'.repeat(40))).toBe(true)
    expect(validItchKey('com espaço')).toBe(false)
    expect(itchTargetFrom('https://Fulano.itch.io/Meu-Jogo')).toBe('fulano/meu-jogo')
    expect(itchTargetFrom('fulano/meu_jogo')).toBe('fulano/meu_jogo')
    expect(itchTargetFrom('https://evil.com/x')).toBeNull()
    expect(validItchChannel('')).toBe('html5')
    expect(validItchChannel('windows-beta')).toBe('windows-beta')
    expect(validItchChannel('a b')).toBeNull()
  })
  it('lista de jogos enxuta', () => {
    const g = itchGamesFrom({ games: [{ id: 1, title: 'Space', url: 'https://fulano.itch.io/space' }, { id: 0, url: 'x' }] })
    expect(g).toEqual([{ id: 1, title: 'Space', url: 'https://fulano.itch.io/space', target: 'fulano/space', classification: undefined, published: undefined }])
    expect(itchGamesFrom({ errors: ['x'] })).toEqual([])
  })
})

describe('gamePublish · Steam', () => {
  it('valida as configurações', () => {
    expect(steamSettingsFrom({ app_id: '480' })).toEqual({ ok: false, error: 'depots' })
    expect(steamSettingsFrom({ app_id: 'abc', depots: { windows: '481' } })).toEqual({ ok: false, error: 'app_id' })
    expect(steamSettingsFrom({ app_id: '480', depots: { windows: '481', linux: '481' } })).toEqual({ ok: false, error: 'depots_dup' })
    expect(steamSettingsFrom({ app_id: '480', depots: { windows: '481' }, set_live: 'default' })).toEqual({ ok: false, error: 'set_live_default' })
    const ok = steamSettingsFrom({ app_id: '480', depots: { windows: '481', mac: '483' }, builder: 'meu_build', set_live: 'Beta' })
    expect(ok).toEqual({ ok: true, value: { app_id: '480', depots: { windows: '481', mac: '483' }, builder: 'meu_build', set_live: 'beta' } })
  })
  it('gera os VDFs do SteamPipe', () => {
    const files = steamVdfs({ app_id: '480', depots: { windows: '481', linux: '482' }, builder: '', set_live: 'beta' }, 'Vertal "Dev" build')
    expect(Object.keys(files).sort()).toEqual(['app_build_480.vdf', 'depot_build_481.vdf', 'depot_build_482.vdf'])
    expect(files['app_build_480.vdf']).toContain('"AppID" "480"')
    expect(files['app_build_480.vdf']).toContain('"SetLive" "beta"')
    expect(files['app_build_480.vdf']).toContain('"Desc" "Vertal \\"Dev\\" build"')
    expect(files['app_build_480.vdf']).toContain('"481" "depot_build_481.vdf"')
    expect(files['depot_build_482.vdf']).toContain('"ContentRoot" "@ROOT@/content/linux/"')
  })
  it('nome do executável e opções de inicialização', () => {
    expect(exeBaseName('Corrida das Galáxias!')).toBe('CorridaDasGalaxias')
    expect(exeBaseName('最好')).toBe('Game')
    expect(steamLaunchPaths('space run')).toEqual({ windows: 'SpaceRun.exe', linux: 'SpaceRun', mac: 'SpaceRun.app' })
  })
})

describe('gamePublish · executor', () => {
  const base = {
    iss: 'https://token.actions.githubusercontent.com', aud: 'vertal-game-publish', repository: 'kuboprotocol/vertaldev', ref: 'refs/heads/main',
    job_workflow_ref: 'kuboprotocol/vertaldev/.github/workflows/game-publish.yml@refs/heads/main', event_name: 'workflow_dispatch', exp: 2000, iat: 1000,
  }
  it('aceita só o workflow da main', () => {
    expect(runnerClaimsOk(base, 1500)).toEqual({ ok: true })
    expect(runnerClaimsOk({ ...base, repository: 'x/vertaldev' }, 1500)).toEqual({ ok: false, reason: 'repository' })
    expect(runnerClaimsOk({ ...base, ref: 'refs/heads/feat' }, 1500)).toEqual({ ok: false, reason: 'ref' })
    expect(runnerClaimsOk({ ...base, event_name: 'pull_request' }, 1500)).toEqual({ ok: false, reason: 'event' })
    expect(runnerClaimsOk({ ...base, job_workflow_ref: 'kuboprotocol/vertaldev/.github/workflows/ci.yml@refs/heads/main' }, 1500)).toEqual({ ok: false, reason: 'workflow' })
    expect(runnerClaimsOk(base, 3000)).toEqual({ ok: false, reason: 'exp' })
  })
  it('transições e mensagens', () => {
    expect(runnerTransitionOk('running', 'needs_guard_code')).toBe(true)
    expect(runnerTransitionOk('needs_guard_code', 'running')).toBe(true)
    expect(runnerTransitionOk('done', 'running')).toBe(false)
    expect(runnerTransitionOk('queued', 'needs_guard_code')).toBe(false)
    expect(cleanRunnerMessage('falhou\nsenha123 aqui', ['senha123'])).toBe('falhou *** aqui')
  })
})

describe('gamePublish · é um jogo?', () => {
  it('reconhece canvas/loop e título de jogo', () => {
    expect(looksLikeGame('Snake', [{ path: 'index.html', content: 'const c = el.getContext("2d"); requestAnimationFrame(loop)' }])).toBe(true)
    expect(looksLikeGame('Landing da padaria', [{ path: 'index.html', content: '<h1>Pães</h1>' }])).toBe(false)
  })
})

describe('gamePublish · Vertal Chat', () => {
  it('só entra quando a conversa fala de publicar jogo', () => {
    expect(wantsGamePublish(['quero publicar meu jogo na steam'])).toBe(true)
    expect(wantsGamePublish([{ content: 'sobe no itch.io' }])).toBe(true)
    expect(wantsGamePublish(['publish my game'])).toBe(true)
    expect(wantsGamePublish(['faz uma landing page'])).toBe(false)
  })
  it('valida a ação', () => {
    expect(parseGamePublishAction({ op: 'open', store: 'steam', project: 'ABCDEF01-2345-6789-abcd-ef0123456789' })).toEqual({ tool: 'game_publish', op: 'open', store: 'steam', project: 'abcdef01-2345-6789-abcd-ef0123456789' })
    expect(parseGamePublishAction({ op: 'open', store: 'xbox', project: 'x' })).toEqual({ tool: 'game_publish', op: 'open' })
    expect(parseGamePublishAction({ op: 'delete' })).toBeNull()
  })
  it('open abre a tela; status resume o que está conectado', async () => {
    const open = vi.fn()
    const r = await runGamePublish({ tool: 'game_publish', op: 'open', store: 'itch', project: 'p1' }, { open })
    expect(open).toHaveBeenCalledWith('/publicar-jogo?project=p1&store=itch')
    expect(r.result.ok).toBe(true)
    const call = vi.fn(async () => ({ ok: true as const, itch: { connected: true, username: 'fulano' }, steam: { configured: false }, jobs: [], runner: { instant: false } }))
    const s = await runGamePublish({ tool: 'game_publish', op: 'status' }, { call })
    expect(s.result.summary).toContain('itch.io: conectado (fulano)')
    expect(s.result.summary).toContain('US$ 100')
    const off = await runGamePublish({ tool: 'game_publish', op: 'status' }, { call: vi.fn(async () => ({ ok: false as const, error: 'not_found' })) })
    expect(off.result.ok).toBe(false)
  })
})

describe('gamePublish · tela e pacote', () => {
  it('flags do cliente: vazio = só ele; desligado = ninguém', () => {
    expect(clientAllowed(LAERCIO, { VITE_GAME_PUBLISH: 'true', VITE_GAME_PUBLISH_USER_IDS: '' })).toBe(true)
    expect(clientAllowed(OTHER, { VITE_GAME_PUBLISH: 'true', VITE_GAME_PUBLISH_USER_IDS: '' })).toBe(false)
    expect(clientAllowed(OTHER, { VITE_GAME_PUBLISH: 'true', VITE_GAME_PUBLISH_USER_IDS: '*' })).toBe(true)
    expect(clientAllowed(LAERCIO, { VITE_GAME_PUBLISH: 'false' })).toBe(false)
    expect(gamePublishUrl({})).toBe('/publicar-jogo')
  })
  it('textos nos três idiomas com as mesmas chaves de erro', () => {
    expect(gpLang('es-AR')).toBe('es')
    expect(gpLang('en')).toBe('en')
    expect(gpLang(undefined)).toBe('pt')
    const keys = Object.keys(GP_UI.pt.errors).sort()
    expect(Object.keys(GP_UI.en.errors).sort()).toEqual(keys)
    expect(Object.keys(GP_UI.es.errors).sort()).toEqual(keys)
    expect(gpErrorText('en', 'nope')).toBe(GP_UI.en.errors.unavailable)
  })
  it('tira o runtime do Preview e zipa com index.html na raiz', async () => {
    const html = injectRuntime('<!DOCTYPE html><html><head><title>x</title></head><body><canvas></canvas></body></html>')
    const clean = stripPreviewRuntime(html)
    expect(clean).not.toContain('data-vibe-runtime')
    const assets = gameAssets([{ path: 'public/levels.json', content: '{}' }, { path: 'src/App.tsx', content: 'x' }, { path: 'package.json', content: '{}' }])
    expect(assets.map((a) => a.path)).toEqual(['public/levels.json'])
    const bytes = await gameZip({ title: 'x', html: clean, isGame: true, assets }).generateAsync({ type: 'uint8array' })
    const zip = await JSZip.loadAsync(bytes)
    expect(Object.keys(zip.files).sort()).toEqual(['index.html', 'levels.json'])
  })
})
