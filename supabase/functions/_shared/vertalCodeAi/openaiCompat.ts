// VERTAL AI API — camada compatível com o formato de chat da OpenAI.
// Os modelos públicos são só nomes VERTAL; cada um aponta para um perfil interno
// (cadeia grátis primeiro). Módulo puro.
import type { VcaChatMessage as ChatMessage, VcaEffort } from "./router.ts";
import { parseToolRequest, parseToolTurnMessage, ToolParseError, type ToolCall, type ToolRequest } from "./tools.ts";

export interface PublicModel {
  id: string;
  /** Esforço padrão na cadeia grátis-primeiro do router.ts. */
  effort: VcaEffort;
  /** Força modelos com visão. */
  vision?: boolean;
  description: string;
}

export const PUBLIC_MODELS: PublicModel[] = [
  { id: "vertal-code-ai", effort: "auto", description: "Geral: escolhe o melhor modelo disponível." },
  { id: "vertal-code-ai-fast", effort: "low", description: "Respostas rápidas." },
  { id: "vertal-code-ai-reasoning", effort: "high", description: "Pensa mais antes de responder." },
  { id: "vertal-code-ai-max", effort: "max", description: "O mais forte disponível (mais lento)." },
  { id: "vertal-code-ai-vision", effort: "auto", vision: true, description: "Entende imagens." },
];

export function modelsList(created: number) {
  return { object: "list", data: PUBLIC_MODELS.map((m) => ({ id: m.id, object: "model", created, owned_by: "vertal" })) };
}

export interface CompatRequest {
  model: PublicModel;
  messages: ChatMessage[];
  maxTokens: number;
  temperature: number;
  stream: boolean;
  effort: VcaEffort;
  hasImages: boolean;
  user?: string;
  /** response_format json_object/json_schema: o modelo tem que devolver um objeto JSON. Ausente = texto livre. */
  json?: true;
  /** Só quando o pedido traz tools (lista não vazia); ausente = caminho de sempre. */
  tools?: ToolRequest;
}

export class CompatError extends Error {
  constructor(message: string, readonly status = 400, readonly code = "invalid_request_error") {
    super(message);
  }
}

const MAX_MESSAGES = 200;
const MAX_CHARS = 400_000;

