// VERTAL AI API · tool calling (function calling no formato OpenAI). Módulo PURO (só fetch global).
//
// 100% aditivo: só entra quando o pedido traz `tools` (lista não vazia). Sem `tools`, a API segue
// exatamente o caminho de antes (parseChatRequest → buildChain → callMetered → completionResponse).
//
// Com `tools`:
//   - a cadeia é filtrada para provedores com function calling de verdade (TOOL_PROVIDERS); a LLM
//     própria (VM CPU / GPU Modal) e provedores "extra" ficam de fora (sem garantia de tools);
//   - o pedido vai com tools/tool_choice no formato OpenAI; a resposta volta com tool_calls;
//   - os ids das chamadas são reescritos para `call_…` (nada do provedor real vaza);
//   - tool_choice "required" ou uma função específica: resposta sem chamada → próximo da cadeia.
import { shouldFallback, systemForModel, type VcaChatMessage, type VcaEffort, type VcaModel } from "./router.ts";
import { GatewayError, estimateTokens, type GatewayResult, type Usage } from "./gateway.ts";
import type { QuotaEvent } from "./freeQuota.ts";

export interface ToolFunctionDef {
  name: string;
  description?: string;
  parameters?: Record<string, unknown>;
  strict?: boolean;
}
export interface ToolDef {
  type: "function";
  function: ToolFunctionDef;
}
export type ToolChoice = "auto" | "none" | "required" | { type: "function"; function: { name: string } };
export interface ToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}
export interface ToolRequest {
  tools: ToolDef[];
  toolChoice?: ToolChoice;
  parallelToolCalls?: boolean;
}

/** Mensagens extras do round-trip (assistant com tool_calls e role "tool"). */
export interface ToolTurnMessage {
  role: "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
}

/** Provedores (OpenAI-compatíveis) com function calling suportado. */
export const TOOL_PROVIDERS: ReadonlySet<string> = new Set(["cerebras", "gemini", "ollama_cloud", "deepseek", "openrouter", "groq"]);

export class ToolParseError extends Error {}

const NAME_RE = /^[A-Za-z0-9_-]{1,64}$/;
const MAX_TOOLS = 128;

/** Lê tools/tool_choice/parallel_tool_calls. null = sem tools (ausente ou null); lista vazia = erro. */
export function parseToolRequest(b: Record<string, unknown>): ToolRequest | null {
  if (b.tools === undefined || b.tools === null) return null;
  if (!Array.isArray(b.tools)) throw new ToolParseError("tools deve ser uma lista.");
  // Igual à OpenAI (e ao comportamento de antes desta mudança): lista vazia é recusada.
  if (b.tools.length === 0) throw new ToolParseError("tools não pode ser uma lista vazia.");
  if (b.tools.length > MAX_TOOLS) throw new ToolParseError(`No máximo ${MAX_TOOLS} tools.`);
  const names = new Set<string>();
  const tools: ToolDef[] = b.tools.map((t) => {
    const tt = (t ?? {}) as Record<string, unknown>;
    const fn = (tt.function ?? {}) as Record<string, unknown>;
    if (tt.type !== "function" || typeof fn.name !== "string" || !NAME_RE.test(fn.name)) {
      throw new ToolParseError("Cada tool precisa de type \"function\" e function.name (letras, números, _ ou -, até 64).");
    }
    if (names.has(fn.name)) throw new ToolParseError(`Tool repetida: ${fn.name}.`);
    names.add(fn.name);
    if (fn.parameters !== undefined && (typeof fn.parameters !== "object" || fn.parameters === null || Array.isArray(fn.parameters))) {
      throw new ToolParseError(`function.parameters de ${fn.name} deve ser um objeto JSON Schema.`);
    }
    const def: ToolFunctionDef = { name: fn.name };
    if (typeof fn.description === "string") def.description = fn.description;
    if (fn.parameters !== undefined) def.parameters = fn.parameters as Record<string, unknown>;
    if (typeof fn.strict === "boolean") def.strict = fn.strict;
    return { type: "function", function: def };
  });
  let toolChoice: ToolChoice | undefined;
  const tc = b.tool_choice;
  if (tc === "auto" || tc === "none" || tc === "required") toolChoice = tc;
  else if (tc && typeof tc === "object") {
    const name = ((tc as Record<string, unknown>).function as Record<string, unknown> | undefined)?.name;
    if ((tc as Record<string, unknown>).type !== "function" || typeof name !== "string" || !names.has(name)) {
      throw new ToolParseError("tool_choice aponta para uma função que não está em tools.");
    }
    toolChoice = { type: "function", function: { name } };
  } else if (tc !== undefined && tc !== null) throw new ToolParseError("tool_choice inválido.");
  const out: ToolRequest = { tools };
  if (toolChoice) out.toolChoice = toolChoice;
  if (typeof b.parallel_tool_calls === "boolean") out.parallelToolCalls = b.parallel_tool_calls;
  return out;
}

