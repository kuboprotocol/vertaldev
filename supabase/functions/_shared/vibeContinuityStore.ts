// Vibe Code · continuidade (VIBE_CONTINUITY, 2026-12-07): a parte com banco das regras de vibeContinuity.ts.
// Cada função engole as próprias falhas (log + "nada muda"): a correção nunca derruba um pedido.
import {
  type CarriedFile,
  ENV_WIRING_PROMPT,
  envExampleFor,
  isServerFile,
  pickHandoffConversation,
  stagedCarryFromTurns,
  stagedCarryPromptBlock,
  type StoredTurn,
  vibeContinuityEnabled,
  wantsDiscardStaged,
} from "./vibeContinuity.ts";
import { isNewAppRequest, refersToProject } from "./vibeFreshProject.ts";

type Env = Record<string, string | undefined>;
// deno-lint-ignore no-explicit-any
type Admin = any;
type Send = (e: Record<string, unknown>) => void;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Pedido do Vertal Chat sem conversationId: se esta conversa do chat já delegou para uma conversa do Vibe Code com
 * projeto, devolve essa conversa (o pedido continua lá, no mesmo projeto, com os arquivos preparados). null = como antes.
 */
export async function handoffReuseFor(ctx: {
  env: Env; admin: Admin; userId: string; origin: string; prompt: string;
  conversationId?: unknown; chatConversationId?: unknown; projectId: string | null; send?: Send;
}): Promise<{ conversationId: string; projectId: string } | null> {
  try {
    if (ctx.origin !== "vertal_chat" || !vibeContinuityEnabled(ctx.env, "VERTAL_CHAT_HANDOFF_REUSE")) return null;
    if (typeof ctx.conversationId === "string" && UUID.test(ctx.conversationId)) return null;
    if (typeof ctx.chatConversationId !== "string" || !UUID.test(ctx.chatConversationId)) return null;
    const { data } = await ctx.admin
      .from("vibe_conversations")
      .select("id, project_id, updated_at, agent_state")
      .eq("user_id", ctx.userId)
      .eq("agent_state->handoff->>chatConversationId", ctx.chatConversationId)
      .order("updated_at", { ascending: false })
      .limit(5);
    const rows = (data ?? []) as Parameters<typeof pickHandoffConversation>[0];
    const ids = [...new Set(rows.map((r) => r.project_id).filter(Boolean))] as string[];
    const titles = new Map<string, string>();
    if (ids.length) {
      const { data: projs } = await ctx.admin.from("projects").select("id, title").in("id", ids).eq("user_id", ctx.userId);
      for (const p of (projs ?? []) as Array<{ id: string; title: string | null }>) titles.set(p.id, p.title ?? "");
    }
    const best = pickHandoffConversation(rows.filter((r) => !r.project_id || titles.has(r.project_id)), {
      chatConversationId: ctx.chatConversationId,
      prompt: ctx.prompt,
      isNewApp: isNewAppRequest,
      refersTo: refersToProject,
      projectTitle: (id) => titles.get(id) ?? "",
    });
    if (!best?.project_id) return null;
    if (ctx.projectId && ctx.projectId !== best.project_id) return null; // o chat mandou outro projeto: ele manda
    try {
      // "conversation" é o evento que o Vertal Chat lê para saber em qual conversa o pedido ficou (cartão "Abrir no Vibe Code").
      ctx.send?.({ kind: "conversation", status: "success", title: "Continuando o trabalho deste chat no mesmo projeto", conversationId: best.id, projectId: best.project_id, isNew: false });
    } catch { /* passo cosmético */ }
    return { conversationId: best.id, projectId: best.project_id };
  } catch (e) {
    console.warn("[vibe-code-agent] handoff reuse:", e instanceof Error ? e.message : e);
    return null;
  }
}

