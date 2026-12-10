import { createContext, useContext, useMemo } from "react";
import { useAuth } from "@/hooks/useAuth";
import { effectivePreviewProject, vibeInstantPreviewAllowed, type ConversationsLike } from "./flags";
import { vibePendingStagedCount } from "@/lib/vibeConversationLang";

/**
 * Liga o preview instantâneo dentro do Vibe Code sem mexer nas linhas existentes do motor:
 * o VibeCodeLayout publica o estado aqui e o VibeLivePreview (aba Preview/Live Preview) troca de modo.
 */
export interface VibeInstantPreviewState {
  enabled: boolean;
  /** Projeto da conversa aberta; sem conversa (ou conversa sem projeto) = projeto ativo do navegador. */
  projectId: string | null;
  /** Muda quando chega mensagem/passo novo do agente (o preview relê o cofre se algo mudou). */
  refreshKey: string;
  /** VIBE_PREVIEW_RESET: conversa trocada, projeto dela ainda sendo lido → o Preview espera (nunca mostra o projeto anterior). */
  pending?: boolean;
  /** VIBE_PREVIEW_RESET: mudanças da conversa esperando o "Aplicar alterações" (projeto vazio → aviso para aplicar). */
  stagedCount?: number;
}

export const VIBE_INSTANT_PREVIEW_OFF: VibeInstantPreviewState = { enabled: false, projectId: null, refreshKey: "" };
export const VibeInstantPreviewContext = createContext<VibeInstantPreviewState>(VIBE_INSTANT_PREVIEW_OFF);
export const useVibeInstantPreview = () => useContext(VibeInstantPreviewContext);
export const VIBE_INSTANT_PREVIEW_NO_URL = "O sandbox não devolveu um endereço de preview.";

export function useVibeInstantPreviewState(workspaceProjectId: string | null | undefined, conversations: ConversationsLike): VibeInstantPreviewState {
  const { user } = useAuth();
  const enabled = vibeInstantPreviewAllowed(user?.id);
  const pending = conversations.projectPending === true;
  const projectId = pending ? null : effectivePreviewProject(workspaceProjectId, conversations);
  const last = conversations.messages[conversations.messages.length - 1];
  const refreshKey = `${conversations.activeId ?? ""}:${conversations.messages.length}:${last?.steps?.length ?? 0}`;
  const stagedCount = vibePendingStagedCount(conversations.messages);
  return useMemo(() => ({ enabled, projectId, refreshKey, pending, stagedCount }), [enabled, projectId, refreshKey, pending, stagedCount]);
}
