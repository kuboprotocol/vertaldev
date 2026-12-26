/**
 * Picucho (aditivo, dez/2026): agente pessoal na nuvem + Vibe Design, dentro do Vertal Code.
 * Front DESLIGADO por padrão: VITE_VERTAL_PICUCHO liga a rota; VITE_VERTAL_CHAT_PLUS liga as melhorias do Vertal Chat.
 * Mesmo ligado, nada aparece se o servidor não liberar este usuário (VERTAL_PICUCHO_ENABLED + VERTAL_PICUCHO_USER_IDS
 * e VERTAL_PICUCHO_CHAT_PLUS dentro do VERTAL_GPU_CONFIG; ação "picucho" da edge function vertal-code-ai).
 */
export const PICUCHO_ROUTE = '/picucho'
export const PICUCHO_CODE_ROUTE = '/vertal-code-ai/picucho'
export const PICUCHO_NAME = 'Picucho'

type EnvLike = Record<string, unknown> | undefined
const on = (v: unknown) => v === true || ['true', '1', 'on'].includes(String(v ?? '').trim().toLowerCase())

export function isPicuchoEnabled(env: EnvLike = import.meta.env as unknown as EnvLike): boolean {
  return on(env?.VITE_VERTAL_PICUCHO)
}

export function isChatPlusBuildEnabled(env: EnvLike = import.meta.env as unknown as EnvLike): boolean {
  return on(env?.VITE_VERTAL_CHAT_PLUS)
}

export type PicuchoTab = 'agent' | 'design' | 'spaces' | 'vigilias' | 'swarm' | 'connectors'
export const PICUCHO_TABS: PicuchoTab[] = ['agent', 'design', 'spaces', 'vigilias', 'swarm', 'connectors']
export const PICUCHO_TAB_LABEL: Record<PicuchoTab, string> = {
  agent: 'Agente',
  design: 'Vibe Design',
  spaces: 'Spaces',
  vigilias: 'Vigílias',
  swarm: 'Enxame',
  connectors: 'Conectores',
}

/** Nomes em português também valem no endereço (?tab=enxame, ?tab=agente…). */
const TAB_ALIAS: Record<string, PicuchoTab> = {
  agente: 'agent', enxame: 'swarm', swarm: 'swarm', design: 'design', 'vibe-design': 'design', spaces: 'spaces', space: 'spaces',
  vigilias: 'vigilias', 'vigílias': 'vigilias', vigilia: 'vigilias', conectores: 'connectors', connectors: 'connectors', agent: 'agent',
}

export function tabFromSearch(search: string): PicuchoTab {
  const raw = (new URLSearchParams(search).get('tab') ?? '').trim().toLowerCase()
  return TAB_ALIAS[raw] ?? 'agent'
}

/** App próprio do Picucho (picucho.vertal.dev). Pode mandar um pedido para o Vibe Code por aqui (#vibe=…). */
export const PICUCHO_VIBE_HASH = 'vibe'

/** Lê o pedido do app Picucho no fragmento (#vibe=<texto codificado>). Nunca roda sozinho: a página pede um clique. */
export function vibeHandoffFromHash(hash: string): string | null {
  const h = hash.startsWith('#') ? hash.slice(1) : hash
  const v = new URLSearchParams(h).get(PICUCHO_VIBE_HASH)
  const t = (v ?? '').trim()
  return t ? t.slice(0, 16_000) : null
}
