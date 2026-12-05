// Versão nova publicada com a aba aberta: os pedaços (chunks) antigos do JS somem do servidor.
//
// Bug 2026-12-05 (vertal.dev, Vibe Code / Vertal Chat "Meus arquivos"): abrir o visualizador de arquivos numa aba
// aberta antes de um deploy derrubava a tela com
//   "Failed to fetch dynamically imported module …/js/ChatFileViewer-DO2X5L3Q.js".
// A aba ainda aponta para os nomes com hash da versão anterior; o Cloudflare (Workers static assets) só serve os
// arquivos do deploy atual e o service worker novo já limpou o precache antigo. Recarregar resolvia.
//
// Correção (geral, para todo `lazy()` e todo `import()` do app):
//  - `lazy` de `@/lib/lazyWithRetry` no lugar do `lazy` do React;
//  - `installStaleChunkRecovery()` (main.tsx) ouve o `vite:preloadError`;
//  - confere no servidor (fetch com cache: 'reload') se o pedaço sumiu mesmo; import cortado porque a página estava
//    saindo/recarregando (Firefox rejeita o import) NÃO recarrega — isso cortava o reload do próprio navegador
//    (e2e redirect-loop no Firefox, 2026-12-05, depois do PR #433);
//  - pedaço sumiu e a página está livre → recarrega UMA vez (marca no sessionStorage; não recarrega de novo dentro
//    de STALE_RELOAD_WINDOW_MS, para nunca entrar em loop);
//  - página ocupada (seletor de arquivo aberto, anexo no compositor, Vibe Code respondendo, chat esperando — mesma
//    trava dos PRs #428/#432, `pageBusy.ts`) ou já recarregou há pouco → NÃO recarrega: tenta o import de novo uma
//    vez (com o cache HTTP daquele arquivo renovado) e, se ainda falhar, mostra "Nova versão disponível — recarregar"
//    em vez da tela de erro.
import { isPageBusy } from './pageBusy';

export const STALE_RELOAD_KEY = 'vertal:stale-chunk-reload-at';
/** Depois de recarregar por causa de um pedaço velho, não recarrega de novo sozinho por este tempo. */
export const STALE_RELOAD_WINDOW_MS = 5 * 60_000;

const CHUNK_ERROR_PATTERNS = [
  /Failed to fetch dynamically imported module/i, // Chrome / Edge
  /error loading dynamically imported module/i, // Firefox
  /Importing a module script failed/i, // Safari
  /Unable to preload CSS/i, // Vite (CSS do pedaço)
  /Loading (CSS )?chunk [\w-]+ failed/i,
  /ChunkLoadError/i,
  /'text\/html' is not a valid JavaScript MIME type/i, // pedaço que virou index.html
];

/** O erro é "o arquivo JS/CSS de um pedaço não carregou" (e não um erro dentro do componente)? */
export function isChunkLoadError(err: unknown): boolean {
  if (!err) return false;
  const e = err as { name?: unknown; message?: unknown };
  const text = `${typeof e.name === 'string' ? e.name : ''} ${typeof e.message === 'string' ? e.message : String(err)}`;
  return CHUNK_ERROR_PATTERNS.some((re) => re.test(text));
}

/**
 * URL do pedaço que falhou, quando a mensagem do navegador traz.
 *
 * Aceita também os módulos-fonte que o Vite serve em desenvolvimento (`/src/pages/Index.tsx?t=…`). Antes só `.js`/`.css`
 * contavam: no dev a URL virava `null` → probe 'unknown' → recarregava, e um import cortado pelo reload do próprio
 * navegador (Firefox, e2e redirect-loop "should register redirect loop metrics", 2026-12-05) disparava um SEGUNDO
 * reload que abortava o primeiro (NS_BINDING_ABORTED). Desde o PR #433 isso quebrava o preview-health ~metade das vezes.
 */
