// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- cliente Supabase sem tipos gerados nas edge functions */
// VERTAL AI API · cantar (marca branca): voz cantada de verdade + boca sincronizada num MP4. Rotas (Bearer vtl_ai_…):
//
//   POST /v1/sing     {lyrics, image_url? | image? (data:image/…;base64), character?, style?, language?, duration_seconds?, end_user?}
//                     → 202 {id, object:"sing.job", status:"processing", estimate, poll}
//                     Sem foto: o Vertal desenha o personagem (character) antes — "desenho cantando".
//   GET  /v1/sing/{id} status; pronto → video_url (MP4 com a música, 7 dias) e o preço cobrado
//
// Motor: app Modal "vertal-avatar" com `song` (música do "vertal-music" ACE-Step 1.5 + boca do MuseTalk 1.5, ambos MIT).
// Cobrança (regras de sempre, cobrança v2): atacado = max(custo real medido, piso "video") × 1,20 em créditos
// pré-pagos, nunca acima do teto do pior caso; só cobra o que fica pronto (idempotente por job); saldo zero → 402.
// Liga para chaves com vídeo (features.video) — o conector Vertal AI cria a do projeto assim. Interruptor geral:
// VERTAL_SING_API_ENABLED=false. Limite por chave: VERTAL_SING_MAX_PER_HOUR (padrão 6) além do rpm e do teto mensal.
// Sem tabela nova: o id do job é assinado (HMAC) e amarrado à chave; o MP4 fica em uploads/{dono}/videos/api/sing/{job}.mp4.
import { checkSpend, MICRO } from "../_shared/vertalCodeAi/pricing.ts";
import { expandBillingEnv, loadBilling, pickBillingLocale, priceRequest, wholesaleBalanceGate, type BillingConfig } from "../_shared/vertalCodeAi/billing.ts";
import { cleanEndUser, safeFetchUrl } from "../_shared/vertalCodeAi/voiceApi.ts";
import { detectSpeechLanguage } from "../_shared/voiceClone.ts";
import { avatarEnvFrom, avatarOwnEngine } from "../_shared/avatarOwn.ts";
import { generateCreativeImage } from "../_shared/creativeImageGen.ts";
import {
  VERTAL_SING_LIMITS, cleanSingLyrics, cleanSingText, decodeSingImageDataUrl, loadVertalSingCost, matchSingRoute, parseSingSeconds,
  signSingJob, verifySingJob, vertalSingApiEnabledFor, vertalSingCartoonPrompt, vertalSingCostUsd, vertalSingEnvFrom, vertalSingErrorCode,
  vertalSingLanguage, vertalSingMaxPerHour, vertalSingStageMessage, vertalSingStyle, vertalSingWorstCostUsd, type SingJobClaims,
} from "../_shared/singing/singCore.ts";
import { fetchVertalSingVideo, submitVertalSing, vertalSingStatus } from "../_shared/singing/singEngine.ts";
import { authKey, balanceOf, fail, json, pausedFail, type KeyRow } from "./voice.ts";

type Env = Record<string, string | undefined>;
const RESULT_TTL_S = 7 * 24 * 3600;
const BUCKET = "uploads";
const secret = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const env = (): Env => expandBillingEnv(vertalSingEnvFrom(avatarEnvFrom(Deno.env.toObject())));
const outPath = (owner: string, c: SingJobClaims) => `${owner}/videos/api/sing/${c.p}.mp4`;

export async function handleSingApi(req: Request, admin: any, path: string): Promise<Response | null> {
  const route = matchSingRoute(req.method, path);
  if (route === "not_sing") return null;
  if (route === null) return fail(405, "method_not_allowed", "Method not allowed for this route.");
  const k = await authKey(req, admin);
  if (k instanceof Response) return k;
  const e = env();
  const { data: feat } = await admin.from("vertal_ai_api_keys").select("features").eq("id", k.row.id).maybeSingle().then((r: any) => r, () => ({ data: null }));
  if (!vertalSingApiEnabledFor(e, { features: feat?.features })) return fail(404, "sing_api_disabled", "Singing is not enabled for this key yet.");
  const billing = loadBilling(e.VERTAL_BILLING_CONFIG).config;
  try {
    return route.r === "create" ? await create(req, admin, k, billing, e) : await status(req, admin, k.row, billing, e, route.id);
  } catch (err) {
    console.error("[vertal-ai-api/sing]", err instanceof Error ? err.message : err);
    return fail(500, "internal_error", "Internal error.");
  }
}

