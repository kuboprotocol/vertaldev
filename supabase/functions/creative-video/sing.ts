// Vertal Cantar (VERTAL_SING) dentro do Vertal Dev (Vertal Chat "crie um desenho cantando"): ações do creative-video.
//   POST {mode:"sing", lyrics, character?, style?, language?, seconds?, image_url?}  → cobra o teto, envia, asset "processing"
//   POST {mode:"sing", action:"status", asset_id}                                   → acompanha; pronto: MP4 público,
//        devolve a diferença entre o teto e o preço real; falhou/expirou: devolve tudo.
// Preço = regra de sempre do varejo (cobrança v2): max(custo real medido, piso "video") × 1,69, em créditos inteiros.
// Regras puras em ../_shared/singing/singCore.ts; motor = app Modal "vertal-avatar" com `song`.
import { deductCredits, keepCharges, recordAsset, refundCharge, supaAdmin } from "../_shared/creative.ts";
import { corsHeaders } from "../_shared/cors.ts";
import { isOwnStorageUrl } from "../_shared/publicAssets.ts";
import { generateCreativeImage, hostCreativeImage } from "../_shared/creativeImageGen.ts";
import { detectSpeechLanguage } from "../_shared/voiceClone.ts";
import { avatarOwnEngine } from "../_shared/avatarOwn.ts";
import { expandBillingEnv, loadBilling, priceRequest } from "../_shared/vertalCodeAi/billing.ts";
import {
  VERTAL_SING_LIMITS, cleanSingLyrics, cleanSingText, loadVertalSingCost, parseSingSeconds, vertalSingCartoonPrompt, vertalSingCostUsd,
  vertalSingDefaultLyrics, vertalSingErrorCode, vertalSingLang, vertalSingLanguage, vertalSingMaxPerHour, vertalSingStageMessage,
  vertalSingStyle, vertalSingWorstCostUsd,
} from "../_shared/singing/singCore.ts";
import { fetchVertalSingVideo, submitVertalSing, vertalSingStatus } from "../_shared/singing/singEngine.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
type Env = Record<string, string | undefined>;
const truthy = (v?: string) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());

