// supabase/functions/creative-video/index.ts
// Kubo Shorts + Avatar — text/image to short video.
//   Shorts: POST { prompt, duration } → script + thumbnail.
//   Avatar: POST { mode: "avatar", prompt, voice, image_url? } → narration (MiniMax) and, with a photo,
//           a lip-sync job (Kling AI Avatar) on the fal.ai queue; POST { mode: "avatar", action: "status", asset_id }.
import { corsHeaders } from "../_shared/cors.ts";
import { getUser, deductCredits, recordAsset, sanitizeError, supaAdmin, withRefundOnFailure } from "../_shared/creative.ts";
import { isOwnStorageUrl } from "../_shared/publicAssets.ts";
import { generateCreativeImage, hostCreativeImage } from "../_shared/creativeImageGen.ts";
import { shortsOutcome } from "../_shared/shortsOutcome.ts";
import {
  AVATAR_LIMITS,
  AVATAR_TTS_MODEL,
  AVATAR_VIDEO_MODEL,
  AVATAR_VOICES,
  avatarVideoCredits,
  avatarVoiceCredits,
  isAvatarVoice,
  quoteAvatar,
} from "../_shared/avatarConfig.ts";
// Avatar na GPU própria (app Modal vertal-avatar), só para quem está liberado em VERTAL_OWN_AVATAR_*.
import { avatarEnvFrom, avatarOwnAllowed } from "../_shared/avatarOwn.ts";
import { avatarOwnCapabilities, avatarOwnStatus, avatarOwnSubmit, avatarOwnSweep } from "./avatarOwn.ts";
import { MEDIA_V2_AVATAR_TIMEOUT_MINUTES, mediaV2Allowed } from "../_shared/media/mediaV2.ts"; // MEDIA_V2
// Vertal Cantar (VERTAL_SING): "desenho cantando" do Vertal Chat — voz cantada + boca sincronizada (mesmo motor do Avatar).
import { vertalSingChatAllowed, vertalSingEnvFrom } from "../_shared/singing/singCore.ts";
import { vertalSingStatusAction, vertalSingSubmit } from "./sing.ts";
import { vertalDanceChatAllowed, vertalDanceChatEnvFrom } from "../_shared/vertalDance/danceChat.ts"; // VERTAL_DANCE_CHAT
import { handleAgentVideo } from "../vertal-ai-api/video.ts"; // VERTAL_DANCE_CHAT: mesmos modos da API Vertal AI
import { autocutStatus, autocutSubmit, editorChat } from "./autocut.ts"; // VERTAL_AUTOCUT: edição profissional de vídeo falado (flag, só conta do Laércio)

const FAL_RUN = "https://fal.run/";
const FAL_QUEUE = "https://queue.fal.run/";

