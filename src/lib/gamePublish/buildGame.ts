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

export async function buildGamePackage(projectId: string, deps: { load?: typeof loadProjectSnapshot } = {}): Promise<GamePackage> {
  const snap = await (deps.load ?? loadProjectSnapshot)(projectId)
  const plan = planPreview(snap.files, snap.generatedCode)
  const isGame = looksLikeGame(snap.title, snap.files.length ? snap.files : [{ path: 'index.html', content: snap.generatedCode }])
  if (plan.kind === 'empty') throw new Error('empty_project')
  let html: string
  if (plan.kind === 'html') {
    html = plan.html
  } else {
    const { bundleProject } = await import('@/lib/vibePreview/bundle')
    const out = await bundleProject([...snap.files, ...(plan.extraFiles ?? [])], plan.moduleEntries)
    html = applyBundle(plan, out)
  }
  html = stripPreviewRuntime(html)
  if (!/<title>/i.test(html)) html = html.replace(/<head\b[^>]*>/i, (h) => `${h}<title>${escapeHtml(snap.title)}</title>`)
  return { title: snap.title, html, isGame, assets: plan.kind === 'html' && plan.source === 'generated_code' ? [] : gameAssets(snap.files) }
}

/** Monta o zip (index.html na raiz; assets de public/ vão para a raiz, como no Vite). */
export function gameZip(pkg: GamePackage): JSZip {
  const zip = new JSZip()
  zip.file('index.html', pkg.html)
  for (const a of pkg.assets) if (a.path !== 'index.html') zip.file(a.path.replace(/^\/+/, '').replace(/^public\//, ''), a.content)
  return zip
}

export async function zipGamePackage(pkg: GamePackage): Promise<Blob> {
  return gameZip(pkg).generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } })
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string)
}
