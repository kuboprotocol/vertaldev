// Persona Kit · aviso de crédito baixo dentro do Vertal Chat, com um toque para a recarga existente (/pricing).
// Desligado por padrão: precisa de VITE_VERTAL_CHAT_LOW_CREDIT no build E do servidor (ação "persona_kit", op "credit",
// VERTAL_CHAT_LOW_CREDIT_ENABLED + lista; vazia = só a conta do Laércio). Só lê o saldo; não cobra nada.
import { useEffect, useRef, useState } from 'react'
import { supabase } from '@/integrations/supabase/client'
import { functionUrl } from '@/lib/vertalCodeAi/client'
import { LowCreditBanner, type LowCreditInfo } from './PersonaKit'

const on = (v: unknown) => ['true', '1', 'on'].includes(String(v ?? '').trim().toLowerCase())
export const chatLowCreditBuildOn = (env: Record<string, unknown> = import.meta.env as unknown as Record<string, unknown>) => on(env.VITE_VERTAL_CHAT_LOW_CREDIT)

const MIN_GAP_MS = 60_000

async function fetchCredit(): Promise<LowCreditInfo | null> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (!token) return null
  try {
    const r = await fetch(functionUrl(), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'persona_kit', op: 'credit', lang: typeof navigator !== 'undefined' ? navigator.language : 'pt-BR' }),
    })
    if (!r.ok) return null
    const d = (await r.json().catch(() => ({}))) as { credit?: LowCreditInfo | null }
    return d.credit ?? null
  } catch {
    return null
  }
}

/** `turns` = número de mensagens do usuário; o saldo é relido depois de cada envio (no máximo 1x por minuto). */
export function ChatLowCreditSlot({ turns, enabledOverride, initial }: { turns: number; enabledOverride?: boolean; initial?: LowCreditInfo | null }) {
  const enabled = enabledOverride ?? chatLowCreditBuildOn()
  const [credit, setCredit] = useState<LowCreditInfo | null>(initial ?? null)
  const [hidden, setHidden] = useState(false)
  const last = useRef(0)
  useEffect(() => {
    if (!enabled || enabledOverride !== undefined) return
    if (Date.now() - last.current < MIN_GAP_MS) return
    last.current = Date.now()
    let alive = true
    void fetchCredit().then((c) => { if (alive) setCredit(c) })
    return () => { alive = false }
  }, [enabled, enabledOverride, turns])
  if (!enabled || hidden || !credit) return null
  return (
    <div className="my-3" data-testid="chat-low-credit-slot">
      <LowCreditBanner credit={credit} testId="chat-low-credit" onTopUp={() => setHidden(true)} />
    </div>
  )
}
