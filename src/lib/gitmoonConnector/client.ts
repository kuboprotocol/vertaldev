// Conectores > GitMoon: acesso (RPC) e ações (edge function gitmoon-sync, sessão do dono).
import { useEffect, useState } from 'react'
import { supabase } from '@/integrations/supabase/client'
import { fetchEcosystemAccess } from '@/lib/vertalId/access'
import {
  parseGitMoonStatus,
  type GitMoonConnectorStatus,
} from '../../../supabase/functions/_shared/gitmoonConnector'
import type { GitMoonConnectorAccess } from './config'

export type { GitMoonConnectorStatus }

export function useGitMoonConnectorAccess(): GitMoonConnectorAccess {
  const [s, setS] = useState<GitMoonConnectorAccess>('checking')
  useEffect(() => {
    let alive = true
    fetchEcosystemAccess()
      .then((a) => alive && setS(a.gitmoon_connector ? 'allowed' : 'hidden'))
      .catch(() => alive && setS('hidden'))
    return () => { alive = false }
  }, [])
  return s
}

async function call(body: Record<string, unknown>): Promise<Record<string, unknown> | null> {
  const { data, error } = await supabase.functions.invoke('gitmoon-sync', { body })
  if (error) return null
  return (data ?? null) as Record<string, unknown> | null
}

/** null = not available for this account (or the server did not answer). */
export async function fetchGitMoonStatus(): Promise<GitMoonConnectorStatus | null> {
  return parseGitMoonStatus(await call({ action: 'status' }))
}

export async function setGitMoonAutoSync(enabled: boolean): Promise<boolean> {
  const r = await call({ action: 'set_auto_sync', enabled })
  return r?.ok === true
}

export type SyncNowResult = { ok: boolean; committed: number; unchanged: number; failed: number } | null

export async function gitmoonSyncNow(): Promise<SyncNowResult> {
  const r = await call({ action: 'sync_all' })
  if (!r || typeof r.committed !== 'number') return null
  return {
    ok: r.ok === true,
    committed: r.committed as number,
    unchanged: Number(r.unchanged ?? 0),
    failed: Number(r.failed ?? 0),
  }
}
