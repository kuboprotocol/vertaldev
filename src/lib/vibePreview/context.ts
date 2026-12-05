import { createContext, useContext, useMemo } from "react";
import { useAuth } from "@/hooks/useAuth";
import { vibeInstantPreviewAllowed } from "./flags";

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
}

export const VIBE_INSTANT_PREVIEW_OFF: VibeInstantPreviewState = { enabled: false, projectId: null, refreshKey: "" };
export const VibeInstantPreviewContext = createContext<VibeInstantPreviewState>(VIBE_INSTANT_PREVIEW_OFF);
export const useVibeInstantPreview = () => useContext(VibeInstantPreviewContext);
export const VIBE_INSTANT_PREVIEW_NO_URL = "O sandbox não devolveu um endereço de preview.";

interface ConversationsLike {
  activeId: string | null;
  activeProjectId?: string | null;
  messages: Array<{ steps?: unknown[] }>;
}

/** Projeto da conversa vence o "projeto ativo" velho guardado no navegador (caso SunkAI, 2026-12-05). */
export function effectivePreviewProject(workspaceProjectId: string | null | undefined, conversations: ConversationsLike): string | null {
  return conversations.activeProjectId || workspaceProjectId || null;
}

export function useVibeInstantPreviewState(workspaceProjectId: string | null | undefined, conversations: ConversationsLike): VibeInstantPreviewState {
  const { user } = useAuth();
  const enabled = vibeInstantPreviewAllowed(user?.id);
  const projectId = effectivePreviewProject(workspaceProjectId, conversations);
  const last = conversations.messages[conversations.messages.length - 1];
  const refreshKey = `${conversations.activeId ?? ""}:${conversations.messages.length}:${last?.steps?.length ?? 0}`;
  return useMemo(() => ({ enabled, projectId, refreshKey }), [enabled, projectId, refreshKey]);
}