/** Arquivos preparados e não aplicados desta conversa (vazio = nada a carregar). */
export async function stagedCarryFor(ctx: { env: Env; admin: Admin; userId: string; conversationId: string | null; prompt: string }): Promise<Map<string, CarriedFile>> {
  try {
    if (!ctx.conversationId || !vibeContinuityEnabled(ctx.env, "VERTAL_VIBE_STAGED_CARRY") || wantsDiscardStaged(ctx.prompt)) return new Map();
    const { data } = await ctx.admin
      .from("vibe_messages")
      .select("role, content, steps, created_at")
      .eq("conversation_id", ctx.conversationId)
      .eq("user_id", ctx.userId)
      .order("created_at", { ascending: false })
      .limit(30);
    const turns = [...((data ?? []) as StoredTurn[])].reverse();
    return stagedCarryFromTurns(turns);
  } catch (e) {
    console.warn("[vibe-code-agent] staged carry:", e instanceof Error ? e.message : e);
    return new Map();
  }
}

/**
 * Põe os arquivos preparados como ponto de partida do agente: entram em `proposed` (read_file lê a versão preparada
 * e a entrega final os inclui), na árvore (o caminho rápido "app novo" não recria do zero) e no pedido.
 */
export function applyStagedCarry(
  carried: Map<string, CarriedFile>,
  target: { proposed: Map<string, { content: string; reason?: string }>; tree: string[]; messages: Array<{ role: string; content: unknown }>; send?: Send },
): number {
  if (!carried.size) return 0;
  for (const [path, f] of carried) {
    target.proposed.set(path, { content: f.content, reason: f.reason ?? "preparado antes nesta conversa" });
    if (!target.tree.includes(path)) target.tree.push(path);
  }
  const last = target.messages[target.messages.length - 1];
  if (last && last.role === "user" && typeof last.content === "string") last.content += stagedCarryPromptBlock([...carried.keys()]);
  try {
    target.send?.({ kind: "memory", status: "success", title: `Continuando de ${carried.size} arquivo(s) preparado(s) nesta conversa`, detail: [...carried.keys()].slice(0, 20).join(", ") });
  } catch { /* passo cosmético */ }
  return carried.size;
}

/** Regra de variáveis/servidor como mensagem de sistema separada (prompt original intacto). */
export function envWiringMessage(env: Env): Array<{ role: "system"; content: string }> {
  return vibeContinuityEnabled(env, "VERTAL_VIBE_ENV_WIRING") ? [{ role: "system", content: ENV_WIRING_PROMPT }] : [];
}

/**
 * Depois da entrega: código lê variável pública não declarada → `.env.example` entra na entrega e o Dev vê o que
 * falta preencher. Rota de servidor → aviso de que ela não roda no Preview instantâneo.
 */
export async function applyEnvWiring(ctx: {
  env: Env; proposed: Map<string, { content: string; reason?: string }>;
  read: (path: string) => Promise<{ content: string }>; send?: Send;
}): Promise<string[]> {
  try {
    if (!vibeContinuityEnabled(ctx.env, "VERTAL_VIBE_ENV_WIRING") || !ctx.proposed.size) return [];
    const envPaths = [".env", ".env.local", ".env.development", ".env.example"];
    const envFiles = await Promise.all(envPaths.map(async (p) => ({ path: p, content: ctx.proposed.get(p)?.content ?? (await ctx.read(p).catch(() => ({ content: "" }))).content ?? "" })));
    const files = [...[...ctx.proposed].map(([path, f]) => ({ path, content: f.content })), ...envFiles.filter((f) => !ctx.proposed.has(f.path))];
    const wiring = envExampleFor(files, envFiles.find((f) => f.path === ".env.example")?.content || null);
    if (wiring) {
      ctx.proposed.set(".env.example", { content: wiring.content, reason: `variáveis públicas que o app lê: ${wiring.added.join(", ")}` });
      ctx.send?.({ kind: "message", status: "success", title: `Variáveis do app: ${wiring.added.join(", ")}`, detail: "Declarei em .env.example. Coloque os valores no Cofre de segredos (ou em .env); o Preview usa esses valores e, enquanto faltarem, mostra a tela com valores de teste." });
    }
    const server = [...ctx.proposed.keys()].filter(isServerFile);
    if (server.length) ctx.send?.({ kind: "message", status: "success", title: "Rota de servidor no projeto", detail: `${server.slice(0, 4).join(", ")} roda só no servidor; no Preview instantâneo a tela aparece e a chamada mostra o aviso.` });
    return wiring?.added ?? [];
  } catch (e) {
    console.warn("[vibe-code-agent] env wiring:", e instanceof Error ? e.message : e);
    return [];
  }
}
