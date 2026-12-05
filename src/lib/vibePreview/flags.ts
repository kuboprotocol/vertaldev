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
  messages: Array<{ steps?: unknown[] }>;
}

/** Projeto da conversa vence o "projeto ativo" velho guardado no navegador (caso SunkAI, 2026-12-05). */
export function effectivePreviewProject(workspaceProjectId: string | null | undefined, conversations: ConversationsLike): string | null {
  return conversations.activeProjectId || workspaceProjectId || null;
}
