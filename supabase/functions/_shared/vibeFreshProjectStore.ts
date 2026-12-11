// Vibe Code · projeto novo para app novo (parte com banco). A decisão é pura (vibeFreshProject.ts);
// aqui só lemos o projeto/conversa e criamos o projeto novo com o token do usuário (RLS).
// Qualquer erro → null (o motor segue exatamente como antes).
import { freshProjectStepDetail, freshProjectTitle, shouldStartFreshProject, isNewAppRequest } from "./vibeFreshProject.ts";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface FreshProjectCtx {
  enabled: boolean;
  admin: any;
  userClient: any;
  userId: string;
  prompt: string;
  projectId: string | null;
  conversationId: unknown;
  lang?: "pt" | "en" | "es";
  send?: (event: Record<string, unknown>) => void;
}

async function projectInfo(ctx: FreshProjectCtx, projectId: string): Promise<{ title: string; hasApp: boolean; hasOtherConversation: boolean }> {
  const { data } = await ctx.userClient.from("projects").select("title, generated_code").eq("id", projectId).maybeSingle();
  const code = typeof data?.generated_code === "string" ? data.generated_code : "";
  let hasApp = !!code.trim();
  if (!hasApp) {
    const { data: rows } = await ctx.admin.from("vibe_project_files").select("id").eq("user_id", ctx.userId).eq("project_id", projectId).limit(1);
    hasApp = (rows ?? []).length > 0;
  }
  // VIBE_EMPTY_PROJECT_CLAIMED: projeto vazio que já tem conversa (de outro app) não é "livre".
  let hasOtherConversation = false;
  if (!hasApp) {
    const { data: convs } = await ctx.admin.from("vibe_conversations").select("id").eq("user_id", ctx.userId).eq("project_id", projectId).limit(1);
    hasOtherConversation = (convs ?? []).length > 0;
  }
  return { title: String(data?.title ?? ""), hasApp, hasOtherConversation };
}

async function createProject(ctx: FreshProjectCtx): Promise<string | null> {
  const { data, error } = await ctx.userClient
    .from("projects")
    .insert({ user_id: ctx.userId, title: freshProjectTitle(ctx.prompt), description: ctx.prompt.slice(0, 500) })
    .select("id")
    .single();
  if (error || !data?.id) {
    console.warn("[vibe-code-agent] fresh project:", error?.message ?? "sem id");
    return null;
  }
  return String(data.id);
}

/**
 * Devolve o projeto novo (e avisa no passo do chat) ou null para manter o projeto do pedido.
 *  - conversa nova + app novo + projeto do pedido com OUTRO app (ou sem projeto) → projeto novo;
 *  - conversa existente → null aqui; conversa do Vertal Chat sem projeto é tratada por bindHandoffConversationProject.
 */
export async function vibeFreshProjectFor(ctx: FreshProjectCtx): Promise<string | null> {
  if (!ctx.enabled || !ctx.prompt?.trim()) return null;
  try {
    const convId = typeof ctx.conversationId === "string" && UUID_RE.test(ctx.conversationId) ? ctx.conversationId : null;
    let conv: { id: string; project_id: string | null; agent_state: any } | null = null;
    if (convId) {
      const { data } = await ctx.admin
        .from("vibe_conversations").select("id, project_id, agent_state").eq("id", convId).eq("user_id", ctx.userId).maybeSingle();
      conv = data ?? null;
    }
    let fresh: string | null = null;
    if (!conv) {
      // Conversa nova.
      if (!isNewAppRequest(ctx.prompt)) return null;
      if (ctx.projectId) {
        const info = await projectInfo(ctx, ctx.projectId);
        if (!shouldStartFreshProject({ enabled: true, isNewConversation: true, prompt: ctx.prompt, projectId: ctx.projectId, projectTitle: info.title, projectHasApp: info.hasApp, projectHasOtherConversation: info.hasOtherConversation })) return null;
      }
      fresh = await createProject(ctx);
    } else {
      // Conversa existente: a regra é do vibeHandoffProject.ts (bindHandoffConversationProject, chamado no
      // resolveConversation do motor em TODO pedido — novo, aplicar, plano, reverter). A regra antiga daqui desistia
      // quando o pedido citava o nome do projeto aberto ("Vertal Smoke Dois" cita "Vertal Smoke") e gravava lá.
      return null;
    }
    if (!fresh) return null;
    try {
      ctx.send?.({ kind: "message", status: "success", title: ctx.lang === "en" ? "New project" : ctx.lang === "es" ? "Proyecto nuevo" : "Projeto novo", detail: freshProjectStepDetail(ctx.lang ?? "pt"), projectId: fresh, freshProject: true });
    } catch {
      /* passo do chat é cosmético */
    }
    return fresh;
  } catch (e) {
    console.warn("[vibe-code-agent] fresh project:", e instanceof Error ? e.message : e);
    return null;
  }
}
