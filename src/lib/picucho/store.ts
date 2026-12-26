// Picucho · guarda local (localStorage por conta). Nesta fase não há tabela nova (sem migração):
// o que precisa durar vira projeto do Vibe Code (que já vai para o GitMoon) ou tarefa do Agendador.
import type { PicuchoDesign } from './designDoc'

export interface PicuchoSpace { id: string; title: string; prompt: string; html: string; data: string; url: string; createdAt: number; updatedAt: number; vibeConversationId?: string }

const KEY = (uid: string, kind: 'designs' | 'spaces') => `picucho:${kind}:${uid}`
const MAX = 30

function read<T>(uid: string, kind: 'designs' | 'spaces'): T[] {
  try {
    const raw = localStorage.getItem(KEY(uid, kind))
    const v = raw ? JSON.parse(raw) : []
    return Array.isArray(v) ? (v as T[]) : []
  } catch {
    return []
  }
}

function write<T extends { id: string; updatedAt: number }>(uid: string, kind: 'designs' | 'spaces', list: T[]): boolean {
  const sorted = [...list].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX)
  for (let n = sorted.length; n > 0; n--) {
    try {
      localStorage.setItem(KEY(uid, kind), JSON.stringify(sorted.slice(0, n)))
      return true
    } catch { /* cheio: guarda menos itens (os mais antigos saem) */ }
  }
  return false
}

export const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`)

export const listDesigns = (uid: string) => read<PicuchoDesign>(uid, 'designs').sort((a, b) => b.updatedAt - a.updatedAt)
export const listSpaces = (uid: string) => read<PicuchoSpace>(uid, 'spaces').sort((a, b) => b.updatedAt - a.updatedAt)

export function saveDesign(uid: string, d: PicuchoDesign): boolean {
  return write(uid, 'designs', [d, ...read<PicuchoDesign>(uid, 'designs').filter((x) => x.id !== d.id)])
}
export function deleteDesign(uid: string, id: string): void {
  write(uid, 'designs', read<PicuchoDesign>(uid, 'designs').filter((x) => x.id !== id))
}
export function saveSpace(uid: string, s: PicuchoSpace): boolean {
  return write(uid, 'spaces', [s, ...read<PicuchoSpace>(uid, 'spaces').filter((x) => x.id !== s.id)])
}
export function deleteSpace(uid: string, id: string): void {
  write(uid, 'spaces', read<PicuchoSpace>(uid, 'spaces').filter((x) => x.id !== id))
}

/** Injeta os dados do usuário no Space (script JSON; nunca executado). */
export function spaceWithData(html: string, data: string): string {
  if (!data.trim()) return html
  let payload: unknown = data
  try { payload = JSON.parse(data) } catch { payload = csvToRows(data) ?? data }
  const tag = `<script id="picucho-data" type="application/json">${JSON.stringify(payload).replace(/</g, '\\u003c')}</script>`
  const cleaned = html.replace(/<script id="picucho-data"[\s\S]*?<\/script>/i, '')
  return /<head[^>]*>/i.test(cleaned) ? cleaned.replace(/<head[^>]*>/i, (m) => `${m}${tag}`) : `${tag}${cleaned}`
}

/** CSV simples (vírgula ou ponto e vírgula, primeira linha = cabeçalho) → linhas. */
export function csvToRows(text: string): Array<Record<string, string>> | null {
  const lines = text.trim().split(/\r?\n/).filter(Boolean)
  if (lines.length < 2) return null
  const sep = (lines[0].match(/;/g)?.length ?? 0) > (lines[0].match(/,/g)?.length ?? 0) ? ';' : ','
  const head = lines[0].split(sep).map((h) => h.trim())
  if (head.length < 2) return null
  return lines.slice(1, 2001).map((l) => {
    const cells = l.split(sep)
    return Object.fromEntries(head.map((h, i) => [h, (cells[i] ?? '').trim()]))
  })
}
