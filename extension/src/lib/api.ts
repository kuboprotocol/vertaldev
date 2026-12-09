// Chamadas ao backend do vertal.dev com a sessão da extensão.
//   • Chat: o MESMO backend do Vertal Chat (creative-router, tool "agent_chat": memória, modelos, cobrança e limites).
//   • Extensão: vertal-code-ai, ação "chat_extension" (status, código de pareamento, passo do agente).
//   • Trade: vertal-code-ai, ação "trade_ai" (o MESMO pipeline do Vertal Trade AI; só testnet/paper; nunca assina).
import { FUNCTIONS, SUPABASE_KEY, SUPABASE_URL } from "../config";
import type { Session } from "./auth";

export interface ApiResult<T = Record<string, unknown>> { ok: boolean; status: number; data: T; error?: string }
type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

async function post<T>(url: string, s: Session, body: unknown, signal?: AbortSignal, f: FetchLike = fetch): Promise<ApiResult<T>> {
  try {
    const r = await f(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${s.access_token}`, apikey: SUPABASE_KEY, "Content-Type": "application/json", "x-vertal-client": "chat-extension" },
      body: JSON.stringify(body),
      signal,
    });
    const d = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: r.ok, status: r.status, data: d as T, ...(r.ok ? {} : { error: String(d.error ?? `http_${r.status}`) }) };
  } catch (e) {
    if ((e as Error)?.name === "AbortError") return { ok: false, status: 0, data: {} as T, error: "aborted" };
    return { ok: false, status: 0, data: {} as T, error: "network_error" };
  }
}

export interface ChatTurn { role: "user" | "assistant"; content: string }
export interface ChatReply { reply: string; actions: Array<{ tool: string }> }

export function chatAgent(s: Session, messages: ChatTurn[], conversationId: string | null, signal?: AbortSignal, f?: FetchLike) {
  return post<ChatReply>(FUNCTIONS.chat, s, {
    tool: "agent_chat",
    messages,
    agent: {
      context: {
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        ...(conversationId ? { conversation_id: conversationId } : {}),
      },
    },
  }, signal, f);
}

export function extensionOp<T = Record<string, unknown>>(s: Session, op: string, payload: Record<string, unknown> = {}, signal?: AbortSignal, f?: FetchLike) {
  return post<T>(FUNCTIONS.vca, s, { ...payload, action: "chat_extension", op }, signal, f);
}

export function tradeOp<T = Record<string, unknown>>(s: Session, op: string, payload: Record<string, unknown> = {}, signal?: AbortSignal, f?: FetchLike) {
  return post<T>(FUNCTIONS.vca, s, { ...payload, action: "trade_ai", op }, signal, f);
}

// ─── Histórico: a conversa da extensão aparece no histórico do Vertal Chat no site (mesmas tabelas, RLS da conta) ──

async function rest(s: Session, path: string, method: string, body?: unknown, f: FetchLike = fetch): Promise<unknown> {
  const r = await f(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: { Authorization: `Bearer ${s.access_token}`, apikey: SUPABASE_KEY, "Content-Type": "application/json", Prefer: "return=representation" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`rest_${r.status}`);
  return r.json().catch(() => null);
}

/** Cria a conversa (título = começo da 1ª mensagem). Falha = segue sem salvar (o chat não depende disso). */
export async function createConversation(s: Session, firstText: string, f?: FetchLike): Promise<string | null> {
  const clean = firstText.replace(/\s+/g, " ").trim();
  const title = clean.length > 48 ? `${clean.slice(0, 47)}…` : clean || "Nova conversa";
  try {
    const rows = (await rest(s, "creative_conversations", "POST", { user_id: s.user.id, title, description: "Vertal Chat · extensão" }, f)) as Array<{ id: string }>;
    return rows?.[0]?.id ?? null;
  } catch {
    return null;
  }
}

/** Grava só o que a pessoa digitou e a resposta — nunca o texto da página. */
export async function saveMessage(s: Session, conversationId: string, role: "user" | "assistant", content: string, f?: FetchLike): Promise<void> {
  if (!content.trim()) return;
  try {
    await rest(s, "creative_messages", "POST", { conversation_id: conversationId, role, content: content.trim(), tokens_used: 0, is_free: false }, f);
  } catch {
    // histórico é secundário
  }
}

export function friendlyError(code: string | undefined): "session" | "credits" | "rate" | "generic" {
  if (!code) return "generic";
  if (code === "invalid_token" || code === "missing_authorization" || code === "Unauthorized" || code === "not_signed_in") return "session";
  if (code === "deduction_failed" || code === "insufficient_credits") return "credits";
  if (code.startsWith("rate_limit")) return "rate";
  return "generic";
}
