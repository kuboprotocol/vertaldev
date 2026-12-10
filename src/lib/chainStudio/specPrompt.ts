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
  /** Ficha final (com o chain ID) quando o texto tem ficha. */
  spec?: ChainSpec
}

/** Título do cartão no Chat: nome da rede + chain ID (a ficha inteira cortada escondia o número). */
export function chainCardTitle(spec: ChainSpec): string {
  return `${spec.name} · chain ID ${spec.chainId}`
}

/** Linha do topo do resumo no cartão (curta, igual em todos os idiomas). */
export function chainCardLine(spec: ChainSpec, check?: ResolvedChainPrompt['check']): string {
  return `**Chain ID ${spec.chainId}**${check === 'free' ? ' · chainid.network ✓' : ''}`
}

export async function resolveChainSpecPrompt(prompt: string, call: CallChainStudio = callChainStudio): Promise<ResolvedChainPrompt> {
  if (!/CHAIN SPEC/i.test(prompt)) return { prompt }
  const parsed = parseSpecText(prompt)
  if (!parsed) return { prompt }
  if (!specChainIdBlank(prompt)) return { prompt, spec: parsed }
  const { chainId: _drop, ...rest } = parsed
  const r = await call<CsPlan>('plan', { spec: { ...rest, chainId: undefined } }).catch(() => null)
  const spec: ChainSpec = r?.ok && r.spec ? (r.spec as ChainSpec) : parsed
  return { prompt: replaceSpecText(prompt, spec), chainId: spec.chainId, check: r?.ok ? r.chainIdCheck ?? 'unverified' : 'unverified', spec }
}