async function create(req: Request, admin: any, k: { row: KeyRow; spentMicro: number }, billing: BillingConfig, e: Env): Promise<Response> {
  const eng = avatarOwnEngine(e);
  if (!eng) return fail(503, "sing_engine_unavailable", "The singing engine is unavailable. Nothing was charged.");
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const lyrics = cleanSingLyrics(body.lyrics);
  if (lyrics.length < 4) return fail(400, "lyrics_required", `lyrics (4-${VERTAL_SING_LIMITS.maxLyricsChars} chars) is required. Tip: write them with /v1/chat/completions first.`);
  const seconds = parseSingSeconds(body.duration_seconds ?? body.seconds);
  const endUser = body.end_user == null ? null : cleanEndUser(body.end_user);
  if (body.end_user != null && !endUser) return fail(400, "invalid_end_user", "end_user must be 1-128 chars [A-Za-z0-9._:@-].");
  const dataImage = body.image != null && body.image !== "" ? decodeSingImageDataUrl(body.image) : null;
  if (body.image != null && body.image !== "" && !dataImage) return fail(400, "invalid_image", "image must be a data:image/png|jpeg|webp;base64 URL up to 8 MB.");
  const linkImage = !dataImage && body.image_url != null && body.image_url !== "" ? safeFetchUrl(body.image_url) : null;
  if (!dataImage && body.image_url && !linkImage) return fail(400, "invalid_image_url", "image_url must be a public https URL.");
  const generate = !dataImage && !linkImage;
  const character = cleanSingText(body.character ?? body.prompt, VERTAL_SING_LIMITS.maxCharacterChars);

  // Limite por chave (além do rpm): N trabalhos por hora.
  try {
    const { data: n } = await admin.rpc("bump_rate_limit", { _bucket: `vertal_ai_sing:${k.row.id}`, _user: k.row.owner_id, _window_seconds: 3600 });
    if (typeof n === "number" && n > vertalSingMaxPerHour(e)) return json(429, { error: { message: "Singing limit for this key this hour.", type: "rate_limit_error", code: "sing_rate_limited" } }, { "Retry-After": "600" });
  } catch { /* sem a RPC, segue com rpm + teto mensal */ }

  // Saldo positivo + teto mensal da chave para o pior caso.
  const cost = loadVertalSingCost(e);
  const worstCost = vertalSingWorstCostUsd(cost, seconds, generate);
  const worst = priceRequest(billing, { channel: "wholesale", kind: "video", costUsd: worstCost });
  if (!worst.ok) return fail(worst.status, worst.code, worst.message);
  const balance = await balanceOf(admin, k.row.owner_id);
  const g = wholesaleBalanceGate(balance, pickBillingLocale([req.headers.get("Accept-Language")]));
  if (g.ok === false) return fail(g.status, g.code, g.message);
  const { data: carry } = await admin.from("vertal_ai_carry").select("carry_micro").eq("owner_id", k.row.owner_id).maybeSingle();
  const spend = checkSpend({
    balanceCredits: balance,
    carryMicro: Number(carry?.carry_micro ?? 0),
    maxCostMicro: worst.micro,
    keySpentMicroThisMonth: k.spentMicro,
    keyMonthlyCapCredits: k.row.monthly_cap_credits === null ? null : Number(k.row.monthly_cap_credits),
  });
  if (spend.ok === false) {
    const s = spend as { status: number; code: string; message: string };
    return fail(s.status, s.code, s.message);
  }

  // Imagem: data URL vira arquivo no nosso storage (link assinado curto); link público vai direto; sem foto = desenho.
  let imageUrl = linkImage?.toString() ?? "";
  if (dataImage || generate) {
    let bytes: Uint8Array;
    let type = "image/jpeg";
    let ext = "jpg";
    if (dataImage) ({ bytes, type, ext } = dataImage);
    else {
      const { image, fails } = await generateCreativeImage(vertalSingCartoonPrompt(character), Deno.env.toObject(), { shape: "portrait", maxOwnMs: 75_000 });
      const dec = image ? decodeSingImageDataUrl(image.url) : null;
      if (dec) ({ bytes, type, ext } = dec);
      else if (image && /^https:\/\//.test(image.url)) {
        const r = await fetch(image.url).catch(() => null);
        if (!r?.ok) return fail(502, "character_failed", "Could not draw the character. Nothing was charged.");
        bytes = new Uint8Array(await r.arrayBuffer());
        type = r.headers.get("content-type")?.split(";")[0] || "image/jpeg";
      } else {
        console.warn("[vertal-ai-api/sing] character image failed:", (fails ?? []).join(", "));
        return fail(502, "character_failed", "Could not draw the character. Nothing was charged.");
      }
    }
    const p = `${k.row.owner_id}/videos/api/sing/src/${crypto.randomUUID()}.${ext}`;
    const up = await admin.storage.from(BUCKET).upload(p, bytes!, { contentType: type, upsert: false });
    const s = up.error ? null : await admin.storage.from(BUCKET).createSignedUrl(p, 3 * 3600);
    if (!s?.data?.signedUrl) return fail(500, "upload_failed", "Could not store the image. Nothing was charged.");
    imageUrl = s.data.signedUrl;
  }

  const language = vertalSingLanguage(body.language, detectSpeechLanguage(lyrics));
  const sub = await submitVertalSing(eng, { imageUrl, lyrics, style: vertalSingStyle(body.style), language, seconds });
  if ("error" in sub && sub.error === "engine_paused") return pausedFail("sing", req);
  if ("error" in sub) return fail(sub.status === 400 ? 400 : 503, sub.status === 400 ? sub.error : "sing_engine_unavailable", sub.status === 400 ? "Invalid request for the singing engine." : "The singing engine is busy. Try again shortly. Nothing was charged.");

  const claims: SingJobClaims = { p: sub.id, k: k.row.id, s: seconds, c: worst.priceUsd, g: generate ? 1 : 0, t: Math.floor(Date.now() / 1000), ...(endUser ? { u: endUser } : {}) };
  const id = await signSingJob(secret(), claims);
  const est = priceRequest(billing, { channel: "wholesale", kind: "video", costUsd: 0 });
  return json(202, {
    id, object: "sing.job", status: "processing", duration_seconds: seconds, language, character_generated: generate, end_user: endUser,
    eta_seconds: 60 + seconds * 4,
    estimate: { min_price_usd: est.ok ? est.priceUsd : null, min_credits: est.ok ? est.credits : null, max_price_usd: worst.priceUsd, max_credits: worst.credits },
    poll: `/v1/sing/${id}`,
  });
}

