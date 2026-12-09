// Publicar jogo · monta o pacote HTML5 do projeto (Vibe Code ou Vertal Chat) no navegador:
// mesmo caminho do Preview instantâneo (cofre ou app salvo; React/Vite empacotado com esbuild-wasm),
// sem o runtime do Preview, e zipado com index.html na raiz (formato que o itch.io e o Electron esperam).
import JSZip from 'jszip'
import { applyBundle, planPreview, PREVIEW_RUNTIME, type PreviewFile } from '@/lib/vibePreview/buildPreview'
import { loadProjectSnapshot } from '@/lib/vibePreview/loadProject'
import { looksLikeGame } from '../../../supabase/functions/_shared/gamePublish/core'

export interface GamePackage {
  title: string
  html: string
  isGame: boolean
  assets: PreviewFile[]
  /** GAME_OFFLINE: imagens/arquivos binários que vão no zip (versão de PC/itch roda sem internet). */
  binary?: Array<{ path: string; data: Uint8Array }>
  offline?: boolean
}

/** Arquivos que vão junto do index.html (só os que um jogo estático carrega em tempo de execução). */
const ASSET_RE = /\.(svg|json|txt|csv|glsl|frag|vert|wgsl|atlas|tmx|tsx\.json|ldtk|xml)$/i
const SKIP_RE = /(^|\/)(node_modules|\.git|src|app|pages|supabase|server|api)\//i

/** Tira o runtime do Preview (aviso de "fila de correções") do HTML que vai ao público. */
export function stripPreviewRuntime(html: string): string {
  return html.split(PREVIEW_RUNTIME).join('')
}

export function gameAssets(files: PreviewFile[]): PreviewFile[] {
  return files.filter((f) => ASSET_RE.test(f.path) && !SKIP_RE.test(`/${f.path}`) && !/^package(-lock)?\.json$|tsconfig|\.env/i.test(f.path)).slice(0, 300)
}

/**
 * GAME_OFFLINE (2026-12-09): opts.offline = "web" põe as bibliotecas (three.js etc., do esm.sh) e as fontes DENTRO do HTML;
 * "zip" também baixa as imagens do jogo (capa, retratos, capítulos, música) para assets/ no zip e troca as URLs. Só para jogos;
 * se algo falhar, volta para o pacote de antes (online).
 */
