// VERTAL Code AI · executor da cadeia de modelos (tira o callChain de dentro da edge function para
// poder testar no Vitest com um fetch falso). Sem Deno: rede, ambiente e relógio vêm de fora.
//
// Regras (iguais às de antes, com três ajustes de 26/11/2026):
//   • LLM própria (modelo com `budget`) só entra se couber no orçamento e sem comer o tempo da reserva;
//     se falhar (erro, tempo, JSON ruim), a cadeia segue para o próximo modelo.
//   • [novo] Prazo do 1º token desde o ENVIO quando budget.firstTokenFromStart (GPU serverless a frio):
//     ninguém espera mais que firstTokenMs (60 s na GPU) sem a reserva entrar.
//   • [novo] Saída pedida à própria limitada ao contexto dela (selfHostedOutputTokens); sem espaço, pula.
//   • [novo] 400/413/422 da própria é problema DESTE pedido (ex.: contexto): pula, sem castigar os
//     próximos pedidos com o intervalo de espera.

import { type ModelReply, parseVcaTurn } from "./core.ts";
import type { QuotaEvent } from "./freeQuota.ts";
import {
  compactHistory,
  decodeCached,
  dropSmallForGpu,
  encodeCached,
  llmTurboConfig,
  responseCacheKey,
  type TurboCacheStore,
} from "./llmTurbo.ts"; // VERTAL_LLM_TURBO (desligado por padrão)
import {
  estimateCostUsd,
  estimateTokens,
  publicModelInfo,
  requestBody,
  retailCredits,
  selfHostedOutputTokens,
  shouldFallback,
  type VcaChatMessage,
  type VcaEffort,
  type VcaEnv,
  type VcaModel,
  withinSelfHostedBudget,
} from "./router.ts";

// Cadeia rápida (07/12/2026, mesma ideia da cadeia v2 da Vertal AI API, PRs #478/#481): as opções Auto/Code/Livre/
// Turbo/Pro levavam 64–98 s porque a VM própria em CPU podia segurar o pedido até 75 s (e ficava 60 s de castigo), a GPU
// Modal era pulada pela regra de tempo (precisava de 65 s livres) e só então o Ollama Cloud respondia. Agora, com o
// interruptor ligado (padrão), cada LLM própria tem prazo curto do 1º token contado desde o ENVIO — VM CPU 8 s (total
// ≤ 30 s), GPU 10 s (total ≤ 60 s) — e a GPU fria não fica de castigo de 60 s, só 25 s (ela termina de subir sozinha e os
// pedidos seguintes já a encontram quente). Ordem, provedores, classes de custo e cobrança não mudam.
// Desligar sem deploy: VERTAL_CODE_AI_FAST_CHAIN="false" (segredo ou chave no VERTAL_GPU_CONFIG).
export const FAST_VM_FIRST_MS = 8_000;
export const FAST_VM_TOTAL_MS = 30_000;
export const FAST_GPU_FIRST_MS = 10_000;
export const FAST_GPU_TOTAL_MS = 60_000;
export const FAST_GPU_WARMING_MS = 25_000;

const OFF = /^(0|false|no|off|nao|não)$/i;
export function fastChainOn(env: VcaEnv): boolean {
  let v = (env.VERTAL_CODE_AI_FAST_CHAIN ?? "").trim();
  if (!v) {
    try {
      const c = JSON.parse((env.VERTAL_GPU_CONFIG ?? "").trim() || "{}")?.VERTAL_CODE_AI_FAST_CHAIN;
      if (typeof c === "string" || typeof c === "boolean") v = String(c);
    } catch {
      /* config inválida = padrão */
    }
  }
  return !OFF.test(v);
}

