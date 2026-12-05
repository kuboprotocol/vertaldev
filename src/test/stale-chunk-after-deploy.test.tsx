// Regressão (2026-12-05, vertal.dev): com a aba aberta antes de um deploy, abrir o visualizador em Vibe Code / Vertal
// Chat "Meus arquivos" derrubava a tela no ErrorBoundary com
//   "Failed to fetch dynamically imported module …/js/ChatFileViewer-DO2X5L3Q.js"
// (o pedaço com o hash da versão anterior já não existe no servidor). Recarregar resolvia.
// Agora todo `lazy()` do app usa `@/lib/lazyWithRetry` e o `vite:preloadError` é tratado (src/lib/staleChunk.ts):
// página livre → recarrega uma vez (sem loop); página ocupada (trava dos PRs #428/#432: seletor aberto, anexo no
// compositor, Vibe Code respondendo) → não recarrega, tenta de novo uma vez e, se não der, mostra
// "Nova versão disponível — recarregar" no lugar da tela de erro.
import fs from 'node:fs';
import path from 'node:path';
import { Suspense, type ComponentType } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/sentry', () => ({
  captureBoundaryError: vi.fn(() => undefined),
  addBreadcrumb: vi.fn(),
  APP_RELEASE: 'test',
}));

import { ErrorBoundary } from '@/components/ErrorBoundary';
import { lazyWithRetry } from '@/lib/lazyWithRetry';
import { __resetPageBusyForTests } from '@/lib/pageBusy';
import { __resetPickerGuardForTests, holdPageForPicker, syncAttachmentsBusy } from '@/lib/chatFiles/pickerGuard';
import {
  STALE_RELOAD_KEY,
  UNKNOWN_CHUNK_GRACE_MS,
  __setStaleReloadForTests,
  recoverFromStaleChunk,
  chunkUrlFromError,
  installStaleChunkRecovery,
  isChunkLoadError,
} from '@/lib/staleChunk';

const CHUNK_URL = 'https://vertal.dev/js/ChatFileViewer-DO2X5L3Q.js';
const staleError = () => new TypeError(`Failed to fetch dynamically imported module: ${CHUNK_URL}`);

let reload: ReturnType<typeof vi.fn>;
let fetchMock: ReturnType<typeof vi.fn>;

function fakeResponse(ok: boolean, type: string) {
  return { ok, status: ok ? 200 : 404, headers: { get: () => type } };
}

function Viewer() {
  return <div>visualizador aberto</div>;
}

function renderLazy(factory: () => Promise<{ default: ComponentType }>) {
  const Lazy = lazyWithRetry(factory);
  return render(
    <ErrorBoundary resourceName="VertalChat">
      <Suspense fallback={<div>carregando</div>}>
        <Lazy />
      </Suspense>
    </ErrorBoundary>,
  );
}

beforeEach(() => {
  reload = vi.fn();
  __setStaleReloadForTests(reload);
  __resetPageBusyForTests();
  __resetPickerGuardForTests();
  sessionStorage.clear();
  fetchMock = vi.fn(async () => fakeResponse(false, 'text/html'));
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  __resetPickerGuardForTests();
  __resetPageBusyForTests();
});

