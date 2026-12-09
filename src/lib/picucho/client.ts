// Cliente do Picucho: fala com a ação "picucho" da edge function vertal-code-ai (sem função nova).
import { useEffect, useState } from 'react'
import { supabase } from '@/integrations/supabase/client'
import { functionUrl } from '@/lib/vertalCodeAi/client'
import { isChatPlusBuildEnabled, isPicuchoEnabled } from './config'

export interface PicuchoCall<T> { ok: boolean; data?: T; status: number; error?: string }

export async function callPicucho<T>(op: string, payload: Record<string, unknown> = {}, fetchImpl: typeof fetch = fetch): Promise<PicuchoCall<T>> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return { ok: false, status: 401, error: 'not_signed_in' }
  try {
    const r = await fetchImpl(functionUrl(), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, action: 'picucho', op }),
    })
    const d = (await r.json().catch(() => ({}))) as Record<string, unknown>
    if (!r.ok) return { ok: false, status: r.status, error: String(d.error ?? 'request_failed') }
    return { ok: true, status: r.status, data: d as T }
  } catch {
    return { ok: false, status: 0, error: 'network_error' }
  }
}

/** Mesma chamada para a geração de imagem que o VERTAL Code AI já tem (ação "image": modelo de imagem Vertal). */
export async function generateVertalImage(prompt: string, fetchImpl: typeof fetch = fetch): Promise<string | null> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return null
  try {
    const r = await fetchImpl(functionUrl(), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'image', prompt: prompt.slice(0, 600) }),
    })
    if (!r.ok) return null
    const d = (await r.json().catch(() => ({}))) as { images?: string[] }
    return Array.isArray(d.images) && typeof d.images[0] === 'string' ? d.images[0] : null
  } catch {
    return null
  }
}

export interface PicuchoStatus { enabled: boolean; chatPlus: boolean; swarmMax: number }
export type PicuchoAccess = 'checking' | 'allowed' | 'denied'

let cached: Promise<PicuchoStatus | null> | null = null
export function resetPicuchoAccessCache(): void { cached = null }

function status(): Promise<PicuchoStatus | null> {
  if (!cached) {
    cached = callPicucho<PicuchoStatus>('status').then((r) => (r.ok && r.data?.enabled ? r.data : null))
    cached.then((v) => { if (!v) cached = null }).catch(() => { cached = null })
  }
  return cached
}

/** 'allowed' só com VITE_VERTAL_PICUCHO ligado E o servidor liberando este usuário. Falha fechada. */
export function usePicuchoAccess(enabledOverride?: boolean): PicuchoAccess {
  const buildOn = isPicuchoEnabled()
  const [s, set] = useState<PicuchoAccess>(enabledOverride === true ? 'allowed' : enabledOverride === false || !buildOn ? 'denied' : 'checking')
  useEffect(() => {
    if (enabledOverride !== undefined || !buildOn) return
    let alive = true
    status().then((v) => alive && set(v ? 'allowed' : 'denied')).catch(() => alive && set('denied'))
    return () => { alive = false }
  }, [enabledOverride, buildOn])
  return s
}

/** Melhorias do Vertal Chat: VITE_VERTAL_CHAT_PLUS + servidor (VERTAL_PICUCHO_CHAT_PLUS para este usuário). */
export function useChatPlusAccess(enabledOverride?: boolean): boolean {
  const buildOn = isChatPlusBuildEnabled()
  const [s, set] = useState<boolean>(enabledOverride === true)
  useEffect(() => {
    if (enabledOverride !== undefined || !buildOn) return
    let alive = true
    status().then((v) => alive && set(!!v?.chatPlus)).catch(() => alive && set(false))
    return () => { alive = false }
  }, [enabledOverride, buildOn])
  return enabledOverride ?? (buildOn && s)
}

export function picuchoErrorText(code: string | undefined): string {
  switch (code) {
    case 'not_signed_in': return 'Entre na sua conta para usar o Picucho.'
    case 'picucho_disabled':
    case 'vertal_code_ai_disabled': return 'O Picucho ainda não está liberado para esta conta.'
    case 'design_unreadable':
    case 'edit_unreadable':
    case 'space_unreadable': return 'O modelo devolveu algo que não deu para montar. Peça de novo com mais detalhe.'
    case 'url_not_public': return 'Use um endereço público (https://…).'
    case 'url_unreachable': return 'Não consegui abrir esse endereço.'
    case 'network_error': return 'Sem conexão com o servidor agora.'
    case 'picucho_failed': return 'Os modelos não responderam a tempo. Tente um pedido menor.'
    default: return code?.startsWith('url_status_') ? 'Esse endereço respondeu com erro.' : 'Não deu certo desta vez.'
  }
}
