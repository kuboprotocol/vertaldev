// Vertal Chain Studio · Chat → Vibe Code: a ficha (CHAIN SPEC) sai do Chat com o chain ID preenchido.
// Bug (10/12/2026): o Chat deixava "Chain ID:" vazio (o Vertal escolhe) e o cartão/pedido mostrava o campo em branco.
// Agora: ficha sem chain ID → o servidor escolhe um LIVRE (conferido ao vivo no chainid.network) e a ficha é reescrita
// com o número antes de ir ao Vibe Code. Sem ficha, ou servidor fora → texto igual (o Vibe Code ainda sorteia sozinho).
import { parseSpecText, replaceSpecText, specChainIdBlank, type ChainSpec } from '../../../supabase/functions/_shared/chainStudio/spec'
import { callChainStudio, type CallChainStudio, type CsPlan } from './client'

export interface ResolvedChainPrompt {
  prompt: string
  /** Chain ID que o Vertal escolheu agora (só quando a ficha veio sem). */
  chainId?: number | string
  check?: 'free' | 'taken' | 'unverified'
}

export async function resolveChainSpecPrompt(prompt: string, call: CallChainStudio = callChainStudio): Promise<ResolvedChainPrompt> {
  if (!/CHAIN SPEC/i.test(prompt) || !specChainIdBlank(prompt)) return { prompt }
  const parsed = parseSpecText(prompt)
  if (!parsed) return { prompt }
  const { chainId: _drop, ...rest } = parsed
  const r = await call<CsPlan>('plan', { spec: { ...rest, chainId: undefined } }).catch(() => null)
  const spec: ChainSpec = r?.ok && r.spec ? (r.spec as ChainSpec) : parsed
  return { prompt: replaceSpecText(prompt, spec), chainId: spec.chainId, check: r?.ok ? r.chainIdCheck ?? 'unverified' : 'unverified' }
}
