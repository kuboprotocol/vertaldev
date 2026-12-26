/* eslint-disable @typescript-eslint/no-explicit-any -- cliente Supabase sem tipos gerados nas edge functions, como no vibe-code-agent */
// Vibe Code · toda conversa vinda do Vertal Chat tem o PRÓPRIO projeto (correção, 10/12/2026).
//
// Bug visto no teste do Chain Studio (10/12): conversas do Vertal Chat → Vibe Code que não tinham projeto
// gravaram os arquivos no projeto que estava aberto no navegador ("Vertal Smoke Dois/Tres" foram parar dentro de
// "Vertal Smoke"). Causas:
//   1. o chat só ganhava projeto novo quando o pedido "parecia app" (isNewAppRequest) — "crie uma L2 OP Stack…"
//      não parece, então a conversa nascia sem projeto;
//   2. ao aplicar (body.apply), a conversa sem projeto usava o projectId mandado pelo cliente = o projeto aberto;
//   3. a regra antiga para conversa do chat sem projeto desistia quando o pedido citava o nome do projeto aberto
//      ("Vertal Smoke Dois" cita "Vertal Smoke").
//
// Regra nova (para todos, correção de bug; kill switch = o mesmo VERTAL_VIBE_FRESH_PROJECT):
//   A. pedido do Vertal Chat (origin "vertal_chat") que abre conversa nova e não escolheu projeto → projeto novo
//      antes de qualquer arquivo;
//   B. conversa do chat (agent_state.handoff) ainda sem projeto, em QUALQUER pedido (novo, aplicar, plano,
//      reverter) → projeto novo amarrado à conversa; o projeto aberto no navegador nunca é usado.
// Continua igual: conversa que já tem projeto (o dela vale), chat que manda projectId de propósito (continuar o
// app do chat), página do Chain Studio (já cria o projeto antes), e o pedido explícito continueProject:true
// (o usuário escolheu continuar no projeto aberto: a conversa passa a ser desse projeto).
// Qualquer erro → null (o motor segue como antes). Ver docs/VIBE-CODE-PROJETO-NOVO.md.
import { freshProjectTitle, vibeFreshProjectEnabled } from "./vibeFreshProject.ts";

type Env = Record<string, string | undefined>;
type Lang = "pt" | "en" | "es";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

/** Título do projeto: nome da ficha (CHAIN SPEC "Name:") quando houver, senão o começo do pedido. */
export function handoffProjectTitle(prompt: string): string {
  const p = String(prompt ?? "");
  if (/CHAIN SPEC/i.test(p)) {
    const m = /^\s*(?:[-*]\s*)?(?:Name|Nome|Nombre)\s*:\s*(.{2,60}?)\s*$/im.exec(p);
    if (m?.[1]?.trim()) return m[1].trim();
  }
  return freshProjectTitle(p);
}

/** Passo do chat quando a conversa do Vertal Chat ganha projeto próprio. */
export function handoffProjectStep(lang: Lang = "pt"): { title: string; detail: string } {
  if (lang === "en") return { title: "New project", detail: "Request from Vertal Chat: I opened a project just for this conversation (the project open in the browser was not touched)." };
  if (lang === "es") return { title: "Proyecto nuevo", detail: "Pedido desde Vertal Chat: abrí un proyecto solo para esta conversación (el proyecto abierto en el navegador no se tocó)." };
  return { title: "Projeto novo", detail: "Pedido vindo do Vertal Chat: abri um projeto só para esta conversa (o projeto aberto no navegador não foi mexido)." };
}

/** É conversa entregue pelo Vertal Chat (ou outra entrega que grava agent_state.handoff)? */
export function isHandoffConversation(conv: { agent_state?: unknown } | null | undefined): boolean {
  const h = (conv?.agent_state as { handoff?: unknown } | null | undefined)?.handoff;
  return !!h && typeof h === "object";
}

export interface HandoffProjectDeps {
  env: Env;
  admin: any;
  userClient: any;
  userId: string;
  lang?: Lang;
  send?: (event: Record<string, unknown>) => void;
}

