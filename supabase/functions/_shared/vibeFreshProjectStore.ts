// Vibe Code · projeto novo para app novo (parte com banco). A decisão é pura (vibeFreshProject.ts);
// aqui só lemos o projeto/conversa e criamos o projeto novo com o token do usuário (RLS).
// Qualquer erro → null (o motor segue exatamente como antes).
import { freshProjectStepDetail, freshProjectTitle, refersToProject, shouldStartFreshProject, isNewAppRequest } from "./vibeFreshProject.ts";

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

async function projectInfo(ctx: FreshProjectCtx, projectId: string): Promise<{ title: string; hasApp: boolean }> {
  const { data } = await ctx.userClient.from("projects").select("title, generated_code").eq("id", projectId).maybeSingle();
  const code = typeof data?.generated_code === "string" ? data.generated_code : "";
  let hasApp = !!code.trim();
  if (!hasApp) {
    const { data: rows } = await ctx.admin.from("vibe_project_files").select("id").eq("user_id", ctx.userId).eq("project_id", projectId).limit(1);
    hasApp = (rows ?? []).length > 0;
  }
  return { title: String(data?.title ?? ""), hasApp };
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
 *  - conversa do Vertal Chat sem projeto, aberta no Vibe Code com o "projeto ativo" de outro app → projeto novo
 *    só para essa conversa (antes ela adotava o app velho do navegador).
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
        if (!shouldStartFreshProject({ enabled: true, isNewConversation: true, prompt: ctx.prompt, projectId: ctx.projectId, projectTitle: info.title, projectHasApp: info.hasApp })) return null;
      }
      fresh = await createProject(ctx);
    } else {
      // Conversa existente sem projeto, vinda do Vertal Chat, recebendo o projeto ativo do navegador com outro app.
      const handoff = conv.agent_state?.handoff?.origin === "vertal_chat";
      if (conv.project_id || !handoff || !ctx.projectId) return null;
      const info = await projectInfo(ctx, ctx.projectId);
      if (!info.hasApp || refersToProject(ctx.prompt, info.title)) return null;
      const goal = String(conv.agent_state?.handoff?.goal ?? "");
      if (goal && refersToProject(goal, info.title)) return null;
      fresh = await createProject(ctx);
      if (fresh) {
        const { error } = await ctx.admin.from("vibe_conversations").update({ project_id: fresh }).eq("id", conv.id).eq("user_id", ctx.userId);
        if (error) console.warn("[vibe-code-agent] fresh project bind:", error.message);
      }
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
