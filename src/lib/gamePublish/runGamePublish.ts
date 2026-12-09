// Ferramenta "game_publish" do Vertal Chat, executada no navegador (em runAction.ts entra só o "case").
// "status" lê o que já está conectado; "open" abre a tela Publicar jogo com a loja e o projeto escolhidos.
import type { GamePublishAction } from '../../../supabase/functions/_shared/gamePublish/chatTool'
import { callGamePublish, type CallGamePublish, type GpStatus } from './client'
import { gamePublishUrl } from './flags'

export interface GamePublishToolOutcome {
  error?: string
  result: { tool: 'game_publish'; ok: boolean; summary: string }
  needsFollowUp: true
}

const out = (ok: boolean, summary: string): GamePublishToolOutcome => ({
  result: { tool: 'game_publish', ok, summary }, needsFollowUp: true, ...(ok ? {} : { error: summary }),
})

export async function runGamePublish(
  action: GamePublishAction,
  ctx: { call?: CallGamePublish; open?: (url: string) => void } = {},
): Promise<GamePublishToolOutcome> {
  const call = ctx.call ?? callGamePublish
  if (action.op === 'open') {
    const url = gamePublishUrl({ project: action.project ?? null, store: action.store ?? null })
    ;(ctx.open ?? ((u: string) => { if (typeof window !== 'undefined') window.open(u, 'vertal-publicar-jogo') }))(url)
    return out(true, `Abri a tela "Publicar jogo"${action.store ? ` na aba ${action.store === 'itch' ? 'itch.io' : action.store === 'steam' ? 'Steam' : 'Versão para PC'}` : ''} numa nova aba (${url}). Lá o usuário escolhe o projeto, conecta a loja e clica para enviar; senha e chaves são digitadas só lá.`)
  }
  const r = await call('status')
  if (!r.ok) return out(false, r.error === 'not_found' ? 'Publicar jogo ainda não está liberado para esta conta.' : 'Não consegui ler o status de publicação agora.')
  const s = r as unknown as GpStatus
  const lines = [
    `itch.io: ${s.itch.connected ? `conectado (${s.itch.username ?? 'conta'})` : 'não conectado (precisa da chave de API do itch.io, colada na tela Publicar jogo)'}`,
    `Steam: ${s.steam.configured ? `App ID ${s.steam.app_id}, depots ${Object.entries(s.steam.depots ?? {}).map(([k, v]) => `${k} ${v}`).join(', ')}` : 'não configurada (precisa de conta Steamworks própria, taxa Steam Direct de US$ 100 por jogo, App ID e Depot IDs)'}`,
    `Últimos envios: ${s.jobs.length ? s.jobs.slice(0, 3).map((j) => `${j.title} → ${j.provider} (${j.status})`).join('; ') : 'nenhum'}`,
  ]
  return out(true, lines.join('\n'))
}
