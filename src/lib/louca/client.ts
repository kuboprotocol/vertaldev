// LOUCA · cliente: fala com a ação "louca" da edge function vertal-code-ai (sem função nova).
// Conversa guardada só no navegador (localStorage da conta), como o Picucho; nada novo no banco.
import { useEffect, useState } from 'react'
import { supabase } from '@/integrations/supabase/client'
import { functionUrl } from '@/lib/vertalCodeAi/client'
import { friendlyError } from '@/components/persona-kit/PersonaKit'
import { isLoucaEnabled, LOUCA_DEFAULT_SETTINGS, type LoucaSettings } from './config'
import type { ChatFileRef } from '../../../supabase/functions/_shared/chatFiles/prompt'

export interface LoucaCall<T> { ok: boolean; data?: T; status: number; error?: string }
export interface LoucaCredit { level: 'low' | 'critical' | 'empty'; text: string; cta: string; url: string; balance: number; pct: number | null }
export interface LoucaReply { filesRead?: number; reply: string; mode: string; mood: string | null; serious: boolean; crisis?: boolean; credit: LoucaCredit | null; model: string | null; handoff?: LoucaHandoff }
export interface LoucaStatus { enabled: boolean; credit: LoucaCredit | null; vibeCode?: boolean; /** LOUCA_FILES: "+" liberado */ files?: boolean }
/** LOUCA → Vibe Code: o servidor mandou construir (pedido do dono, no idioma dele). */
export interface LoucaHandoff { prompt: string; lang: 'pt' | 'en' | 'es' }
/** Cartão do build no Vibe Code dentro da conversa. */
export interface LoucaVibeCard { status: 'running' | 'done' | 'error' | 'interrupted'; lang: 'pt' | 'en' | 'es'; conversationId?: string; title?: string; files?: number; progress?: string }
export interface LoucaChatMsg { id: string; role: 'user' | 'assistant'; content: string; mood?: string | null; mode?: string; credit?: LoucaCredit | null; error?: boolean; vibe?: LoucaVibeCard; /** MEDIA_V2 */ image?: { url: string; aspect: string; promptUsed?: string; edited?: boolean }; /** LOUCA_FILES: anexos do "+" */ files?: ChatFileRef[] }

export async function callLouca<T>(op: string, payload: Record<string, unknown> = {}, fetchImpl: typeof fetch = fetch): Promise<LoucaCall<T>> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return { ok: false, status: 401, error: 'not_signed_in' }
  try {
    const r = await fetchImpl(functionUrl(), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, action: 'louca', op }),
    })
    const d = (await r.json().catch(() => ({}))) as Record<string, unknown>
    if (!r.ok) return { ok: false, status: r.status, error: String(d.error ?? 'request_failed') }
    return { ok: true, status: r.status, data: d as T }
  } catch {
    return { ok: false, status: 0, error: 'network_error' }
  }
}

export type LoucaAccess = 'checking' | 'allowed' | 'denied'

/** 'allowed' só com VITE_VERTAL_LOUCA ligado E o servidor liberando este usuário. Falha fechada. */
export function useLoucaAccess(enabledOverride?: boolean): { access: LoucaAccess; status: LoucaStatus | null } {
  const buildOn = isLoucaEnabled()
  const [s, set] = useState<{ access: LoucaAccess; status: LoucaStatus | null }>({
    access: enabledOverride === true ? 'allowed' : enabledOverride === false || !buildOn ? 'denied' : 'checking',
    status: null,
  })
  useEffect(() => {
    if (enabledOverride !== undefined || !buildOn) return
    let alive = true
    callLouca<LoucaStatus>('status')
      .then((r) => alive && set(r.ok && r.data?.enabled ? { access: 'allowed', status: r.data } : { access: 'denied', status: null }))
      .catch(() => alive && set({ access: 'denied', status: null }))
    return () => { alive = false }
  }, [enabledOverride, buildOn])
  return s
}

/** Erros com a voz da LOUCA; o resto vem do texto amigável genérico do Persona Kit. */
export function loucaErrorText(code: string | undefined): string {
  return friendlyError(code, {
    not_signed_in: 'Entre na sua conta para falar com a LOUCA.',
    not_found: 'A LOUCA ainda não está liberada para esta conta.',
    network_error: 'Sem conexão com o servidor agora. Até eu preciso de internet, sabia?',
    louca_failed: 'Os modelos não responderam a tempo. Manda de novo que eu respondo.',
    louca_empty: 'Os modelos não responderam a tempo. Manda de novo que eu respondo.',
  })
}

// ─── guarda local ───────────────────────────────────────────────────────────
const MAX_SAVED = 60
const key = (uid: string, k: string) => `vertal.louca.${k}.${uid}`

export function loadChat(uid: string): LoucaChatMsg[] {
  try {
    const v = JSON.parse(localStorage.getItem(key(uid, 'chat')) ?? '[]')
    return Array.isArray(v) ? v.filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string').slice(-MAX_SAVED).map(reviveVibe) : []
  } catch { return [] }
}
/** Build que estava rodando quando a página fechou: segue no Vibe Code; o cartão vira "interrompido" com o link. */
export function reviveVibe(m: LoucaChatMsg): LoucaChatMsg {
  return m.vibe?.status === 'running' ? { ...m, vibe: { ...m.vibe, status: 'interrupted', progress: undefined } } : m
}
export function saveChat(uid: string, msgs: LoucaChatMsg[]): void {
  try { localStorage.setItem(key(uid, 'chat'), JSON.stringify(msgs.slice(-MAX_SAVED))) } catch { /* cheio */ }
}
export function loadSettings(uid: string): LoucaSettings {
  try {
    const v = JSON.parse(localStorage.getItem(key(uid, 'settings')) ?? 'null')
    return v && typeof v === 'object' ? { ...LOUCA_DEFAULT_SETTINGS, ...v } : LOUCA_DEFAULT_SETTINGS
  } catch { return LOUCA_DEFAULT_SETTINGS }
}
export function saveSettings(uid: string, s: LoucaSettings): void {
  try { localStorage.setItem(key(uid, 'settings'), JSON.stringify(s)) } catch { /* cheio */ }
}

/** Histórico enviado ao servidor: só papel + texto, sem erros, últimas 16. */
export function historyForServer(msgs: LoucaChatMsg[]): Array<{ role: 'user' | 'assistant'; content: string }> {
  return msgs.filter((m) => !m.error).slice(-16).map((m) => ({ role: m.role, content: m.content }))
}
