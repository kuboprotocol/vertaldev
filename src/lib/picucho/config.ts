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

export function tabFromSearch(search: string): PicuchoTab {
  const t = new URLSearchParams(search).get('tab') as PicuchoTab | null
  return t && PICUCHO_TABS.includes(t) ? t : 'agent'
}