Deno.serve(withRefundOnFailure(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  
  const authHeader = req.headers.get("Authorization");
  const user = await getUser(authHeader);
  if (!user) return j(401, { error: "Unauthorized" });

  const idempotencyKey = req.headers.get("X-Idempotency-Key") ?? undefined;
  try {
    const body = await req.json().catch(() => ({}));
    // Recursos disponíveis neste servidor (sem custo): a tela mostra "Em breve" no Avatar e esconde as
    // qualidades com IA do Video Studio quando falta a chave do fal.ai, em vez de deixar o usuário bater no erro.
    const avatarEnv = avatarEnvFrom(Deno.env.toObject());
    const ownAvatar = avatarOwnAllowed(avatarEnv, user.id);
    // MEDIA_V2: prazo do avatar 15 min (antes 20) e limpeza dos que ficaram presos (entrega ou devolve os créditos).
    const avatarTimeout = mediaV2Allowed(Deno.env.toObject(), user.id) ? MEDIA_V2_AVATAR_TIMEOUT_MINUTES : undefined;
    if (avatarTimeout && (body.action === "capabilities" || (body.mode === "avatar" && body.action !== "status"))) {
      await avatarOwnSweep(user.id, avatarEnv, avatarTimeout);
    }
    if (body.action === "capabilities") {
      const fal = !!Deno.env.get("FAL_KEY");
      const own = ownAvatar ? await avatarOwnCapabilities(user.id, avatarEnv) : {};
      return j(200, { ok: true, avatar: fal || ownAvatar, video_ai: fal, avatar_engine: ownAvatar ? "own" : fal ? "fal" : null, ...own });
    }
    if (body.mode === "agent_autocut") { // VERTAL_AUTOCUT: vídeo do celular → corte profissional (motor Modal vertal-autocut; sem cobrança)
      return body.action === "status" ? await autocutStatus(supaAdmin(), user.id, body, corsHeaders) : await autocutSubmit(supaAdmin(), user, body, corsHeaders);
    }
    if (body.mode === "agent_edit") { // VERTAL_EDITOR: o "Opus" da Vertal (variantes, gancho, números, B-roll, formatos, receitas; sem cobrança)
      return await editorChat(supaAdmin(), user, body, corsHeaders);
    }
    if (body.mode === "agent_dance" || body.mode === "agent_cinema") { // VERTAL_DANCE_CHAT: agente do Vertal Chat → API Vertal AI (dança/cinema)
      if (!vertalDanceChatAllowed(vertalDanceChatEnvFrom(Deno.env.toObject()), user.id)) return j(403, { error: "dance_not_enabled" });
      const { mode: _m, ...rest } = body as Record<string, unknown>;
      const res = await handleAgentVideo(req, supaAdmin(), user.id, body.mode === "agent_dance" ? "dance" : "cinema", rest);
      const out = await res.json().catch(() => ({}));
      return j(res.status, out);
    }
    if (body.mode === "sing") {
      const singEnv = vertalSingEnvFrom(avatarEnv);
      if (body.action === "status") return await vertalSingStatusAction(user.id, body.asset_id, singEnv);
      if (!vertalSingChatAllowed(singEnv, user.id)) return j(403, { error: "sing_not_enabled" });
      return await vertalSingSubmit(user, body, idempotencyKey, singEnv);
    }
    if (body.mode === "avatar") {
      if (body.action === "status") {
        // O status segue o motor de quem criou o trabalho (metadata.engine), mesmo se a flag mudar depois.
        const own = await avatarOwnStatus(user.id, body.asset_id, avatarEnv, { timeoutMinutes: avatarTimeout });
        if (own) return own;
        return await avatarStatus(user.id, body.asset_id);
      }
      if (ownAvatar) return await avatarOwnSubmit(user, body, idempotencyKey, avatarEnv);
      return await avatarSubmit(user, body, idempotencyKey);
    }

    const startedAt = Date.now();
    const { mode = "shorts", prompt, duration = 30 } = body;
    if (typeof prompt !== "string" || !prompt.trim()) return j(400, { error: "prompt required" });

    const cost = 3;
    const tool = "shorts";

    console.log(`[creative-video] processing ${tool} for ${user.id}, cost: ${cost}`);

    const ded = await deductCredits(user.id, cost, `creative_${tool}`, { prompt, duration }, user.email, idempotencyKey);
    if (!ded.ok) {
      console.warn(`[creative-video] credit deduction failed: ${ded.error}`);
      return j((ded as any).status ?? 402, { error: ded.error });
    }

    // 1) Generate script using DeepSeek/Lovable AI
    const DS = Deno.env.get("DEEPSEEK_API_KEY");
    const LK = Deno.env.get("LOVABLE_API_KEY");
    const OR = Deno.env.get("OPENROUTER_API_KEY");
    
    const sysMsg =
      `Escreva um roteiro de vídeo curto vertical (Reels/Shorts/TikTok) em PT-BR, com gancho nos primeiros 3s, narração e call-to-action. Duração aproximada: ${duration}s.`;
    
    const messages = [
      { role: "system", content: sysMsg },
      { role: "user", content: prompt },
    ];
    
    let script = "";
    const aiTries: Array<{ url: string; key?: string; model: string }> = [];
    if (OR) aiTries.push({ url: "https://openrouter.ai/api/v1/chat/completions", key: OR, model: "moonshotai/kimi-k2.6" });
    // kimi-k2.6 pensa antes de responder e pode gastar o max_tokens todo no raciocínio (content vazio):
    // o kimi-k2 sem raciocínio entra como segunda tentativa.
    if (OR) aiTries.push({ url: "https://openrouter.ai/api/v1/chat/completions", key: OR, model: "moonshotai/kimi-k2" });
    if (DS) aiTries.push({ url: "https://api.deepseek.com/chat/completions", key: DS, model: "deepseek-chat" });
    if (LK) aiTries.push({ url: "https://ai.gateway.lovable.dev/v1/chat/completions", key: LK, model: "google/gemini-2.0-flash-exp" });

    for (const t of aiTries) {
      if (!t.key) continue;
      try {
        const r = await fetch(t.url, {
          method: "POST",
          headers: { Authorization: `Bearer ${t.key}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model: t.model, messages, max_tokens: 1600 }),
        });
        if (r.ok) {
          const d = await r.json();
          script = d?.choices?.[0]?.message?.content ?? "";
          if (shortsOutcome(script).ok) break;
        } else {
          console.warn(`[creative-video] AI try failed (${t.model}): ${r.status}`);
        }
      } catch (err) {
        console.error(`[creative-video] AI fetch error (${t.model}):`, err);
      }
    }

    // 2) Roteiro vazio = nada entregue: registra como falha e responde 502 (withRefundOnFailure devolve os
    //    3 créditos). Antes cobrava e deixava o asset em "processing" para sempre.
    const outcome = shortsOutcome(script);
    if (!outcome.ok) {
      await recordAsset(user.id, {
        tool,
        status: "failed",
        prompt,
        credits_spent: 0,
        metadata: { mode, duration, error: outcome.error, refunded: ded.charged === true },
      });
      return j(502, { error: outcome.error });
    }

    // 3) Capa vertical: GPU própria (FLUX) → Nano Banana via OpenRouter (antes só Lovable, sem chave em produção).
    //    A capa é um extra: se não sair, o roteiro é entregue mesmo assim.
    let cover: string | null = null;
    try {
      const { image, fails } = await generateCreativeImage(
        `Thumbnail vertical cinematográfica para vídeo curto (Reels/Shorts/TikTok), sem texto: ${prompt.slice(0, 600)}`,
        Deno.env.toObject(),
        { shape: "portrait", startedAt },
      );
      if (image) {
        cover = await hostCreativeImage(supaAdmin().storage.from("public-assets"), image.url, { userId: user.id, folder: "shorts" });
      } else {
        console.warn("[creative-video] shorts cover failed:", fails.join(", "));
      }
    } catch (err) {
      console.error("[creative-video] thumbnail error:", err);
    }

    // Não existe renderização de vídeo para os Shorts: o entregável é roteiro + capa, então o asset nasce
    // "completed" (antes ficava "processing" para sempre prometendo um vídeo que nunca vinha).
    const assetId = await recordAsset(user.id, {
      tool,
      status: "completed",
      prompt,
      output_url: cover ?? undefined,
      output_text: outcome.script,
      credits_spent: ded.charged === true ? cost : 0,
      metadata: { mode, duration, cover },
    });

    return j(200, {
      ok: true,
      asset_id: assetId,
      script: outcome.script,
      cover,
      note: cover ? "Roteiro e capa prontos." : "Roteiro pronto (a capa não pôde ser gerada agora).",
    });
  } catch (e) {
    console.error("[creative-video] critical error:", e);
    return j(500, { error: sanitizeError(e) });
  }
}));

function j(s: number, b: unknown) {
  return new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

// ── Vertal Avatar AI ────────────────────────────────────────────────────────────────────────────

interface AvatarJob {
  request_id: string;
  status_url: string;
  response_url: string;
}
interface AvatarMeta {
  mode: "avatar";
  voice: string;
  source: "photo" | "text";
  image_url: string | null;
  audio_url: string;
  seconds: number;
  voice_credits: number;
  /** Credits actually charged for the video (0 for admins), refunded if the lip-sync fails. */
  video_credits_charged: number;
  submitted_at: string;
  job?: AvatarJob;
  video_url?: string;
  error?: string;
  refunded?: boolean;
}

async function avatarSubmit(
  user: { id: string; email?: string | null },
  body: Record<string, unknown>,
  idempotencyKey: string | undefined,
) {
  const text = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!text) return j(400, { error: "prompt required" });
  if (text.length > AVATAR_LIMITS.maxTextChars) return j(400, { error: `text_max_${AVATAR_LIMITS.maxTextChars}_chars` });
  const voice = isAvatarVoice(body.voice) ? body.voice : "Male";

  let imageUrl: string | null = null;
  if (body.image_url !== undefined && body.image_url !== null) {
    if (typeof body.image_url !== "string" || !isOwnUpload(body.image_url, user.id)) return j(400, { error: "invalid_image_url" });
    imageUrl = body.image_url;
  }

  const falKey = Deno.env.get("FAL_KEY");
  if (!falKey) return j(503, { error: "avatar_ai_not_configured" });
  const auth = { Authorization: `Key ${falKey}`, "Content-Type": "application/json" };

  // 1) Voice. Charged first; withRefundOnFailure gives it back if anything below fails.
  const voiceCredits = avatarVoiceCredits(text.length);
  const dedVoice = await deductCredits(user.id, voiceCredits, "creative_avatar_voice", { chars: text.length, voice }, user.email, idempotencyKey);
  if (!dedVoice.ok) return j(dedVoice.status ?? 402, { error: dedVoice.error, credits_required: quoteAvatar(text, !!imageUrl).credits });

  const tts = await fetch(FAL_RUN + (Deno.env.get("FAL_MODEL_AVATAR_TTS") || AVATAR_TTS_MODEL), {
    method: "POST",
    headers: auth,
    body: JSON.stringify({
      text,
      voice_setting: { voice_id: Deno.env.get(`AVATAR_VOICE_${voice.toUpperCase()}`) || AVATAR_VOICES[voice], speed: 1 },
      language_boost: "Portuguese",
      output_format: "url",
    }),
  });
  const ttsData = await tts.json().catch(() => ({}));
  const falAudioUrl: unknown = ttsData?.audio?.url;
  if (!tts.ok || typeof falAudioUrl !== "string" || !falAudioUrl.startsWith("https://")) {
    console.warn(`[creative-video] avatar tts failed (${tts.status})`, JSON.stringify(ttsData).slice(0, 300));
    return j(502, { error: "voice_generation_failed" });
  }
  const seconds = Number(ttsData?.duration_ms) > 0 ? Number(ttsData.duration_ms) / 1000 : quoteAvatar(text, false).seconds;
  const audioUrl = (await rehost(falAudioUrl, `${user.id}/avatar/${crypto.randomUUID()}.mp3`, "audio/mpeg")) ?? falAudioUrl;

  const meta: AvatarMeta = {
    mode: "avatar",
    voice,
    source: imageUrl ? "photo" : "text",
    image_url: imageUrl,
    audio_url: audioUrl,
    seconds,
    voice_credits: voiceCredits,
    video_credits_charged: 0,
    submitted_at: new Date().toISOString(),
  };

  if (!imageUrl) {
    const assetId = await recordAsset(user.id, {
      tool: "avatar",
      status: "completed",
      prompt: text,
      output_url: audioUrl,
      credits_spent: voiceCredits,
      metadata: meta as unknown as Record<string, unknown>,
    });
    return j(200, { ok: true, asset_id: assetId, status: "completed", audio_url: audioUrl, video_url: null, credits_charged: voiceCredits });
  }

  // 2) Talking face, billed on the real audio length.
  const videoCredits = avatarVideoCredits(seconds);
  const dedVideo = await deductCredits(
    user.id, videoCredits, "creative_avatar_video", { seconds }, user.email,
    idempotencyKey ? `${idempotencyKey}:video` : null, { rateLimit: false },
  );
  if (!dedVideo.ok) return j(dedVideo.status ?? 402, { error: dedVideo.error, credits_required: voiceCredits + videoCredits });

  const q = await fetch(FAL_QUEUE + (Deno.env.get("FAL_MODEL_AVATAR_VIDEO") || AVATAR_VIDEO_MODEL), {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ image_url: imageUrl, audio_url: falAudioUrl, prompt: "." }),
  });
  const qd = await q.json().catch(() => ({}));
  if (!q.ok || !qd.request_id || !isFalQueueUrl(qd.status_url) || !isFalQueueUrl(qd.response_url)) {
    console.warn(`[creative-video] avatar submit failed (${q.status})`, JSON.stringify(qd).slice(0, 300));
    return j(502, { error: "avatar_submit_failed" });
  }
  meta.job = { request_id: qd.request_id, status_url: qd.status_url, response_url: qd.response_url };

  const { data: isAdmin } = await supaAdmin().rpc("is_admin", { p_user_id: user.id });
  meta.video_credits_charged = isAdmin ? 0 : videoCredits;

  const assetId = await recordAsset(user.id, {
    tool: "avatar",
    status: "processing",
    prompt: text,
    output_url: audioUrl,
    credits_spent: voiceCredits + videoCredits,
    metadata: meta as unknown as Record<string, unknown>,
  });
  if (!assetId) throw new Error("asset_insert_failed");

  return j(200, {
    ok: true, asset_id: assetId, status: "processing", audio_url: audioUrl, video_url: null,
    credits_charged: isAdmin ? 0 : voiceCredits + videoCredits,
  });
}

async function avatarStatus(userId: string, assetId: unknown) {
  if (typeof assetId !== "string") return j(400, { error: "asset_id_required" });
  const admin = supaAdmin();
  const { data: asset } = await admin
    .from("creative_assets")
    .select("id, status, metadata")
    .eq("id", assetId)
    .eq("user_id", userId)
    .eq("tool", "avatar")
    .maybeSingle();
  if (!asset) return j(404, { error: "not_found" });

  const meta = asset.metadata as AvatarMeta;
  let status: string = asset.status;
  const falKey = Deno.env.get("FAL_KEY");

  if (status === "processing" && meta.job && falKey) {
    const auth = { Authorization: `Key ${falKey}` };
    const expired = Date.now() - Date.parse(meta.submitted_at) > AVATAR_LIMITS.jobTimeoutMinutes * 60_000;
    try {
      const s = await fetch(meta.job.status_url, { headers: auth });
      const sd = await s.json().catch(() => ({}));
      if (sd.status === "COMPLETED") {
        const r = await fetch(meta.job.response_url, { headers: auth });
        const rd = await r.json().catch(() => ({}));
        const falVideo: unknown = rd?.video?.url;
        if (r.ok && typeof falVideo === "string" && falVideo.startsWith("https://")) {
          meta.video_url = (await rehost(falVideo, `${userId}/avatar/${assetId}.mp4`, "video/mp4")) ?? falVideo;
          status = "completed";
        } else {
          meta.error = "generation_failed";
          status = "failed";
        }
      } else if ((!s.ok && s.status !== 202) || expired) {
        meta.error = expired ? "timeout" : `status_${s.status}`;
        status = "failed";
      }
    } catch (err) {
      console.error("[creative-video] avatar poll error:", err);
      if (expired) {
        meta.error = "timeout";
        status = "failed";
      }
    }

    if (status === "failed" && !meta.refunded) {
      if (meta.video_credits_charged > 0) {
        const { error } = await admin.rpc("execute_atomic_credit_topup", {
          _user_id: userId,
          _amount: meta.video_credits_charged,
          _reason: "refund:avatar_video",
          _category: "creative_refund",
          _metadata: { asset_id: assetId, error: meta.error },
          _idempotency_key: `refund:avatar_video:${assetId}`,
        });
        if (error) console.error("[creative-video] avatar refund failed:", error);
        else meta.refunded = true;
      } else {
        meta.refunded = true;
      }
    }

    if (status !== "processing") {
      await admin
        .from("creative_assets")
        .update({ status, metadata: meta, output_url: meta.video_url ?? meta.audio_url, updated_at: new Date().toISOString() })
        .eq("id", assetId);
    }
  }

  return j(200, {
    ok: true, asset_id: assetId, status,
    audio_url: meta.audio_url, video_url: meta.video_url ?? null,
    error: meta.error ?? null, refunded: !!meta.refunded,
  });
}

/** Copy a provider file into the user's folder of the private "uploads" bucket; returns a 30-day signed URL. */
async function rehost(url: string, path: string, contentType: string): Promise<string | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const storage = supaAdmin().storage.from("uploads");
    const { error } = await storage.upload(path, new Uint8Array(await r.arrayBuffer()), { contentType, upsert: true });
    if (error) return null;
    const { data } = await storage.createSignedUrl(path, 60 * 60 * 24 * 30);
    return data?.signedUrl ?? null;
  } catch {
    return null;
  }
}

/** Only accept photos the user uploaded to their own folder (public `public-assets` or signed `uploads` URL). */
function isOwnUpload(url: string, userId: string): boolean {
  return isOwnStorageUrl(url, Deno.env.get("SUPABASE_URL") ?? "", userId);
}

function isFalQueueUrl(v: unknown): v is string {
  return typeof v === "string" && v.startsWith(FAL_QUEUE);
}
