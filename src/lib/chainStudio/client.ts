// Vertal Chain Studio · chamadas ao servidor (creative-router, tool "chain_studio"). Fora da flag/allowlist → 404 (not_found).
import { supabase } from '@/integrations/supabase/client'
import { functionErrorCode } from '@/lib/functionError'
import type { ChainSpec, ChainSpecInput, SpecProblem } from '../../../supabase/functions/_shared/chainStudio/spec'

export type CsReply<T> = { ok: boolean; error?: string } & Partial<T>

export interface CsStatus {
  enabled: boolean
  stacks: Array<{ id: string; label: string; layer: string; settlements: string[]; defaultSettlement: string; evm: boolean; walletKind: string }>
  contracts: Array<{ id: string; label: string }>
  mainnet: false
}

export interface CsPlan {
  spec: ChainSpec
  problems: SpecProblem[]
  chainIdCheck: 'free' | 'taken' | 'unverified'
  specText?: string
  files?: string[]
}

export async function callChainStudio<T = Record<string, unknown>>(op: 'status' | 'plan' | 'check_chain_id', payload: { spec?: ChainSpecInput } = {}): Promise<CsReply<T>> {
  const { data, error } = await supabase.functions.invoke('creative-router', { body: { tool: 'chain_studio', chain: { op, ...payload } } })
  if (error) return { ok: false, error: (await functionErrorCode(error)) ?? 'unavailable' } as CsReply<T>
  const d = (data ?? {}) as Record<string, unknown>
  // "plan" com problemas volta ok:false mas com a ficha e os problemas: a tela mostra os problemas.
  if (d.ok === true || (op !== 'status' && Array.isArray(d.problems))) return { ...(d as T), ok: true } as CsReply<T>
  return { ok: false, error: typeof d.error === 'string' ? d.error : 'unavailable' } as CsReply<T>
}

export type CallChainStudio = typeof callChainStudio
