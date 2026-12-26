// Vertal Avatar AI na GPU própria — ações do creative-video para quem está liberado (VERTAL_OWN_AVATAR_*).
// Regras puras em ../_shared/avatarOwn.ts; motor = app Modal "vertal-avatar" (infra/vertal-gpu-modal/vertal_avatar.py).
//
//   capabilities  → vozes prontas, "Minha voz" (se o Clonador estiver liberado), limites e preço
//   submit        → cobra (voz + vídeo estimado), envia ao motor, cria o asset "processing" (tool "avatar")
//   status        → acompanha; pronto: MP4 em public-assets/<user>/avatar/<asset>.mp4 (+ áudio em uploads, link
//                   assinado), devolve a diferença se o vídeo saiu mais curto; falhou/expirou: devolve tudo.
import { deductCredits, keepCharges, recordAsset, refundCharge, supaAdmin } from "../_shared/creative.ts";
import { corsHeaders } from "../_shared/cors.ts";
import { isOwnStorageUrl } from "../_shared/publicAssets.ts";
import { generateCreativeImage, hostCreativeImage } from "../_shared/creativeImageGen.ts";
import { presetReferenceUrl } from "../_shared/chatVoice.ts";
import { isUnsupportedSpeech, resolveSpeechLanguage, voiceCloneAllowed, VOICE_LIMITS } from "../_shared/voiceClone.ts";
import { AVATAR_VIDEO_CREDITS_PER_SECOND } from "../_shared/avatarConfig.ts";
import {
  AVATAR_OWN_MAX_SECONDS, AVATAR_OWN_MAX_TEXT_CHARS, AVATAR_OWN_TIMEOUT_MINUTES, avatarOwnAdjustRefund, avatarOwnCharge,
  avatarOwnEngine, avatarOwnErrorCode, avatarPortraitPrompt, avatarPresetOptions, avatarStageMessage, parseAvatarVoice,
  parseUploadSeconds,
} from "../_shared/avatarOwn.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
type Env = Record<string, string | undefined>;
const truthy = (v?: string) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());

