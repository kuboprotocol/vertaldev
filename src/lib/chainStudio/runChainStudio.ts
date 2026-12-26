// Ferramenta "chain_studio" do Vertal Chat, executada no navegador (em runAction.ts entra só o "case").
// "open" abre a tela guiada /chain-studio já com o que a conversa sabe; "status" diz se está liberado.
import type { ChainStudioAction } from '../../../supabase/functions/_shared/chainStudio/kit'
import { callChainStudio, type CallChainStudio, type CsStatus } from './client'
import { chainStudioUrl } from './handoff'

export interface ChainStudioToolOutcome {
  error?: string
  result: { tool: 'chain_studio'; ok: boolean; summary: string }
  needsFollowUp: true
}

const out = (ok: boolean, summary: string): ChainStudioToolOutcome => ({
  result: { tool: 'chain_studio', ok, summary }, needsFollowUp: true, ...(ok ? {} : { error: summary }),
})

export async function runChainStudio(
  action: ChainStudioAction,
  ctx: { call?: CallChainStudio; open?: (url: string) => void } = {},
): Promise<ChainStudioToolOutcome> {
  const call = ctx.call ?? callChainStudio
  const st = await call<CsStatus>('status')
  if (!st.ok) return out(false, st.error === 'not_found' ? 'O Vertal Chain Studio ainda não está liberado para esta conta.' : 'Não consegui falar com o Vertal Chain Studio agora.')
  if (action.op === 'open') {
    const url = chainStudioUrl({ stack: action.stack ?? null, name: action.name ?? null, symbol: action.symbol ?? null })
    ;(ctx.open ?? ((u: string) => { if (typeof window !== 'undefined') window.open(u, 'vertal-chain-studio') }))(url)
    return out(true, `Abri o Vertal Chain Studio numa nova aba (${url}). Lá o usuário escolhe a stack, o nome, o chain ID (conferido ao vivo), o token e os contratos e toca em "Criar no Vibe Code", que gera o projeto completo num projeto novo.`)
  }
  const s = st as unknown as CsStatus
  return out(true, `Vertal Chain Studio liberado. Stacks: ${s.stacks.map((x) => x.label).join(', ')}. Contratos: ${s.contracts.map((c) => c.label).join(', ')}. Só testnet; mainnet bloqueada; quem assina é a carteira do usuário.`)
}
