// LOUCA → navegador na nuvem (VERTAL_LOUCA_NAVIGATOR_*, só a conta do Laércio enquanto a lista estiver vazia).
// Roda o MESMO Vertal Navigator do Vertal Chat e do Vibe Code (store/poller de sempre, Worker /api/navigator/*):
// tela ao vivo, passos, código 2FA e aprovação de pagamento no cartão, "Assumir controle", minutos de sempre.
import { currentTaskEvents, getNavigatorState, runNavigatorTask } from '@/lib/navigator/store'
import { finishNavigatorCard, navigatorCardFromStep, navigatorStep, type NavigatorCardData } from '@/lib/navigator/vibeCard'
import type { LoucaNavRequest } from './client'

/** Cartão novo (rodando) para a mensagem dela. */
export function loucaNavCard(req: LoucaNavRequest): NavigatorCardData {
  return navigatorCardFromStep(navigatorStep(req.task, { url: req.url, origin: 'command' }))!
}

/** Roda a tarefa e devolve o cartão final (resposta, captura, passos). onCard recebe cada mudança do cartão. */
export async function loucaRunNavigator(
  req: LoucaNavRequest, onCard: (c: NavigatorCardData) => void,
  deps: { run?: typeof runNavigatorTask } = {},
): Promise<NavigatorCardData> {
  let card = loucaNavCard(req)
  onCard(card)
  try {
    const out = await (deps.run ?? runNavigatorTask)(req.task, req.url, {
      origin: 'louca',
      onStart: (t) => { card = { ...card, taskId: t.id }; onCard(card) },
    })
    const st = getNavigatorState()
    const events = st.currentTask && st.currentTask.id === card.taskId ? currentTaskEvents(st) : []
    card = finishNavigatorCard(card, out, events)
  } catch (e) {
    card = { ...card, state: 'failed', ok: false, answer: e instanceof Error ? e.message : 'O navegador parou.', finishedAt: Date.now() }
  }
  onCard(card)
  return card
}