function view(c: SingJobClaims, id: string, extra: Record<string, unknown>) {
  return { id, object: "sing.job", duration_seconds: c.s, end_user: c.u ?? null, created_at: new Date(c.t * 1000).toISOString(), ...extra };
}

async function charge(admin: any, row: KeyRow, c: SingJobClaims, billing: BillingConfig, costUsd: number) {
  const price = priceRequest(billing, { channel: "wholesale", kind: "video", costUsd });
  if (!price.ok) return null;
  const { data: rec, error } = await admin.rpc("vertal_ai_record_usage", {
    _key_id: row.id, _owner_id: row.owner_id, _request_id: `sing-job:${c.p}`, _model: "vertal-sing", _cost_class: "video",
    _prompt_tokens: 0, _completion_tokens: 0, _cost_micro: price.micro, _response: { kind: "video", mode: "sing", seconds: c.s, cost_usd: costUsd },
  });
  if (error) {
    console.error("[vertal-ai-api/sing] record usage:", error.message);
    return null;
  }
  if (rec?.replayed) {
    const { data: u } = await admin.from("vertal_ai_usage").select("cost_micro").eq("id", rec.usage_id).maybeSingle();
    const micro = Number(u?.cost_micro ?? price.micro);
    return { credits: micro / MICRO, priceUsd: Math.round((micro / MICRO) * billing.usdPerCredit * 1e6) / 1e6 };
  }
  if (rec?.debit_credits > 0) {
    const { error: chErr } = await admin.rpc("execute_atomic_credit_deduction", {
      _user_id: row.owner_id, _amount: rec.debit_credits, _reason: "vertal_ai_api:sing", _category: "vertal_ai_api",
      _metadata: { key_id: row.id, usage_id: rec.usage_id, seconds: c.s }, _idempotency_key: `vai-${rec.usage_id}`,
    });
    await admin.from("vertal_ai_usage").update({ charge_status: chErr ? "owed" : "charged" }).eq("id", rec.usage_id);
  }
  if (rec?.usage_id) await admin.from("vertal_ai_usage").update({ kind: "video", markup: price.markup, cost_usd: price.billedCostUsd }).eq("id", rec.usage_id).then(() => {}, () => {});
  return { credits: price.credits, priceUsd: price.priceUsd };
}

