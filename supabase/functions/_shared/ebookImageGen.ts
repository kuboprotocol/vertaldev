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
import { expandVcaEnv, extractOwnImage, imageModels, ownImageRequestBody, type VcaEnv } from "./vertalCodeAi/router.ts";
import { generateChatImage } from "./chatImage.ts";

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
): Promise<EbookImageOutcome> {
  const env = expandVcaEnv(rawEnv);
  const fails: string[] = [];

  // 1) GPU própria (Vertal Imagem · Própria), se configurada.
  const own = imageModels(env).find((m) => m.provider === "own");
  if (own?.url) {
    const t0 = Date.now();
    try {
      const r = await fetchImpl(`${own.url}/generate`, {
        method: "POST",
        headers: { Authorization: `Bearer ${(env[own.keyEnv ?? ""] ?? "").trim()}`, "Content-Type": "application/json" },
        signal: timeoutSignal(ebookOwnTimeoutMs(env)),
        body: JSON.stringify({ ...ownImageRequestBody(prompt), ...ebookOwnSize(kind) }),
      });
      if (!r.ok) {
        fails.push(`own:${r.status}`);
        await r.body?.cancel().catch(() => {});
      } else {
        const img = extractOwnImage(await r.json().catch(() => null));
        if (img) return { image: { url: img, provider: "own", model: own.model, ms: Date.now() - t0 }, fails };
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
    const t0 = Date.now();
    const g = await generateChatImage({ prompt, apiKey: orKey, fetchImpl });
    if (g.ok) return { image: { url: g.url, provider: "openrouter", model: g.model, ms: Date.now() - t0 }, fails };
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