/** Orçamento efetivo de uma LLM própria na cadeia rápida (sem orçamento = modelo de fora, inalterado). */
export function fastOwnModel(m: VcaModel): VcaModel {
  if (!m.budget) return m;
  const gpu = m.id === "vca-self-hosted-2";
  const first = gpu ? FAST_GPU_FIRST_MS : FAST_VM_FIRST_MS;
  const total = gpu ? FAST_GPU_TOTAL_MS : FAST_VM_TOTAL_MS;
  return {
    ...m,
    budget: {
      ...m.budget,
      firstTokenMs: Math.min(m.budget.firstTokenMs, first),
      totalMs: Math.min(m.budget.totalMs, total),
      firstTokenFromStart: true,
    },
  };
}

// Própria fria vai para depois do Ollama Cloud (08/12/2026, aprovação dele "Bora arrumar essas pendências"): mesmo com a
// cadeia rápida, VM + GPU frias ainda custavam ~18 s (8 s + 10 s sem 1º token) antes do Ollama Cloud responder. Agora uma
// LLM própria só fica na frente se respondeu (pedido ou ping de aquecimento) nos últimos OWN_HEALTH_WINDOW_MS neste
// isolate; senão vai para logo depois do último Ollama Cloud da cadeia (continua como reserva) e recebe um ping em
// segundo plano (1 token, sem bloquear o pedido) que a deixa quente para os próximos pedidos. Provedores, classes de
// custo e cobrança não mudam. Desligar sem deploy: VERTAL_CODE_AI_OWN_HEALTH_SKIP="false" (segredo ou VERTAL_GPU_CONFIG).
export const OWN_HEALTH_WINDOW_MS = 110_000; // GPU Modal desce depois de 120 s sem uso
export const OWN_PING_EVERY_MS = 60_000;
export const OWN_PING_TIMEOUT_MS = 90_000;

function cfgFlag(env: VcaEnv, key: string): string {
  let v = (env[key] ?? "").trim();
  if (!v) {
    try {
      const c = JSON.parse((env.VERTAL_GPU_CONFIG ?? "").trim() || "{}")?.[key];
      if (typeof c === "string" || typeof c === "boolean" || typeof c === "number") v = String(c);
    } catch {
      /* config inválida = padrão */
    }
  }
  return v;
}

export function ownHealthSkipOn(env: VcaEnv): boolean {
  return !OFF.test(cfgFlag(env, "VERTAL_CODE_AI_OWN_HEALTH_SKIP"));
}

export function ownHealthWindowMs(env: VcaEnv): number {
  const s = Number(cfgFlag(env, "VERTAL_CODE_AI_OWN_HEALTH_WINDOW_S"));
  return s > 0 ? s * 1_000 : OWN_HEALTH_WINDOW_MS;
}

/** Última resposta boa de cada LLM própria (id → Date.now()), por isolate. */
export const ownHealth = new Map<string, number>();
// Último ping por modelo, um mapa por mapa de saúde (cada isolate/teste tem o seu).
const ownPingAt = new WeakMap<Map<string, number>, Map<string, number>>();

/** Própria sem resposta recente vai para depois do último Ollama Cloud (ou para o fim). Retorna a nova ordem e as frias. */
export function orderByOwnHealth(chain: VcaModel[], health: Map<string, number>, now: number, windowMs: number): { chain: VcaModel[]; cold: VcaModel[] } {
  const cold = chain.filter((m) => m.budget && !((health.get(m.id) ?? 0) > now - windowMs));
  if (!cold.length) return { chain, cold };
  const rest = chain.filter((m) => !cold.includes(m));
  let at = -1;
  rest.forEach((m, i) => {
    if (m.provider === "ollama_cloud") at = i;
  });
  const pos = at >= 0 ? at + 1 : rest.length;
  return { chain: [...rest.slice(0, pos), ...cold, ...rest.slice(pos)], cold };
}