function j(s: number, b: unknown) {
  return new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

interface Charge { credits: number; charged: boolean; key: string | null }
interface OwnMeta {
  mode: "avatar";
  engine: "own";
  job_id: string;
  voice: string;
  voice_kind: "preset" | "mine" | "upload";
  source: "photo" | "generated";
  image_url: string;
  audio_url: string | null;
  language: string | null;
  seconds_charged: number;
  voice_charge: Charge;
  video_charge: Charge;
  submitted_at: string;
  stage?: string | null;
  seconds?: number;
  video_url?: string;
  gpu_s?: number;
  voice_gpu_s?: number;
  gpu?: string;
  cold?: boolean;
  adjust_refund?: number;
  error?: string;
  refunded?: boolean;
}

export async function avatarOwnCapabilities(userId: string, env: Env) {
  let voices: Loose[] = [];
  if (voiceCloneAllowed(env, userId)) {
    const { data } = await supaAdmin().from("vertal_voice_clones").select("id,name,language")
      .eq("user_id", userId).is("deleted_at", null).order("created_at", { ascending: false }).limit(VOICE_LIMITS.maxVoicesPerUser);
    voices = (data ?? []).map((v: Loose) => ({ id: `mine:${v.id}`, name: v.name, language: v.language }));
  }
  return {
    avatar_presets: avatarPresetOptions(),
    avatar_my_voices: voices,
    avatar_upload_audio: true,
    avatar_generate_face: true,
    avatar_max_text_chars: AVATAR_OWN_MAX_TEXT_CHARS,
    avatar_max_seconds: AVATAR_OWN_MAX_SECONDS,
    avatar_credits_per_second: AVATAR_VIDEO_CREDITS_PER_SECOND,
  };
}

async function charge(
  user: { id: string; email?: string | null }, amount: number, reason: string, meta: Record<string, unknown>,
  key: string | null, env: Env, rateLimit: boolean,
): Promise<Charge | Response> {
  if (amount <= 0) return { credits: 0, charged: false, key: null };
  const d = await deductCredits(user.id, amount, reason, meta, user.email, key, {
    rateLimit, chargeAdmins: truthy(env.VERTAL_OWN_AVATAR_CHARGE_ADMINS),
  });
  if (!d.ok) return j((d as Loose).status ?? 402, { error: (d as Loose).error === "duplicate_request" ? "duplicate_request" : "insufficient_credits" });
  return { credits: amount, charged: d.charged === true, key: (d as Loose).key ?? null };
}

export async function avatarOwnSubmit(
  user: { id: string; email?: string | null }, body: Record<string, unknown>, idem: string | undefined, env: Env,
): Promise<Response> {
  const startedAt = Date.now();
  const engine = avatarOwnEngine(env)!;
  const choice = parseAvatarVoice(body.voice);
  if (!choice) return j(400, { error: "invalid_voice" });
  const text = typeof body.prompt === "string" ? body.prompt.replace(/\s+/g, " ").trim() : "";
  const supaUrl = Deno.env.get("SUPABASE_URL") ?? "";

  let audioUrl: string | null = null;
  let uploadSeconds: number | null = null;
  if (choice.kind === "upload") {
    if (typeof body.audio_url !== "string" || !isOwnStorageUrl(body.audio_url, supaUrl, user.id)) return j(400, { error: "invalid_audio_url" });
    uploadSeconds = parseUploadSeconds(body.audio_seconds);
    if (uploadSeconds === null) return j(400, { error: "audio_seconds_required" });
    audioUrl = body.audio_url;
  } else {
    if (!text) return j(400, { error: "prompt required" });
    if (text.length > AVATAR_OWN_MAX_TEXT_CHARS) return j(400, { error: `text_max_${AVATAR_OWN_MAX_TEXT_CHARS}_chars` });
  }

  let imageUrl: string | null = null;
  if (body.image_url !== undefined && body.image_url !== null && body.image_url !== "") {
    if (typeof body.image_url !== "string" || !isOwnStorageUrl(body.image_url, supaUrl, user.id)) return j(400, { error: "invalid_image_url" });
    imageUrl = body.image_url;
  }

  // Referência da voz (antes de cobrar): voz pronta (arquivo público) ou a voz clonada do próprio usuário.
  let referenceUrl: string | null = null;
  let voiceLabel = "upload";
  let voiceLanguage: string | undefined;
  const admin = supaAdmin();
  if (choice.kind === "preset") {
    referenceUrl = presetReferenceUrl(env, choice.preset);
    voiceLabel = choice.preset.id;
    voiceLanguage = choice.preset.lang;
  } else if (choice.kind === "mine") {
    if (!voiceCloneAllowed(env, user.id)) return j(403, { error: "voice_not_allowed" });
    let q = admin.from("vertal_voice_clones").select("id,name,sample_path,language").eq("user_id", user.id).is("deleted_at", null);
    if (choice.voiceId) q = q.eq("id", choice.voiceId);
    const { data: v } = await q.order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!v) return j(404, { error: "no_voice" });
    const ref = await admin.storage.from("uploads").createSignedUrl(v.sample_path, 60 * 60);
    if (ref.error || !ref.data?.signedUrl) return j(404, { error: "no_voice" });
    referenceUrl = ref.data.signedUrl;
    voiceLabel = `mine:${v.id}`;
    voiceLanguage = v.language ?? undefined;
  }
  let language: string | null = null;
  if (choice.kind !== "upload") {
    const sl = resolveSpeechLanguage({ requested: body.language, text, voiceLanguage });
    if (isUnsupportedSpeech(sl)) return j(422, { error: "language_unsupported", detected: sl.unsupported });
    language = sl.language;
  }

  // Cobrança (antes do trabalho; withRefundOnFailure devolve se algo abaixo falhar).
  const price = avatarOwnCharge({ chars: text.length, uploadSeconds });
  const vc = await charge(user, price.voice, "creative_avatar_voice", { chars: text.length, voice: voiceLabel, engine: "own" },
    idem ? `${idem}:voice` : null, env, true);
  if (vc instanceof Response) return vc;
  const vd = await charge(user, price.video, "creative_avatar_video", { seconds: price.seconds, engine: "own" },
    idem ? `${idem}:video` : null, env, false);
  if (vd instanceof Response) return vd;

  // Sem foto: rosto gerado pela Vertal Imagem (FLUX próprio → reserva), guardado em public-assets/<user>/avatar/.
  let source: "photo" | "generated" = "photo";
  if (!imageUrl) {
    source = "generated";
    const { image, fails } = await generateCreativeImage(avatarPortraitPrompt(body.appearance), Deno.env.toObject(), {
      shape: "portrait", startedAt, maxOwnMs: 75_000,
    });
    if (image) imageUrl = await hostCreativeImage(admin.storage.from("public-assets"), image.url, { userId: user.id, folder: "avatar" });
    if (!imageUrl) {
      console.warn("[creative-video/avatarOwn] portrait failed:", (fails ?? []).join(", "));
      return j(502, { error: "portrait_failed" });
    }
  }

  let jobId = "";
  try {
    const r = await fetch(`${engine.url}/submit`, {
      method: "POST",
      headers: { Authorization: `Bearer ${engine.token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        image_url: imageUrl, text: choice.kind === "upload" ? undefined : text, language, reference_url: referenceUrl,
        audio_url: audioUrl, max_seconds: choice.kind === "upload" ? price.seconds : AVATAR_OWN_MAX_SECONDS, motion: true,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok && typeof d?.id === "string" && d.id.startsWith("fc-")) jobId = d.id;
    else console.error("[creative-video/avatarOwn] submit failed", r.status, JSON.stringify(d).slice(0, 200));
  } catch (e) {
    console.error("[creative-video/avatarOwn] submit error", e instanceof Error ? e.message : e);
  }
  if (!jobId) return j(502, { error: "avatar_submit_failed" });

  const meta: OwnMeta = {
    mode: "avatar", engine: "own", job_id: jobId, voice: voiceLabel, voice_kind: choice.kind, source,
    image_url: imageUrl, audio_url: null, language, seconds_charged: price.seconds,
    voice_charge: vc, video_charge: vd, submitted_at: new Date().toISOString(), stage: null,
  };
  const assetId = await recordAsset(user.id, {
    tool: "avatar",
    status: "processing",
    prompt: text || "(áudio enviado)",
    output_url: imageUrl,
    credits_spent: (vc.charged ? vc.credits : 0) + (vd.charged ? vd.credits : 0),
    metadata: meta as unknown as Record<string, unknown>,
  });
  if (!assetId) throw new Error("asset_insert_failed");
  keepCharges(); // daqui em diante a devolução é do acompanhamento (falhou/expirou → devolve)
  return j(200, {
    ok: true, asset_id: assetId, status: "processing", engine: "own", image_url: imageUrl, audio_url: null, video_url: null,
    credits_charged: (vc.charged ? vc.credits : 0) + (vd.charged ? vd.credits : 0),
    estimated_seconds: price.seconds, message: avatarStageMessage(null, 0),
  });
}

async function refundAll(userId: string, assetId: string, meta: OwnMeta): Promise<boolean> {
  let ok = true;
  for (const [c, reason] of [[meta.voice_charge, "avatar_voice"], [meta.video_charge, "avatar_video"]] as const) {
    if (c?.charged && c.key && c.credits > 0) ok = (await refundCharge(userId, c.credits, reason, c.key)) && ok;
  }
  if (!ok) console.error("[creative-video/avatarOwn] refund failed for", assetId);
  return ok;
}

async function fetchPart(engine: { url: string; token: string }, id: string, part: "video" | "audio"): Promise<Uint8Array | null> {
  try {
    const r = await fetch(`${engine.url}/result?id=${encodeURIComponent(id)}&part=${part}`, {
      headers: { Authorization: `Bearer ${engine.token}` }, signal: AbortSignal.timeout(60_000),
    });
    if (!r.ok) return null;
    return new Uint8Array(await r.arrayBuffer());
  } catch {
    return null;
  }
}

/** null quando o asset não é do motor próprio (o chamador segue para o caminho do fal.ai). */
export async function avatarOwnStatus(userId: string, assetId: unknown, env: Env, opts: { timeoutMinutes?: number } = {}): Promise<Response | null> {
  if (typeof assetId !== "string") return null;
  const admin = supaAdmin();
  const { data: asset } = await admin.from("creative_assets").select("id, status, metadata, created_at")
    .eq("id", assetId).eq("user_id", userId).eq("tool", "avatar").maybeSingle();
  if (!asset || (asset.metadata as Loose)?.engine !== "own") return null;
  const meta = asset.metadata as OwnMeta;
  let status: string = asset.status;
  const elapsed = Date.now() - Date.parse(meta.submitted_at);
  const engine = avatarOwnEngine(env);

  if (status === "processing") {
    const expired = elapsed > (opts.timeoutMinutes ?? AVATAR_OWN_TIMEOUT_MINUTES) * 60_000; // MEDIA_V2: prazo menor com a flag
    let st = "pending";
    let info: Loose = {};
    if (engine) {
      try {
        const r = await fetch(`${engine.url}/status?id=${encodeURIComponent(meta.job_id)}`, {
          headers: { Authorization: `Bearer ${engine.token}` }, signal: AbortSignal.timeout(20_000),
        });
        info = await r.json().catch(() => ({}));
        if (r.ok && typeof info?.status === "string") st = info.status;
        else if (r.status === 404) st = "failed";
      } catch (e) {
        console.warn("[creative-video/avatarOwn] status error", e instanceof Error ? e.message : e);
      }
    }
    if (st === "completed" && engine) {
      const video = await fetchPart(engine, meta.job_id, "video");
      const audio = await fetchPart(engine, meta.job_id, "audio");
      if (video && video.byteLength > 1000) {
        const pub = admin.storage.from("public-assets");
        const vpath = `${userId}/avatar/${assetId}.mp4`;
        const up = await pub.upload(vpath, video, { contentType: "video/mp4", upsert: true });
        if (!up.error) {
          meta.video_url = pub.getPublicUrl(vpath).data.publicUrl;
          if (audio && audio.byteLength > 100) {
            const apath = `${userId}/avatar/${assetId}.mp3`;
            const au = await admin.storage.from("uploads").upload(apath, audio, { contentType: "audio/mpeg", upsert: true });
            if (!au.error) meta.audio_url = (await admin.storage.from("uploads").createSignedUrl(apath, 60 * 60 * 24 * 30)).data?.signedUrl ?? null;
          }
          meta.seconds = Number(info.seconds) || undefined;
          meta.gpu_s = Number(info.gpu_s) || undefined;
          meta.voice_gpu_s = Number(info.voice_gpu_s) || 0;
          meta.gpu = typeof info.gpu === "string" ? info.gpu : undefined;
          meta.cold = info.cold === true;
          // Vídeo mais curto que o cobrado → devolve a diferença (uma vez, chave fixa por asset).
          const back = avatarOwnAdjustRefund(meta.video_charge?.credits ?? 0, meta.seconds ?? 0);
          if (back > 0 && meta.video_charge?.charged && !meta.adjust_refund) {
            if (await refundCharge(userId, back, "avatar_video_adjust", `avatar_own:${assetId}`)) meta.adjust_refund = back;
          }
          status = "completed";
        } else {
          console.error("[creative-video/avatarOwn] upload failed", up.error?.message);
          meta.error = "storage_failed";
          status = "failed";
        }
      } else {
        meta.error = "generation_failed";
        status = "failed";
      }
    } else if (st === "failed" || st === "expired" || expired) {
      meta.error = expired && st === "pending" ? "timeout" : avatarOwnErrorCode(info?.error ?? st);
      status = "failed";
    } else {
      meta.stage = typeof info?.stage === "string" ? info.stage : meta.stage ?? null;
    }

    if (status === "failed" && !meta.refunded) meta.refunded = await refundAll(userId, assetId, meta);
    if (status !== "processing") {
      const spent = status === "completed"
        ? (meta.voice_charge?.charged ? meta.voice_charge.credits : 0) + (meta.video_charge?.charged ? meta.video_charge.credits : 0) - (meta.adjust_refund ?? 0)
        : 0;
      await admin.from("creative_assets").update({
        status, metadata: meta, output_url: meta.video_url ?? meta.image_url, credits_spent: Math.max(0, spent),
        updated_at: new Date().toISOString(),
      }).eq("id", assetId).eq("status", "processing");
    }
  }

  return j(200, {
    ok: true, asset_id: assetId, status, engine: "own",
    stage: meta.stage ?? null, message: status === "processing" ? avatarStageMessage(meta.stage, elapsed) : null,
    audio_url: meta.audio_url ?? null, video_url: meta.video_url ?? null, image_url: meta.image_url,
    seconds: meta.seconds ?? null, error: meta.error ?? null, refunded: !!meta.refunded, adjust_refund: meta.adjust_refund ?? 0,
  });
}

/**
 * MEDIA_V2: fecha os avatares desta conta que ficaram "processing" além do prazo porque ninguém voltou a perguntar
 * (aba fechada, app em segundo plano). Cada um passa pelo mesmo avatarOwnStatus: se a GPU terminou, entrega; senão,
 * marca "timeout" e devolve os créditos (chave fixa por asset, nunca devolve duas vezes). Nunca lança.
 */
export async function avatarOwnSweep(userId: string, env: Env, timeoutMinutes: number): Promise<number> {
  try {
    const cutoff = new Date(Date.now() - timeoutMinutes * 60_000).toISOString();
    const { data } = await supaAdmin().from("creative_assets").select("id")
      .eq("user_id", userId).eq("tool", "avatar").eq("status", "processing").lt("created_at", cutoff)
      .order("created_at", { ascending: true }).limit(5);
    let n = 0;
    for (const row of (data ?? []) as Array<{ id: string }>) {
      const r = await avatarOwnStatus(userId, row.id, env, { timeoutMinutes });
      if (r) n++;
    }
    return n;
  } catch (e) {
    console.warn("[creative-video/avatarOwn] sweep skipped", e instanceof Error ? e.message : e);
    return 0;
  }
}
