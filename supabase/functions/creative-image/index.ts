// Imagem (reexecução do histórico "Nano Banana" no Painel Criativo).
// 2026-12-07: antes só usava o gateway da Lovable (sem chave em produção → sempre 503). Agora: GPU própria
// (FLUX) → Nano Banana via OpenRouter, imagem guardada em public-assets/<user>/chat/.
import { corsHeaders } from "../_shared/cors.ts";
import { getUser, deductCredits, recordAsset, sanitizeError, supaAdmin, withRefundOnFailure } from "../_shared/creative.ts";
import { aspectFromSize, generateCreativeImage, hostCreativeImage, imageAspectAllowed, shapeFromSize } from "../_shared/creativeImageGen.ts";

const COST = 1;

Deno.serve(withRefundOnFailure(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const user = await getUser(req.headers.get("Authorization"));
  if (!user) return j(401, { error: "Unauthorized" });

  const idempotencyKey = req.headers.get("X-Idempotency-Key") ?? undefined;
  try {
    const startedAt = Date.now();
    const { prompt, size, style } = await req.json();
    if (!prompt || typeof prompt !== "string") return j(400, { error: "prompt required" });

    const ded = await deductCredits(user.id, COST, "creative_image", { prompt }, user.email, idempotencyKey);
    if (!ded.ok) return j((ded as any).status ?? 402, { error: ded.error });

    const text = style ? `${prompt} | Style: ${style}` : prompt;
    const { image, fails } = await generateCreativeImage(text, Deno.env.toObject(), { shape: shapeFromSize(size), startedAt, ...(imageAspectAllowed(Deno.env.toObject(), user.id) ? { aspect: aspectFromSize(size) } : {}) });
    if (!image) {
      console.warn("[creative-image] no image:", fails.join(", "));
      return j(502, { error: "image_generation_failed" });
    }
    const hosted = await hostCreativeImage(supaAdmin().storage.from("public-assets"), image.url, { userId: user.id, folder: "chat" });
    const imageUrl = hosted ?? image.url;
    const engine = image.provider === "own" ? "vertal" : image.provider;
    const assetId = await recordAsset(user.id, {
      tool: "nano_banana", prompt,
      output_url: imageUrl.startsWith("data:") ? undefined : imageUrl,
      credits_spent: ded.charged === true ? COST : 0,
      metadata: { size: size ?? "1024x1024", engine, model: image.model },
    });
    return j(200, { ok: true, image_url: imageUrl, asset_id: assetId, engine });
  } catch (e) {
    console.error("[creative-image] error:", e);
    return j(500, { error: sanitizeError(e) });
  }
}));

function j(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}
