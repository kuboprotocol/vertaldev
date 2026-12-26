// Geração de imagem do Vertal Ebook Engine (capa e ilustrações de capítulo).
//
// Módulo puro (sem APIs do Deno nem do DOM): `_shared/ebookAi.ts` usa este código e o Vitest
// testa exatamente o que roda em produção.
//
// Por que existe (2026-12): até aqui a capa só era gerada pelo gateway da Lovable e, sem a
// chave LOVABLE_API_KEY (o projeto está no limite de 100 segredos), o ebook saía sem capa e
// "Nova capa com IA" respondia 503. Ordem agora:
//   1. Modelo próprio do Vertal Imagem (FLUX.1-schnell na GPU Modal), o mesmo endpoint e os mesmos
//      helpers do VERTAL Code AI (imageModels / ownImageRequestBody / extractOwnImage), com o mesmo
//      teto de partida a frio (VERTAL_OWN_IMAGE_TIMEOUT_MS, padrão 70 s).
//   2. Nano Banana via OpenRouter (generateChatImage, o mesmo do Vertal Chat).
//   3. Lovable, só se LOVABLE_API_KEY existir.
// Nada aqui muda o roteamento do Vertal Imagem, do chat ou do código.
//
// Partida a frio (2026-12-01): o FLUX leva ~96 s para subir do zero (scale-to-zero), então com o teto de
// 70 s do Vertal Imagem o ebook sempre caía para o Nano Banana. O ebook agora (a) acorda a GPU logo no
// início do pedido (ebookWarmOwnImage, sem esperar) e (b) usa um teto PRÓPRIO, calculado a partir do prazo
// do pedido (ebookOwnBudgetMs), sem mexer no VERTAL_OWN_IMAGE_TIMEOUT_MS nem nos helpers do roteador.
import { expandVcaEnv, extractOwnImage, imageModels, ownImageRequestBody, type VcaEnv } from "./vertalCodeAi/router.ts";
import { CHAT_IMAGE_LIMITS, generateChatImage } from "./chatImage.ts";

export type EbookImageKind = "cover" | "illustration";

export type EbookImageResult = {
  /** data: URL ou https: da imagem gerada. */
  url: string;
  /** "own" = GPU própria (FLUX), "openrouter" = Nano Banana via OpenRouter, "lovable" = gateway Lovable. */
  provider: "own" | "openrouter" | "lovable";
  model: string;
  ms: number;
};

export type EbookImageOutcome = { image: EbookImageResult | null; fails: string[] };

/** Formato pedido à GPU própria: capa retrato ~2:3, ilustração paisagem ~16:9 (múltiplos de 16, máx. 1024). */
export function ebookOwnSize(kind: EbookImageKind): { width: number; height: number } {
  return kind === "cover" ? { width: 688, height: 1024 } : { width: 1024, height: 576 };
}

/** Teto da partida a frio da GPU própria: o mesmo do Vertal Imagem (VERTAL_OWN_IMAGE_TIMEOUT_MS ou 70 s). */
export function ebookOwnTimeoutMs(env: VcaEnv): number {
  return Number(env.VERTAL_OWN_IMAGE_TIMEOUT_MS) || 70_000;
}

/**
 * Prazo de um pedido de edge function no Supabase: "Request idle timeout: 150s" (vale para todos os planos;
 * passou disso, 504). https://supabase.com/docs/guides/functions/limits
 */
export const EBOOK_REQUEST_BUDGET_MS = 150_000;
/** Reserva para o fallback (Nano Banana ~20 s) + hospedar a imagem no bucket + responder. */
export const EBOOK_FALLBACK_RESERVE_MS = 30_000;
/** Teto do ebook para a GPU própria (cobre a partida a frio de ~96 s). */
export const EBOOK_OWN_MAX_TIMEOUT_MS = 110_000;
/** Piso: com a GPU já aquecida (pré-aquecimento) a capa sai em poucos segundos. */
export const EBOOK_OWN_MIN_TIMEOUT_MS = 15_000;

/**
 * Teto da GPU própria para um pedido de ebook que começou há `elapsedMs`: o maior valor (até 110 s) que ainda
 * deixa a reserva do fallback dentro do prazo de 150 s. Editor ("Nova capa com IA", ~1 s decorrido) → 110 s;
 * criação depois de gerar o texto → o que sobrar (a GPU já foi acordada no início, então basta pouco).
 */
export function ebookOwnBudgetMs(elapsedMs: number): number {
  const left = EBOOK_REQUEST_BUDGET_MS - EBOOK_FALLBACK_RESERVE_MS - Math.max(0, elapsedMs || 0);
  return Math.max(EBOOK_OWN_MIN_TIMEOUT_MS, Math.min(EBOOK_OWN_MAX_TIMEOUT_MS, left));
}

/**
 * Acorda a GPU própria (GET /health) sem bloquear quem chamou: devolve a promessa, que nunca lança.
 * Não aborta cedo de propósito: cancelar o pedido antes do container subir pode cancelar a própria partida
 * no Modal. Quem chama não espera (ou registra no EdgeRuntime.waitUntil). Só GPU, sem custo de geração.
 */
export function ebookWarmOwnImage(
  rawEnv: VcaEnv,
  fetchImpl: typeof fetch = fetch,
  timeoutMs: number = EBOOK_OWN_MAX_TIMEOUT_MS,
): Promise<string> {
  try {
    const env = expandVcaEnv(rawEnv);
    const own = imageModels(env).find((m) => m.provider === "own");
    if (!own?.url) return Promise.resolve("not_configured");
    return fetchImpl(`${own.url}/health`, {
      method: "GET",
      headers: { Authorization: `Bearer ${(env[own.keyEnv ?? ""] ?? "").trim()}` },
      signal: timeoutSignal(timeoutMs),
    })
      .then(async (r) => {
        await r.body?.cancel().catch(() => {});
        return r.ok ? "warm" : `http_${r.status}`;
      })
      .catch((e) => (e instanceof Error ? e.name : "err"));
  } catch {
    return Promise.resolve("err");
  }
}

