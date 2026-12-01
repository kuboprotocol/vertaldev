// GitMoon no Vertal: conta automática e envio de apps. Sem OAuth, sem token do dev.
// Chamadas são best-effort: falha aqui nunca pode bloquear o chat nem o Vibe Code.
import { supabase } from '@/integrations/supabase/client'

export interface GitMoonAccount {
  tenantId: string
  tokensRemaining: number
  repositoryCount: number
  freeTokens: number
}

export interface GitMoonExportResult {
  ok: true
  repository: { id: string; name: string; slug: string }
  commitSha: string | null
  files: number
}

const ensuredUsers = new Set<string>()

/** Garante a conta gratuita do usuário logado. Idempotente; roda uma vez por usuário nesta aba. */
export async function ensureGitMoonAccount(userId: string): Promise<GitMoonAccount | null> {
  if (ensuredUsers.has(userId)) return null
  ensuredUsers.add(userId)
  try {
    const { data, error } = await supabase.functions.invoke('gitmoon-provision', { body: {} })
    if (error || !data?.ok) {
      ensuredUsers.delete(userId) // tenta de novo na próxima vez
      return null
    }
    return data.gitmoon as GitMoonAccount
  } catch {
    ensuredUsers.delete(userId)
    return null
  }
}

/** Envia um app (projeto do Vibe Code ou do Vertal Chat) para o repositório GitMoon do usuário. */
export async function exportAppToGitMoon(projectId: string, name?: string): Promise<GitMoonExportResult | { ok: false; code: string }> {
  const { data, error } = await supabase.functions.invoke('gitmoon-export', { body: { projectId, name } })
  if (error || !data?.ok) return { ok: false, code: String(data?.code ?? 'gitmoon_error') }
  return data as GitMoonExportResult
}

/**
 * Preenche profiles.lang com o idioma do navegador, só se ainda estiver vazio.
 * Nunca sobrescreve a escolha do usuário. Best-effort: falha não atrapalha nada.
 */
export async function fillProfileLang(userId: string): Promise<void> {
  try {
    const lang = typeof navigator !== 'undefined' ? navigator.language : ''
    if (!lang) return
    await supabase.from('profiles').update({ lang }).eq('id', userId).is('lang', null)
  } catch {
    // ignora: o idioma cai para o navegador na hora de mostrar textos
  }
}