async function createProject(d: HandoffProjectDeps, prompt: string): Promise<string | null> {
  const { data, error } = await d.userClient
    .from("projects")
    .insert({ user_id: d.userId, title: handoffProjectTitle(prompt), description: String(prompt ?? "").slice(0, 500) })
    .select("id")
    .single();
  if (error || !data?.id) {
    console.warn("[vibe-code-agent] handoff project:", error?.message ?? "sem id");
    return null;
  }
  return String(data.id);
}

function announce(d: HandoffProjectDeps, projectId: string) {
  try {
    d.send?.({ kind: "message", status: "success", ...handoffProjectStep(d.lang ?? "pt"), projectId, freshProject: true });
  } catch {
    /* passo do chat é cosmético */
  }
}

/**
 * A. Pedido do Vertal Chat que abre conversa nova sem projeto escolhido → projeto novo (devolve o id) ou null.
 * Conversa que já existe fica com a regra B (bindHandoffConversationProject, dentro do resolveConversation).
 */
export async function freshProjectForChatRequest(
  d: HandoffProjectDeps,
  input: { origin: string | null | undefined; projectId: string | null; conversationId: unknown; prompt: string },
): Promise<string | null> {
  try {
    if (!vibeFreshProjectEnabled(d.env) || input.origin !== "vertal_chat" || input.projectId || !String(input.prompt ?? "").trim()) return null;
    if (isUuid(input.conversationId)) {
      const { data } = await d.admin.from("vibe_conversations").select("id").eq("id", input.conversationId).eq("user_id", d.userId).maybeSingle();
      if (data?.id) return null;
    }
    const id = await createProject(d, input.prompt);
    if (id) announce(d, id);
    return id;
  } catch (e) {
    console.warn("[vibe-code-agent] handoff project:", e instanceof Error ? e.message : e);
    return null;
  }
}

/**
 * B. Conversa existente sem projeto. Se for do Vertal Chat (agent_state.handoff), devolve o projeto que vale:
 *  - continueProject:true + projeto do pedido do próprio usuário → a conversa passa a ser desse projeto;
 *  - senão → projeto novo, amarrado à conversa só se ela ainda estiver sem projeto (corrida = usa o vencedor).
 * Conversa com projeto, conversa que não veio do chat, kill switch off ou erro → null (nada muda).
 */
export async function bindHandoffConversationProject(
  d: HandoffProjectDeps,
  input: { conversationId: string; requestProjectId: string | null; continueProject?: boolean; prompt?: string | null },
): Promise<string | null> {
  try {
    if (!vibeFreshProjectEnabled(d.env) || !isUuid(input.conversationId)) return null;
    const { data: conv } = await d.admin
      .from("vibe_conversations").select("id, title, project_id, agent_state").eq("id", input.conversationId).eq("user_id", d.userId).maybeSingle();
    if (!conv || conv.project_id || !isHandoffConversation(conv)) return null;

    let target: string | null = null;
    let created = false;
    if (input.continueProject === true && isUuid(input.requestProjectId)) {
      const { data: own } = await d.userClient.from("projects").select("id").eq("id", input.requestProjectId).maybeSingle();
      if (own?.id) target = String(own.id);
    }
    if (!target) {
      const goal = String(conv.agent_state?.handoff?.goal ?? "") || String(input.prompt ?? "") || String(conv.title ?? "");
      target = await createProject(d, goal);
      created = !!target;
    }
    if (!target) return null;

    const { data: rows, error } = await d.admin
      .from("vibe_conversations").update({ project_id: target }).eq("id", conv.id).eq("user_id", d.userId).is("project_id", null).select("id");
    if (error || !Array.isArray(rows) || rows.length === 0) {
      // Outro pedido amarrou primeiro (ou falhou): apaga o projeto vazio que criamos e usa o da conversa.
      if (created) await d.userClient.from("projects").delete().eq("id", target).eq("user_id", d.userId);
      const { data: again } = await d.admin.from("vibe_conversations").select("project_id").eq("id", conv.id).eq("user_id", d.userId).maybeSingle();
      const won = isUuid(again?.project_id) ? String(again.project_id) : null;
      if (won) announce(d, won);
      return won;
    }
    announce(d, target);
    return target;
  } catch (e) {
    console.warn("[vibe-code-agent] handoff project bind:", e instanceof Error ? e.message : e);
    return null;
  }
}