/** Valida e normaliza o corpo de /v1/chat/completions. `tools` (formato OpenAI) entra em tools.ts; `functions` (antigo) não. */
export function parseChatRequest(body: unknown, maxTokensCap: number): CompatRequest {
  if (!body || typeof body !== "object") throw new CompatError("Corpo JSON inválido.");
  const b = body as Record<string, unknown>;
  const model = PUBLIC_MODELS.find((m) => m.id === b.model);
  if (!model) throw new CompatError(`Modelo desconhecido. Use um de: ${PUBLIC_MODELS.map((m) => m.id).join(", ")}.`, 404, "model_not_found");
  if (!Array.isArray(b.messages) || b.messages.length === 0) throw new CompatError("messages é obrigatório.");
  if (b.messages.length > MAX_MESSAGES) throw new CompatError("Mensagens demais.");
  if (b.functions !== undefined) throw new CompatError("functions (formato antigo) não é suportado; use tools.", 400, "unsupported_parameter");
  let tools: ToolRequest | null;
  try {
    tools = parseToolRequest(b);
  } catch (e) {
    throw new CompatError(e instanceof Error ? e.message : "tools inválido.");
  }
  let chars = 0;
  let hasImages = false;
  const messages: ChatMessage[] = b.messages.map((m) => {
    const r = (m ?? {}) as Record<string, unknown>;
    if (tools) {
      // Round-trip de tools (role "tool" e assistant com tool_calls): só com tools no pedido.
      let turn;
      try {
        turn = parseToolTurnMessage(r);
      } catch (e) {
        throw new CompatError(e instanceof ToolParseError ? e.message : "Mensagem inválida.");
      }
      if (turn) {
        chars += (turn.content ?? "").length + JSON.stringify(turn.tool_calls ?? []).length;
        return turn as unknown as ChatMessage;
      }
    }
    const role = r.role === "system" || r.role === "user" || r.role === "assistant" ? r.role : r.role === "developer" ? "system" : null;
    if (!role) throw new CompatError("role inválido (use system, user ou assistant).");
    if (typeof r.content === "string") {
      chars += r.content.length;
      return { role, content: r.content };
    }
    if (Array.isArray(r.content)) {
      const parts = r.content.map((p) => {
        const pp = (p ?? {}) as Record<string, unknown>;
        if (pp.type === "text" && typeof pp.text === "string") {
          chars += pp.text.length;
          return { type: "text" as const, text: pp.text };
        }
        const url = (pp.image_url as { url?: unknown } | undefined)?.url;
        if (pp.type === "image_url" && typeof url === "string" && /^(https:\/\/|data:image\/(png|jpe?g|webp|gif);base64,)/i.test(url)) {
          hasImages = true;
          chars += Math.min(url.length, 1000);
          return { type: "image_url" as const, image_url: { url } };
        }
        throw new CompatError("Parte de conteúdo não suportada.");
      });
      return { role, content: parts };
    }
    throw new CompatError("content inválido.");
  });
  if (chars > MAX_CHARS) throw new CompatError("Pedido grande demais.", 413);
  const requested = b.max_tokens ?? b.max_completion_tokens;
  const maxTokens = requested === undefined ? Math.min(2048, maxTokensCap) : Number(requested);
  if (!Number.isInteger(maxTokens) || maxTokens < 1) throw new CompatError("max_tokens inválido.");
  const temperature = b.temperature === undefined ? 0.7 : Number(b.temperature);
  if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2) throw new CompatError("temperature inválido.");
  const effortRaw = b.reasoning_effort;
  const effort: VcaEffort =
    effortRaw === "low" || effortRaw === "minimal" || effortRaw === "none" ? "low" : effortRaw === "medium" || effortRaw === "high" ? "high" : model.effort;
  return {
    model,
    messages,
    maxTokens: Math.min(maxTokens, maxTokensCap),
    temperature,
    stream: b.stream === true,
    effort,
    hasImages,
    user: typeof b.user === "string" ? b.user.slice(0, 64) : undefined,
    ...(wantsJson(b.response_format) ? { json: true as const } : {}),
    ...(tools ? { tools } : {}),
  };
}

/** json_schema é atendido como modo JSON (o esquema em si não é repassado). */
function wantsJson(rf: unknown): boolean {
  const type = (rf as { type?: unknown } | null | undefined)?.type;
  return type === "json_object" || type === "json_schema";
}

/** Modo JSON da API: ligado por padrão; VERTAL_AI_API_JSON_MODE=false volta a ignorar response_format. */
export function apiJsonModeOn(env: Record<string, string | undefined>): boolean {
  return !/^(0|false|off|no|nao|não)$/i.test((env.VERTAL_AI_API_JSON_MODE ?? "").trim());
}

/** Alguns provedores recusam o modo JSON (400) se a palavra "JSON" não aparece no pedido: garante que apareça. */
export function withJsonHint(messages: ChatMessage[]): ChatMessage[] {
  const said = messages.some((m) => /json/i.test(typeof m.content === "string" ? m.content : JSON.stringify(m.content)));
  return said ? messages : [{ role: "system", content: "Responda somente com um objeto JSON válido." }, ...messages];
}

export interface CompletionOut {
  id: string;
  model: string;
  created: number;
  content: string;
  finishReason: string;
  promptTokens: number;
  completionTokens: number;
  costCredits: number;
  /** Só com tools: chamadas pedidas pelo modelo (finish_reason vira "tool_calls"). */
  toolCalls?: ToolCall[];
}

