/**
 * Preview instantâneo do Vibe Code + projeto da conversa no cliente.
 * VITE_VIBE_INSTANT_PREVIEW=true liga o recurso; VITE_VIBE_INSTANT_PREVIEW_USER_IDS escolhe quem vê
 * (vazio = só a conta do Laércio; "*" = todos, decisão dele). Desligado = Live Preview antigo (E2B), sem mudança.
 */
export const VIBE_INSTANT_PREVIEW_OWNER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"]; // Laércio

export function vibeInstantPreviewAllowed(
  userId: string | null | undefined,
  env: Record<string, string | boolean | undefined> = import.meta.env as Record<string, string | boolean | undefined>,
): boolean {
  const on = /^(1|true|yes|on|sim)$/i.test(String(env.VITE_VIBE_INSTANT_PREVIEW ?? "").trim());
  if (!on || !userId) return false;
  const raw = String(env.VITE_VIBE_INSTANT_PREVIEW_USER_IDS ?? "").trim();
  const ids = (raw || VIBE_INSTANT_PREVIEW_OWNER_IDS.join(",")).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return ids.includes("*") || ids.includes(String(userId).toLowerCase());
}

export interface ConversationsLike {
  activeId: string | null;
  activeProjectId?: string | null;
  /** VIBE_PREVIEW_RESET: projeto da conversa recém-aberta ainda sendo lido. */
  projectPending?: boolean;
  messages: Array<{ steps?: unknown[] }>;
}

/** Projeto da conversa vence o "projeto ativo" velho guardado no navegador (caso SunkAI, 2026-12-05). */
export function effectivePreviewProject(workspaceProjectId: string | null | undefined, conversations: ConversationsLike): string | null {
  return conversations.activeProjectId || workspaceProjectId || null;
}

/**
 * Projeto que vai nos pedidos do Vibe Code (agente, plano, conectores). Com o preview instantâneo ligado, a conversa
 * aberta manda: o "projeto ativo" guardado no navegador pode ser outro (smoke da compra de domínio, 05/12/2026: o pedido
 * saía com a9a60966 numa conversa do 6c8b09cb e o servidor corrigia com aviso). Desligado ou sem projeto da conversa →
 * o projeto do navegador, como antes. O servidor continua conferindo (adoptConversationProject).
 */
export function vibeInstantPreviewRequestProject<T extends string | null | undefined>(
  workspaceProjectId: T,
  state: { enabled: boolean; projectId: string | null } | null | undefined,
): T | string {
  return state?.enabled && state.projectId ? state.projectId : workspaceProjectId;
}