/** Ping de aquecimento (1 token) de uma própria fria; não bloqueia. Sucesso = conta como resposta recente. */
export function pingOwn(m: VcaModel, deps: Pick<ChainRunnerDeps, "fetch" | "env" | "defer" | "log" | "health">, now = Date.now()): boolean {
  const health = deps.health ?? ownHealth;
  let pings = ownPingAt.get(health);
  if (!pings) ownPingAt.set(health, (pings = new Map()));
  if ((pings.get(m.id) ?? 0) > now - OWN_PING_EVERY_MS) return false;
  pings.set(m.id, now);
  const key = (deps.env[m.keyEnv] ?? "").trim();
  const p = (async () => {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(new DOMException("timeout", "TimeoutError")), OWN_PING_TIMEOUT_MS);
    try {
      const r = await deps.fetch(m.url, {
        method: "POST",
        signal: abort.signal,
        headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
        body: JSON.stringify({ model: m.model, messages: [{ role: "user", content: "ok" }], max_tokens: 1, stream: false }),
      });
      await r.body?.cancel().catch(() => {});
      if (r.ok) health.set(m.id, Date.now());
      deps.log?.(`[vertal-code-ai] warm ping ${m.id} ${r.status}`);
    } catch (err) {
      deps.log?.(`[vertal-code-ai] warm ping ${m.id} ${err instanceof Error ? err.name : "err"}`);
    } finally {
      clearTimeout(timer);
    }
  })();
  if (deps.defer) deps.defer(p);
  else (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime?.waitUntil?.(p);
  return true;
}

// Ordem pela latência (08/12/2026, aprovação dele "arrume todas as pendências" 09:59): com VM/GPU já quentes, a própria
// levava ~8–11 s por chamada e o Ollama Cloud ~5 s, então Auto/Code/Turbo/Pro (2 chamadas no modo plano) ficavam em 15–26 s.
// Agora cada isolate guarda as últimas respostas boas (ms do envio até o fim) de cada própria e de cada Ollama Cloud; se a
// mediana (p50) da própria passa a do Ollama Cloud em mais de LATENCY_MARGIN_MS, ela vai para logo depois do último Ollama
// Cloud (continua reserva) e recebe o ping de aquecimento (mantida quente). Ollama Cloud sem medidas usa uma estimativa
// (LATENCY_CLOUD_PRIOR_MS, medido ~5 s) para ser experimentado; medidas antigas (> LATENCY_TTL_MS) saem, então a própria
// volta a ser testada de tempos em tempos. Provedores, classes de custo e cobrança não mudam.
// Desligar sem deploy: VERTAL_CODE_AI_LATENCY_ORDER="false" (segredo ou VERTAL_GPU_CONFIG).
export const LATENCY_SAMPLES = 8;
export const LATENCY_MIN_SAMPLES = 2;
export const LATENCY_MARGIN_MS = 1_000;
export const LATENCY_CLOUD_PRIOR_MS = 5_000;
export const LATENCY_TTL_MS = 15 * 60_000;

export type LatencyBook = Map<string, Array<{ at: number; ms: number }>>;
/** Latências recentes por modelo (id → amostras), por isolate. */
export const modelLatency: LatencyBook = new Map();

export function latencyOrderOn(env: VcaEnv): boolean {
  return !OFF.test(cfgFlag(env, "VERTAL_CODE_AI_LATENCY_ORDER"));
}

export function recordLatency(book: LatencyBook, id: string, ms: number, now = Date.now()): void {
  const xs = (book.get(id) ?? []).filter((x) => x.at > now - LATENCY_TTL_MS);
  xs.push({ at: now, ms });
  book.set(id, xs.slice(-LATENCY_SAMPLES));
}

/** Mediana das amostras recentes (null se poucas). */
export function latencyP50(book: LatencyBook, id: string, now = Date.now()): number | null {
  const xs = (book.get(id) ?? []).filter((x) => x.at > now - LATENCY_TTL_MS).map((x) => x.ms).sort((a, b) => a - b);
  if (xs.length < LATENCY_MIN_SAMPLES) return null;
  const h = Math.floor(xs.length / 2);
  return xs.length % 2 ? xs[h] : Math.round((xs[h - 1] + xs[h]) / 2);
}

