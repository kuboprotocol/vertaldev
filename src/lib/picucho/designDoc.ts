// Picucho · Vibe Design: documento de cada tela (iframe sandbox), seleção de elemento, troca por data-pid,
// imagens e exportação. Lógica de navegador (DOMParser); testada no Vitest com jsdom.
import type JSZipType from 'jszip'

export interface PicuchoScreen { name: string; html: string }
export interface PicuchoDesign { id: string; title: string; prompt: string; style: string; screens: PicuchoScreen[]; createdAt: number; updatedAt: number }

export const PICK_MESSAGE = 'picucho:pick'
export const GOTO_MESSAGE = 'picucho:goto'

/** Placeholder neutro para <img data-picucho-image> sem src (sem rede, sem texto inventado). */
export function placeholderImage(label = ''): string {
  const t = label.replace(/[<>&"']/g, '').slice(0, 40)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="500" viewBox="0 0 800 500"><rect width="800" height="500" fill="#e9e7e2"/><rect x="0.5" y="0.5" width="799" height="499" fill="none" stroke="#d6d3cc"/><text x="400" y="258" font-family="system-ui,sans-serif" font-size="18" fill="#8a867d" text-anchor="middle">${t}</text></svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

function parseFragment(html: string): HTMLElement {
  const doc = new DOMParser().parseFromString(`<body><div id="picucho-root">${html}</div></body>`, 'text/html')
  return doc.getElementById('picucho-root') as HTMLElement
}

/** Dá um data-pid estável a cada elemento (o canvas seleciona e troca por ele). Idempotente. */
export function tagPids(html: string, prefix = 'p'): string {
  const root = parseFragment(html)
  let n = 0
  const used = new Set<string>()
  root.querySelectorAll('[data-pid]').forEach((el) => used.add(el.getAttribute('data-pid') ?? ''))
  root.querySelectorAll('*').forEach((el) => {
    if (el.hasAttribute('data-pid')) return
    let id = ''
    do id = `${prefix}${++n}`; while (used.has(id))
    used.add(id)
    el.setAttribute('data-pid', id)
  })
  return root.innerHTML
}

export function elementByPid(html: string, pid: string): string | null {
  const el = parseFragment(html).querySelector(`[data-pid="${CSS.escape(pid)}"]`)
  return el ? el.outerHTML : null
}

/** Troca o elemento de data-pid pelo HTML novo (que mantém o mesmo pid na raiz; filhos ganham pids novos). */
export function replaceByPid(html: string, pid: string, next: string): string {
  const root = parseFragment(html)
  const el = root.querySelector(`[data-pid="${CSS.escape(pid)}"]`)
  if (!el) return html
  const holder = parseFragment(next)
  const fresh = holder.firstElementChild
  if (!fresh) return html
  fresh.setAttribute('data-pid', pid)
  el.replaceWith(fresh)
  return tagPids(root.innerHTML, `${pid}_`)
}

/** Imagens: geradas (mapa descrição → dataUrl) ou placeholder. */
export function fillImages(html: string, generated: Record<string, string> = {}): string {
  const root = parseFragment(html)
  root.querySelectorAll('img[data-picucho-image]').forEach((img) => {
    const key = img.getAttribute('data-picucho-image') ?? ''
    if (generated[key]) img.setAttribute('src', generated[key])
    else if (!img.getAttribute('src')) img.setAttribute('src', placeholderImage(img.getAttribute('alt') ?? ''))
  })
  return root.innerHTML
}

export function imagePrompts(design: Pick<PicuchoDesign, 'screens'>, limit = 4): string[] {
  const out: string[] = []
  for (const s of design.screens) {
    for (const el of Array.from(parseFragment(s.html).querySelectorAll('img[data-picucho-image]'))) {
      const k = el.getAttribute('data-picucho-image') ?? ''
      const src = el.getAttribute('src') ?? ''
      if (k && !src.startsWith('data:image/png') && !src.startsWith('data:image/jpeg') && !src.startsWith('data:image/webp') && !out.includes(k)) out.push(k)
      if (out.length >= limit) return out
    }
  }
  return out
}

const BASE_CSS = '*,*::before,*::after{box-sizing:border-box}html,body{margin:0}body{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Inter","Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}img{max-width:100%;display:block}'
const PICK_CSS = '[data-pid]:hover{outline:1px dashed rgba(120,120,120,.6);outline-offset:2px;cursor:pointer}[data-picucho-selected]{outline:2px solid #d4a017 !important;outline-offset:2px}'

/** Documento completo de uma tela para o iframe (sandbox="allow-scripts", sem mesma origem). */
export function screenDocument(style: string, html: string, opts: { editable?: boolean; selected?: string | null; title?: string } = {}): string {
  const body = fillImages(html)
  const script = `<script>(function(){var sel=${JSON.stringify(opts.selected ?? '')};if(sel){var e=document.querySelector('[data-pid="'+sel+'"]');if(e)e.setAttribute('data-picucho-selected','')}
document.addEventListener('click',function(ev){var g=ev.target.closest&&ev.target.closest('[data-goto]');if(g){ev.preventDefault();parent.postMessage({type:'${GOTO_MESSAGE}',screen:g.getAttribute('data-goto')},'*');return}
${opts.editable ? `var t=ev.target.closest&&ev.target.closest('[data-pid]');if(t){ev.preventDefault();document.querySelectorAll('[data-picucho-selected]').forEach(function(x){x.removeAttribute('data-picucho-selected')});t.setAttribute('data-picucho-selected','');parent.postMessage({type:'${PICK_MESSAGE}',pid:t.getAttribute('data-pid'),tag:t.tagName.toLowerCase(),text:(t.textContent||'').trim().slice(0,80)},'*')}` : ''}},true)})()</script>`
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${(opts.title ?? '').replace(/</g, '')}</title><style>${BASE_CSS}</style><style>${style}</style>${opts.editable ? `<style>${PICK_CSS}</style>` : ''}</head><body>${body}${script}</body></html>`
}

const slug = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'tela'

/** Protótipo estático: uma página por tela, links data-goto viram links reais. */
export function staticSite(design: PicuchoDesign): Array<{ path: string; content: string }> {
  const files = design.screens.map((s, i) => {
    const names = new Map(design.screens.map((x, j) => [x.name, j === 0 ? 'index.html' : `${slug(x.name)}.html`]))
    const root = parseFragment(fillImages(s.html))
    root.querySelectorAll('[data-goto]').forEach((a) => {
      const target = names.get(a.getAttribute('data-goto') ?? '')
      if (target) a.setAttribute('href', target)
      a.removeAttribute('data-goto')
    })
    root.querySelectorAll('[data-pid]').forEach((el) => el.removeAttribute('data-pid'))
    const content = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${s.name} · ${design.title}</title><link rel="stylesheet" href="style.css"></head><body>${root.innerHTML}</body></html>`
    return { path: i === 0 ? 'index.html' : `${slug(s.name)}.html`, content }
  })
  return [
    ...files,
    { path: 'style.css', content: `${BASE_CSS}\n${design.style}` },
    { path: 'DESIGN.md', content: `# ${design.title}\n\nPedido: ${design.prompt}\n\nTelas: ${design.screens.map((s) => s.name).join(', ')}\n\nFeito com Picucho · Vibe Design (Vertal).\n` },
  ]
}

export async function exportZip(design: PicuchoDesign, JSZip?: typeof JSZipType): Promise<Blob> {
  const Z = JSZip ?? (await import('jszip')).default
  const zip = new Z()
  for (const f of staticSite(design)) zip.file(f.path, f.content)
  return zip.generateAsync({ type: 'blob' })
}

/** Pedido para o Vibe Code transformar o protótipo em app de verdade (texto, com o sistema de design). */
export function designToVibePrompt(design: PicuchoDesign, max = 14_000): string {
  const head = `Transforme este protótipo do Picucho (Vibe Design) em um app React de verdade, mantendo exatamente o sistema de design (cores, tipografia, espaçamentos) e as telas. Produto: ${design.title}. Pedido original: ${design.prompt}.\n\nCSS do sistema de design:\n`
  let out = `${head}${design.style.slice(0, 5000)}\n\nTelas:\n`
  for (const s of design.screens) {
    const clean = s.html.replace(/\sdata-pid="[^"]*"/g, '').replace(/\ssrc="data:[^"]*"/g, '')
    const chunk = `\n--- ${s.name} ---\n${clean}\n`
    if (out.length + chunk.length > max) { out += `\n--- ${s.name} --- (resumida: mesmo estilo das demais)\n`; continue }
    out += chunk
  }
  return out
}