function textOf(content: unknown): string | null {
  if (content === null || content === undefined) return null;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((p) => ((p as Record<string, unknown>)?.type === "text" ? String((p as Record<string, unknown>).text ?? "") : "")).join("");
  }
  throw new ToolParseError("content inválido.");
}

/**
 * Mensagens do round-trip, só aceitas quando o pedido traz tools:
 *   { role: "tool", tool_call_id, content }  e  { role: "assistant", content|null, tool_calls: [...] }.
 * Devolve null quando a mensagem não é desse tipo (segue a validação normal).
 */
export function parseToolTurnMessage(r: Record<string, unknown>): ToolTurnMessage | null {
  if (r.role === "tool") {
    if (typeof r.tool_call_id !== "string" || !r.tool_call_id) throw new ToolParseError("Mensagem role \"tool\" precisa de tool_call_id.");
    const m: ToolTurnMessage = { role: "tool", tool_call_id: r.tool_call_id.slice(0, 128), content: textOf(r.content) ?? "" };
    if (typeof r.name === "string") m.name = r.name.slice(0, 64);
    return m;
  }
  if (r.role === "assistant" && Array.isArray(r.tool_calls) && r.tool_calls.length > 0) {
    const calls: ToolCall[] = r.tool_calls.map((c) => {
      const cc = (c ?? {}) as Record<string, unknown>;
      const fn = (cc.function ?? {}) as Record<string, unknown>;
      if (typeof cc.id !== "string" || typeof fn.name !== "string") throw new ToolParseError("tool_calls inválido (id e function.name).");
      const args = typeof fn.arguments === "string" ? fn.arguments : JSON.stringify(fn.arguments ?? {});
      return { id: cc.id.slice(0, 128), type: "function", function: { name: fn.name.slice(0, 64), arguments: args } };
    });
    return { role: "assistant", content: textOf(r.content), tool_calls: calls };
  }
  return null;
}

/** Só os alvos com function calling de verdade; a ordem da cadeia é mantida. */
export function toolCapableChain(chain: VcaModel[]): VcaModel[] {
  return chain.filter((m) => TOOL_PROVIDERS.has(m.provider) && !m.budget && m.model !== "openrouter/free");
}

function stripImagesAny(msg: VcaChatMessage): VcaChatMessage {
  if (typeof msg.content === "string" || msg.content === null || !Array.isArray(msg.content)) return msg;
  const text = msg.content.map((p) => (p.type === "text" ? p.text : "[imagem anexada omitida: modelo sem visão]")).join("\n");
  return { ...msg, content: text };
}

/** Corpo OpenAI-compatível com tools para um modelo da cadeia. */
export function toolRequestBody(
  m: VcaModel,
  messages: VcaChatMessage[],
  t: ToolRequest,
  opts: { maxTokens: number; temperature?: number },
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: m.model,
    messages: systemForModel(m, m.vision ? messages : messages.map(stripImagesAny)),
    max_tokens: m.maxOutputTokens ? Math.min(opts.maxTokens, m.maxOutputTokens) : opts.maxTokens,
    temperature: opts.temperature ?? 0.2,
    tools: t.tools,
  };
  if (t.toolChoice !== undefined) body.tool_choice = t.toolChoice;
  if (t.parallelToolCalls === false) body.parallel_tool_calls = false;
  return body;
}

let seq = 0;
function newCallId(): string {
  const rand = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().replace(/-/g, "") : `${Date.now().toString(36)}${(seq++).toString(36)}`;
  return `call_${rand.slice(0, 24)}`;
}

/** Normaliza tool_calls do provedor (arguments sempre string JSON; ids próprios). */
export function readToolCalls(message: unknown, allowed: Set<string>): ToolCall[] | "unknown_tool" {
  const raw = (message as { tool_calls?: unknown } | null)?.tool_calls;
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const out: ToolCall[] = [];
  for (const c of raw) {
    const fn = ((c as Record<string, unknown>)?.function ?? {}) as Record<string, unknown>;
    const name = typeof fn.name === "string" ? fn.name : "";
    if (!name) continue;
    if (!allowed.has(name)) return "unknown_tool";
    let args = typeof fn.arguments === "string" ? fn.arguments : JSON.stringify(fn.arguments ?? {});
    if (!args.trim()) args = "{}";
    out.push({ id: newCallId(), type: "function", function: { name, arguments: args } });
  }
  return out;
}

function timeoutSignal(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === "function") return AbortSignal.timeout(ms);
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}

