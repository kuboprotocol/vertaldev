/**
 * Bug (Laércio, 2026-12-04): conversando no Vertal Chat, no meio do pedido a página "saía e voltava branca":
 * a criação ficava salva na galeria, mas a tela voltava para um chat vazio.
 * Causa: uma versão nova do site (deploy) assumia o service worker e swAutoReload recarregava a página na
 * hora, mesmo com o chat trabalhando; e a conversa aberta só existia na memória do React, então qualquer
 * recarga/remontagem abria um chat novo e vazio.
 * Conserto: (1) não recarrega enquanto o chat/builder espera resposta; (2) a conversa aberta fica lembrada
 * na aba e é reaberta (com as mensagens) ao recarregar/remontar.
 */
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { installServiceWorkerAutoReload } from '@/lib/swAutoReload';
import { beginPageBusy, isPageBusy, __resetPageBusyForTests } from '@/lib/pageBusy';
import {
  activeConversationKey,
  readActiveConversation,
  writeActiveConversation,
} from '@/lib/vertalChat/activeConversation';

const CONV = '7a6cb8ce-1111-4222-8333-944445555666';
const USER = { id: 'u-1', email: 'laercio@example.com', user_metadata: {} };

const loadConversation = vi.fn();
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: USER }) }));
vi.mock('@/hooks/useSubscription', () => ({
  useSubscription: () => ({
    subscription: { is_active: true }, canEdit: true, editsRemaining: 10,
    incrementEdit: vi.fn(), refetch: vi.fn(),
  }),
}));
vi.mock('@/services/conversationService', () => ({
  conversationService: {
    listConversations: vi.fn().mockResolvedValue([]),
    loadConversation: (id: string) => loadConversation(id),
    createConversation: vi.fn(),
    addMessage: vi.fn(),
    deleteConversation: vi.fn(),
    updateConversation: vi.fn(),
  },
}));

function swHarness() {
  const swEvents = new EventTarget();
  const sw = {
    controller: {},
    addEventListener: swEvents.addEventListener.bind(swEvents),
    getRegistration: vi.fn().mockResolvedValue({ update: vi.fn() }),
  };
  const doc = { visibilityState: 'visible', addEventListener: () => {} };
  const reload = vi.fn();
  installServiceWorkerAutoReload({ serviceWorker: sw } as unknown as Navigator, doc as unknown as Document, reload);
  return { reload, newVersionTakesControl: () => swEvents.dispatchEvent(new Event('controllerchange')) };
}

beforeEach(() => {
  __resetPageBusyForTests();
  sessionStorage.clear();
  loadConversation.mockReset();
});

describe('Vertal Chat: a new site version does not reload the page in the middle of a request', () => {
  it('waits for the chat to finish before reloading', () => {
    const t = swHarness();
    const release = beginPageBusy(); // chat esperando a resposta
    t.newVersionTakesControl();
    expect(t.reload).not.toHaveBeenCalled();
    release();
    expect(t.reload).toHaveBeenCalledTimes(1);
  });

  it('still reloads right away when nothing is running', () => {
    const t = swHarness();
    t.newVersionTakesControl();
    expect(t.reload).toHaveBeenCalledTimes(1);
  });

  it('two requests at once: reloads only after both end; releasing twice is harmless', () => {
    const t = swHarness();
    const a = beginPageBusy();
    const b = beginPageBusy();
    t.newVersionTakesControl();
    a();
    a();
    expect(isPageBusy()).toBe(true);
    expect(t.reload).not.toHaveBeenCalled();
    b();
    expect(t.reload).toHaveBeenCalledTimes(1);
  });
});