function j(s: number, b: unknown) {
  return new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

interface SingMeta {
  mode: "sing";
  /** "own_sing": o status do Avatar (engine "own") nunca pega este asset. */
  engine: "own_sing";
  job_id: string;
  source: "photo" | "generated";
  image_url: string;
  lyrics: string;
  style: string;
  language: string;
  seconds: number;
  lang: "pt" | "en" | "es";
  held_credits: number;
  charge: { credits: number; charged: boolean; key: string | null };
  submitted_at: string;
  stage?: string | null;
  video_url?: string;
  cost_usd?: number;
  price_credits?: number;
  adjust_refund?: number;
  gpu_s?: number;
  music_gpu_s?: number;
  error?: string;
  refunded?: boolean;
}

/** Créditos inteiros do varejo para um custo (regra v2, sempre para cima: o débito é em créditos inteiros). */
export function singRetailCredits(env: Env, costUsd: number): number {
  const p = priceRequest(loadBilling(expandBillingEnv(env).VERTAL_BILLING_CONFIG).config, { channel: "retail", kind: "video", costUsd });
  return p.ok ? Math.max(1, Math.ceil(p.credits - 1e-9)) : 0;
}

export async function vertalSingSubmit(user: { id: string; email?: string | null }, body: Record<string, unknown>, idem: string | undefined, env: Env): Promise<Response> {
  const engine = avatarOwnEngine(env);
  if (!engine) return j(503, { error: "sing_unavailable" });
  const admin = supaAdmin();
  const supaUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const lang = vertalSingLang(body.lang);
  const character = cleanSingText(body.character ?? body.prompt, VERTAL_SING_LIMITS.maxCharacterChars);
  const detected = detectSpeechLanguage(`${cleanSingLyrics(body.lyrics)} ${character}`);
  const language = vertalSingLanguage(body.language, detected ?? (lang === "pt" ? "pt" : lang));
  let lyrics = cleanSingLyrics(body.lyrics);
  if (lyrics.length < 4) lyrics = vertalSingDefaultLyrics(language === "en" || language === "es" ? language : "pt", character);
  const seconds = parseSingSeconds(body.seconds);
  let imageUrl: string | null = null;
  if (body.image_url !== undefined && body.image_url !== null && body.image_url !== "") {
    if (typeof body.image_url !== "string" || !isOwnStorageUrl(body.image_url, supaUrl, user.id)) return j(400, { error: "invalid_image_url" });
    imageUrl = body.image_url;
  }

  // Limite por conta: N trabalhos por hora (a GPU é uma só; o teto mensal do Modal não sobe).
  try {
    const { data: n } = await admin.rpc("bump_rate_limit", { _bucket: `vertal_sing_chat:${user.id}`, _user: user.id, _window_seconds: 3600 });
    if (typeof n === "number" && n > vertalSingMaxPerHour(env)) return j(429, { error: "sing_rate_limited" });
  } catch { /* sem a RPC, segue com o limite por minuto do deductCredits */ }

  // Cobra o teto (pior caso) agora; quando fica pronto, devolve a diferença para o preço real.
  const cost = loadVertalSingCost(env);
  const held = singRetailCredits(env, vertalSingWorstCostUsd(cost, seconds, !imageUrl));
  const d = await deductCredits(user.id, held, "creative_sing_video", { seconds, engine: "own", source: imageUrl ? "photo" : "generated" }, user.email, idem ?? null, {
    rateLimit: true, chargeAdmins: truthy(env.VERTAL_SING_CHARGE_ADMINS),
  });
  if (!d.ok) return j((d as Loose).status ?? 402, { error: (d as Loose).error === "duplicate_request" ? "duplicate_request" : "insufficient_credits" });
  const ch = { credits: held, charged: d.charged === true, key: (d as Loose).key ?? null };

  // Sem foto: o personagem é desenhado pela Vertal Imagem (FLUX próprio → reserva), em public-assets/<user>/sing/.
  let source: "photo" | "generated" = "photo";
  if (!imageUrl) {
    source = "generated";
    const { image, fails } = await generateCreativeImage(vertalSingCartoonPrompt(character), Deno.env.toObject(), { shape: "portrait", maxOwnMs: 75_000 });
    if (image) imageUrl = await hostCreativeImage(admin.storage.from("public-assets"), image.url, { userId: user.id, folder: "sing" });
    if (!imageUrl) {
      console.warn("[creative-video/sing] character failed:", (fails ?? []).join(", "));
      return j(502, { error: "character_failed" }); // withRefundOnFailure devolve
    }
  }

  const sub = await submitVertalSing(engine, { imageUrl, lyrics, style: vertalSingStyle(body.style), language, seconds });
  if ("error" in sub) {
    console.error("[creative-video/sing] submit failed", sub.status, sub.error);
    return j(502, { error: "sing_submit_failed" }); // withRefundOnFailure devolve
  }
  const meta: SingMeta = {
    mode: "sing", engine: "own_sing", job_id: sub.id, source, image_url: imageUrl, lyrics, style: vertalSingStyle(body.style), language, seconds, lang,
    held_credits: held, charge: ch, submitted_at: new Date().toISOString(), stage: null,
  };
  const assetId = await recordAsset(user.id, {
    // creative_assets.tool tem lista fechada (CHECK): fica como "avatar" (aparece no histórico do Avatar IA), mode "sing".
    tool: "avatar",
    status: "processing",
    prompt: character || lyrics.slice(0, 200),
    output_url: imageUrl,
    credits_spent: ch.charged ? held : 0,
    metadata: meta as unknown as Record<string, unknown>,
  });
  if (!assetId) throw new Error("asset_insert_failed");
  keepCharges(); // daqui em diante a devolução é do acompanhamento
  return j(200, {
    ok: true, asset_id: assetId, status: "processing", image_url: imageUrl, video_url: null, seconds, language,
    credits_held: ch.charged ? held : 0, message: vertalSingStageMessage(null, 0, lang),
  });
}

export async function vertalSingStatusAction(userId: string, assetId: unknown, env: Env): Promise<Response> {
  if (typeof assetId !== "string" || !/^[0-9a-f-]{36}$/i.test(assetId)) return j(400, { error: "invalid_asset" });
  const admin = supaAdmin();
  const { data: asset } = await admin.from("creative_assets").select("id, status, metadata")
    .eq("id", assetId).eq("user_id", userId).eq("tool", "avatar").maybeSingle();
  if (!asset || (asset.metadata as Loose)?.mode !== "sing") return j(404, { error: "not_found" });
  const meta = asset.metadata as SingMeta;
  let status: string = asset.status;
  const elapsed = Date.now() - Date.parse(meta.submitted_at);
  const engine = avatarOwnEngine(env);

  if (status === "processing") {
    const expired = elapsed > VERTAL_SING_LIMITS.timeoutMinutes * 60_000;
    const st = engine ? await vertalSingStatus(engine, meta.job_id) : null;
    if (st?.status === "completed" && engine) {
      const video = await fetchVertalSingVideo(engine, meta.job_id);
      if (video) {
        const pub = admin.storage.from("public-assets");
        const vpath = `${userId}/sing/${assetId}.mp4`;
        const up = await pub.upload(vpath, video, { contentType: "video/mp4", upsert: true });
        if (!up.error) {
          meta.video_url = pub.getPublicUrl(vpath).data.publicUrl;
          meta.gpu_s = Number(st.gpu_s) || undefined;
          meta.music_gpu_s = Number(st.music_gpu_s) || undefined;
          meta.cost_usd = vertalSingCostUsd(loadVertalSingCost(env), {
            musicGpuS: st.music_gpu_s, musicGpu: st.music_gpu, faceGpuS: st.gpu_s, faceGpu: st.gpu, totalS: st.total_s, imageGenerated: meta.source === "generated",
          });
          meta.price_credits = Math.min(meta.held_credits, singRetailCredits(env, meta.cost_usd));
          const back = meta.held_credits - meta.price_credits;
          if (back > 0 && meta.charge?.charged && meta.charge.key && !meta.adjust_refund) {
            if (await refundCharge(userId, back, "sing_video_adjust", `sing_adjust:${assetId}`)) meta.adjust_refund = back;
          }
          status = "completed";
        } else {
          console.error("[creative-video/sing] upload failed", up.error?.message);
          meta.error = "storage_failed";
          status = "failed";
        }
      }
      // sem bytes ainda: tenta de novo no próximo poll
    } else if (st && (st.status === "failed" || st.status === "expired")) {
      meta.error = vertalSingErrorCode(st.error ?? st.status);
      status = "failed";
    } else if (expired) {
      meta.error = "timeout";
      status = "failed";
    } else if (st?.stage) {
      meta.stage = st.stage;
    }
    if (status === "failed" && !meta.refunded && meta.charge?.charged && meta.charge.key) {
      meta.refunded = await refundCharge(userId, meta.held_credits, "sing_video", meta.charge.key);
    }
    if (status !== "processing") {
      await admin.from("creative_assets").update({
        status, metadata: meta, output_url: meta.video_url ?? meta.image_url,
        credits_spent: status === "completed" && meta.charge?.charged ? meta.held_credits - (meta.adjust_refund ?? 0) : 0,
        updated_at: new Date().toISOString(),
      }).eq("id", assetId).eq("status", "processing");
    }
  }
  return j(200, {
    ok: true, asset_id: assetId, status, stage: meta.stage ?? null,
    message: status === "processing" ? vertalSingStageMessage(meta.stage, elapsed, meta.lang) : null,
    video_url: meta.video_url ?? null, image_url: meta.image_url, seconds: meta.seconds, error: meta.error ?? null,
    refunded: !!meta.refunded, credits: status === "completed" ? (meta.charge?.charged ? meta.held_credits - (meta.adjust_refund ?? 0) : 0) : 0,
  });
}
