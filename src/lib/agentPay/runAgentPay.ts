// Ação "agent_pay" do Vertal Chat (fica fora de runAction.ts: lá entra só uma linha).
// Não cobra nada: só abre o cartão do pedido. A cobrança acontece no servidor, depois do toque do cliente em "Pagar".
import { openAgentPay } from './store';
import { payItemsOf, payLangOf, type PayLang } from './items';

export type AgentPayAction = { tool: 'agent_pay'; op: 'propose'; merchant?: string; items?: unknown; lang?: string };

export async function runAgentPayAction(action: AgentPayAction): Promise<{ result: { tool: string; ok: boolean; summary: string }; error?: string }> {
  const items = payItemsOf(action.items);
  const merchant = typeof action.merchant === 'string' && /^[a-z0-9_]{2,40}$/.test(action.merchant) ? action.merchant : '';
  if (action.op === 'propose' && merchant && items.length) {
    openAgentPay({ merchant, items, lang: payLangOf(action.lang) });
    return { result: { tool: 'agent_pay', ok: true, summary: 'Cartão do pedido aberto. Nada foi cobrado.' } };
  }
  return { result: { tool: 'agent_pay', ok: false, summary: 'Pedido inválido.' }, error: 'Pedido inválido.' };
}

const LABEL: Record<PayLang, string> = {
  pt: 'Preparando o pedido (você paga com um toque)',
  en: 'Preparing the order (you pay with one tap)',
  es: 'Preparando el pedido (pagas con un toque)',
};

/** Linha de status do chat, no idioma do pedido (o servidor detectou). */
export function agentPayActionLabel(action: AgentPayAction): string {
  return LABEL[payLangOf(action.lang)];
}
