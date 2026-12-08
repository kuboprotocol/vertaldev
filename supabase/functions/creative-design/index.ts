// Estúdio de Design (Painel Criativo). Níveis e custos espelham src/config/designPricing.ts;
// src/config/__tests__/designPricing.test.ts falha se as duas tabelas divergirem.
import { corsHeaders } from "../_shared/cors.ts";
import { getUser, deductCredits, recordAsset, sanitizeError, supaAdmin, withRefundOnFailure } from "../_shared/creative.ts";
import { hostCreativeImage } from "../_shared/creativeImageGen.ts";
import { z } from "npm:zod@3";

const TIERS = {
  simple: { credits: 1, variants: 1 },
  premium: { credits: 2, variants: 2 },
} as const;

const FORMATS = {
  post: "quadrado 1:1 para post de rede social",
  story: "vertical 9:16 para story",
  banner: "horizontal 16:9 para banner ou capa",
  poster: "retrato 4:5 para cartaz",
} as const;

const TIER_DIRECTIVES: Record<keyof typeof TIERS, string> = {
  simple: "Layout limpo e legível, uma ideia central.",
  premium:
    "Direção de arte de agência: composição equilibrada, hierarquia tipográfica clara, paleta de no máximo três cores, iluminação e profundidade cinematográficas, grid rigoroso, acabamento de marca premium. Sem clip-art, sem elementos genéricos, sem marca d'água.",
};

// A arte escrevia os textos em inglês ("APP LAUNCH", "COMING SOON") mesmo com o pedido em português.
const TEXT_LANGUAGE_DIRECTIVE =
  "Todo texto escrito na arte (títulos, chamadas, botões) deve estar no mesmo idioma do pedido do cliente, sem traduzir para outro idioma e sem inventar frases em outro idioma; nomes de marca ficam como estão. Use pouco texto (um título curto e no máximo uma chamada curta), com cada palavra escrita com a grafia correta; não invente frases extras.";

const VARIATION_ANGLES = [
  "composição central minimalista",
  "composição editorial assimétrica",
  "imagem de fundo com destaque tipográfico",
  "composição tipográfica dominante",
];

const IMAGE_MODEL = "google/gemini-2.5-flash-image";

const InputSchema = z.object({
  prompt: z.string().trim().min(3).max(1000),
  format: z.enum(["post", "story", "banner", "poster"]),
  tier: z.enum(["simple", "premium"]),
});

Deno.serve(withRefundOnFailure(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const user = await getUser(req.headers.get("Authorization"));
  if (!user) return j(401, { error: "Unauthorized" });

  const parsed = InputSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return j(400, { error: "invalid_input" });
  const { prompt, format, tier } = parsed.data;
  const { credits, variants } = TIERS[tier];

  const OR = Deno.env.get("OPENROUTER_API_KEY");
  if (!OR) return j(503, { error: "image_provider_unavailable" });

  const idempotencyKey = req.headers.get("X-Idempotency-Key") ?? undefined;
  try {
    // Cobra antes de gerar. Qualquer resposta não-2xx devolve os créditos (withRefundOnFailure).
    const ded = await deductCredits(user.id, credits, "creative_design", { tier, format, variants }, user.email, idempotencyKey);
    if (!ded.ok) return j(ded.status ?? 402, { error: ded.error });

    const angles = VARIATION_ANGLES.slice(0, variants);
    const outputs = await Promise.all(
      angles.map((angle, i) => generateVariant(OR, buildPrompt(prompt, format, tier, angle, i, variants))),
    );
    const generated = outputs.filter((url): url is string => url !== null);
    // Guarda cada variação em public-assets/<user>/design/ (link curto e durável). Antes a resposta e o
    // histórico levavam um data URL de megabytes, e o insert em creative_assets era recusado pelo CHECK
    // (tool "design" fora da lista) — o design nunca aparecia em "Meus arquivos".
    const bucket = supaAdmin().storage.from("public-assets");
    const urls = await Promise.all(
      generated.map(async (url) => (await hostCreativeImage(bucket, url, { userId: user.id, folder: "design" })) ?? url),
    );
    if (urls.length === 0) {
      console.warn("[creative-design] every variant failed", { tier, format, variants });
      return j(502, { error: "design_generation_failed" });
    }

    const images: { url: string; asset_id: string | null }[] = [];
    for (const [i, url] of urls.entries()) {
      const assetId = await recordAsset(user.id, {
        tool: "design",
        prompt,
        output_url: url.startsWith("data:") ? undefined : url,
        // O lote inteiro é cobrado uma vez: o custo fica no primeiro asset.
        credits_spent: i === 0 ? credits : 0,
        metadata: { tier, format, variant: i + 1, variants, provider: "openrouter_gemini" },
      });
      images.push({ url, asset_id: assetId ?? null });
    }

    return j(200, {
      ok: true,
      tier,
      format,
      credits_spent: credits,
      images,
      failed_variants: variants - urls.length,
    });
  } catch (e) {
    console.error("[creative-design] error:", e);
    return j(500, { error: sanitizeError(e) });
  }
}));

function buildPrompt(
  prompt: string,
  format: keyof typeof FORMATS,
  tier: keyof typeof TIERS,
  angle: string,
  index: number,
  variants: number,
): string {
  return [
    `Crie um design profissional ${FORMATS[format]}.`,
    `Pedido do cliente: "${prompt}".`,
    TIER_DIRECTIVES[tier],
    TEXT_LANGUAGE_DIRECTIVE,
    variants > 1 ? `Variação ${index + 1} de ${variants}: ${angle}.` : "",
  ].filter(Boolean).join(" ");
}

/**
 * Uma variação. Devolve a URL (ou data URL) da imagem, ou null se não sair imagem.
 * Tenta de novo uma vez quando o OpenRouter responde com sucesso mas sem imagem (falha intermitente).
 * Erros HTTP e exceções não são repetidos.
 */
async function generateVariant(apiKey: string, text: string): Promise<string | null> {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const result = await requestImage(apiKey, text, attempt);
    if (result.kind === "image") return result.url;
    if (result.kind === "error") return null;
  }
  return null;
}

type ImageResult = { kind: "image"; url: string } | { kind: "empty" } | { kind: "error" };

async function requestImage(apiKey: string, text: string, attempt: number): Promise<ImageResult> {
  try {
    const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://vertal.dev",
        "X-Title": "KUBO Vibe",
      },
      body: JSON.stringify({
        model: IMAGE_MODEL,
        messages: [{ role: "user", content: text }],
        modalities: ["image", "text"],
      }),
    });
    const data = await r.json();
    if (!r.ok) {
      console.warn("[creative-design] openrouter failed:", { attempt, status: r.status, message: data?.error?.message });
      return { kind: "error" };
    }
    const choice = data?.choices?.[0];
    const url: string | undefined = choice?.message?.images?.[0]?.image_url?.url;
    if (url) return { kind: "image", url };
    // Sem imagem: registra o motivo (sem dados do usuário além de um trecho curto da resposta).
    console.warn("[creative-design] openrouter returned no image:", {
      attempt,
      finish_reason: choice?.finish_reason ?? null,
      has_images_field: Array.isArray(choice?.message?.images),
      content: typeof choice?.message?.content === "string" ? choice.message.content.slice(0, 200) : null,
    });
    return { kind: "empty" };
  } catch (e) {
    console.warn("[creative-design] variant error:", { attempt, error: String(e).slice(0, 200) });
    return { kind: "error" };
  }
}

function j(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
