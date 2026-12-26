// Vertal Chat · Arquivos — estado de tela compartilhado (qual arquivo está aberto, biblioteca aberta, conversa atual).
// Fora do React para não mexer nas linhas existentes do VertalChat: as peças leem daqui.
import { useSyncExternalStore } from 'react';

interface FilesUiState {
  openFileId: string | null;
  libraryOpen: boolean;
}

let state: FilesUiState = { openFileId: null, libraryOpen: false };
let conversationId: string | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function useFilesUi(): FilesUiState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => state,
  );
}

export function openChatFile(id: string): void {
  state = { ...state, openFileId: id };
  emit();
}
export function closeChatFile(): void {
  state = { ...state, openFileId: null };
  emit();
}
export function openChatFilesLibrary(): void {
  state = { ...state, libraryOpen: true };
  emit();
}
export function closeChatFilesLibrary(): void {
  state = { ...state, libraryOpen: false };
  emit();
}

/** Conversa aberta no chat (os anexos novos entram nela). */
export function setChatFilesConversation(id: string | null): void {
  conversationId = id;
}
export function chatFilesConversation(): string | null {
  return conversationId;
}

// CHAT_FILES_REFRESH (07/12/2026): "Meus arquivos" ficava com o arquivo apagado até reabrir. O visualizador avisa aqui
// e a biblioteca aberta tira o item na hora.
const deletedListeners = new Set<(id: string) => void>();
export function onChatFileDeleted(fn: (id: string) => void): () => void {
  deletedListeners.add(fn);
  return () => {
    deletedListeners.delete(fn);
  };
}
export function chatFileDeleted(id: string): void {
  deletedListeners.forEach((fn) => {
    try {
      fn(id);
    } catch {
      /* ouvinte com erro não impede os outros */
    }
  });
}