export type EbookImageOptions = {
  /**
   * Prazo absoluto do pedido (epoch ms) para caber no limite de 150 s. Com ele, o teto da GPU própria vem de
   * ebookOwnBudgetMs e o fallback faz 1 tentativa só quando não cabem 2. Sem ele: teto do Vertal Imagem (70 s).
   */
  startedAt?: number;
  now?: () => number;
  /** Tamanho pedido à GPU própria (outros painéis criativos, ex. quadrado 1024). Padrão: o do ebook por `kind`. */
  ownSize?: { width: number; height: number };
  /** Teto extra da GPU própria (ms), para painéis que não podem esperar a partida a frio inteira. */
  maxOwnMs?: number;
  /** IMAGE_ASPECT: proporção para o fallback Nano Banana (OpenRouter image_config). */
  aspectRatio?: string;
};

function timeoutSignal(ms: number): AbortSignal | undefined {
  const AS = (globalThis as { AbortSignal?: { timeout?: (ms: number) => AbortSignal } }).AbortSignal;
  try {
    return typeof AS?.timeout === "function" ? AS.timeout(ms) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Gera a imagem do ebook. Nunca lança. `rawEnv` = variáveis do ambiente (o VERTAL_GPU_CONFIG é expandido aqui,
 * do mesmo jeito que o VERTAL Code AI faz).
 */
export async function generateEbookImage(
  prompt: string,
  kind: EbookImageKind,
  rawEnv: VcaEnv,
  fetchImpl: typeof fetch = fetch,
  opts: EbookImageOptions = {},
): Promise<EbookImageOutcome> {
  const env = expandVcaEnv(rawEnv);
  const fails: string[] = [];
  const now = opts.now ?? Date.now;
  const hasDeadline = typeof opts.startedAt === "number";
  const elapsed = () => (hasDeadline ? now() - (opts.startedAt as number) : 0);
  const baseOwnTimeout = hasDeadline ? ebookOwnBudgetMs(elapsed()) : ebookOwnTimeoutMs(env);
  const ownTimeout = opts.maxOwnMs && opts.maxOwnMs > 0 ? Math.min(baseOwnTimeout, opts.maxOwnMs) : baseOwnTimeout;

  // 1) GPU própria (Vertal Imagem · Própria), se configurada.
  const own = imageModels(env).find((m) => m.provider === "own");
  if (own?.url) {
    const t0 = now();
    try {
      const r = await fetchImpl(`${own.url}/generate`, {
        method: "POST",
        headers: { Authorization: `Bearer ${(env[own.keyEnv ?? ""] ?? "").trim()}`, "Content-Type": "application/json" },
        signal: timeoutSignal(ownTimeout),
        body: JSON.stringify({ ...ownImageRequestBody(prompt), ...(opts.ownSize ?? ebookOwnSize(kind)) }),
      });
      if (!r.ok) {
        fails.push(`own:${r.status}`);
        await r.body?.cancel().catch(() => {});
      } else {
        const img = extractOwnImage(await r.json().catch(() => null));
        if (img) return { image: { url: img, provider: "own", model: own.model, ms: now() - t0 }, fails };
        fails.push("own:no_image");
      }
    } catch (e) {
      fails.push(`own:${e instanceof Error ? e.name : "err"}`);
    }
  } else {
    fails.push("own:not_configured");
  }

  // 2) Nano Banana via OpenRouter (o mesmo do Vertal Chat).
  const orKey = (env.OPENROUTER_API_KEY ?? "").trim();
  if (orKey) {
    const t0 = now();
    // Dentro do prazo do pedido: 2 tentativas (padrão) só se couberem; senão 1.
    const attempts = hasDeadline && EBOOK_REQUEST_BUDGET_MS - elapsed() < 2 * CHAT_IMAGE_LIMITS.timeoutMs + 5_000 ? 1 : undefined;
    const g = await generateChatImage({ prompt, apiKey: orKey, fetchImpl, attempts, aspectRatio: opts.aspectRatio });
    if (g.ok) return { image: { url: g.url, provider: "openrouter", model: g.model, ms: now() - t0 }, fails };
    fails.push(`openrouter:${g.detail ?? g.error}`);
  } else {
    fails.push("openrouter:no_key");
  }

  // 3) Lovable, só se a chave existir.
  const lk = (env.LOVABLE_API_KEY ?? "").trim();
  if (lk) {
    const t0 = Date.now();
    try {
      const r = await fetchImpl("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${lk}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: "google/gemini-2.5-flash-image",
          messages: [{ role: "user", content: prompt }],
          modalities: ["image", "text"],
        }),
      });
      const d = await r.json().catch(() => null);
      const url: unknown = d?.choices?.[0]?.message?.images?.[0]?.image_url?.url;
      if (typeof url === "string" && url) {
        return { image: { url, provider: "lovable", model: "google/gemini-2.5-flash-image", ms: Date.now() - t0 }, fails };
      }
      fails.push(`lovable:${r.ok ? "no_image" : r.status}`);
    } catch (e) {
      fails.push(`lovable:${e instanceof Error ? e.name : "err"}`);
    }
  }

  return { image: null, fails };
}