describe('pedaço velho depois de um deploy (ChatFileViewer, 2026-12-05)', () => {
  it('página livre: recarrega UMA vez e não mostra a tela "Algo deu errado"', async () => {
    const factory = vi.fn(() => Promise.reject(staleError()));
    renderLazy(factory);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(screen.queryByText('Algo deu errado')).toBeNull();
    expect(screen.getByText('carregando')).toBeInTheDocument();
    expect(Number(sessionStorage.getItem(STALE_RELOAD_KEY))).toBeGreaterThan(0);
  });

  it('já recarregou há pouco (o pedaço continua faltando): não entra em loop, mostra "Nova versão disponível — recarregar"', async () => {
    sessionStorage.setItem(STALE_RELOAD_KEY, String(Date.now()));
    renderLazy(() => Promise.reject(staleError()));
    expect(await screen.findByText('Nova versão disponível — recarregar')).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
    expect(screen.queryByText('Algo deu errado')).toBeNull();
  });

  const guards: Array<[string, () => void]> = [
    ['seletor de arquivo aberto', () => holdPageForPicker()],
    ['anexo no compositor do Vertal Chat', () => syncAttachmentsBusy(1)],
    ['agente do Vibe Code respondendo', () => syncAttachmentsBusy(1, 0, 'vibe-run')],
  ];

  it.each(guards)('%s: não recarrega; tenta de novo uma vez com o cache renovado e abre', async (_name, hold) => {
    hold();
    fetchMock.mockImplementation(async () => fakeResponse(true, 'text/javascript'));
    const factory = vi
      .fn<() => Promise<{ default: ComponentType }>>()
      .mockRejectedValueOnce(staleError())
      .mockResolvedValueOnce({ default: Viewer });
    renderLazy(factory);
    expect(await screen.findByText('visualizador aberto')).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
    expect(factory).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenCalledWith(CHUNK_URL, expect.objectContaining({ cache: 'reload' }));
  });

  it.each(guards)('%s e o pedaço sumiu de vez: aviso no lugar do erro; só recarrega quando a pessoa toca', async (_name, hold) => {
    hold();
    const factory = vi.fn(() => Promise.reject(staleError()));
    renderLazy(factory);
    const button = await screen.findByText('Nova versão disponível — recarregar');
    expect(reload).not.toHaveBeenCalled();
    expect(screen.queryByText('Algo deu errado')).toBeNull();
    // 404 no arquivo: não adianta tentar de novo.
    expect(factory).toHaveBeenCalledTimes(1);
    fireEvent.click(button);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('erro de verdade dentro do módulo continua indo para o ErrorBoundary', async () => {
    renderLazy(() => Promise.reject(new Error('boom no componente')));
    expect(await screen.findByText('Algo deu errado')).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
  });

  it('vite:preloadError: recarrega só se o pedaço sumiu e a página está livre; não segura o erro', async () => {
    const win = new EventTarget() as unknown as Window;
    installStaleChunkRecovery(win);

    syncAttachmentsBusy(1);
    const busyEvent = Object.assign(new Event('vite:preloadError', { cancelable: true }), { payload: staleError() });
    win.dispatchEvent(busyEvent);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(busyEvent.defaultPrevented).toBe(false);
    expect(reload).not.toHaveBeenCalled();

    __resetPickerGuardForTests();
    __resetPageBusyForTests();
    const freeEvent = Object.assign(new Event('vite:preloadError', { cancelable: true }), { payload: staleError() });
    win.dispatchEvent(freeEvent);
    expect(freeEvent.defaultPrevented).toBe(false);
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  // Regressão do próprio PR #433 (e2e redirect-loop no Firefox, 2026-12-05): o reload do navegador corta os imports
  // em andamento; o Firefox rejeita com "error loading dynamically imported module" e o handler recarregava de novo,
  // abortando o reload (NS_BINDING_ABORTED).
  it('reload/navegação corta o import (pedaço ainda existe): NÃO recarrega de novo', async () => {
    fetchMock.mockImplementation(async () => fakeResponse(true, 'text/javascript'));
    const win = new EventTarget() as unknown as Window;
    installStaleChunkRecovery(win);
    const ev = Object.assign(new Event('vite:preloadError', { cancelable: true }), {
      payload: new TypeError(`error loading dynamically imported module: ${CHUNK_URL}`),
    });
    win.dispatchEvent(ev);
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(reload).not.toHaveBeenCalled();
  });

  // Mesmo bug no dev do Vite (e2e redirect-loop no Firefox de novo, 2026-12-05, depois do PR #436): os módulos são
  // `/src/….tsx?t=…`; a URL não era reconhecida → probe 'unknown' → segundo reload abortava o reload do navegador.
  it('reload corta o import de um módulo-fonte do dev (.tsx): confere no servidor e NÃO recarrega', async () => {
    fetchMock.mockImplementation(async () => fakeResponse(true, 'text/javascript'));
    const devUrl = 'http://localhost:8080/src/pages/Index.tsx';
    expect(chunkUrlFromError(new TypeError(`error loading dynamically imported module: ${devUrl}?t=1733440000`))).toBe(devUrl);
    const win = new EventTarget() as unknown as Window;
    installStaleChunkRecovery(win);
    win.dispatchEvent(
      Object.assign(new Event('vite:preloadError', { cancelable: true }), {
        payload: new TypeError(`error loading dynamically imported module: ${devUrl}`),
      }),
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(devUrl, expect.anything()));
    await new Promise((r) => setTimeout(r, 0));
    expect(reload).not.toHaveBeenCalled();
  });

  it('erro sem URL (Safari) durante uma saída da página: espera e não recarrega de novo', async () => {
    vi.useFakeTimers();
    try {
      const win = new EventTarget() as unknown as Window;
      installStaleChunkRecovery(win);
      const p = recoverFromStaleChunk(new TypeError('Importing a module script failed.'));
      win.dispatchEvent(new Event('pagehide'));
      await vi.advanceTimersByTimeAsync(UNKNOWN_CHUNK_GRACE_MS + 10);
      await expect(p).resolves.toEqual({ action: 'leaving', probe: 'unknown' });
      expect(reload).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('erro sem URL (Safari) com a página parada: recarrega uma vez depois da espera', async () => {
    vi.useFakeTimers();
    try {
      const p = recoverFromStaleChunk(new TypeError('Importing a module script failed.'));
      await vi.advanceTimersByTimeAsync(UNKNOWN_CHUNK_GRACE_MS - 50);
      expect(reload).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(100);
      await expect(p).resolves.toEqual({ action: 'reloading', probe: 'unknown' });
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('página saindo (pagehide): nenhum reload, mesmo com o pedaço sumido', async () => {
    const win = new EventTarget() as unknown as Window;
    installStaleChunkRecovery(win);
    win.dispatchEvent(new Event('pagehide'));
    win.dispatchEvent(Object.assign(new Event('vite:preloadError', { cancelable: true }), { payload: staleError() }));
    const factory = vi.fn(() => Promise.reject(staleError()));
    renderLazy(factory);
    await new Promise((r) => setTimeout(r, 20));
    expect(reload).not.toHaveBeenCalled();
    expect(screen.queryByText('Algo deu errado')).toBeNull();
    expect(screen.getByText('carregando')).toBeInTheDocument();
  });

  it('pedaço ainda existe (falha passageira) com a página livre: tenta de novo e abre, sem recarregar', async () => {
    fetchMock.mockImplementation(async () => fakeResponse(true, 'text/javascript'));
    const factory = vi
      .fn<() => Promise<{ default: ComponentType }>>()
      .mockRejectedValueOnce(staleError())
      .mockResolvedValueOnce({ default: Viewer });
    renderLazy(factory);
    expect(await screen.findByText('visualizador aberto')).toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
  });

  it('reconhece o erro de pedaço em cada navegador e acha a URL', () => {
    expect(isChunkLoadError(staleError())).toBe(true);
    expect(isChunkLoadError(new TypeError('error loading dynamically imported module: https://x/js/a.js'))).toBe(true);
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/a-1.css'))).toBe(true);
    expect(isChunkLoadError(new Error('boom'))).toBe(false);
    expect(chunkUrlFromError(staleError())).toBe(CHUNK_URL);
    expect(chunkUrlFromError(new TypeError('Importing a module script failed.'))).toBeNull();
  });

  // src/App.tsx (rotas) é arquivo travado pelo guarda do VERTAL Code AI (scripts/vertal-code-ai/engine-guard.mjs): as
  // rotas ficam com o lazy do React e são cobertas pelo vite:preloadError (main.tsx) e pelo ErrorBoundary, que
  // recarrega com a mesma trava e mostra "Nova versão disponível — recarregar" no lugar da tela de erro.
  const ALLOWED_REACT_LAZY = ['App.tsx'];

  it('ErrorBoundary: rota com pedaço velho e página ocupada mostra o aviso, não "Algo deu errado"', async () => {
    syncAttachmentsBusy(1);
    function Thrower(): never {
      throw staleError();
    }
    render(
      <ErrorBoundary resourceName="App">
        <Thrower />
      </ErrorBoundary>,
    );
    expect(await screen.findByText('Nova versão disponível — recarregar')).toBeInTheDocument();
    expect(screen.queryByText('Algo deu errado')).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });

  it('nenhum arquivo do app usa o lazy do React direto (todos passam pelo lazyWithRetry)', () => {
    const root = path.resolve(process.cwd(), 'src');
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === 'node_modules' || entry.name === 'test') continue;
          walk(full);
        } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.(test|spec)\.tsx?$/.test(entry.name)) {
          if (full.endsWith(path.join('lib', 'lazyWithRetry.ts'))) continue;
          if (ALLOWED_REACT_LAZY.includes(path.relative(root, full))) continue;
          const src = fs.readFileSync(full, 'utf8');
          if (/React\.lazy\s*\(/.test(src) || /import\s*\{[^}]*\blazy\b[^}]*\}\s*from\s*['"]react['"]/.test(src)) {
            offenders.push(path.relative(root, full));
          }
        }
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});