export interface ToolGatewayOptions {
  chain: VcaModel[];
  env: Record<string, string | undefined>;
  messages: VcaChatMessage[];
  tools: ToolRequest;
  effort: VcaEffort;
  maxTokens: number;
  temperature?: number;
  budgetMs?: number;
  fetchImpl?: typeof fetch;
  log?: (msg: string) => void;
  /** Prazo de cada tentativa (ms). Ausente = como antes (até 90 s). A API usa apiStream.attemptTimeouts. */
  attemptTimeoutMs?: (m: VcaModel, leftMs: number, rest: VcaModel[]) => number;
  /** Cota grátis: motivo para pular (perto do limite / em espera depois de 429) e registro do resultado. */
  quota?: { skipReason(m: VcaModel, inputTokens: number): string | null; record(m: VcaModel, ev: QuotaEvent): void } | null;
}

export interface ToolGatewayResult extends GatewayResult<string> {
  toolCalls: ToolCall[];
}

function toolUsage(data: unknown, o: ToolGatewayOptions, raw: string): Usage {
  const u = (data as { usage?: Record<string, unknown> } | null)?.usage;
  const p = Number(u?.prompt_tokens);
  const c = Number(u?.completion_tokens);
  if (Number.isFinite(p) && Number.isFinite(c) && p >= 0 && c >= 0) return { promptTokens: Math.floor(p), completionTokens: Math.floor(c), estimated: false };
  return { promptTokens: estimateTokens(JSON.stringify(o.messages) + JSON.stringify(o.tools.tools)), completionTokens: estimateTokens(raw), estimated: true };
}

/** Como callMetered, mas com tools. A mensagem de erro nunca cita o provedor. */
export async function callMeteredTools(o: ToolGatewayOptions): Promise<ToolGatewayResult> {
  const f = o.fetchImpl ?? fetch;
  const log = o.log ?? ((m: string) => console.warn(m));
  const deadline = Date.now() + (o.budgetMs ?? 120_000);
  const allowed = new Set(o.tools.tools.map((t) => t.function.name));
  const mustCall = o.tools.toolChoice === "required" || typeof o.tools.toolChoice === "object";
  const errors: string[] = [];
  let attempts = 0;
  for (let i = 0; i < o.chain.length; i++) {
    const m = o.chain[i];
    const left = deadline - Date.now();
    if (left < 8_000) break;
    const skip = o.quota?.skipReason(m, 0) ?? null;
    if (skip) {
      errors.push(`${m.id}:skip(${skip})`);
      continue;
    }
    const perTry = o.attemptTimeoutMs ? o.attemptTimeoutMs(m, left, o.chain.slice(i + 1)) : Math.min(left - 3_000, 90_000);
    if (perTry < 4_000) {
      errors.push(`${m.id}:sem_tempo`);
      continue;
    }
    attempts++;
    const key = (o.env[m.keyEnv] ?? "").trim();
    try {
      const r = await f(m.url, {
        method: "POST",
        signal: timeoutSignal(perTry),
        headers: {
          "Content-Type": "application/json",
          ...(key ? { Authorization: `Bearer ${key}` } : {}),
          ...(m.provider === "openrouter" ? { "HTTP-Referer": "https://vertal.dev", "X-Title": "VERTAL Code AI" } : {}),
        },
        body: JSON.stringify(toolRequestBody(m, o.messages, o.tools, { maxTokens: o.maxTokens, temperature: o.temperature })),
      });
      if (!r.ok) {
        errors.push(`${m.id}:${r.status}`);
        o.quota?.record(m, { status: r.status, headers: r.headers, errorText: "" });
        await r.body?.cancel().catch(() => undefined);
        if (shouldFallback(r.status)) continue;
        break;
      }
      const data = await r.json();
      o.quota?.record(m, { status: r.status, headers: r.headers, inputTokens: Number(data?.usage?.prompt_tokens) || 0, outputTokens: Number(data?.usage?.completion_tokens) || 0 });
      const msg = data?.choices?.[0]?.message;
      const content = typeof msg?.content === "string" ? msg.content.replace(/<think>[\s\S]*?<\/think>/gi, "").trim() : "";
      const calls = readToolCalls(msg, allowed);
      if (calls === "unknown_tool") {
        errors.push(`${m.id}:tool_desconhecida`);
        continue;
      }
      if (!calls.length && !content) {
        errors.push(`${m.id}:vazio`);
        continue;
      }
      if (mustCall && !calls.length) {
        errors.push(`${m.id}:sem_tool_call`);
        continue;
      }
      const raw = calls.length ? content + JSON.stringify(calls.map((c) => c.function)) : content;
      const finish = calls.length ? "tool_calls" : String(data?.choices?.[0]?.finish_reason ?? "stop");
      return { value: content, raw: content, model: m, attempts, usage: toolUsage(data, o, raw), finishReason: finish, toolCalls: calls };
    } catch (e) {
      errors.push(`${m.id}:${e instanceof Error ? e.name : "erro"}`);
    }
  }
  log(`[vertal-ai-api] cadeia com tools esgotada: ${errors.join(", ") || "vazia"}`);
  throw new GatewayError("Os modelos estão ocupados ou no limite de hoje. Tente de novo em alguns minutos.", 503, errors);
}
