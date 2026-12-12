// VERTAL LLM Turbo (11/12/2026) — melhorias de custo zero/negativo nas LLMs da Vertal AI / VERTAL Code AI.
// Tudo DESLIGADO por padrão. Liga só com a chave VERTAL_LLM_TURBO (JSON) dentro do VERTAL_GPU_CONFIG (ou segredo
// avulso com o mesmo nome, que vence). Sem a chave, nada muda: mesma cadeia, mesmas mensagens, nenhuma leitura/escrita
// de cache. Sem Deno: só Web APIs (testável no Vitest).
//
//   VERTAL_LLM_TURBO = {
//     "gpuMinTokens": 3000,     // GPU própria (vca-self-hosted-2) só para pedidos com ≥ N tokens de entrada.
//                               // Pedido pequeno não tenta nem "acorda" a GPU (sem ping): vai direto para
//                               // Ollama Cloud (plano já pago) / grátis rápidos. 0 ou ausente = como hoje.
//     "cache": true,            // cache de resposta exata (ai_gateway_cache, task_kind "vca_resp_cache").
//     "cacheTtlS": 900,         // validade do cache (60..86400 s; padrão 900).
//     "compactHistory": true,   // turnos antigos do agente: conteúdo de write_file já aplicado vira um marcador.
//     "compactKeep": 2          // quantas respostas mais recentes do assistente ficam intactas (padrão 2).
//   }
//
// Desligar tudo sem deploy: remover a chave VERTAL_LLM_TURBO (ou "{}"/"false").

import type { VcaChatMessage, VcaEnv, VcaModel } from "./router.ts";

export interface LlmTurboConfig {
  gpuMinTokens: number;
  cache: boolean;
  cacheTtlS: number;
  compactHistory: boolean;
  compactKeep: number;
}

export const LLM_TURBO_OFF: LlmTurboConfig = Object.freeze({
  gpuMinTokens: 0,
  cache: false,
  cacheTtlS: 900,
  compactHistory: false,
  compactKeep: 2,
}) as LlmTurboConfig;

export const OWN_GPU_ID = "vca-self-hosted-2";

function rawTurbo(env: VcaEnv): unknown {
  const direct = (env.VERTAL_LLM_TURBO ?? "").trim();
  if (direct) {
    try {
      return JSON.parse(direct);
    } catch {
      return null;
    }
  }
  try {
    const cfg = JSON.parse((env.VERTAL_GPU_CONFIG ?? "").trim() || "{}");
    const v = cfg?.VERTAL_LLM_TURBO;
    if (typeof v === "string") return JSON.parse(v);
    return v ?? null;
  } catch {
    return null;
  }
}

const clampInt = (v: unknown, min: number, max: number, d: number): number => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : d;
};

/** Lê a config; qualquer coisa inválida = desligado. */
export function llmTurboConfig(env: VcaEnv): LlmTurboConfig {
  const r = rawTurbo(env);
  if (!r || typeof r !== "object" || Array.isArray(r)) return LLM_TURBO_OFF;
  const o = r as Record<string, unknown>;
  return {
    gpuMinTokens: clampInt(o.gpuMinTokens, 0, 1_000_000, 0),
    cache: o.cache === true || o.cache === "true",
    cacheTtlS: clampInt(o.cacheTtlS, 60, 86_400, 900),
    compactHistory: o.compactHistory === true || o.compactHistory === "true",
    compactKeep: clampInt(o.compactKeep, 1, 10, 2),
  };
}

export function llmTurboAnyOn(c: LlmTurboConfig): boolean {
  return c.gpuMinTokens > 0 || c.cache || c.compactHistory;
}

/**
 * GPU só para pedido grande: tira a GPU própria da cadeia quando a entrada é menor que gpuMinTokens.
 * Como sai da cadeia, também não recebe o ping de aquecimento (o ping de um pedido pequeno acordava a GPU,
 * ~1–3 min de A10G pagos, e quem respondia era o Ollama Cloud).
 */
export function dropSmallForGpu(chain: VcaModel[], inputTokens: number, c: LlmTurboConfig): { chain: VcaModel[]; dropped: boolean } {
  if (!(c.gpuMinTokens > 0) || inputTokens >= c.gpuMinTokens) return { chain, dropped: false };
  const out = chain.filter((m) => m.id !== OWN_GPU_ID);
  // Nunca deixa a cadeia vazia por causa disso.
  if (!out.length || out.length === chain.length) return { chain, dropped: false };
  return { chain: out, dropped: true };
}