/**
 * Provedor de referência da cadeia: Ollama Cloud; sem ele (opção Livre), o Cerebras grátis ("Vertal Livre · Veloz"),
 * que respondia em ~1,5 s enquanto a própria quente levava ~17 s no Livre (medido 08/12).
 */
export function latencyRefProvider(chain: VcaModel[]): VcaModel["provider"] | null {
  if (chain.some((m) => m.provider === "ollama_cloud")) return "ollama_cloud";
  if (chain.some((m) => m.provider === "cerebras")) return "cerebras";
  return null;
}

/** Própria mais lenta que a referência (p50 + margem) vai para logo depois da última da referência. */
export function orderByLatency(
  chain: VcaModel[],
  book: LatencyBook,
  now: number,
  cloudPriorMs = LATENCY_CLOUD_PRIOR_MS,
): { chain: VcaModel[]; slow: Array<{ m: VcaModel; p50: number; cloud: number }> } {
  const ref = latencyRefProvider(chain);
  const clouds = chain.filter((m) => m.provider === ref);
  if (!ref || !clouds.length) return { chain, slow: [] };
  const scores = clouds.map((m) => latencyP50(book, m.id, now) ?? (cloudPriorMs > 0 ? cloudPriorMs : null)).filter((x): x is number => x !== null);
  if (!scores.length) return { chain, slow: [] };
  const cloud = Math.min(...scores);
  const lastCloud = chain.map((m) => m.provider).lastIndexOf(ref);
  const slow: Array<{ m: VcaModel; p50: number; cloud: number }> = [];
  chain.forEach((m, i) => {
    if (!m.budget || i > lastCloud) return;
    const p50 = latencyP50(book, m.id, now);
    if (p50 !== null && p50 > cloud + LATENCY_MARGIN_MS) slow.push({ m, p50, cloud });
  });
  if (!slow.length) return { chain, slow };
  const moved = slow.map((x) => x.m);
  const rest = chain.filter((m) => !moved.includes(m));
  const at = rest.map((m) => m.provider).lastIndexOf(ref) + 1;
  return { chain: [...rest.slice(0, at), ...moved, ...rest.slice(at)], slow };
}

function cloudPriorMs(env: VcaEnv): number {
  const v = cfgFlag(env, "VERTAL_CODE_AI_LATENCY_CLOUD_PRIOR_MS");
  const n = Number(v);
  return v !== "" && Number.isFinite(n) && n >= 0 ? n : LATENCY_CLOUD_PRIOR_MS;
}

/** LLM própria que falhou por erro/tempo fica de fora por este tempo (por isolate). */
export const SELF_HOSTED_COOLDOWN_MS = 60_000;
/** Tempo que sempre sobra para a reserva (grátis/paga) depois de tentar a LLM própria. */
export const FALLBACK_RESERVE_MS = 45_000;

export interface ChainCallOptions {
  json: boolean;
  maxTokens: number;
  effort: VcaEffort;
  /** Instante (ms, Date.now()) em que o pedido inteiro precisa terminar. */
  deadline: number;
}

export interface ChainRunnerDeps {
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  env: VcaEnv;
  /** Intervalo de espera da LLM própria (id → até quando fica de fora). Compartilhado entre pedidos. */
  cooldown: Map<string, number>;
  log?: (msg: string) => void;
  warn?: (msg: string) => void;
  /**
   * Monitor de cota grátis (freeQuota.ts), opcional. skipReason ≠ null pula o modelo (perto do limite ou em
   * espera depois de 429); record recebe o resultado de cada chamada. Sem ele, nada muda.
   */
  quota?: {
    skipReason(m: VcaModel, inputTokens: number): string | null;
    record(m: VcaModel, ev: QuotaEvent): void;
  } | null;
  /** Saúde das próprias (a edge function passa ownHealth). Sem ele, nada muda (ordem e pings de antes). */
  health?: Map<string, number>;
  /** Mantém vivo o ping em segundo plano (EdgeRuntime.waitUntil). Sem ele, tenta EdgeRuntime direto. */
  defer?: (p: Promise<unknown>) => void;
  /** Latências recentes (a edge function passa modelLatency). Sem ele, nada muda (ordem de antes). */
  latency?: LatencyBook;
  /** VERTAL_LLM_TURBO.cache: armazenamento do cache de resposta (ai_gateway_cache). Sem ele, sem cache. */
  turboCache?: TurboCacheStore | null;
}

