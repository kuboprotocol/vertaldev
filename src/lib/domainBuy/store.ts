// Cartão de compra de domínio do Vertal Chat: um pedido aberto por aba (a ação "domain_buy" do chat abre aqui;
// o link "Comprar pra mim →" do /builder abre com ?buy_domain=). Fica fora do hook do chat de propósito.
import { useSyncExternalStore } from 'react';
import type { BuyLang, DomainBuyOffer } from './client';

export type DomainBuyOpen =
  | { key: string; op: 'offer'; offer: DomainBuyOffer }
  | { key: string; op: 'prepare'; domain: string; lang: BuyLang; projectName?: string | null };

let current: DomainBuyOpen | null = null;
const listeners = new Set<() => void>();
let seq = 0;

function emit() {
  for (const l of listeners) l();
}

type OpenInput =
  | { op: 'offer'; offer: DomainBuyOffer }
  | { op: 'prepare'; domain: string; lang: BuyLang; projectName?: string | null };

export function openDomainBuy(req: OpenInput): void {
  current = { ...req, key: `db${++seq}` } as DomainBuyOpen;
  emit();
}

export function closeDomainBuy(): void {
  current = null;
  emit();
}

export function getDomainBuy(): DomainBuyOpen | null {
  return current;
}

export function useDomainBuy(): DomainBuyOpen | null {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
    () => null,
  );
}