describe('Vertal Chat: the open conversation survives a reload/remount', () => {
  // O hook é grande: a 1ª importação (transformação a frio) passava de 5 s no runner do motor sob carga
  // (run eee80f48, 27/12) e derrubava este teste e o seguinte. Aquece a importação fora do tempo dos testes.
  beforeAll(async () => {
    await import('@/hooks/useVertalChat');
  }, 60_000);

  it('remembers, reads and clears the conversation per user and per chat screen', () => {
    const key = activeConversationKey('u-1', '/creative/chat');
    expect(key).not.toBe(activeConversationKey('u-1', '/creative/dona-maria-pix'));
    expect(key).not.toBe(activeConversationKey('u-2', '/creative/chat'));
    writeActiveConversation(key, CONV);
    expect(readActiveConversation(key)).toBe(CONV);
    writeActiveConversation(key, null);
    expect(readActiveConversation(key)).toBeNull();
  });

  it('ignores junk in storage', () => {
    const key = activeConversationKey('u-1', '/creative/chat');
    sessionStorage.setItem(key, '<script>');
    expect(readActiveConversation(key)).toBeNull();
  });

  it('after the page reloads mid-conversation, the chat reopens the SAME conversation with its messages (not an empty chat)', async () => {
    const { useVertalChat } = await import('@/hooks/useVertalChat');
    const opts = { onOpenPanel: vi.fn(), onArtifact: vi.fn(), onChatOnly: vi.fn(), persistScope: '/creative/chat' };
    loadConversation.mockResolvedValue([
      { id: 'm1', role: 'user', content: 'Crie um logo para a padaria' },
      { id: 'm2', role: 'assistant', content: 'Pronto! O logo está na galeria.' },
    ]);

    // 1ª montagem: usuário abre a conversa.
    const first = renderHook(() => useVertalChat(opts));
    await act(async () => { await first.result.current.openConversation(CONV); });
    expect(first.result.current.conversationId).toBe(CONV);
    first.unmount(); // recarga / remontagem

    // 2ª montagem: sem clicar em nada, volta para a mesma conversa.
    const second = renderHook(() => useVertalChat(opts));
    await waitFor(() => expect(second.result.current.conversationId).toBe(CONV));
    expect(second.result.current.messages.map((m) => m.text)).toEqual([
      'Crie um logo para a padaria',
      'Pronto! O logo está na galeria.',
    ]);
  });

  it('"Nova conversa" is respected: after it, a reload opens an empty chat', async () => {
    const { useVertalChat } = await import('@/hooks/useVertalChat');
    const opts = { onOpenPanel: vi.fn(), onArtifact: vi.fn(), onChatOnly: vi.fn(), persistScope: '/creative/chat' };
    loadConversation.mockResolvedValue([{ id: 'm1', role: 'user', content: 'oi' }]);
    const first = renderHook(() => useVertalChat(opts));
    await act(async () => { await first.result.current.openConversation(CONV); });
    act(() => first.result.current.newConversation());
    first.unmount();
    loadConversation.mockClear();
    const second = renderHook(() => useVertalChat(opts));
    await new Promise((r) => setTimeout(r, 20));
    expect(loadConversation).not.toHaveBeenCalled();
    expect(second.result.current.conversationId).toBeNull();
  });

  it('a deleted conversation does not show an error after reload: it just starts empty', async () => {
    const { useVertalChat } = await import('@/hooks/useVertalChat');
    const opts = { onOpenPanel: vi.fn(), onArtifact: vi.fn(), onChatOnly: vi.fn(), persistScope: '/creative/chat' };
    writeActiveConversation(activeConversationKey('u-1', '/creative/chat'), CONV);
    loadConversation.mockRejectedValue(new Error('not found'));
    const { result } = renderHook(() => useVertalChat(opts));
    await waitFor(() => expect(result.current.loadingConversation).toBe(false));
    await waitFor(() => expect(loadConversation).toHaveBeenCalled());
    await waitFor(() => expect(result.current.loadingConversation).toBe(false));
    expect(result.current.error).toBeNull();
    expect(readActiveConversation(activeConversationKey('u-1', '/creative/chat'))).toBeNull();
  });
});
