// Vertal Chain Studio · rota da tela e entrega da ficha ao Vibe Code (projeto novo + pedido enviado uma vez).
export const CHAIN_STUDIO_ROUTE = '/chain-studio'
const KEY = 'vertal.chainStudio.handoff'
const MAX_AGE_MS = 10 * 60_000

export function chainStudioUrl(opts: { stack?: string | null; name?: string | null; symbol?: string | null } = {}): string {
  const q = new URLSearchParams()
  if (opts.stack) q.set('stack', opts.stack)
  if (opts.name) q.set('name', opts.name)
  if (opts.symbol) q.set('symbol', opts.symbol)
  const s = q.toString()
  return s ? `${CHAIN_STUDIO_ROUTE}?${s}` : CHAIN_STUDIO_ROUTE
}

interface Handoff { projectId: string; prompt: string; at: number }

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
const store = (): Store | null => (typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage : null)

export function saveChainHandoff(projectId: string, prompt: string, s: Store | null = store(), now = Date.now()): void {
  s?.setItem(KEY, JSON.stringify({ projectId, prompt, at: now } satisfies Handoff))
}

/** Lê e apaga (uma vez só) o pedido pendente deste projeto. Velho (> 10 min) ou de outro projeto → null. */
export function takeChainHandoff(projectId: string | null | undefined, s: Store | null = store(), now = Date.now()): string | null {
  if (!s || !projectId) return null
  let h: Handoff | null = null
  try { h = JSON.parse(s.getItem(KEY) ?? 'null') as Handoff | null } catch { h = null }
  if (!h || typeof h.prompt !== 'string') return null
  if (now - Number(h.at) > MAX_AGE_MS) { s.removeItem(KEY); return null }
  if (h.projectId !== projectId) return null
  s.removeItem(KEY)
  return h.prompt
}
