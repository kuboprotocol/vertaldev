#!/usr/bin/env node
// Executor do "Publicar jogo" (GitHub Actions, .github/workflows/game-publish.yml). Ver docs/PUBLICAR-JOGO.md.
//
// 1. Pega o próximo envio na fila do Vertal (creative-router, autenticado com o token OIDC deste workflow).
// 2. Baixa o pacote HTML5 do jogo (zip com index.html na raiz).
// 3. itch.io: envia com o butler (chave de API do usuário). Steam: monta Windows/Linux/macOS com Electron,
//    escreve os VDFs do SteamPipe e envia com o SteamCMD (usuário + senha + código Steam Guard pedidos ao Vertal).
//    PC: monta as três versões e sobe para o bucket privado do Vertal (o usuário baixa por link assinado).
//    Android: APK (chave de depuração) + AAB sem assinatura com o SDK do runner (android.mjs); nada vai para a Play Store.
//
// O repositório é público: NADA do usuário pode aparecer no log. Todo segredo e todo nome vira máscara
// (::add-mask::) antes de qualquer saída, e a saída das ferramentas só é mostrada em resumo já mascarado.
import { spawn } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, chmodSync } from 'node:fs'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { buildAndroid } from './android.mjs'
import { Readable } from 'node:stream'

const ROOT = process.cwd()
const WORK = join(ROOT, '.game-publish-work')
const ELECTRON_VERSION = '33.2.1'
const AUDIENCE = 'vertal-game-publish'
const ENV_FILE = readFileSync(join(ROOT, '.env'), 'utf8')
const envVal = (k) => (new RegExp(`^${k}="?([^"\\n]+)"?`, 'm').exec(ENV_FILE) ?? [])[1] ?? ''
const SUPABASE_URL = process.env.VERTAL_SUPABASE_URL || envVal('VITE_SUPABASE_URL')
const API_KEY = process.env.VERTAL_SUPABASE_KEY || envVal('VITE_SUPABASE_PUBLISHABLE_KEY')
const API = `${SUPABASE_URL}/functions/v1/creative-router`
const secrets = []

// No GitHub Actions o ::add-mask:: esconde o valor nos logs. Fora dele (GitMoon Action) essa linha mostraria o próprio
// segredo, então só guardamos o valor para o scrub(), que troca tudo por *** antes de qualquer saída.
const ON_GITHUB = process.env.GITHUB_ACTIONS === 'true' && !process.env.GITMOON_RUN_ID
function mask(v) {
  const s = String(v ?? '')
  if (s.length < 3 || secrets.includes(s)) return
  secrets.push(s)
  if (ON_GITHUB) process.stdout.write(`::add-mask::${s}\n`)
}
const scrub = (s) => secrets.reduce((acc, x) => acc.split(x).join('***'), String(s ?? ''))
const log = (m) => process.stdout.write(`${scrub(m)}\n`)

async function oidc() {
  const url = process.env.ACTIONS_ID_TOKEN_REQUEST_URL
  const tok = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN
  if (!url || !tok) throw new Error('OIDC indisponível (permissions: id-token: write)')
  const r = await fetch(`${url}&audience=${AUDIENCE}`, { headers: { authorization: `bearer ${tok}` } })
  const j = await r.json()
  if (!j.value) throw new Error(`OIDC ${r.status}`)
  return j.value
}

// GitMoon Action: chave GAME_PUBLISH_RUNNER_KEY (segredo do motor). GitHub Actions: token OIDC do workflow.
async function runnerAuth() {
  const key = process.env.GAME_PUBLISH_RUNNER_KEY
  if (key) return { 'x-vertal-game-runner-key': key, 'x-vertal-game-run-id': String(process.env.GITMOON_RUN_ID ?? '') }
  return { 'x-vertal-game-runner': await oidc() }
}

