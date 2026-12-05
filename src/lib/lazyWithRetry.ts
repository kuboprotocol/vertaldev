// `lazy` do app: o `React.lazy` com recuperação de pedaço velho depois de um deploy (ver staleChunk.ts).
// Use `import { lazy } from '@/lib/lazyWithRetry'` em vez do `lazy` do React (src/test/stale-chunk-after-deploy.test.tsx
// confere que nenhum arquivo volta a usar o do React; exceção: src/App.tsx, travado pelo guarda do VERTAL Code AI e coberto
// pelo vite:preloadError + ErrorBoundary).
import { lazy as reactLazy, type ComponentType, type LazyExoticComponent } from 'react';
import { StaleVersionNotice } from '@/components/StaleVersionNotice';
import {
  chunkUrlFromError,
  isChunkLoadError,
  isStaleReloadPending,
  refreshChunkCache,
  reloadForStaleChunk,
} from './staleChunk';

/** A página está recarregando: quem esperava o pedaço fica no fallback do Suspense até ela ir embora. */
function waitForReload<T>(): Promise<T> {
  return new Promise<T>(() => {});
}

/**
 * Carrega o módulo; se o pedaço sumiu (deploy novo):
 *  1. página livre → recarrega uma vez (sem loop);
 *  2. página ocupada ou já recarregou há pouco → renova o cache do arquivo e tenta UMA vez de novo;
 *  3. ainda falhando → devolve o aviso "Nova versão disponível — recarregar" no lugar do componente.
 * Erros que não são de carregamento (bug dentro do módulo) seguem para o ErrorBoundary como antes.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function loadWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
): Promise<{ default: T }> {
  let firstError: unknown;
  try {
    const mod = await factory();
    if (mod == null && isStaleReloadPending()) return waitForReload();
    return mod;
  } catch (err) {
    if (isStaleReloadPending()) return waitForReload();
    if (!isChunkLoadError(err)) throw err;
    firstError = err;
  }

  if (reloadForStaleChunk()) return waitForReload();

  const stillThere = await refreshChunkCache(chunkUrlFromError(firstError));
  if (stillThere) {
    try {
      const mod = await factory();
      if (mod != null) return mod;
      if (isStaleReloadPending()) return waitForReload();
    } catch (err) {
      if (isStaleReloadPending()) return waitForReload();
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
