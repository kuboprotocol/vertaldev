// `lazy` do app: o `React.lazy` com recuperação de pedaço velho depois de um deploy (ver staleChunk.ts).
// Use `import { lazy } from '@/lib/lazyWithRetry'` em vez do `lazy` do React (src/test/stale-chunk-after-deploy.test.tsx
// confere que nenhum arquivo volta a usar o do React; exceção: src/App.tsx, travado pelo guarda do VERTAL Code AI e coberto
// pelo vite:preloadError + ErrorBoundary).
import { lazy as reactLazy, type ComponentType, type LazyExoticComponent } from 'react';
import { StaleVersionNotice } from '@/components/StaleVersionNotice';
import { isChunkLoadError, isPageLeaving, isStaleReloadPending, recoverFromStaleChunk } from './staleChunk';

/** A página está recarregando: quem esperava o pedaço fica no fallback do Suspense até ela ir embora. */
function waitForReload<T>(): Promise<T> {
  return new Promise<T>(() => {});
}

/**
 * Carrega o módulo; se um pedaço não carregou:
 *  1. confere no servidor se ele sumiu (deploy novo) — com a página livre recarrega uma vez (sem loop);
 *  2. página ocupada, já recarregou há pouco, ou o arquivo ainda existe (falha passageira) → tenta UMA vez de novo
 *     (o cache HTTP do arquivo acabou de ser renovado);
 *  3. ainda falhando, ou o arquivo sumiu e não dá para recarregar → aviso "Nova versão disponível — recarregar".
 * Página saindo (pagehide) → só espera. Erros que não são de carregamento seguem para o ErrorBoundary como antes.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
): Promise<{ default: T }> {
  let firstError: unknown;
  try {
    return await factory();
  } catch (err) {
    if (isStaleReloadPending() || isPageLeaving()) return waitForReload();
    if (!isChunkLoadError(err)) throw err;
    firstError = err;
  }

  const { action, probe } = await recoverFromStaleChunk(firstError);
  if (action === 'reloading' || action === 'leaving') return waitForReload();

  if (probe !== 'gone') {
    try {
      return await factory();
    } catch (err) {
      if (isStaleReloadPending() || isPageLeaving()) return waitForReload();
      if (!isChunkLoadError(err)) throw err;
    }
  }
  return { default: StaleVersionNotice as unknown as T };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
): LazyExoticComponent<T> {
  return reactLazy(() => loadWithRetry(factory));
}

export { lazyWithRetry as lazy };
