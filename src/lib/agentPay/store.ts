// Cartão do pedido do Vertal Agent Pay no Vertal Chat: um pedido aberto por aba (a ação "agent_pay" do chat abre aqui).
// Fica fora do hook do chat de propósito.
import { useSyncExternalStore } from 'react';
import type { PayLang, PayRequestItem } from './items';

export interface AgentPayOpen {
  key: string;
  merchant: string;
  items: PayRequestItem[];
  lang: PayLang;
}

let current: AgentPayOpen | null = null;
const listeners = new Set<() => void>();
let seq = 0;

function emit() {
  for (const l of listeners) l();
}

export function openAgentPay(req: Omit<AgentPayOpen, 'key'>): void {
  current = { ...req, key: `ap${++seq}` };
  emit();
}

export function closeAgentPay(): void {
  current = null;
  emit();
}

export function getAgentPay(): AgentPayOpen | null {
  return current;
}

export function useAgentPay(): AgentPayOpen | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
    () => null,
  );
}