export async function buildGamePackage(projectId: string, deps: { load?: typeof loadProjectSnapshot; offline?: 'web' | 'zip'; fetch?: typeof fetch } = {}): Promise<GamePackage> {
  const snap = await (deps.load ?? loadProjectSnapshot)(projectId)
  const plan = planPreview(snap.files, snap.generatedCode)
  const isGame = looksLikeGame(snap.title, snap.files.length ? snap.files : [{ path: 'index.html', content: snap.generatedCode }])
  if (plan.kind === 'empty') throw new Error('empty_project')
  let html: string
  let inlined = false
  if (plan.kind === 'html') {
    html = plan.html
  } else {
    const { bundleProject } = await import('@/lib/vibePreview/bundle')
    const all = [...snap.files, ...(plan.extraFiles ?? [])]
    let out: Awaited<ReturnType<typeof bundleProject>> | null = null
    if (deps.offline && isGame) out = await bundleProject(all, plan.moduleEntries, undefined, { inlineCdn: deps.fetch ? { fetch: deps.fetch } : true }).catch((e) => { console.warn('[game-publish] offline bundle failed, publishing online version', e); return null })
    inlined = !!out
    html = applyBundle(plan, out ?? (await bundleProject(all, plan.moduleEntries)))
  }
  html = stripPreviewRuntime(html)
  if (!/<title>/i.test(html)) html = html.replace(/<head\b[^>]*>/i, (h) => `${h}<title>${escapeHtml(snap.title)}</title>`)
  const pkg: GamePackage = { title: snap.title, html, isGame, assets: plan.kind === 'html' && plan.source === 'generated_code' ? [] : gameAssets(snap.files) }
  if (deps.offline && isGame) {
    // fetch solto (sem window) dá "Illegal invocation" no Chrome — era por isso que o jogo publicado ainda puxava o esm.sh
    const f: typeof fetch = deps.fetch ?? ((u, i) => globalThis.fetch(u, i))
    pkg.html = await inlineFonts(pkg.html, f).catch(() => pkg.html)
    if (deps.offline === 'zip') { const r = await localizeMedia(pkg.html, f).catch(() => null); if (r) { pkg.html = r.html; pkg.binary = r.files } }
    pkg.offline = (plan.kind === 'html' || inlined) && !/["'`]https:\/\/esm\.sh\//.test(pkg.html)
  }
  return pkg
}

const FONT_CSS_RE = /https:\/\/fonts\.googleapis\.com\/css2\?[^"'`\s)]+/
/** Troca o link do Google Fonts por um <style data-vgk-fonts> com as fontes (só o subconjunto latino) em data: URLs. */
export async function inlineFonts(html: string, f: typeof fetch): Promise<string> {
  const m = html.match(FONT_CSS_RE); if (!m) return html
  const cssUrl = m[0].replace(/&amp;/g, '&')
  const css = await (await f(cssUrl)).text()
  const blocks = css.split(/(?=\/\*)/).filter((b) => /^\/\*\s*latin\s*\*\//.test(b))
  let outCss = ''
  for (const b of blocks.length ? blocks : [css]) {
    let blk = b
    for (const u of [...new Set(b.match(/https:\/\/fonts\.gstatic\.com\/[^)'"\s]+/g) ?? [])]) {
      const buf = new Uint8Array(await (await f(u)).arrayBuffer())
      blk = blk.split(u).join(`data:font/woff2;base64,${b64(buf)}`)
    }
    outCss += blk
  }
  if (!outCss.includes('@font-face')) return html
  return html.replace(/<head\b[^>]*>/i, (h) => `${h}<style data-vgk-fonts>${outCss}</style>`)
}

const MEDIA_RE = /https:\/\/[a-z0-9.-]+\/[^"'`\s)\\]+?\.(?:png|jpe?g|webp|gif|mp3|ogg|wav)(?=["'`\s)\\])/gi
/** Baixa as imagens/músicas que o jogo usa e devolve o HTML apontando para assets/ (zip offline). */
export async function localizeMedia(html: string, f: typeof fetch): Promise<{ html: string; files: Array<{ path: string; data: Uint8Array }> }> {
  const urls = [...new Set(html.match(MEDIA_RE) ?? [])].slice(0, 80)
  const files: Array<{ path: string; data: Uint8Array }> = []
  let out = html
  let i = 0
  for (const u of urls) {
    try {
      const r = await f(u); if (!r.ok) continue
      const data = new Uint8Array(await r.arrayBuffer()); if (data.length > 25 * 1024 * 1024) continue
      const ext = (u.match(/\.(png|jpe?g|webp|gif|mp3|ogg|wav)$/i)?.[1] ?? 'bin').toLowerCase()
      const path = `assets/m${String(++i).padStart(3, '0')}.${ext}`
      files.push({ path, data }); out = out.split(u).join(path)
    } catch { /* fica online */ }
  }
  return { html: out, files }
}

function b64(buf: Uint8Array): string {
  let s = ''
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000))
  return btoa(s)
}

/** Monta o zip (index.html na raiz; assets de public/ vão para a raiz, como no Vite). */
export function gameZip(pkg: GamePackage): JSZip {
  const zip = new JSZip()
  zip.file('index.html', pkg.html)
  for (const a of pkg.assets) if (a.path !== 'index.html') zip.file(a.path.replace(/^\/+/, '').replace(/^public\//, ''), a.content)
  for (const b of pkg.binary ?? []) zip.file(b.path, b.data)
  return zip
}

export async function zipGamePackage(pkg: GamePackage): Promise<Blob> {
  return gameZip(pkg).generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } })
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string)
}
