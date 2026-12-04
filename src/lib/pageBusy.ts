/**
 * "A página está trabalhando": enquanto o Vertal Chat ou o builder esperam uma resposta, nada pode
 * recarregar a página (ex.: o service worker de uma versão nova, ver swAutoReload.ts). Recarregar no meio
 * do pedido tirava a pessoa da conversa e mostrava um chat vazio.
 */
let count = 0;
const idleListeners = new Set<() => void>();

/** Marca a página como ocupada. Devolve a função que libera (chamar mais de uma vez não faz mal). */
export function beginPageBusy(): () => void {
  count += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    count = Math.max(0, count - 1);
    if (count === 0) {
      for (const fn of [...idleListeners]) {
        idleListeners.delete(fn);
        try { fn(); } catch { /* um ouvinte com erro não impede os outros */ }
      }
    }
  };
}

export function isPageBusy(): boolean {
  return count > 0;
}

/** Roda `fn` agora se a página está livre, senão quando ela ficar livre (uma vez). */
export function whenPageIdle(fn: () => void): void {
  if (count === 0) fn();
  else idleListeners.add(fn);
}

/** Só para testes. */
export function __resetPageBusyForTests(): void {
  count = 0;
  idleListeners.clear();
}
