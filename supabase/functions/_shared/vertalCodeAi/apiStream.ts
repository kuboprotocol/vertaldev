// VERTAL AI API · cadeia de modelos da API (marca branca) com streaming de verdade. Módulo PURO (só fetch).
//
// Por que existe (bug de 07/12/2026): a API usava o ambiente cru da função, sem o VERTAL_GPU_CONFIG e sem as
// chaves grátis do cofre, então a cadeia era só OpenRouter grátis (429 o dia todo → 503). Cada tentativa podia
// esperar 90 s, a paga (DeepSeek) nunca era alcançada, a LLM própria quebrava (SyntaxError: ela responde em
// streaming e o gateway lia JSON) e stream=true devolvia um bloco único + [DONE].
//
// Agora:
//   • mesma cadeia do vertal-code-ai (própria → GPU Modal → Ollama Cloud → Cerebras → Gemini → grátis → paga);
//     em "fast" (esforço low) a ordem prioriza latência: Cerebras/Gemini → Ollama Cloud rápido → grátis → paga,
//     sem a LLM própria em CPU (lenta demais para uma API rápida);
//   • todo provedor é chamado em streaming: o prazo do 1º sinal (texto OU raciocínio) é curto e, sem sinal,
//     a cadeia pula para o próximo; com sinal, os pedaços seguem para o cliente na hora (SSE real);
//   • sempre sobra tempo para a reserva paga (o pedido nunca morre em grátis lentos);
//   • texto limpo: sem "\n\n" nem <think>…</think> no começo.
// Desligar sem deploy: VERTAL_AI_API_CHAIN_V2="false" (segredo ou chave no VERTAL_GPU_CONFIG) volta ao caminho antigo.
import { llmTurboConfig, skipGpuForSmall } from "./llmTurbo.ts"; // VERTAL_LLM_TURBO (desligado por padrão)
import { publicModelInfo, requestBody, shouldFallback, type VcaChatMessage, type VcaEffort, type VcaEnv, type VcaModel, selfHostedOutputTokens } from "./router.ts";
import { GatewayError, estimateTokens, messagesText, type GatewayResult } from "./gateway.ts";
import type { QuotaEvent } from "./freeQuota.ts";

const OFF = /^(0|false|no|off|nao|não)$/i;

/** Liga/desliga do caminho novo (padrão: ligado). Lê segredo avulso ou chave dentro do VERTAL_GPU_CONFIG. */
export function apiChainV2On(env: VcaEnv): boolean {
  let v = (env.VERTAL_AI_API_CHAIN_V2 ?? "").trim();
  if (!v) {
    try {
      const cfg = JSON.parse((env.VERTAL_GPU_CONFIG ?? "").trim() || "{}");
      const c = cfg?.VERTAL_AI_API_CHAIN_V2;
      if (typeof c === "string" || typeof c === "boolean") v = String(c);
    } catch {
      /* config inválida = padrão */
    }
  }
  return !OFF.test(v);
}

const isOwn = (m: VcaModel) => m.provider === "ollama" || !!m.budget;
const isFreeTier = (m: VcaModel) => m.provider === "cerebras" || m.provider === "gemini";

/** A VM própria em CPU (~6 tokens/s) só serve a API em stream com resposta curta; acima disso vira espera. */
export const CPU_VM_MAX_API_TOKENS = 600;

/**
 * Ordem da cadeia para a API. Base = buildChain (mesma do vertal-code-ai: própria → GPU Modal → Ollama Cloud →
 * Cerebras → Gemini → grátis → pagos). Ajustes da API:
 *   • VM própria em CPU só em stream com max_tokens ≤ CPU_VM_MAX_API_TOKENS (senão o cliente espera minutos);
 *   • "low" (vertal-code-ai-fast) prioriza latência: Cerebras/Gemini → Ollama Cloud (rápido primeiro) → demais
 *     grátis → GPU própria → pagos, sem a VM CPU.
 */