/** Lê o streaming OpenAI-compatível; `onFirst` é chamado no 1º pedaço com texto. */
async function readStream(r: Response, onFirst: () => void): Promise<string> {
  const reader = r.body!.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let out = "";
  let gotFirst = false;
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
      if (data === "[DONE]") return out;
      try {
        const piece = JSON.parse(data)?.choices?.[0]?.delta?.content;
        if (typeof piece === "string" && piece) {
          if (!gotFirst) {
            gotFirst = true;
            onFirst();
          }
          out += piece;
        }
      } catch {
        /* pedaço parcial */
      }
    }
  }
  return out;
}

/** Erros de um pedido específico (não do servidor): não castigam os próximos pedidos. */
const requestScoped = (status: number) => status === 400 || status === 413 || status === 422;

export async function runChain(
  chain: VcaModel[],
  messages: VcaChatMessage[],
  opts: ChainCallOptions,
  deps: ChainRunnerDeps,
): Promise<ModelReply> {
  const e = deps.env;
  const failures: string[] = [];
  // VERTAL_LLM_TURBO (desligado por padrão = nada abaixo muda a cadeia nem as mensagens).
  const turbo = llmTurboConfig(e);
  if (turbo.compactHistory) {
    const c = compactHistory(messages, turbo.compactKeep);
    if (c.savedChars > 0) {
      messages = c.messages;
      deps.log?.(`[vertal-code-ai] turbo compact -${c.savedChars} chars`);
    }
  }
  const inputTokens = estimateTokens(messages);
  if (turbo.gpuMinTokens > 0) {
    const d = dropSmallForGpu(chain, inputTokens, turbo);
    if (d.dropped) {
      chain = d.chain;
      failures.push(`vca-self-hosted-2:skip(turbo <${turbo.gpuMinTokens}tok)`);
    }
  }
  let cacheKey: string | null = null;
  if (turbo.cache && deps.turboCache) {
    try {
      cacheKey = await responseCacheKey({ chain, messages, json: opts.json, maxTokens: opts.maxTokens, effort: opts.effort });
      const hit = decodeCached(await deps.turboCache.get(cacheKey));
      if (hit) {
        deps.log?.(`[vertal-code-ai] turbo cache hit (${hit.label})`);
        // Resposta guardada: custo zero para a Vertal; rótulo Vertal próprio e classe "free" (não conta como GPU/pago).
        return { content: hit.content, label: "Vertal Cache", cost: "free", fellBack: false, usage: { inputTokens, outputTokens: 0, costUsd: 0 } };
      }
    } catch {
      cacheKey = null; // cache fora do ar = segue sem cache
    }
  }
  const fast = fastChainOn(e);
  // Só quem passa `health` (a edge function vertal-code-ai) usa a ordem por saúde; sem ele, a cadeia é a de antes.
  const health = deps.health ?? new Map<string, number>();
  if (deps.health && ownHealthSkipOn(e)) {
    const o = orderByOwnHealth(chain, health, Date.now(), ownHealthWindowMs(e));
    if (o.cold.length) {
      chain = o.chain;
      for (const m of o.cold) pingOwn(m, deps);
      failures.push(...o.cold.map((m) => `${m.id}:skip(cold→reserva)`));
    }
  }
  if (deps.latency && latencyOrderOn(e)) {
    const o = orderByLatency(chain, deps.latency, Date.now(), cloudPriorMs(e));
    if (o.slow.length) {
      chain = o.chain;
      // Continua quente como reserva (ping de 1 token, no máximo 1 por minuto por modelo).
      for (const x of o.slow) pingOwn(x.m, { ...deps, health });
      failures.push(...o.slow.map((x) => `${x.m.id}:skip(slow p50 ${x.p50}ms>${x.cloud}ms→reserva)`));
    }
  }
  for (let i = 0; i < chain.length; i++) {
    const m = fast ? fastOwnModel(chain[i]) : chain[i];
    let gotFirstToken = false;
    const left = opts.deadline - Date.now();
    if (left < 8_000) break;
    const budget = m.budget;
    let maxTokens = opts.maxTokens;
    const quotaWhy = deps.quota?.skipReason(m, inputTokens) ?? null;
    if (quotaWhy) {
      failures.push(`${m.id}:skip(quota ${quotaWhy})`);
      continue;
    }
    if (budget) {
      // LLM própria: só pedidos que cabem, com tempo, e sem comer o tempo da reserva.
      if ((deps.cooldown.get(m.id) ?? 0) > Date.now()) {
        failures.push(`${m.id}:cooldown`);
        continue;
      }
      const ownLeft = Math.min(budget.totalMs, left - FALLBACK_RESERVE_MS);
      if (!withinSelfHostedBudget(m, inputTokens, ownLeft)) {
        failures.push(`${m.id}:skip(${inputTokens}tok)`);
        continue;
      }
      maxTokens = selfHostedOutputTokens(m, inputTokens, opts.maxTokens);
      if (maxTokens <= 0) {
        failures.push(`${m.id}:skip(ctx ${inputTokens}tok)`);
        continue;
      }
    }
    const timeout = budget
      ? Math.min(budget.totalMs, left - FALLBACK_RESERVE_MS)
      : Math.min(left - 3_000, m.provider === "ollama" ? 240_000 : m.provider === "ollama_cloud" ? 120_000 : 90_000);
    const key = (e[m.keyEnv] ?? "").trim();
    const abort = new AbortController();
    const totalTimer = setTimeout(() => abort.abort(new DOMException("timeout", "TimeoutError")), timeout);
    let firstTimer: ReturnType<typeof setTimeout> | undefined;
    const armFirst = (ms: number) => {
      firstTimer = setTimeout(() => abort.abort(new DOMException("first token timeout", "TimeoutError")), ms);
    };
    const clearFirst = () => {
      if (firstTimer !== undefined) clearTimeout(firstTimer);
      firstTimer = undefined;
    };
    // GPU serverless: o relógio do 1º token começa no envio (a máquina pode estar subindo a frio).
    if (budget?.firstTokenFromStart) armFirst(Math.min(budget.firstTokenMs, timeout));
    const sentAt = Date.now();
    try {
      const reqBody = requestBody(m, messages, { effort: opts.effort, json: opts.json, maxTokens });
      const r = await deps.fetch(m.url, {
        method: "POST",
        signal: abort.signal,
        headers: {
          "Content-Type": "application/json",
          ...(key ? { Authorization: `Bearer ${key}` } : {}),
          ...(m.provider === "openrouter" ? { "HTTP-Referer": "https://vertal.dev", "X-Title": "VERTAL Code AI" } : {}),
        },
        body: JSON.stringify(m.provider === "openrouter" ? { ...reqBody, usage: { include: true } } : reqBody),
      });
      if (!r.ok) {
        failures.push(`${m.id}:${r.status}`);
        if (deps.quota) {
          // Lê um pedaço do erro só para entender cota (diária/por minuto); nunca vai para o usuário.
          const errorText = [429, 402, 403].includes(r.status) ? await r.text().then((t) => t.slice(0, 4_000)).catch(() => "") : "";
          deps.quota.record(m, { status: r.status, headers: r.headers, errorText });
        }
        await r.body?.cancel().catch(() => {});
        if (budget && !requestScoped(r.status)) deps.cooldown.set(m.id, Date.now() + SELF_HOSTED_COOLDOWN_MS);
        if (budget && !requestScoped(r.status)) health.delete(m.id);
        if (budget || shouldFallback(r.status)) continue;
        break;
      }
      let content: unknown;
      let usage: unknown = {};
      if (reqBody.stream === true && r.body) {
        // Sem "desde o envio": o relógio do 1º token começa agora, na chegada dos cabeçalhos (como antes).
        if (budget && !budget.firstTokenFromStart) armFirst(budget.firstTokenMs);
        else if (!budget) armFirst(timeout);
        content = await readStream(r, () => {
          gotFirstToken = true;
          clearFirst();
        });
      } else {
        const d = await r.json();
        content = d?.choices?.[0]?.message?.content;
        usage = d?.usage ?? {};
      }
      clearFirst();
      if (typeof content !== "string" || !content.trim()) {
        failures.push(`${m.id}:empty`);
        continue;
      }
      // LLM própria: se não entregou o JSON pedido, a reserva tenta (sem gastar um turno).
      if (budget && opts.json && parseVcaTurn(content).retry) {
        failures.push(`${m.id}:bad_json`);
        continue;
      }
      const u = usage as { prompt_tokens?: number; completion_tokens?: number; cost?: number };
      const costUsd = typeof u.cost === "number"
        ? u.cost
        : estimateCostUsd(m, u.prompt_tokens ?? inputTokens, u.completion_tokens ?? Math.ceil(content.length / 3.5));
      deps.quota?.record(m, {
        status: r.status,
        headers: r.headers,
        inputTokens: u.prompt_tokens ?? inputTokens,
        outputTokens: u.completion_tokens ?? Math.ceil(content.length / 3.5),
        costUsd,
      });
      deps.log?.(
        `[vertal-code-ai] ok ${m.id} (${m.provider}/${m.model}) in=${inputTokens} tokens=${JSON.stringify(usage)} ` +
          `cost_usd=${costUsd.toFixed(6)} retail_credits=${retailCredits(costUsd)} (cobrança desligada)` +
          (failures.length ? ` after=${failures.join(",")}` : ""),
      );
      if (budget) health.set(m.id, Date.now());
      if (deps.latency && (budget || m.provider === "ollama_cloud" || m.provider === "cerebras")) recordLatency(deps.latency, m.id, Date.now() - sentAt);
      const info = publicModelInfo(m);
      if (cacheKey && deps.turboCache) {
        const store = deps.turboCache.set(cacheKey, encodeCached({ content, label: info.label, cost: info.cost }), turbo.cacheTtlS).catch(() => {});
        if (deps.defer) deps.defer(store);
      }
      return {
        content,
        label: info.label,
        cost: info.cost,
        fellBack: failures.some((f) => !f.includes(":skip(")),
        // Uso desta chamada (só para a Data Library, desligada por padrão; não muda roteamento nem cobrança).
        usage: { inputTokens: u.prompt_tokens ?? inputTokens, outputTokens: u.completion_tokens ?? Math.ceil(content.length / 3.5), costUsd },
      };
    } catch (err) {
      failures.push(`${m.id}:${err instanceof Error ? err.name : "err"}`);
      // Cadeia rápida: GPU serverless sem 1º token = subindo a frio; espera curta em vez do castigo de 60 s.
      const warming = fast && m.id === "vca-self-hosted-2" && !gotFirstToken;
      if (budget) deps.cooldown.set(m.id, Date.now() + (warming ? FAST_GPU_WARMING_MS : SELF_HOSTED_COOLDOWN_MS));
      if (budget) health.delete(m.id);
    } finally {
      clearFirst();
      clearTimeout(totalTimer);
    }
  }
  deps.warn?.(`[vertal-code-ai] chain failed: ${failures.join(",")}`);
  throw new Error("vca_all_models_failed");
}
