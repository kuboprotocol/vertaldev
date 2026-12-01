import { useEffect } from 'react'
import { useAuth } from '@/hooks/useAuth'
import { supabase } from '@/integrations/supabase/client'

/** Intervalo entre pings de permanência (o servidor conta no máximo 60 s por ping). */
export const PRESENCE_PING_MS = 30_000

/**
 * Manda ping de permanência ao Reward Engine enquanto a aba estiver visível e o usuário logado.
 * O servidor conta o tempo pelo próprio relógio, então o cliente não consegue inflar o tempo.
 * Ao ocultar a aba, manda um ping final com `visible = false`, que credita o tempo visível e para.
 * Sem interface: só monta dentro do app.
 */
export default function VrcPresence() {
  const { user } = useAuth()

  useEffect(() => {
    if (!user) return

    const send = (visible: boolean) => {
      // Falha de rede não pode quebrar o app: o próximo ping recupera.
      void (supabase as unknown as {
        rpc: (n: string, a: Record<string, unknown>) => Promise<unknown>
      })
        .rpc('reward_engine_presence_ping', { _visible: visible })
        .catch(() => undefined)
    }

    const onVisibility = () => send(document.visibilityState === 'visible')

    if (document.visibilityState === 'visible') send(true)
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') send(true)
    }, PRESENCE_PING_MS)
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [user])

  return null
}
