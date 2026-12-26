/**
 * LOUCA · Crazy Woman Chat (aditivo, dez/2026). Front DESLIGADO por padrão: VITE_VERTAL_LOUCA liga a rota /louca.
 * Mesmo ligado, a tela só abre se o servidor liberar este usuário (VERTAL_LOUCA_ENABLED + VERTAL_LOUCA_USER_IDS dentro
 * do VERTAL_GPU_CONFIG; ação "louca" da edge function vertal-code-ai). Lista vazia no servidor = só a conta do Laércio.
 */
export const LOUCA_ROUTE = '/louca'
export const LOUCA_NAME = 'LOUCA'
export const LOUCA_TAGLINE = 'The Sweetest Angel with a Devilish Personality'
export const LOUCA_CLOSING = 'Sweet enough to love. Crazy enough to remember.'

type EnvLike = Record<string, unknown> | undefined
const on = (v: unknown) => v === true || ['true', '1', 'on'].includes(String(v ?? '').trim().toLowerCase())

export function isLoucaEnabled(env: EnvLike = import.meta.env as unknown as EnvLike): boolean {
  return on(env?.VITE_VERTAL_LOUCA)
}

export type LoucaMode = 'angel' | 'crazy' | 'devil' | 'dramatic' | 'professional'
export const LOUCA_MODES: LoucaMode[] = ['angel', 'crazy', 'devil', 'dramatic', 'professional']

export const LOUCA_MODE_UI: Record<LoucaMode, { label: string; en: string; hint: string; img: string }> = {
  angel: { label: 'Anjo Doce', en: 'The Sweet Angel', hint: 'Carinhosa e acolhedora', img: '/louca/mode-sweet-angel.webp' },
  crazy: { label: 'A Louca', en: 'The Crazy Woman', hint: 'Sarcástica e imprevisível', img: '/louca/mode-crazy-woman.webp' },
  devil: { label: 'Diaba', en: 'Devil Mode', hint: 'Direta e sem dó', img: '/louca/mode-devil.webp' },
  dramatic: { label: 'Dramática', en: 'Dramatic Mode', hint: 'Teatral, tudo é novela', img: '/louca/mode-dramatic.webp' },
  professional: { label: 'Profissional', en: 'Professional Mode', hint: 'Séria, para tarefas de verdade', img: '/louca/mode-professional.webp' },
}

export const LOUCA_COVER = '/louca/cover-angel-devil.webp'

export const LOUCA_MOODS = [
  'surtada', 'bipolar', 'amante', 'crente', 'anjo', 'demônio', 'extrovertida', 'chata', 'gata', 'medrosa', 'malandra',
  'mimada', 'xarope', 'doida', 'louca', 'santa', 'briguenta', 'apaixonada', 'hacker', 'doutora', 'engenheira',
  'matemática', 'linguista', 'dondoca', 'abestalhada', 'rebelde', 'filósofa',
] as const

export interface LoucaSettings { mode: LoucaMode; humor: number; sarcasm: number; mood: string | null }
export const LOUCA_DEFAULT_SETTINGS: LoucaSettings = { mode: 'crazy', humor: 60, sarcasm: 50, mood: null }

export function modeFromSearch(search: string): LoucaMode {
  const raw = (new URLSearchParams(search).get('modo') ?? new URLSearchParams(search).get('mode') ?? '').trim().toLowerCase()
  const alias: Record<string, LoucaMode> = { anjo: 'angel', angel: 'angel', louca: 'crazy', crazy: 'crazy', diaba: 'devil', devil: 'devil', dramatica: 'dramatic', 'dramática': 'dramatic', dramatic: 'dramatic', profissional: 'professional', professional: 'professional', serio: 'professional', 'sério': 'professional' }
  return alias[raw] ?? LOUCA_DEFAULT_SETTINGS.mode
}