/** Resposta no formato OpenAI. Nenhum dado do provedor real vaza (id, modelo, fingerprint). */
export function completionResponse(o: CompletionOut) {
  return {
    id: o.id,
    object: "chat.completion",
    created: o.created,
    model: o.model,
    choices: [
      o.toolCalls?.length
        ? { index: 0, message: { role: "assistant", content: o.content || null, tool_calls: o.toolCalls }, finish_reason: "tool_calls" }
        : { index: 0, message: { role: "assistant", content: o.content }, finish_reason: normalizeFinish(o.finishReason) },
    ],
    usage: { prompt_tokens: o.promptTokens, completion_tokens: o.completionTokens, total_tokens: o.promptTokens + o.completionTokens },
    vertal: { cost_credits: o.costCredits },
  };
}

/** stream=true na fase 1: um único pedaço SSE com o texto inteiro + [DONE] (compatível com SDKs). */
export function completionSse(o: CompletionOut): string {
  const base = { id: o.id, object: "chat.completion.chunk", created: o.created, model: o.model };
  const calls = o.toolCalls?.length ? o.toolCalls : null;
  const chunks = [
    calls
      ? {
          ...base,
          choices: [{ index: 0, delta: { role: "assistant", content: o.content || null, tool_calls: calls.map((c, index) => ({ index, ...c })) }, finish_reason: null }],
        }
      : { ...base, choices: [{ index: 0, delta: { role: "assistant", content: o.content }, finish_reason: null }] },
    {
      ...base,
      choices: [{ index: 0, delta: {}, finish_reason: calls ? "tool_calls" : normalizeFinish(o.finishReason) }],
      usage: { prompt_tokens: o.promptTokens, completion_tokens: o.completionTokens, total_tokens: o.promptTokens + o.completionTokens },
    },
  ];
  return chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n";
}

/** SSE real (07/12/2026): cabeçalho com o papel, um pedaço por trecho de texto e o fim com uso. */
export interface SseMeta {
  id: string;
  model: string;
  created: number;
}
const chunkBase = (o: SseMeta) => ({ id: o.id, object: "chat.completion.chunk", created: o.created, model: o.model });
export function sseRole(o: SseMeta): string {
  return `data: ${JSON.stringify({ ...chunkBase(o), choices: [{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }] })}\n\n`;
}
export function sseDelta(o: SseMeta, text: string): string {
  return `data: ${JSON.stringify({ ...chunkBase(o), choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })}\n\n`;
}
export function sseEnd(o: SseMeta, finishReason: string, promptTokens: number, completionTokens: number, costCredits?: number): string {
  const end = {
    ...chunkBase(o),
    choices: [{ index: 0, delta: {}, finish_reason: normalizeFinish(finishReason) }],
    usage: { prompt_tokens: promptTokens, completion_tokens: completionTokens, total_tokens: promptTokens + completionTokens },
    ...(costCredits !== undefined ? { vertal: { cost_credits: costCredits } } : {}),
  };
  return `data: ${JSON.stringify(end)}\n\ndata: [DONE]\n\n`;
}
/** Erro no meio do stream (já com status 200): formato que os SDKs da OpenAI leem como erro. */
export function sseError(message: string, code: string): string {
  return `data: ${JSON.stringify({ error: { message, type: "api_error", code } })}\n\ndata: [DONE]\n\n`;
}

function normalizeFinish(r: string): string {
  return r === "length" || r === "content_filter" ? r : "stop";
}

export function errorBody(message: string, code: string, type = "invalid_request_error") {
  return { error: { message, type, code } };
}

/** Id de pedido estável para idempotência: Idempotency-Key do cliente ou um novo. */
export function requestIdFrom(headers: { get(name: string): string | null }, fallback: string): string {
  const k = headers.get("idempotency-key")?.trim() ?? "";
  return /^[A-Za-z0-9_.:-]{8,128}$/.test(k) ? k : fallback;
}