export function chunkUrlFromError(err: unknown): string | null {
  const msg = String((err as { message?: unknown })?.message ?? err ?? '');
  const m = msg.match(/(https?:\/\/[^\s'"`)]+?|\/[^\s'"`)]+?)\.(m?js|cjs|[jt]sx?|mts|css)(?=[?#\s'"`):,]|$)/);
  return m ? `${m[1]}.${m[2]}` : null;
}

/**
 * Sem URL (Safari: "Importing a module script failed.") não dá para conferir no servidor. Um import cortado por um
 * reload/navegação também cai aqui, e o `pagehide` só chega quando a página nova responde. Espera um pouco antes de
 * recarregar: se a página estiver indo embora, ela vai antes e nada recarrega de novo.
 */
export const UNKNOWN_CHUNK_GRACE_MS = 750;

let reloading = false;

/** Já pedimos o reload (a página está indo embora): quem esperava o pedaço só espera. */
export function isStaleReloadPending(): boolean {
  return reloading;
}

function lastReloadAt(): number {
  try {
    return Number(sessionStorage.getItem(STALE_RELOAD_KEY)) || 0;
  } catch {
    return 0;
  }
}

/** Pode recarregar sozinho agora? Só com a página livre e sem ter recarregado por isso há pouco. */
export function canAutoReloadForStaleChunk(now = Date.now()): boolean {
  if (reloading) return false;
  if (isPageBusy()) return false;
  const last = lastReloadAt();
  return !(last && now - last < STALE_RELOAD_WINDOW_MS);
}

let doReload: () => void = () => window.location.reload();

/**
 * Recarrega uma vez para pegar a versão nova, se a trava deixar. Devolve true quando o reload foi pedido.
 * Não recarrega com a página ocupada (seletor aberto, anexos, agente respondendo) nem em loop.
 */
export function reloadForStaleChunk(now = Date.now()): boolean {
  if (reloading) return true;
  if (!canAutoReloadForStaleChunk(now)) return false;
  try {
    sessionStorage.setItem(STALE_RELOAD_KEY, String(now));
  } catch {
    // Sem sessionStorage não há como evitar o loop: não recarrega sozinho.
    return false;
  }
  reloading = true;
  doReload();
  return true;
}

/** Recarregar pedido pela pessoa (botão "recarregar"): sempre recarrega. */
export function reloadNowForNewVersion(): void {
  try {
    sessionStorage.setItem(STALE_RELOAD_KEY, String(Date.now()));
  } catch {
    /* ok */
  }
  reloading = true;
  doReload();
}

export type ChunkProbe = 'gone' | 'present' | 'unknown' | 'unreachable';

const probes = new Map<string, Promise<ChunkProbe>>();

/**
 * Renova o cache HTTP do arquivo que falhou (cache-busting do mesmo endereço: `cache: 'reload'`) e diz se ele ainda
 * existe. 'gone' = 404 ou HTML no lugar do JS (deploy novo); 'present' = o arquivo está lá (a falha foi passageira,
 * ex.: import cortado porque a página estava saindo/recarregando); 'unreachable' = rede caiu; 'unknown' = o navegador
 * não disse qual arquivo (Safari).
 */
export function probeChunk(url: string | null): Promise<ChunkProbe> {
  if (!url || typeof fetch !== 'function') return Promise.resolve('unknown');
  const pending = probes.get(url);
  if (pending) return pending;
  const p = (async (): Promise<ChunkProbe> => {
    try {
      const res = await fetch(url, { cache: 'reload', credentials: 'same-origin' });
      if (!res.ok) return 'gone';
      const type = res.headers.get('content-type') ?? '';
      return /text\/html/i.test(type) ? 'gone' : 'present';
    } catch {
      return 'unreachable';
    } finally {
      setTimeout(() => probes.delete(url), 0);
    }
  })();
  probes.set(url, p);
  return p;
}

let leaving = false;

/** A página está saindo (pagehide): imports cortados no meio não são pedaço velho; nada recarrega. */
export function isPageLeaving(): boolean {
  return leaving;
}

export type StaleChunkOutcome = { action: 'reloading' | 'blocked' | 'transient' | 'leaving'; probe: ChunkProbe };

/**
 * Um pedaço não carregou: confere no servidor se ele sumiu mesmo e só então recarrega (uma vez, com a página livre).
 * Se o arquivo ainda existe (import cortado ao sair/recarregar, rede instável) não recarrega: quem chamou tenta de novo.
 */
export async function recoverFromStaleChunk(err: unknown): Promise<StaleChunkOutcome> {
  if (leaving) return { action: 'leaving', probe: 'unknown' };
  const probe = await probeChunk(chunkUrlFromError(err));
  if (leaving) return { action: 'leaving', probe };
  if (reloading) return { action: 'reloading', probe };
  if (probe === 'present' || probe === 'unreachable') return { action: 'transient', probe };
  if (probe === 'unknown') {
    await new Promise((r) => setTimeout(r, UNKNOWN_CHUNK_GRACE_MS));
    if (leaving) return { action: 'leaving', probe };
    if (reloading) return { action: 'reloading', probe };
  }
  return { action: reloadForStaleChunk() ? 'reloading' : 'blocked', probe };
}

/**
 * `vite:preloadError`: o Vite avisa quando um `import()` (ou o CSS dele) não carregou — inclusive fora do React.
 * O erro segue para quem fez o import (não chamamos preventDefault); aqui só recarregamos se o pedaço sumiu de
 * verdade e a trava deixar. `pagehide` marca a página saindo: imports cortados por um reload/navegação não disparam
 * outro reload (isso cortava o reload do próprio navegador).
 */
export function installStaleChunkRecovery(win: Window = window): void {
  win.addEventListener('pagehide', () => {
    leaving = true;
  });
  win.addEventListener('pageshow', () => {
    leaving = false;
  });
  win.addEventListener('vite:preloadError', (event: Event) => {
    const payload = (event as Event & { payload?: unknown }).payload;
    if (!isChunkLoadError(payload)) return;
    void recoverFromStaleChunk(payload);
  });
}

/** Só para testes. */
export function __setStaleReloadForTests(fn: () => void): void {
  doReload = fn;
  reloading = false;
  leaving = false;
  probes.clear();
}