export function orderApiChain(chain: VcaModel[], effort: VcaEffort, opts: { stream?: boolean; maxTokens?: number } = {}): VcaModel[] {
  const cpuOk = effort !== "low" && !!opts.stream && (opts.maxTokens ?? Infinity) <= CPU_VM_MAX_API_TOKENS;
  const base = chain.filter((m) => m.id !== "vca-self-hosted" || cpuOk);
  if (effort !== "low") return base;
  const freeTier = base.filter(isFreeTier);
  const cloud = base.filter((m) => m.provider === "ollama_cloud");
  const otherFree = base.filter((m) => m.cost === "free" && !isFreeTier(m) && !isOwn(m));
  const ownGpu = base.filter((m) => m.id === "vca-self-hosted-2");
  const paid = base.filter((m) => m.cost === "paid" && m.provider !== "ollama_cloud");
  const picked = new Set([...freeTier, ...cloud, ...otherFree, ...ownGpu, ...paid]);
  const rest = base.filter((m) => !picked.has(m) && !isOwn(m));
  return [...freeTier, ...cloud, ...otherFree, ...ownGpu, ...rest, ...paid];
}

/** Reserva de tempo para a última opção paga (DeepSeek direto) quando ela ainda está à frente. */
export const PAID_RESERVE_MS = 30_000;

/** Prazos de uma tentativa: até o 1º sinal (texto ou raciocínio) e total. */
export function attemptTimeouts(m: VcaModel, leftMs: number, rest: VcaModel[], effort: VcaEffort): { firstMs: number; totalMs: number } {
  const paidAhead = m.cost !== "paid" && rest.some((x) => x.cost === "paid" && x.provider !== "ollama_cloud");
  const reserve = paidAhead ? PAID_RESERVE_MS : 2_000;
  const room = Math.max(0, leftMs - reserve);
  let first: number;
  let cap: number;
  if (isOwn(m)) {
    // VM CPU: 1º token em até 15 s. GPU serverless: 10 s — a frio ela leva mais; o pedido segue para o próximo e a
    // GPU termina de subir sozinha (sem castigo de espera), então os pedidos seguintes já a encontram quente.
    first = m.id === "vca-self-hosted-2" ? 10_000 : 15_000;
    cap = Math.min(m.budget?.totalMs ?? 60_000, 60_000);
  } else if (m.provider === "cerebras") {
    first = 10_000;
    cap = 45_000;
  } else if (m.provider === "gemini") {
    first = 15_000;
    cap = 60_000;
  } else if (m.provider === "ollama_cloud") {
    first = 20_000;
    cap = 90_000;
  } else if (m.cost === "paid") {
    first = 30_000;
    cap = 110_000;
  } else {
    // OpenRouter grátis: vive de 429/fila; não deixa travar a cadeia.
    first = effort === "low" ? 8_000 : 15_000;
    cap = 60_000;
  }
  // Raciocínio longo é permitido DEPOIS do 1º sinal (o relógio do 1º sinal só cobre o silêncio).
  const totalMs = Math.min(cap, room);
  return { firstMs: Math.min(first, totalMs), totalMs };
}

/**
 * Piso de max_tokens enviado ao provedor (07/12/2026): modelos que pensam antes de responder (Cerebras, Ollama
 * Cloud, OpenRouter com raciocínio) gastavam um max_tokens pequeno (ex.: 30) só pensando e voltavam vazios
 * ("vazio(length)"). Pedimos pelo menos REASONING_FLOOR_TOKENS ao provedor e cortamos o texto VISÍVEL no
 * max_tokens do cliente (finish_reason "length"). A LLM própria e a paga direta ficam como antes.
 */
export const REASONING_FLOOR_TOKENS = 1_024;
export function providerMaxTokens(m: VcaModel, requested: number): number {
  const thinks = m.provider === "cerebras" || m.provider === "ollama_cloud" || m.provider === "gemini" || (m.provider === "openrouter" && m.reasoning);
  if (!thinks || m.budget) return requested;
  const want = Math.max(requested, REASONING_FLOOR_TOKENS);
  return m.maxOutputTokens ? Math.min(want, Math.max(m.maxOutputTokens, requested)) : want;
}

/** Corta o texto visível em ~maxTokens (≈4 caracteres por token, a mesma conta do gateway). */
export function visibleCharBudget(maxTokens: number): number {
  return Math.max(1, maxTokens) * 4;
}

/**
 * Limpa o começo do texto em streaming: segura espaços/linhas em branco e um bloco <think>…</think> inicial;
 * depois do 1º caractere útil, passa tudo como veio.
 */