/** Pode pular a GPU própria neste pedido? (uso direto na cadeia da API). */
export function skipGpuForSmall(m: VcaModel, inputTokens: number, c: LlmTurboConfig, others: number): boolean {
  return m.id === OWN_GPU_ID && c.gpuMinTokens > 0 && inputTokens < c.gpuMinTokens && others > 0;
}

// ── Histórico compacto ───────────────────────────────────────────────────────────────────────────────
// A cada turno o agente reenvia TODAS as respostas anteriores (até 20 000 caracteres cada), inclusive o arquivo
// completo de cada write_file que o servidor já aplicou. Nas respostas antigas (todas menos as `keep` últimas do
// assistente), o conteúdo grande de write_file vira um marcador. O JSON continua válido, caminhos e resumo ficam.
// Mensagens do sistema e do usuário (pedido, arquivos, erros do verificador) NUNCA mudam.
export const COMPACT_MIN_CHARS = 1_200;

function compactOne(text: string): string | null {
  let d: unknown;
  try {
    d = JSON.parse(text);
  } catch {
    return null;
  }
  if (!d || typeof d !== "object" || !Array.isArray((d as { actions?: unknown }).actions)) return null;
  let changed = false;
  const actions = ((d as { actions: unknown[] }).actions).map((a) => {
    if (!a || typeof a !== "object") return a;
    const o = a as Record<string, unknown>;
    if ((o.type === "write_file" || o.type === "edit_file") && typeof o.content === "string" && o.content.length > COMPACT_MIN_CHARS) {
      changed = true;
      const lines = o.content.split("\n").length;
      return { ...o, content: `[conteúdo já aplicado em ${String(o.path ?? "")}: ${lines} linhas; leia o arquivo antes de editar de novo]` };
    }
    return a;
  });
  if (!changed) return null;
  return JSON.stringify({ ...(d as Record<string, unknown>), actions });
}

export function compactHistory(messages: VcaChatMessage[], keep = 2): { messages: VcaChatMessage[]; savedChars: number } {
  const assistantIdx = messages.map((m, i) => (m.role === "assistant" ? i : -1)).filter((i) => i >= 0);
  const old = new Set(assistantIdx.slice(0, Math.max(0, assistantIdx.length - keep)));
  if (!old.size) return { messages, savedChars: 0 };
  let saved = 0;
  const out = messages.map((m, i) => {
    if (!old.has(i) || typeof m.content !== "string") return m;
    const c = compactOne(m.content);
    if (c === null || c.length >= m.content.length) return m;
    saved += m.content.length - c.length;
    return { ...m, content: c };
  });
  return saved > 0 ? { messages: out, savedChars: saved } : { messages, savedChars: 0 };
}

// ── Cache de resposta exata ─────────────────────────────────────────────────────────────────────────────
// Mesmo pedido byte a byte (mensagens, json, maxTokens, esforço e a cadeia) dentro da validade = mesma resposta,
// sem chamar modelo nenhum (custo zero, ~0,1 s). Chave = SHA-256 de tudo isso (o texto do pedido não vai para a
// chave em claro). Só respostas que passaram pelas checagens da cadeia são guardadas.
export interface TurboCacheStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlS: number): Promise<void>;
}

export const CACHE_PREFIX = "vcar:";

export async function responseCacheKey(parts: {
  chain: VcaModel[];
  messages: VcaChatMessage[];
  json: boolean;
  maxTokens: number;
  effort: string;
}): Promise<string> {
  const material = JSON.stringify({
    v: 1,
    c: parts.chain.map((m) => `${m.id}|${m.model}`),
    m: parts.messages,
    j: parts.json,
    t: parts.maxTokens,
    e: parts.effort,
  });
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(material));
  return CACHE_PREFIX + [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface CachedReply {
  content: string;
  label: string;
  cost: string;
}

export function encodeCached(r: CachedReply): string {
  return JSON.stringify({ v: 1, content: r.content, label: r.label, cost: r.cost });
}

export function decodeCached(s: string | null): CachedReply | null {
  if (!s) return null;
  try {
    const d = JSON.parse(s);
    if (d?.v !== 1 || typeof d.content !== "string" || !d.content.trim() || typeof d.label !== "string") return null;
    return { content: d.content, label: d.label, cost: typeof d.cost === "string" ? d.cost : "free" };
  } catch {
    return null;
  }
}