async function status(req: Request, admin: any, row: KeyRow, billing: BillingConfig, e: Env, id: string): Promise<Response> {
  const c = await verifySingJob(secret(), id, row.id);
  if (!c) return fail(404, "not_found", "Sing job not found.");
  const lang = pickBillingLocale([req.headers.get("Accept-Language")]).startsWith("pt") ? "pt" : "en";
  const eng = avatarOwnEngine(e);
  const path = outPath(row.owner_id, c);
  const elapsedMs = Date.now() - c.t * 1000;
  if (!eng) return json(200, view(c, id, { status: "processing" }));

  const st = await vertalSingStatus(eng, c.p);
  const existing = await admin.storage.from(BUCKET).createSignedUrl(path, RESULT_TTL_S);
  if (!existing.data?.signedUrl) {
    if (!st) return json(200, view(c, id, { status: "processing" }));
    if (st.status === "failed" || st.status === "expired") {
      return json(200, view(c, id, { status: "failed", error: vertalSingErrorCode(st.error ?? st.status), message: "Generation failed. Nothing was charged." }));
    }
    if (st.status !== "completed") {
      if (elapsedMs > VERTAL_SING_LIMITS.timeoutMinutes * 60_000) return json(200, view(c, id, { status: "failed", error: "timeout", message: "Generation failed. Nothing was charged." }));
      return json(200, view(c, id, { status: "processing", stage: st.stage ?? null, message: vertalSingStageMessage(st.stage, elapsedMs, lang) }));
    }
    const mp4 = await fetchVertalSingVideo(eng, c.p);
    if (!mp4) return json(200, view(c, id, { status: "processing" }));
    const up = await admin.storage.from(BUCKET).upload(path, mp4, { contentType: "video/mp4", upsert: true });
    if (up.error) {
      console.error("[vertal-ai-api/sing] upload:", up.error.message);
      return json(200, view(c, id, { status: "processing" }));
    }
  }
  const signed = existing.data?.signedUrl ? existing : await admin.storage.from(BUCKET).createSignedUrl(path, RESULT_TTL_S);
  if (!signed.data?.signedUrl) return json(200, view(c, id, { status: "processing" }));

  // Custo real medido pelo motor (GPU da música + GPU do rosto + CPU), nunca acima do teto do pedido.
  const cost = loadVertalSingCost(e);
  const real = st && st.status === "completed"
    ? vertalSingCostUsd(cost, { musicGpuS: st.music_gpu_s, musicGpu: st.music_gpu, faceGpuS: st.gpu_s, faceGpu: st.gpu, totalS: st.total_s, imageGenerated: c.g === 1 })
    : 0; // motor já esqueceu o job: a cobrança é idempotente (registrada no 1º poll); se não foi, vale só o piso (nunca a mais)
  const capCost = c.c / billing.wholesaleMarkup;
  const billed = await charge(admin, row, c, billing, Math.round(Math.min(real, capCost) * 1e6) / 1e6);
  return json(200, view(c, id, {
    status: "completed",
    video_url: signed.data.signedUrl,
    expires_in: RESULT_TTL_S,
    ...(st?.status === "completed" ? { seconds: st.seconds ?? null, render_seconds: st.total_s ?? null } : {}),
    billing: billed ? { credits: billed.credits, price_usd: billed.priceUsd } : null,
  }));
}
