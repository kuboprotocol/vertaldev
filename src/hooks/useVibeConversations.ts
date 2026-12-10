import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { vibeConversationScope } from "@/lib/vibeConversationScope";
import { personaV3ClientAllowed } from "@/lib/chatAgent/personaV3Client"; // PERSONA_V3
import { vibeFreshProjectClientOn, withOpenConversation } from "@/lib/vibeFreshProjectClient"; // VIBE_FRESH_PROJECT
import type { VibeChatMessage, VibeConversation, VibeStep } from "@/lib/vibeCodeAgentTypes";

const CONVERSATIONS = "vibe_conversations" as never;
const MESSAGES = "vibe_messages" as never;

/**
 * Caixinhas de conversa do Vibe Code: lista, abre, renomeia e apaga conversas.
 * O agente cria a conversa e grava as mensagens; aqui só lemos e organizamos.
 */
export function useVibeConversations(projectId?: string) {
  const [conversations, setConversations] = useState<VibeConversation[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  /** Projeto da conversa aberta (pode ser outro que o "projeto ativo" guardado no navegador). */
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  /** VIBE_PREVIEW_RESET: conversa trocada e o projeto dela ainda está sendo lido (o Preview espera em vez de mostrar o anterior). */
  const [projectPending, setProjectPending] = useState(false);
  const [messages, setMessages] = useState<VibeChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeId;
  const conversationsRef = useRef<VibeConversation[]>([]);
  conversationsRef.current = conversations;

  const refresh = useCallback(async () => {
    let query = supabase
      .from(CONVERSATIONS)
      .select("id, project_id, title, summary, message_count, archived, created_at, last_message_at")
      .eq("archived", false)
      .order("last_message_at", { ascending: false })
      .limit(100);
    // Conversas criadas pelo Vertal Chat ("cria um app…") não têm projeto: aparecem em qualquer projeto
    // para o usuário achar, abrir e apagar (antes só o link direto funcionava).
    let includeChatHandoffs = false; // PERSONA_V3: conversas vindas do Vertal Chat em qualquer projeto
    try {
      const { data: auth } = await supabase.auth.getSession();
      includeChatHandoffs = personaV3ClientAllowed(auth?.session?.user?.id);
    } catch {
      /* sem sessão: filtro de antes */
    }
    // VIBE_FRESH_PROJECT (07/12): app novo vindo do Vertal Chat ganha projeto próprio; a conversa aparece em qualquer
    // projeto aberto, e a conversa aberta continua na lista mesmo se for de outro projeto.
    const fresh = vibeFreshProjectClientOn();
    if (fresh) includeChatHandoffs = true;
    const scope = vibeConversationScope(projectId, { includeChatHandoffs });
    const openId = fresh ? activeIdRef.current : null;
    if (scope && openId) query = query.or(withOpenConversation(scope, openId));
    else if (scope) query = query.or(scope);
    else if (projectId) query = openId ? query.or(withOpenConversation(`project_id.eq.${projectId}`, openId)) : query.eq("project_id", projectId);
    const { data, error } = await query;
    if (!error) setConversations((data ?? []) as unknown as VibeConversation[]);
    setLoading(false);
  }, [projectId]);

  useEffect(() => {
    setActiveId(null);
    setActiveProjectId(null);
    setProjectPending(false);
    setMessages([]);
    void refresh();
  }, [refresh]);

  const loadMessages = useCallback(async (conversationId: string): Promise<VibeChatMessage[]> => {
    const { data, error } = await supabase
      .from(MESSAGES)
      .select("id, role, content, steps, created_at")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: true })
      .limit(200);
    if (error) throw new Error(error.message);
    return ((data ?? []) as unknown as Array<{
      id: string;
      role: "user" | "assistant";
      content: string;
      steps: VibeStep[] | null;
      created_at: string;
    }>).map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      steps: (m.steps ?? []).map((s, i) => ({
        ...s,
        id: s.id ?? `${m.id}-${i}`,
        startedAt: s.startedAt ?? new Date(m.created_at).getTime(),
      })),
      createdAt: new Date(m.created_at).getTime(),
    }));
  }, []);

  /** Abre uma caixinha: carrega as mensagens guardadas. */
  const open = useCallback(
    async (id: string) => {
      setActiveId(id);
      if (id !== activeIdRef.current) setProjectPending(true); // VIBE_PREVIEW_RESET
      const known = conversationsRef.current.find((c) => c.id === id);
      const projectLookup = known
        ? Promise.resolve((known as { project_id?: string | null }).project_id ?? null)
        : Promise.resolve(supabase.from(CONVERSATIONS).select("project_id").eq("id", id).maybeSingle())
          .then(({ data }) => ((data as { project_id?: string | null } | null)?.project_id ?? null))
          .catch(() => null);
      if (!known && vibeFreshProjectClientOn()) { activeIdRef.current = id; void refresh(); } // VIBE_FRESH_PROJECT: conversa aberta por link (ex.: vinda do Vertal Chat) entra na lista
      try {
        const [msgs, pid] = await Promise.all([loadMessages(id), projectLookup]);
        if (activeIdRef.current === id) setActiveProjectId(pid);
        setMessages(msgs);
      } finally {
        if (activeIdRef.current === id) setProjectPending(false); // VIBE_PREVIEW_RESET
      }
    },
    [loadMessages, refresh],
  );

  /** Volta para a tela inicial; o agente cria a conversa no primeiro pedido. */
  const startNew = useCallback(() => {
    setActiveId(null);
    setActiveProjectId(null);
    setProjectPending(false);
    setMessages([]);
  }, []);

  const rename = useCallback(
    async (id: string, title: string) => {
      const clean = title.trim().slice(0, 120);
      if (!clean) return;
      await supabase.from(CONVERSATIONS).update({ title: clean, updated_at: new Date().toISOString() } as never).eq("id", id);
      await refresh();
    },
    [refresh],
  );

  const remove = useCallback(
    async (id: string) => {
      await supabase.from(CONVERSATIONS).delete().eq("id", id);
      if (activeIdRef.current === id) {
        setActiveId(null);
        setMessages([]);
      }
      await refresh();
    },
    [refresh],
  );

  return { conversations, activeId, activeProjectId, projectPending, setActiveId, setActiveProjectId, messages, setMessages, loading, refresh, loadMessages, open, startNew, rename, remove };
}

export type VibeConversationsApi = ReturnType<typeof useVibeConversations>;