export function createLeadingCleaner(): (piece: string) => string {
  let started = false;
  let buf = "";
  return (piece: string) => {
    if (started) return piece;
    buf += piece;
    for (;;) {
      const t = buf.replace(/^\s+/, "");
      if (!t) {
        buf = "";
        return "";
      }
      if ("<think>".startsWith(t) && t.length < 7) {
        buf = t;
        return "";
      }
      if (t.startsWith("<think>")) {
        const end = t.indexOf("</think>");
        if (end < 0) {
          buf = t;
          return "";
        }
        buf = t.slice(end + "</think>".length);
        continue;
      }
      started = true;
      buf = "";
      return t;
    }
  };
}

/** Versão para texto inteiro. */
export function cleanLeading(text: string): string {
  return createLeadingCleaner()(text);
}

export interface ApiChainDeps {
  fetch?: typeof fetch;
  env: VcaEnv;
  /** LLM própria que falhou fica de fora por um minuto (por isolate). */
  cooldown?: Map<string, number>;
  quota?: { skipReason(m: VcaModel, inputTokens: number): string | null; record(m: VcaModel, ev: QuotaEvent): void } | null;
  log?: (m: string) => void;
  now?: () => number;
}

export interface ApiChainOptions {
  chain: VcaModel[];
  messages: VcaChatMessage[];
  effort: VcaEffort;
  maxTokens: number;
  temperature?: number;
  budgetMs?: number;
  /** Cada pedaço de texto (já limpo) assim que chega. Chamado só depois que um modelo foi escolhido. */
  onDelta?: (text: string) => void;
}

export interface ApiChainResult extends GatewayResult<string> {
  /** Ordem das tentativas (id:resultado) — só para logs, nunca para o cliente. */
  trail: string[];
  /** Tempo até o 1º pedaço útil (ms), para logs. */
  firstTokenMs: number;
  /** Terminou no meio (rede caiu depois do 1º pedaço). */
  partial: boolean;
}

const SELF_COOLDOWN_MS = 60_000;

interface StreamSignal {
  kind: "content" | "reasoning" | "usage" | "finish" | "done";
  text?: string;
  usage?: { prompt_tokens?: number; completion_tokens?: number; cost?: number };
  finish?: string;
}

/** Lê linhas "data: …" de um SSE OpenAI-compatível. */
async function* sseSignals(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamSignal> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const data = line.slice(5).trim();
        if (data === "[DONE]") {
          yield { kind: "done" };
          return;
        }
        let j: any; // eslint-disable-line @typescript-eslint/no-explicit-any
        try {
          j = JSON.parse(data);
        } catch {
          continue;
        }
        if (j?.error) throw new Error(`stream_error:${String(j.error?.code ?? j.error?.message ?? "x").slice(0, 40)}`);
        const ch = j?.choices?.[0];
        const d = ch?.delta ?? ch?.message ?? {};
        const reasoning = d.reasoning ?? d.reasoning_content ?? d.thinking;
        if (typeof reasoning === "string" && reasoning) yield { kind: "reasoning" };
        if (typeof d.content === "string" && d.content) yield { kind: "content", text: d.content };
        if (ch?.finish_reason) yield { kind: "finish", finish: String(ch.finish_reason) };
        if (j?.usage) yield { kind: "usage", usage: j.usage };
      }
    }
  } finally {
    reader.releaseLock?.();
  }
}

/**
 * Executa a cadeia da API em streaming. Antes do 1º pedaço útil, qualquer falha (HTTP, silêncio, vazio)
 * pula para o próximo modelo. Depois dele, o modelo está escolhido: os pedaços vão para onDelta.
 * Sem onDelta (pedido sem stream) e com falha no meio, ainda pode tentar o próximo.
 */
