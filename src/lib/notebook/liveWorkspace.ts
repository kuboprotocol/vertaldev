// Ponte entre quem escreve no Vertal Notebook de fora da tela (o Vertal Chat) e a tela do Notebook aberta.
// Com a tela aberta, a mudança passa pelo estado dela (que salva sozinho): assim a tela não sobrescreve depois o que o
// chat gravou. Sem tela aberta, lê do navegador, aplica e salva.
import type { Workspace } from './model';
import { loadWorkspace, saveWorkspace } from './storage';

type Apply = (fn: (ws: Workspace) => Workspace) => void;

let live: Apply | null = null;
let queue: Promise<unknown> = Promise.resolve();

/** A tela do Notebook se registra ao abrir. Devolve a função para sair. */
export function registerLiveNotebook(apply: Apply): () => void {
  live = apply;
  return () => {
    if (live === apply) live = null;
  };
}

/** Aplica uma mudança no Notebook, com ou sem a tela aberta. Mudanças seguidas entram em fila. */
export function applyToNotebook(fn: (ws: Workspace) => Workspace): Promise<void> {
  const run = async () => {
    if (live) {
      live(fn);
      return;
    }
    const ws = await loadWorkspace();
    await saveWorkspace(fn(ws));
  };
  const next = queue.then(run, run);
  queue = next.catch(() => undefined);
  return next;
}