async function call(op, body = {}) {
  const r = await fetch(API, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: API_KEY, ...(await runnerAuth()) },
    body: JSON.stringify({ op, ...body }),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(`vertal ${op} ${r.status} ${j.error ?? ''} ${j.reason ?? ''}`.trim())
  return j
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd: opts.cwd, env: { ...process.env, ...(opts.env ?? {}) }, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    const onData = (d) => {
      out += d.toString()
      if (out.length > 400_000) out = out.slice(-200_000)
      if (opts.watch && opts.watch(out)) p.kill('SIGKILL')
    }
    p.stdout.on('data', onData)
    p.stderr.on('data', onData)
    const timer = opts.timeoutMs ? setTimeout(() => p.kill('SIGKILL'), opts.timeoutMs) : null
    p.on('close', (code) => { if (timer) clearTimeout(timer); resolve({ code, out }) })
    p.on('error', (e) => { if (timer) clearTimeout(timer); resolve({ code: -1, out: out + String(e) }) })
  })
}

async function must(cmd, args, opts) {
  const r = await run(cmd, args, opts)
  if (r.code !== 0) throw new Error(`${cmd} falhou (${r.code}): ${scrub(r.out).slice(-400)}`)
  return r.out
}

async function download(url, dest) {
  const r = await fetch(url)
  if (!r.ok || !r.body) throw new Error(`download ${r.status}`)
  await pipeline(Readable.fromWeb(r.body), createWriteStream(dest))
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ───────────────────────── Electron ─────────────────────────

const MAIN_JS = `const { app, BrowserWindow, Menu, shell } = require('electron')
const path = require('path')
Menu.setApplicationMenu(null)
function create() {
  const w = new BrowserWindow({ width: 1280, height: 720, backgroundColor: '#000000', autoHideMenuBar: true, show: false,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false } })
  w.once('ready-to-show', () => w.show())
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' } })
  w.webContents.on('before-input-event', (e, i) => { if (i.type === 'keyDown' && (i.key === 'F11' || (i.alt && i.key === 'Enter'))) { w.setFullScreen(!w.isFullScreen()); e.preventDefault() } })
  w.loadFile(path.join(__dirname, 'game', 'index.html'))
}
app.whenReady().then(create)
app.on('window-all-closed', () => app.quit())
`

/** Fase 7 (absorção): app comum do Vibe Code (não jogo) → janela de app: 1280×800, fundo branco, tamanho mínimo, abre maximizável. */
export function desktopMainJs(kind = 'game') {
  if (kind !== 'app') return MAIN_JS
  return MAIN_JS.replace("width: 1280, height: 720, backgroundColor: '#000000'", "width: 1280, height: 800, minWidth: 360, minHeight: 480, backgroundColor: '#ffffff'")
}

const PLATFORM_ZIP = { windows: 'win32-x64', linux: 'linux-x64', mac: 'darwin-x64' }

async function buildDesktop(platforms, exe, title, gameDir, kind = 'game') {
  const content = join(WORK, 'content')
  mkdirSync(content, { recursive: true })
  for (const p of platforms) {
    const zip = join(WORK, `electron-${p}.zip`)
    log(`Electron ${ELECTRON_VERSION} · ${p}`)
    await download(`https://github.com/electron/electron/releases/download/v${ELECTRON_VERSION}/electron-v${ELECTRON_VERSION}-${PLATFORM_ZIP[p]}.zip`, zip)
    const dir = join(content, p)
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    await must('unzip', ['-q', zip, '-d', dir])
    const appDir = p === 'mac' ? join(dir, 'Electron.app', 'Contents', 'Resources', 'app') : join(dir, 'resources', 'app')
    mkdirSync(appDir, { recursive: true })
    writeFileSync(join(appDir, 'package.json'), JSON.stringify({ name: exe.toLowerCase(), productName: title, version: '1.0.0', main: 'main.js' }, null, 2))
    writeFileSync(join(appDir, 'main.js'), desktopMainJs(kind))
    await must('cp', ['-R', gameDir, join(appDir, 'game')])
    for (const junk of ['LICENSES.chromium.html']) rmSync(join(dir, junk), { force: true })
    if (p === 'windows') renameSync(join(dir, 'electron.exe'), join(dir, `${exe}.exe`))
    if (p === 'linux') {
      renameSync(join(dir, 'electron'), join(dir, `${exe}-bin`))
      writeFileSync(join(dir, exe), `#!/bin/sh\nHERE="$(dirname "$(readlink -f "$0")")"\nexec "$HERE/${exe}-bin" --no-sandbox "$@"\n`)
      chmodSync(join(dir, exe), 0o755)
    }
    if (p === 'mac') renameSync(join(dir, 'Electron.app'), join(dir, `${exe}.app`))
    rmSync(zip, { force: true })
  }
  return content
}

// ───────────────────────── itch.io (butler) ─────────────────────────

async function publishItch(job, gameDir) {
  const key = job.itch_api_key
  mask(key)
  mask(job.target?.target)
  mask(String(job.target?.target ?? '').split('/')[0])
  const bdir = join(WORK, 'butler')
  mkdirSync(bdir, { recursive: true })
  await download('https://broth.itch.zone/butler/linux-amd64/LATEST/archive/default', join(bdir, 'butler.zip'))
  await must('unzip', ['-q', '-o', join(bdir, 'butler.zip'), '-d', bdir])
  chmodSync(join(bdir, 'butler'), 0o755)
  const target = `${job.target.target}:${job.target.channel || 'html5'}`
  const args = ['push', gameDir, target, '--if-changed']
  if (job.target.version) args.push('--userversion', String(job.target.version))
  await call('update', { job_id: job.id, status: 'running', message: 'uploading' })
  const r = await run(join(bdir, 'butler'), args, { env: { BUTLER_API_KEY: key }, timeoutMs: 20 * 60_000 })
  if (r.code !== 0) {
    const out = scrub(r.out)
    const why = /invalid api key|401/i.test(out) ? 'itch_key_invalid' : /not found|404|game .* does not exist/i.test(out) ? 'itch_game_not_found' : `butler: ${out.slice(-300)}`
    return { ok: false, message: why }
  }
  return { ok: true, message: 'published', result: { url: job.target.url } }
}

// ───────────────────────── Steam (SteamCMD) ─────────────────────────

const GUARD_RE = /Steam Guard code|Two-factor code|two-factor|Enter the current code|InvalidLoginAuthCode|Invalid Login Auth Code|TwoFactorCodeMismatch|AccountLoginDeniedNeedTwoFactor|AccountLogonDenied/i

async function publishSteam(job, gameDir) {
  const t = job.target ?? {}
  const platforms = Object.keys(t.depots ?? {})
  const content = await buildDesktop(platforms, t.exe || 'Game', job.title, gameDir, t.kind === 'app' ? 'app' : 'game')
  const scripts = join(WORK, 'steam-scripts')
  mkdirSync(scripts, { recursive: true })
  mkdirSync(join(WORK, 'output'), { recursive: true })
  let appVdf = ''
  for (const [name, text] of Object.entries(job.vdfs ?? {})) {
    writeFileSync(join(scripts, name), String(text).split('@ROOT@').join(WORK))
    if (name.startsWith('app_build_')) appVdf = join(scripts, name)
  }
  if (!appVdf || !existsSync(content)) return { ok: false, message: 'vdf_missing' }

  log('SteamCMD: dependências de 32 bits')
  await run('sudo', ['dpkg', '--add-architecture', 'i386'])
  await run('sudo', ['apt-get', 'update', '-qq'], { timeoutMs: 5 * 60_000 })
  await must('sudo', ['apt-get', 'install', '-y', '-qq', 'lib32gcc-s1'], { timeoutMs: 5 * 60_000 })
  const sdir = join(WORK, 'steamcmd')
  mkdirSync(sdir, { recursive: true })
  await download('https://steamcdn-a.akamaihd.net/client/installer/steamcmd_linux.tar.gz', join(sdir, 'steamcmd.tgz'))
  await must('tar', ['-xzf', join(sdir, 'steamcmd.tgz'), '-C', sdir])
  log('SteamCMD: atualizando')
  await run(join(sdir, 'steamcmd.sh'), ['+quit'], { timeoutMs: 6 * 60_000 })

  let secret = await call('steam_secret', { job_id: job.id })
  if (secret.canceled) return { ok: false, message: 'canceled' }
  mask(secret.username)
  mask(secret.password)
  let code = secret.guard_code ?? ''
  if (code) mask(code)

  for (let attempt = 0; attempt < 3; attempt++) {
    await call('update', { job_id: job.id, status: 'running', message: attempt ? 'retrying_with_code' : 'uploading' })
    const args = ['+login', secret.username, secret.password, ...(code ? [code] : []), '+run_app_build', appVdf, '+quit']
    const r = await run(join(sdir, 'steamcmd.sh'), args, { timeoutMs: 40 * 60_000, watch: (o) => !code && GUARD_RE.test(o) })
    const out = scrub(r.out)
    const ok = /Successfully finished App ?ID \d+ build \(BuildID (\d+)\)/i.exec(out)
    if (ok) return { ok: true, message: 'uploaded', result: { build_id: ok[1], url: `https://partner.steamgames.com/apps/builds/${t.app_id}` } }
    if (/Invalid Password|InvalidPassword/i.test(out)) return { ok: false, message: 'steam_invalid_password' }
    if (/Rate Limit|RateLimitExceeded/i.test(out)) return { ok: false, message: 'steam_rate_limited' }
    if (GUARD_RE.test(out)) {
      // Pede o código ao usuário (na tela) e espera até 10 min.
      await call('update', { job_id: job.id, status: 'needs_guard_code', message: 'guard_code' })
      log('Esperando o código Steam Guard do usuário')
      code = ''
      for (let i = 0; i < 120 && !code; i++) {
        await sleep(5000)
        secret = await call('steam_secret', { job_id: job.id })
        if (secret.canceled) return { ok: false, message: 'canceled' }
        code = secret.guard_code ?? ''
      }
      if (!code) return { ok: false, message: 'steam_guard_timeout' }
      mask(code)
      continue
    }
    const errLine = (out.match(/ERROR!?[^\n]*/g) ?? []).slice(-2).join(' | ') || out.slice(-300)
    return { ok: false, message: `steamcmd: ${errLine}` }
  }
  return { ok: false, message: 'steam_guard_failed' }
}

// ───────────────────────── PC (download) ─────────────────────────

async function publishDesktop(job, gameDir) {
  const t = job.target ?? {}
  const platforms = (t.platforms ?? ['windows', 'linux', 'mac']).filter((p) => PLATFORM_ZIP[p])
  const content = await buildDesktop(platforms, t.exe || 'Game', job.title, gameDir)
  const names = platforms.map((p) => `${(t.exe || 'Game').toLowerCase()}-${p}.zip`)
  const { uploads } = await call('upload_urls', { job_id: job.id, files: names })
  const files = []
  for (const p of platforms) {
    const name = `${(t.exe || 'Game').toLowerCase()}-${p}.zip`
    const zip = join(WORK, name)
    await must('zip', ['-q', '-r', '-y', zip, '.'], { cwd: join(content, p) })
    const up = uploads?.[name]
    if (!up) return { ok: false, message: 'upload_url_missing' }
    const size = statSync(zip).size
    const r = await fetch(up.signed_url, { method: 'PUT', headers: { 'content-type': 'application/zip', 'x-upsert': 'true' }, body: readFileSync(zip) })
    if (!r.ok) {
      // O Storage responde 400 com statusCode "413" no corpo quando passa do limite global do projeto.
      const body = await r.text().catch(() => '')
      const tooBig = r.status === 413 || /EntityTooLarge|"413"|Payload too large/i.test(body)
      return { ok: false, message: `upload ${p} ${r.status}${tooBig ? ` (arquivo de ${Math.round(size / 1e6)} MB grande demais para o Storage)` : ''}` }
    }
    files.push({ platform: p, path: up.path, size })
    log(`PC · ${p}: ${Math.round(size / 1e6)} MB`)
  }
  return { ok: true, message: 'built', result: { files } }
}

// ───────────────────────── Android (download) ─────────────────────────

async function publishAndroid(job, gameDir) {
  const t = job.target ?? {}
  const exe = t.exe || 'Game'
  const r = await buildAndroid({ gameDir, work: WORK, title: job.title, exe, id: job.project_id || job.id, version: t.version, log, kind: t.kind === 'app' ? 'app' : 'game' })
  const items = [['android', r.apk], ...(r.aab ? [['android-aab', r.aab]] : [])]
  const names = items.map(([, f]) => f.split('/').pop())
  const { uploads } = await call('upload_urls', { job_id: job.id, files: names })
  const files = []
  for (const [platform, f] of items) {
    const name = f.split('/').pop(); const up = uploads?.[name]
    if (!up) return { ok: false, message: 'upload_url_missing' }
    const size = statSync(f).size
    const res = await fetch(up.signed_url, { method: 'PUT', headers: { 'content-type': name.endsWith('.apk') ? 'application/vnd.android.package-archive' : 'application/octet-stream', 'x-upsert': 'true' }, body: readFileSync(f) })
    if (!res.ok) return { ok: false, message: `upload ${platform} ${res.status}` }
    files.push({ platform, path: up.path, size })
    log(`Android · ${platform}: ${Math.round(size / 1e6)} MB`)
  }
  return { ok: true, message: 'built', result: { files, package: r.pkg } }
}

// ───────────────────────── main ─────────────────────────

async function main() {
  const { job } = await call('claim', { job_id: process.env.JOB_ID || undefined })
  if (!job) { log('Nada na fila.'); return }
  mask(job.title)
  if (job.itch_api_key) mask(job.itch_api_key)
  log(`Envio ${job.id} · ${job.provider}`)
  rmSync(WORK, { recursive: true, force: true })
  mkdirSync(WORK, { recursive: true })
  let outcome
  try {
    await download(job.source_url, join(WORK, 'source.zip'))
    const gameDir = join(WORK, 'game')
    mkdirSync(gameDir, { recursive: true })
    await must('unzip', ['-q', join(WORK, 'source.zip'), '-d', gameDir])
    if (!existsSync(join(gameDir, 'index.html'))) throw new Error('index_html_missing')
    log(`Pacote: ${readdirSync(gameDir).length} arquivo(s) na raiz`)
    if (job.provider === 'itch') outcome = await publishItch(job, gameDir)
    else if (job.provider === 'steam') outcome = await publishSteam(job, gameDir)
    else if (job.provider === 'android') outcome = await publishAndroid(job, gameDir)
    else outcome = await publishDesktop(job, gameDir)
  } catch (e) {
    outcome = { ok: false, message: scrub(e instanceof Error ? e.message : String(e)).slice(0, 500) }
  }
  await call('finish', { job_id: job.id, ok: outcome.ok, message: scrub(outcome.message), result: outcome.result ?? {} })
  rmSync(WORK, { recursive: true, force: true })
  log(`Resultado: ${outcome.ok ? 'ok' : 'falhou'} · ${scrub(outcome.message)}`)
  if (!outcome.ok) process.exitCode = 1
}

main().catch((e) => {
  log(`Erro: ${e instanceof Error ? e.message : String(e)}`)
  process.exitCode = 1
})