export async function runApiChain(o: ApiChainOptions, deps: ApiChainDeps): Promise<ApiChainResult> {
  const f = deps.fetch ?? fetch;
  const now = deps.now ?? (() => Date.now());
  const log = deps.log ?? ((m: string) => console.warn(m));
  const t0 = now();
  const deadline = t0 + (o.budgetMs ?? 120_000);
  const inputTokens = estimateTokens(messagesText(o.messages));
  const trail: string[] = [];
  let attempts = 0;
  // VERTAL_LLM_TURBO.gpuMinTokens (desligado por padrão): pedido pequeno não tenta nem acorda a GPU própria.
  const turbo = llmTurboConfig(deps.env);
  for (let i = 0; i < o.chain.length; i++) {
    const m = o.chain[i];
    const left = deadline - now();
    if (left < 5_000) {
      trail.push(`${m.id}:sem_tempo`);
      break;
    }
    if (skipGpuForSmall(m, inputTokens, turbo, o.chain.length - 1)) {
      trail.push(`${m.id}:skip(turbo <${turbo.gpuMinTokens}tok)`);
      continue;
    }
    const why = deps.quota?.skipReason(m, inputTokens) ?? null;
    if (why) {
      trail.push(`${m.id}:skip(${why})`);
      continue;
    }
    if ((deps.cooldown?.get(m.id) ?? 0) > now()) {
      trail.push(`${m.id}:cooldown`);
      continue;
    }
    let maxTokens = o.maxTokens;
    if (m.budget) {
      if (inputTokens > m.budget.maxInputTokens) {
        trail.push(`${m.id}:skip(${inputTokens}tok)`);
        continue;
      }
      maxTokens = selfHostedOutputTokens(m, inputTokens, o.maxTokens);
      if (maxTokens <= 0) {
        trail.push(`${m.id}:skip(ctx)`);
        continue;
      }
    }
    const { firstMs, totalMs } = attemptTimeouts(m, left, o.chain.slice(i + 1), o.effort);
    if (totalMs < 4_000) {
      trail.push(`${m.id}:sem_tempo`);
      continue;
    }
    attempts++;
    const key = (deps.env[m.keyEnv] ?? "").trim();
    const abort = new AbortController();
    const totalTimer = setTimeout(() => abort.abort(new DOMException("timeout", "TimeoutError")), totalMs);
    let firstTimer: ReturnType<typeof setTimeout> | undefined = setTimeout(
      () => abort.abort(new DOMException("first token timeout", "TimeoutError")),
      firstMs,
    );
    const clearFirst = () => {
      if (firstTimer !== undefined) clearTimeout(firstTimer);
      firstTimer = undefined;
    };
    const tStart = now();
    let committed = false;
    let text = "";
    const clean = createLeadingCleaner();
    try {
      const base = requestBody(m, o.messages, { effort: o.effort, json: false, maxTokens: providerMaxTokens(m, maxTokens), temperature: o.temperature });
      const body: Record<string, unknown> = { ...base, stream: true };
      if (m.provider === "openrouter") body.usage = { include: true };
      if (m.provider === "openrouter" || m.provider === "deepseek") body.stream_options = { include_usage: true };
      const r = await f(m.url, {
        method: "POST",
        signal: abort.signal,
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
          ...(key ? { Authorization: `Bearer ${key}` } : {}),
          ...(m.provider === "openrouter" ? { "HTTP-Referer": "https://vertal.dev", "X-Title": "VERTAL AI" } : {}),
        },
        body: JSON.stringify(body),
      });
      if (!r.ok) {
        trail.push(`${m.id}:${r.status}`);
        const errorText = [429, 402, 403].includes(r.status) ? await r.text().then((t) => t.slice(0, 2_000)).catch(() => "") : "";
        if (!errorText) await r.body?.cancel().catch(() => undefined);
        deps.quota?.record(m, { status: r.status, headers: r.headers, errorText });
        if (m.budget && ![400, 413, 422].includes(r.status)) deps.cooldown?.set(m.id, now() + SELF_COOLDOWN_MS);
        if (shouldFallback(r.status)) continue;
        break;
      }
      let usage: StreamSignal["usage"] | undefined;
      let finish = "stop";
      let cut = false;
      const charCap = visibleCharBudget(maxTokens);
      let firstAt = 0;
      const ct = r.headers.get("content-type") ?? "";
      if (!/event-stream/i.test(ct) && r.body) {
        // Provedor ignorou stream=true: resposta JSON normal.
        const d = await r.json();
        clearFirst();
        const c = d?.choices?.[0]?.message?.content;
        text = cleanLeading(typeof c === "string" ? c : "");
        usage = d?.usage;
        finish = String(d?.choices?.[0]?.finish_reason ?? "stop");
        if (text.length > charCap) {
          text = text.slice(0, charCap);
          finish = "length";
        }
        if (text) {
          firstAt = now();
          committed = true;
          o.onDelta?.(text);
        }
      } else if (r.body) {
        for await (const s of sseSignals(r.body)) {
          if (s.kind === "reasoning") {
            // Pensando: está vivo; o silêncio total é que conta para o prazo do 1º sinal.
            clearFirst();
          } else if (s.kind === "content") {
            clearFirst();
            let piece = clean(s.text ?? "");
            if (!piece) continue;
            if (!committed) {
              committed = true;
              firstAt = now();
            }
            const room = charCap - text.length;
            if (piece.length >= room) {
              // Chegou ao max_tokens do cliente: entrega até aqui e encerra o provedor (não gasta mais).
              piece = piece.slice(0, Math.max(0, room));
              text += piece;
              if (piece) o.onDelta?.(piece);
              finish = "length";
              cut = true;
              break;
            }
            text += piece;
            o.onDelta?.(piece);
          } else if (s.kind === "finish") finish = s.finish ?? finish;
          else if (s.kind === "usage") usage = { ...(usage ?? {}), ...s.usage };
        }
      }
      clearFirst();
      if (cut) abort.abort(new DOMException("max_tokens", "AbortError"));
      if (!text.trim()) {
        trail.push(`${m.id}:vazio(${finish})`);
        deps.quota?.record(m, { status: 200, headers: r.headers, inputTokens, outputTokens: 0 });
        continue;
      }
      const promptTokens = Number.isFinite(Number(usage?.prompt_tokens)) ? Number(usage!.prompt_tokens) : inputTokens;
      const completionTokens = Number.isFinite(Number(usage?.completion_tokens)) ? Number(usage!.completion_tokens) : estimateTokens(text);
      deps.quota?.record(m, { status: 200, headers: r.headers, inputTokens: promptTokens, outputTokens: completionTokens, costUsd: usage?.cost });
      trail.push(`${m.id}:ok(${now() - tStart}ms)`);
      log(`[vertal-ai-api] ok ${m.id} (${m.provider}/${m.model}) ${now() - t0}ms first=${firstAt - t0}ms trail=${trail.join(",")}`);
      return {
        value: text,
        raw: text,
        model: m,
        attempts,
        usage: { promptTokens, completionTokens, estimated: !usage },
        finishReason: finish,
        trail,
        firstTokenMs: firstAt - t0,
        partial: false,
      };
    } catch (e) {
      // DOMException nem sempre é instanceof Error (Node): lê o nome direto.
      const en = e && typeof e === "object" && "name" in e ? String((e as { name: unknown }).name) : "erro";
      const name = en === "Error" && e instanceof Error ? e.message.slice(0, 40) : en;
      trail.push(`${m.id}:${name}${committed ? "(meio)" : ""}`);
      // GPU serverless sem 1º token = subindo a frio: sem castigo (o próximo pedido já a pega quente).
      const warming = m.id === "vca-self-hosted-2" && !committed && name === "TimeoutError";
      if (m.budget && !warming) deps.cooldown?.set(m.id, now() + SELF_COOLDOWN_MS);
      if (committed && o.onDelta && text.trim()) {
        // Já mandamos texto para o cliente: não dá para trocar de modelo no meio. Entrega o que veio.
        log(`[vertal-ai-api] parcial ${m.id} trail=${trail.join(",")}`);
        return {
          value: text,
          raw: text,
          model: m,
          attempts,
          usage: { promptTokens: inputTokens, completionTokens: estimateTokens(text), estimated: true },
          finishReason: "length",
          trail,
          firstTokenMs: 0,
          partial: true,
        };
      }
    } finally {
      clearFirst();
      clearTimeout(totalTimer);
    }
  }
  log(`[vertal-ai-api] cadeia esgotada: ${trail.join(", ") || "vazia"}`);
  throw new GatewayError("Os modelos estão ocupados ou no limite de hoje. Tente de novo em alguns minutos.", 503, trail);
}

/** Rótulo público de quem respondeu (para logs da API; o cliente nunca vê provedor). */
export function apiModelLabel(m: VcaModel): string {
  return publicModelInfo(m).label;
}
