// MEDIA_V2 · imagem dos chats (Vertal Chat, LOUCA, Vibe Code) pelo creative-router `tool:"image"`, fora do motor
// (o creative-router só ganha 2 linhas com o marcador: import + despacho). Proporção (1:1, 9:16, 16:9…), foto de
// referência para editar/variar e melhoria automática do pedido no idioma do usuário. Mesmo preço de antes; falha
// → 502/503 e o withRefundOnFailure do creative-router devolve o crédito.
import { generateChatImage } from "../chatImage.ts";
import { runGateway } from "../aiGateway.ts";
import { recordAsset, sanitizeError, supaAdmin } from "../creative.ts";
import { corsHeaders } from "../cors.ts";
import { stripEngineMeta } from "../vertalPersonaV21.ts";
import { decodeImageDataUrl } from "../chatImage.ts";
export { mediaV2Allowed } from "./mediaV2.ts";
import {
  acceptEnhanced, aspectFromPrompt, buildEnhanceMessages, detectMediaLang, normalizeAspect, sanitizeReferenceImage,
} from "./mediaV2.ts";

// deno-lint-ignore no-explicit-any
type Loose = any;

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

/** Sobe a imagem gerada para public-assets/<user>/chat/ (igual ao caminho de sempre). Null se falhar. */
async function rehost(url: string, userId: string): Promise<string | null> {
  try {
    let file = decodeImageDataUrl(url);
    if (!file) {
      const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
      const type = r.headers.get("content-type") ?? "";
      if (!r.ok || !type.startsWith("image/")) return null;
      const ext = type.includes("jpeg") ? "jpg" : type.includes("webp") ? "webp" : "png";
      file = { type, ext, bytes: new Uint8Array(await r.arrayBuffer()) };
    }
    const path = `${userId}/chat/${crypto.randomUUID()}.${file.ext}`;
    const storage = supaAdmin().storage.from("public-assets");
    const { error } = await storage.upload(path, file.bytes, { contentType: file.type, upsert: false });
    if (error) return null;
    return storage.getPublicUrl(path).data.publicUrl;
  } catch (e) {
    console.warn("[media_v2] rehost error:", sanitizeError(e));
    return null;
  }
}

export async function handleImageV2(userId: string, prompt: string, metadata: Loose, cost?: number, whiteLabel = false): Promise<Response> {
  const original = String(prompt ?? "").trim();
  const reference = metadata?.reference_image == null ? null : sanitizeReferenceImage(metadata.reference_image);
  if (metadata?.reference_image != null && !reference) return json(400, { error: "invalid_reference" });
  const aspect = normalizeAspect(metadata?.aspect) ?? aspectFromPrompt(original);
  const lang = detectMediaLang(original, typeof metadata?.lang === "string" ? metadata.lang : null);
  let used = original;
  if (metadata?.enhance !== false && original.length >= 3) {
    try {
      const out = await Promise.race([
        runGateway({ messages: buildEnhanceMessages(original, reference ? "edit" : "image", lang), kind: "marketing", tier: "flash", temperature: 0.5, maxTokens: 220, noCache: true }),
        new Promise<null>((r) => setTimeout(() => r(null), 8_000)),
      ]);
      used = acceptEnhanced(original, (out as Loose)?.content);
    } catch (e) {
      console.warn("[media_v2] enhance skipped:", sanitizeError(e));
    }
  }
  const gen = await generateChatImage({
    prompt: used,
    apiKey: Deno.env.get("OPENROUTER_API_KEY"),
    ...(aspect ? { aspectRatio: aspect } : {}),
    ...(reference ? { referenceImages: [reference] } : {}),
  });
  if (!gen.ok) {
    console.warn("[media_v2] image failed:", { error: gen.error, detail: gen.detail, attempts: gen.attempts, ref: !!reference });
    return json(gen.error === "image_provider_unavailable" ? 503 : 502, { error: gen.error });
  }
  const imageUrl = (await rehost(gen.url, userId)) ?? gen.url;
  const source = typeof metadata?.source === "string" ? metadata.source.slice(0, 40) : undefined;
  const assetId = await recordAsset(userId, {
    tool: "nano_banana",
    prompt: original.slice(0, 1000),
    output_url: imageUrl.startsWith("data:") ? undefined : imageUrl,
    credits_spent: cost ?? 1,
    metadata: { engine: "openrouter", model: gen.model, attempts: gen.attempts, media_v2: true, aspect: aspect ?? "1:1", edited: !!reference, prompt_used: used.slice(0, 1000), lang, ...(source ? { source } : {}) },
  }).catch((e) => { console.error(e); return undefined; });
  return json(200, stripEngineMeta({
    ok: true, image_url: imageUrl, engine: "openrouter", model: gen.model,
    media_v2: true, asset_id: assetId ?? null, aspect: aspect ?? "1:1", prompt_used: used, enhanced: used !== original, edited: !!reference, lang,
  }, whiteLabel));
}
