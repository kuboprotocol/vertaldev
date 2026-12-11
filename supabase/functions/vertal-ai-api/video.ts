// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- cliente Supabase sem tipos gerados nas edge functions */
// VERTAL AI API · vídeo (marca branca). Rotas (Authorization: Bearer vtl_ai_…):
//
//   POST /v1/videos/generations  {mode?:"ai"|"cover", prompt?, duration_seconds, audio_url?, image_url?, end_user?}
//                                → 202 {id, object:"video.job", status:"processing", estimate}
//   GET  /v1/videos/{id}         status; pronto → video_url (7 dias) e o preço cobrado
//
// Motor: o mesmo app Modal do "Vertal Vídeo" (vertal-video, Wan2.1 próprio), rota /video.
// Cobrança: atacado (cobrança v2) = max(custo real medido, piso "video") × 1,20, em créditos pré-pagos; só cobra
// o que fica pronto (idempotente por job). Saldo zerado → 402. Trava de custo/duração em _shared/vertalCodeAi/videoApi.ts.
// Liga por chave: vertal_ai_api_keys.features {"video": true} (ou VERTAL_VIDEO_API_ENABLED + _KEY_IDS no VERTAL_GPU_CONFIG;
// VERTAL_VIDEO_API_ENABLED=false desliga tudo). Sem tabela nova: o id do job é
// assinado (HMAC) e amarrado à chave; o MP4 fica em uploads/{dono}/videos/api/{job}.mp4.
//
// MODO CINEMA (dez/2026): POST /v1/videos/generations {mode:"cinema", prompt|script|shots, duration_seconds, style?,
//   aspect?, characters?, series?, music?, narration?, language?} → roteiro da LLM da Vertal + decupagem em planos com
//   câmera → motor Modal "vertal-cinema" (FLUX + Wan2.2 + Real-ESRGAN 1080p + trilha/voz/boca próprias). Trava de custo
//   própria (VERTAL_VIDEO_API_CINEMA_MAX_COST_USD_PER_MIN, padrão US$3/min); liga por chave (features.cinema).
//   GET /v1/videos/cin_… acompanha; pronto → video_url + poster_url (7 dias). Regras em _shared/vertalCodeAi/cinemaApi.ts.
//
// MODO DANÇA (dez/2026): POST /v1/videos/generations {mode:"dance", image_url|image_b64, consent:true, duration_seconds?,
//   aspect?, choreo?, audio_url?|music?, motion_url?+motion_rights:true} → motor Modal "vertal-dance" (moderação, corpo
//   inteiro fiel, coreografia no compasso, Wan2.2-Animate por pessoa, palco + logo + "Gerado por IA"). Liga por chave
//   (features.dance). Cobrança DESLIGADA até o preço ser aprovado (VERTAL_VIDEO_API_DANCE_CHARGE). Regras em danceApi.ts.
import { checkSpend, MICRO } from "../_shared/vertalCodeAi/pricing.ts";
import { expandBillingEnv, loadBilling, pickBillingLocale, priceRequest, wholesaleBalanceGate, type BillingConfig } from "../_shared/vertalCodeAi/billing.ts";
import { cleanEndUser, safeFetchUrl } from "../_shared/vertalCodeAi/voiceApi.ts";
import {
  cappedCostUsd, cleanVideoPrompt, loadVideoApiConfig, matchVideoRoute, planVideo, signVideoJob, verifyVideoJob, videoApiEnabledFor,
  videoCostUsd, videoEnvFrom, type VideoApiConfig, type VideoJobClaims, type VideoMode,
} from "../_shared/vertalCodeAi/videoApi.ts";
import {
  cinemaCostCapUsd, cinemaEnabledFor, cinemaEngineUrl, cinemaEnginePayload, cinemaRetailPriceUsd, loadCinemaConfig, mediaEnvFrom,
  normRegion, parseCinemaRequest, parseScreenplay, screenplayMessages, signMediaJob, verifyMediaJob, withSeeds, type MediaJobClaims,
} from "../_shared/vertalCodeAi/cinemaApi.ts";
import {
  danceEnabledFor, danceEngineUrl, danceEnvFrom, danceEstCostUsd, danceRetailPriceUsd, loadDanceConfig, parseDanceRequest,
} from "../_shared/vertalCodeAi/danceApi.ts";
import { authKey, balanceOf, fail, json, pausedFail, type KeyRow } from "./voice.ts";
import { readEngineResponse } from "../_shared/vertalCodeAi/enginePaused.ts";

/** LLM da Vertal (a mesma cadeia do /v1/chat/completions), injetada pelo index.ts; null = sem roteiro (o motor decupa). */
export interface MediaDeps {
  llm?: (system: string, user: string, maxTokens: number) => Promise<string | null>;
}

type Env = Record<string, string | undefined>;
const RESULT_TTL_S = 7 * 24 * 3600;
const BUCKET = "uploads";

function env(): Env {
  return expandBillingEnv(danceEnvFrom(mediaEnvFrom(videoEnvFrom(Deno.env.toObject()))));
}
const secret = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

function engine(e: Env) {
  const url = (e.VERTAL_OWN_VIDEO_URL ?? "").trim().replace(/\/+$/, "");
  const token = (e.VERTAL_OWN_VIDEO_TOKEN ?? "").trim();
  return /^https:\/\//i.test(url) && token ? { url, auth: { Authorization: `Bearer ${token}` } } : null;
}

const outPath = (owner: string, c: VideoJobClaims) => `${owner}/videos/api/${c.p}.mp4`;

export async function handleVideoApi(req: Request, admin: any, path: string, deps: MediaDeps = {}): Promise<Response | null> {
  const route = matchVideoRoute(req.method, path);
  if (route === "not_video") return null;
  if (route === null) return fail(405, "method_not_allowed", "Method not allowed for this route.");

  const k = await authKey(req, admin);
  if (k instanceof Response) return k;
  const e = env();
  // Recurso por chave (coluna features; sem a migração, só a lista do config vale).
  const { data: feat } = await admin.from("vertal_ai_api_keys").select("features").eq("id", k.row.id).maybeSingle().then((r: any) => r, () => ({ data: null }));
  const billing = loadBilling(e.VERTAL_BILLING_CONFIG).config;
  const body = route.r === "create" ? ((await req.json().catch(() => ({}))) as Record<string, unknown>) : {};
  const isDance = route.r === "create" ? body.mode === "dance" : route.id.startsWith("dnc_");
  if (isDance) {
    if (!danceEnabledFor(e, { id: k.row.id, features: feat?.features })) return fail(404, "dance_disabled", "Dance video is not enabled for this key yet.");
    try {
      return route.r === "create" ? await createDance(req, body, admin, k, billing, e) : await statusDance(admin, k.row, billing, e, route.id);
    } catch (err) {
      console.error("[vertal-ai-api/dance]", err instanceof Error ? err.message : err);
      return fail(500, "internal_error", "Internal error.");
    }
  }
  const isCinema = route.r === "create" ? body.mode === "cinema" : route.id.startsWith("cin_");
  if (isCinema) {
    if (!cinemaEnabledFor(e, { id: k.row.id, features: feat?.features })) return fail(404, "cinema_disabled", "Cinema video is not enabled for this key yet.");
    try {
      return route.r === "create" ? await createCinema(req, body, admin, k, billing, e, deps) : await statusCinema(admin, k.row, billing, e, route.id);
    } catch (err) {
      console.error("[vertal-ai-api/cinema]", err instanceof Error ? err.message : err);
      return fail(500, "internal_error", "Internal error.");
    }
  }
  if (!videoApiEnabledFor(e, { id: k.row.id, features: feat?.features })) return fail(404, "video_api_disabled", "Video endpoints are not enabled for this key yet.");
  const cfg = loadVideoApiConfig(e, billing.wholesaleMarkup);
  try {
    return route.r === "create" ? await create(req, body, admin, k, billing, cfg, e) : await status(admin, k.row, billing, cfg, e, route.id);
  } catch (err) {
    console.error("[vertal-ai-api/video]", err instanceof Error ? err.message : err);
    return fail(500, "internal_error", "Internal error.");
  }
}

async function create(req: Request, body: Record<string, unknown>, admin: any, k: { row: KeyRow; spentMicro: number }, billing: BillingConfig, cfg: VideoApiConfig, e: Env): Promise<Response> {
  const eng = engine(e);
  if (!eng) return fail(503, "video_engine_unavailable", "The video engine is unavailable. Nothing was charged.");
  const mode: VideoMode = body.mode === "cover" ? "cover" : "ai";
  const prompt = cleanVideoPrompt(body.prompt);
  if (mode === "ai" && prompt.length < 3) return fail(400, "invalid_prompt", "prompt (3-1500 chars) is required for mode=ai.");
  const audio = body.audio_url == null || body.audio_url === "" ? null : safeFetchUrl(body.audio_url);
  if (body.audio_url && !audio) return fail(400, "invalid_audio_url", "audio_url must be a public https URL.");
  const image = body.image_url == null || body.image_url === "" ? null : safeFetchUrl(body.image_url);
  if (body.image_url && !image) return fail(400, "invalid_image_url", "image_url must be a public https URL.");
  if (mode === "cover" && (!audio || !image)) return fail(400, "cover_media_required", "mode=cover needs image_url and audio_url.");
  const endUser = body.end_user == null ? null : cleanEndUser(body.end_user);
  if (body.end_user != null && !endUser) return fail(400, "invalid_end_user", "end_user must be 1-128 chars [A-Za-z0-9._:@-].");

  const planned = planVideo(cfg, mode, body.duration_seconds ?? body.seconds);
  if (!planned.ok) return fail(planned.status, planned.code, planned.message);
  const plan = planned.plan;

  // Saldo positivo + teto mensal da chave para o pior caso (o teto de preço do pedido).
  const balance = await balanceOf(admin, k.row.owner_id);
  const g = wholesaleBalanceGate(balance, pickBillingLocale([req.headers.get("Accept-Language")]));
  if (g.ok === false) return fail(g.status, g.code, g.message);
  const worst = priceRequest(billing, { channel: "wholesale", kind: "video", costUsd: plan.priceCapUsd / cfg.wholesaleMarkup });
  const { data: carry } = await admin.from("vertal_ai_carry").select("carry_micro").eq("owner_id", k.row.owner_id).maybeSingle();
  const spend = checkSpend({
    balanceCredits: balance,
    carryMicro: Number(carry?.carry_micro ?? 0),
    maxCostMicro: worst.ok ? worst.micro : 0,
    keySpentMicroThisMonth: k.spentMicro,
    keyMonthlyCapCredits: k.row.monthly_cap_credits === null ? null : Number(k.row.monthly_cap_credits),
  });
  if (spend.ok === false) {
    const s = spend as { status: number; code: string; message: string };
    return fail(s.status, s.code, s.message);
  }

  const payload: Record<string, unknown> = { mode, seconds: plan.seconds };
  if (audio) payload.audio_url = audio.toString();
  if (mode === "cover") payload.image_url = image!.toString();
  else Object.assign(payload, { prompt, budget_gpu_s: plan.budgetGpuS, max_clips: plan.clips, steps: plan.steps, clip_seconds: plan.clipSeconds });

  let providerId = "";
  let paused = false;
  try {
    const r = await fetch(`${eng.url}/video`, { method: "POST", headers: { ...eng.auth, "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(30_000) });
    const { data: d, paused: p } = await readEngineResponse(r);
    paused = p;
    if (r.ok && typeof d?.id === "string" && /^fc-[A-Za-z0-9]+$/.test(d.id)) providerId = d.id;
  } catch { /* abaixo */ }
  if (!providerId && paused) return pausedFail("video", req);
  if (!providerId) return fail(503, "video_engine_unavailable", "The video engine is busy. Try again shortly. Nothing was charged.");

  const claims: VideoJobClaims = { p: providerId, k: k.row.id, m: mode, s: plan.seconds, c: plan.priceCapUsd, t: Math.floor(Date.now() / 1000), ...(endUser ? { u: endUser } : {}) };
  const id = await signVideoJob(secret(), claims);
  const est = priceRequest(billing, { channel: "wholesale", kind: "video", costUsd: plan.estimatedCostUsd });
  return json(202, {
    id, object: "video.job", mode, status: "processing", duration_seconds: plan.seconds, end_user: endUser,
    eta_seconds: mode === "cover" ? 30 : 90 + plan.clips * 80,
    estimate: { price_usd: est.ok ? est.priceUsd : null, credits: est.ok ? est.credits : null, max_price_usd: plan.priceCapUsd, scenes: plan.clips },
    poll: `/v1/videos/${id}`,
  });
}

function view(c: VideoJobClaims, id: string, extra: Record<string, unknown>) {
  return { id, object: "video.job", mode: c.m, duration_seconds: c.s, end_user: c.u ?? null, created_at: new Date(c.t * 1000).toISOString(), ...extra };
}

async function chargeVideo(admin: any, row: KeyRow, c: Pick<VideoJobClaims, "p" | "s"> & { m: string }, billing: BillingConfig, costUsd: number) {
  const price = priceRequest(billing, { channel: "wholesale", kind: "video", costUsd });
  if (!price.ok) return null;
  const model = c.m === "cover" ? "vertal-video-cover" : c.m === "cinema" ? "vertal-video-cinema" : c.m === "dance" ? "vertal-video-dance" : "vertal-video-ai";
  const { data: rec, error } = await admin.rpc("vertal_ai_record_usage", {
    _key_id: row.id, _owner_id: row.owner_id, _request_id: `video-job:${c.p}`, _model: model, _cost_class: "video",
    _prompt_tokens: 0, _completion_tokens: 0, _cost_micro: price.micro, _response: { kind: "video", mode: c.m, seconds: c.s, cost_usd: costUsd },
  });
  if (error) {
    console.error("[vertal-ai-api/video] record usage:", error.message);
    return null;
  }
  if (rec?.replayed) {
    // Já cobrado num poll anterior: devolve o que ficou registrado.
    const { data: u } = await admin.from("vertal_ai_usage").select("cost_micro").eq("id", rec.usage_id).maybeSingle();
    const micro = Number(u?.cost_micro ?? price.micro);
    return { credits: micro / MICRO, priceUsd: Math.round((micro / MICRO) * 0.03 * 1e6) / 1e6 };
  }
  if (rec?.debit_credits > 0) {
    const { error: chErr } = await admin.rpc("execute_atomic_credit_deduction", {
      _user_id: row.owner_id, _amount: rec.debit_credits, _reason: "vertal_ai_api:video", _category: "vertal_ai_api",
      _metadata: { key_id: row.id, usage_id: rec.usage_id, mode: c.m, seconds: c.s }, _idempotency_key: `vai-${rec.usage_id}`,
    });
    await admin.from("vertal_ai_usage").update({ charge_status: chErr ? "owed" : "charged" }).eq("id", rec.usage_id);
  }
  if (rec?.usage_id) await admin.from("vertal_ai_usage").update({ kind: "video", markup: price.markup, cost_usd: price.billedCostUsd }).eq("id", rec.usage_id).then(() => {}, () => {});
  return { credits: price.credits, priceUsd: price.priceUsd };
}

async function status(admin: any, row: KeyRow, billing: BillingConfig, cfg: VideoApiConfig, e: Env, id: string): Promise<Response> {
  const c = await verifyVideoJob(secret(), id, row.id);
  if (!c) return fail(404, "not_found", "Video job not found.");
  const path = outPath(row.owner_id, c);

  // Já pronto antes (MP4 guardado): só assina de novo (e a cobrança é idempotente).
  const existing = await admin.storage.from(BUCKET).createSignedUrl(path, RESULT_TTL_S);
  const eng = engine(e);
  let st: any = null;
  if (existing.data?.signedUrl && eng) {
    try {
      const r = await fetch(`${eng.url}/status?id=${encodeURIComponent(c.p)}`, { headers: eng.auth, signal: AbortSignal.timeout(15_000) });
      const d = await r.json().catch(() => null);
      if (d?.status === "completed") st = d;
    } catch { /* cobrança já registrada ou CPU só */ }
  }
  if (!existing.data?.signedUrl) {
    if (!eng) return json(200, view(c, id, { status: "processing" }));
    try {
      const r = await fetch(`${eng.url}/status?id=${encodeURIComponent(c.p)}`, { headers: eng.auth, signal: AbortSignal.timeout(15_000) });
      st = await r.json().catch(() => ({}));
      if (r.status === 404 || st?.status === "failed" || st?.status === "expired") {
        return json(200, view(c, id, { status: "failed", error: String(st?.status ?? "job_not_found"), message: "Generation failed. Nothing was charged." }));
      }
      if (st?.status !== "completed") {
        if (Date.now() / 1000 - c.t > 2 * 3600) return json(200, view(c, id, { status: "failed", error: "timeout", message: "Generation failed. Nothing was charged." }));
        return json(200, view(c, id, { status: "processing" }));
      }
      const res = await fetch(`${eng.url}/result?id=${encodeURIComponent(c.p)}`, { headers: eng.auth, signal: AbortSignal.timeout(120_000) });
      if (!res.ok) return json(200, view(c, id, { status: "processing" }));
      const up = await admin.storage.from(BUCKET).upload(path, new Uint8Array(await res.arrayBuffer()), { contentType: "video/mp4", upsert: true });
      if (up.error) {
        console.error("[vertal-ai-api/video] upload:", up.error.message);
        return json(200, view(c, id, { status: "processing" }));
      }
    } catch {
      return json(200, view(c, id, { status: "processing" }));
    }
  }
  const signed = existing.data?.signedUrl ? existing : await admin.storage.from(BUCKET).createSignedUrl(path, RESULT_TTL_S);
  if (!signed.data?.signedUrl) return json(200, view(c, id, { status: "processing" }));

  // Custo real (GPU medida pelo motor + CPU), nunca acima do teto do pedido.
  const real = videoCostUsd(cfg, st ? Number(st.gpu_s ?? 0) : 0, st ? Number(st.cpu_s ?? 0) : 60);
  const cost = cappedCostUsd(cfg, { priceCapUsd: c.c }, real);
  const billed = await chargeVideo(admin, row, c, billing, cost);
  return json(200, view(c, id, {
    status: "completed",
    video_url: signed.data.signedUrl,
    expires_in: RESULT_TTL_S,
    ...(st ? { scenes: st.clips ?? null, render_seconds: st.cpu_s ?? null, gpu_seconds: st.gpu_s ?? null } : {}),
    billing: billed ? { credits: billed.credits, price_usd: billed.priceUsd } : null,
  }));
}

// ───────────────────────────── MODO CINEMA ─────────────────────────────

function cinemaEngine(e: Env) {
  const url = cinemaEngineUrl(e);
  const token = (e.VERTAL_OWN_VIDEO_TOKEN ?? "").trim();
  return url && token ? { url, auth: { Authorization: `Bearer ${token}` } } : null;
}
const cinemaPath = (owner: string, c: MediaJobClaims, ext: "mp4" | "jpg") => `${owner}/videos/api/cinema/${c.p}.${ext}`;

async function createCinema(
  req: Request, body: Record<string, unknown>, admin: any, k: { row: KeyRow; spentMicro: number }, billing: BillingConfig, e: Env, deps: MediaDeps,
): Promise<Response> {
  const eng = cinemaEngine(e);
  if (!eng) return fail(503, "video_engine_unavailable", "The cinema engine is unavailable. Nothing was charged.");
  const ccfg = loadCinemaConfig(e, billing.wholesaleMarkup);
  const parsed = parseCinemaRequest(ccfg, body);
  if (parsed.ok === false) return fail(parsed.status, parsed.code, parsed.message);
  const r = parsed.req;
  // Sem país do usuário final no corpo: usa o país da requisição (Cloudflare/Supabase) para a regra de território do foley.
  if (!r.region) r.region = normRegion(req.headers.get("cf-ipcountry") ?? req.headers.get("x-country-code") ?? req.headers.get("x-vercel-ip-country"));
  const endUser = body.end_user == null ? null : cleanEndUser(body.end_user);
  if (body.end_user != null && !endUser) return fail(400, "invalid_end_user", "end_user must be 1-128 chars [A-Za-z0-9._:@-].");

  const costCap = cinemaCostCapUsd(ccfg, r.seconds);
  const balance = await balanceOf(admin, k.row.owner_id);
  const g = wholesaleBalanceGate(balance, pickBillingLocale([req.headers.get("Accept-Language")]));
  if (g.ok === false) return fail(g.status, g.code, g.message);
  const worst = priceRequest(billing, { channel: "wholesale", kind: "video", costUsd: costCap });
  const { data: carry } = await admin.from("vertal_ai_carry").select("carry_micro").eq("owner_id", k.row.owner_id).maybeSingle();
  const spend = checkSpend({
    balanceCredits: balance,
    carryMicro: Number(carry?.carry_micro ?? 0),
    maxCostMicro: worst.ok ? worst.micro : 0,
    keySpentMicroThisMonth: k.spentMicro,
    keyMonthlyCapCredits: k.row.monthly_cap_credits === null ? null : Number(k.row.monthly_cap_credits),
  });
  if (spend.ok === false) {
    const s = spend as { status: number; code: string; message: string };
    return fail(s.status, s.code, s.message);
  }

  // Roteiro + decupagem pela LLM da Vertal (sem planos do cliente). Falhou → o motor faz a decupagem padrão.
  let sp = null;
  if (!r.shots.length && deps.llm) {
    const m = screenplayMessages(r);
    sp = parseScreenplay(await deps.llm(m.system, m.user, 3500).catch(() => null), r);
  }
  const payload = cinemaEnginePayload(ccfg, r, sp, costCap);
  let providerId = "";
  let paused = false;
  try {
    const res = await fetch(`${eng.url}/cinema`, { method: "POST", headers: { ...eng.auth, "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(30_000) });
    const { data: d, paused: p } = await readEngineResponse(res);
    paused = p;
    if (res.ok && typeof d?.id === "string" && /^fc-[A-Za-z0-9]+$/.test(d.id)) providerId = d.id;
  } catch { /* abaixo */ }
  if (!providerId && paused) return pausedFail("cinema", req);
  if (!providerId) return fail(503, "video_engine_unavailable", "The cinema engine is busy. Try again shortly. Nothing was charged.");

  const claims: MediaJobClaims = { p: providerId, k: k.row.id, m: "cinema", s: r.seconds, c: costCap, t: Math.floor(Date.now() / 1000), ...(endUser ? { u: endUser } : {}) };
  const id = await signMediaJob(secret(), "cin", claims);
  const estCost = Math.min(costCap, ccfg.estCostUsdPerSec * r.seconds + 0.15);
  const est = priceRequest(billing, { channel: "wholesale", kind: "video", costUsd: estCost });
  const shots = payload.shots ?? [];
  return json(202, {
    id, object: "video.job", mode: "cinema", status: "processing", style: r.style, aspect: r.aspect, duration_seconds: r.seconds, end_user: endUser,
    eta_seconds: 150 + Math.ceil(Math.max(1, shots.length || r.seconds / 5) / 2) * 130,
    plan: {
      title: payload.title || null, screenplay: sp ? "vertal_ai" : r.shots.length ? "client" : "engine_default",
      shots: shots.map((s) => ({ camera: s.camera, seconds: s.seconds, action: s.action, dialogue: s.dialogue ?? null, sound: s.sound ?? null })),
      score: (payload.music && typeof payload.music === "object" && "score" in payload.music ? payload.music.score : null) ?? null,
      scene_sound: payload.scene_sound,
      characters: withSeeds(payload.characters as any),
    },
    estimate: {
      price_usd: est.ok ? est.priceUsd : null, credits: est.ok ? est.credits : null, max_price_usd: worst.ok ? worst.priceUsd : null,
      max_cost_usd: costCap, suggested_retail_price_usd: cinemaRetailPriceUsd(ccfg, estCost),
    },
    poll: `/v1/videos/${id}`,
  });
}

function cinemaView(c: MediaJobClaims, id: string, extra: Record<string, unknown>) {
  return { id, object: "video.job", mode: "cinema", duration_seconds: c.s, end_user: c.u ?? null, created_at: new Date(c.t * 1000).toISOString(), ...extra };
}

async function statusCinema(admin: any, row: KeyRow, billing: BillingConfig, e: Env, id: string, charge = true): Promise<Response> {
  const c = await verifyMediaJob(secret(), "cin", id, row.id);
  if (!c) return fail(404, "not_found", "Video job not found.");
  const vpath = cinemaPath(row.owner_id, c, "mp4");
  const ppath = cinemaPath(row.owner_id, c, "jpg");
  const eng = cinemaEngine(e);
  const existing = await admin.storage.from(BUCKET).createSignedUrl(vpath, RESULT_TTL_S);
  let st: any = null;
  if (eng) {
    try {
      const r = await fetch(`${eng.url}/status?id=${encodeURIComponent(c.p)}`, { headers: eng.auth, signal: AbortSignal.timeout(15_000) });
      st = await r.json().catch(() => null);
      if (!existing.data?.signedUrl && (r.status === 404 || st?.status === "failed" || st?.status === "expired")) {
        return json(200, cinemaView(c, id, { status: "failed", error: String(st?.error ?? st?.status ?? "job_not_found"), message: "Generation failed. Nothing was charged." }));
      }
    } catch { /* abaixo */ }
  }
  if (!existing.data?.signedUrl) {
    if (!eng || st?.status !== "completed") {
      if (Date.now() / 1000 - c.t > 4 * 3600) return json(200, cinemaView(c, id, { status: "failed", error: "timeout", message: "Generation failed. Nothing was charged." }));
      return json(200, cinemaView(c, id, { status: "processing", stage: st?.stage ?? null }));
    }
    try {
      const [v, p] = await Promise.all([
        fetch(`${eng.url}/result?id=${encodeURIComponent(c.p)}`, { headers: eng.auth, signal: AbortSignal.timeout(120_000) }),
        fetch(`${eng.url}/result?id=${encodeURIComponent(c.p)}&part=poster`, { headers: eng.auth, signal: AbortSignal.timeout(60_000) }),
      ]);
      if (!v.ok) return json(200, cinemaView(c, id, { status: "processing", stage: "upload" }));
      const up = await admin.storage.from(BUCKET).upload(vpath, new Uint8Array(await v.arrayBuffer()), { contentType: "video/mp4", upsert: true });
      if (up.error) {
        console.error("[vertal-ai-api/cinema] upload:", up.error.message);
        return json(200, cinemaView(c, id, { status: "processing", stage: "upload" }));
      }
      if (p.ok) await admin.storage.from(BUCKET).upload(ppath, new Uint8Array(await p.arrayBuffer()), { contentType: "image/jpeg", upsert: true });
    } catch {
      return json(200, cinemaView(c, id, { status: "processing", stage: "upload" }));
    }
  }
  const signed = existing.data?.signedUrl ? existing : await admin.storage.from(BUCKET).createSignedUrl(vpath, RESULT_TTL_S);
  if (!signed.data?.signedUrl) return json(200, cinemaView(c, id, { status: "processing", stage: "upload" }));
  const poster = await admin.storage.from(BUCKET).createSignedUrl(ppath, RESULT_TTL_S);
  // Custo real medido pelo motor (GPU por tipo + CPU), nunca acima do teto do pedido.
  const measured = st && typeof st.cost_usd === "number" ? st.cost_usd : c.c;
  const cost = Math.round(Math.min(measured, c.c) * 1e6) / 1e6;
  const billed = charge ? await chargeVideo(admin, row, { p: c.p, s: c.s, m: "cinema" }, billing, cost) : null;
  const ccfg = loadCinemaConfig(e, billing.wholesaleMarkup);
  return json(200, cinemaView(c, id, {
    status: "completed",
    video_url: signed.data.signedUrl,
    poster_url: poster.data?.signedUrl ?? null,
    expires_in: RESULT_TTL_S,
    ...(st ? { shots: st.shots ?? null, size: st.size ?? null, fps: st.fps ?? null, style: st.style ?? null, aspect: st.aspect ?? null, characters: st.characters ?? null, render_seconds: st.total_s ?? null } : {}),
    billing: billed ? { credits: billed.credits, price_usd: billed.priceUsd } : null,
    cost_usd: cost,
    suggested_retail_price_usd: cinemaRetailPriceUsd(ccfg, cost),
  }));
}

// ───────────────────────────── MODO DANÇA ─────────────────────────────

function danceEngine(e: Env) {
  const url = danceEngineUrl(e);
  const token = (e.VERTAL_OWN_VIDEO_TOKEN ?? "").trim();
  return url && token ? { url, auth: { Authorization: `Bearer ${token}` } } : null;
}
const dancePath = (owner: string, c: MediaJobClaims, ext: "mp4" | "jpg") => `${owner}/videos/api/dance/${c.p}.${ext}`;

function toB64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function fetchMedia(raw: string, maxBytes: number): Promise<string | null> {
  const u = safeFetchUrl(raw);
  if (!u) return null;
  try {
    const r = await fetch(u, { signal: AbortSignal.timeout(30_000), redirect: "follow" });
    if (!r.ok) return null;
    const b = new Uint8Array(await r.arrayBuffer());
    return b.length > 0 && b.length <= maxBytes ? toB64(b) : null;
  } catch {
    return null;
  }
}

async function createDance(req: Request, body: Record<string, unknown>, admin: any, k: { row: KeyRow; spentMicro: number }, billing: BillingConfig, e: Env): Promise<Response> {
  const eng = danceEngine(e);
  if (!eng) return fail(503, "video_engine_unavailable", "The dance engine is unavailable. Nothing was charged.");
  const cfg = loadDanceConfig(e);
  const parsed = parseDanceRequest(cfg, body);
  if (parsed.ok === false) return fail(parsed.status, parsed.code, parsed.message);
  const r = parsed.req;
  const endUser = body.end_user == null ? null : cleanEndUser(body.end_user);
  if (body.end_user != null && !endUser) return fail(400, "invalid_end_user", "end_user must be 1-128 chars [A-Za-z0-9._:@-].");
  if (cfg.charge) {
    const balance = await balanceOf(admin, k.row.owner_id);
    const g = wholesaleBalanceGate(balance, pickBillingLocale([req.headers.get("Accept-Language")]));
    if (g.ok === false) return fail(g.status, g.code, g.message);
  }
  const photo = r.imageB64 ?? (r.imageUrl ? await fetchMedia(r.imageUrl, 10_000_000) : null);
  if (!photo) return fail(400, "invalid_image", "Could not read the photo (https, JPEG/PNG under 10 MB).");
  const music = r.audioUrl ? await fetchMedia(r.audioUrl, 20_000_000) : null;
  if (r.audioUrl && !music) return fail(400, "invalid_audio", "Could not read audio_url (https, under 20 MB).");
  const motion = r.motionUrl ? await fetchMedia(r.motionUrl, 40_000_000) : null;
  if (r.motionUrl && !motion) return fail(400, "invalid_motion", "Could not read motion_url (https, under 40 MB).");
  const payload = {
    photo_b64: photo, consent: true, seconds: r.seconds, aspect: r.aspect, choreo: r.choreo, steps: cfg.steps, budget_usd: cfg.maxCostUsd,
    ...(music ? { music_b64: music } : { music: r.music }), ...(motion ? { motion_b64: motion } : {}),
  };
  let providerId = "";
  let paused = false;
  try {
    const res = await fetch(`${eng.url}/dance`, { method: "POST", headers: { ...eng.auth, "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(60_000) });
    const { data: d, paused: p } = await readEngineResponse(res);
    paused = p;
    if (res.ok && typeof d?.id === "string" && /^fc-[A-Za-z0-9]+$/.test(d.id)) providerId = d.id;
  } catch { /* abaixo */ }
  if (!providerId && paused) return pausedFail("dance", req);
  if (!providerId) return fail(503, "video_engine_unavailable", "The dance engine is busy. Try again shortly. Nothing was charged.");
  const claims: MediaJobClaims = { p: providerId, k: k.row.id, m: "dance", s: r.seconds, c: cfg.maxCostUsd, t: Math.floor(Date.now() / 1000), ...(endUser ? { u: endUser } : {}) };
  const id = await signMediaJob(secret(), "dnc", claims);
  const est2 = danceEstCostUsd(2, r.seconds);
  return json(202, {
    id, object: "video.job", mode: "dance", status: "processing", aspect: r.aspect, choreo: r.choreo, duration_seconds: r.seconds, end_user: endUser,
    eta_seconds: 240 + Math.ceil(r.seconds / 5) * 90,
    estimate: { cost_usd_two_people: est2, suggested_retail_price_usd_two_people: danceRetailPriceUsd(cfg, est2), max_cost_usd: cfg.maxCostUsd, charged: cfg.charge },
    labels: { ai_generated: true, watermark: "Vertal Company + Gerado por IA" },
    poll: `/v1/videos/${id}`,
  });
}

function danceView(c: MediaJobClaims, id: string, extra: Record<string, unknown>) {
  return { id, object: "video.job", mode: "dance", duration_seconds: c.s, end_user: c.u ?? null, created_at: new Date(c.t * 1000).toISOString(), ...extra };
}

const DANCE_FAIL_MSG: Record<string, string> = {
  blocked: "The photo was blocked by safety review (minors, public figures or nudity are not allowed). Nothing was charged.",
  consent_required: "Consent is required. Nothing was charged.",
  no_person: "No person was found in the photo. Nothing was charged.",
  too_many_people: "The photo has more than 5 people. Nothing was charged.",
  cost_guard: "The video would exceed the cost limit. Nothing was charged.",
};

async function statusDance(admin: any, row: KeyRow, billing: BillingConfig, e: Env, id: string): Promise<Response> {
  const c = await verifyMediaJob(secret(), "dnc", id, row.id);
  if (!c) return fail(404, "not_found", "Video job not found.");
  const vpath = dancePath(row.owner_id, c, "mp4");
  const ppath = dancePath(row.owner_id, c, "jpg");
  const eng = danceEngine(e);
  const existing = await admin.storage.from(BUCKET).createSignedUrl(vpath, RESULT_TTL_S);
  let st: any = null;
  if (eng) {
    try {
      const r = await fetch(`${eng.url}/status?id=${encodeURIComponent(c.p)}`, { headers: eng.auth, signal: AbortSignal.timeout(15_000) });
      st = await r.json().catch(() => null);
      if (!existing.data?.signedUrl && (r.status === 404 || st?.status === "failed" || st?.status === "expired")) {
        const err = String(st?.error ?? st?.status ?? "job_not_found");
        return json(200, danceView(c, id, { status: "failed", error: err, message: DANCE_FAIL_MSG[err] ?? "Generation failed. Nothing was charged." }));
      }
    } catch { /* abaixo */ }
  }
  if (!existing.data?.signedUrl) {
    if (!eng || st?.status !== "completed") {
      if (Date.now() / 1000 - c.t > 4 * 3600) return json(200, danceView(c, id, { status: "failed", error: "timeout", message: "Generation failed. Nothing was charged." }));
      return json(200, danceView(c, id, { status: "processing", stage: st?.stage ?? null }));
    }
    try {
      const [v, p] = await Promise.all([
        fetch(`${eng.url}/result?id=${encodeURIComponent(c.p)}`, { headers: eng.auth, signal: AbortSignal.timeout(120_000) }),
        fetch(`${eng.url}/result?id=${encodeURIComponent(c.p)}&part=poster`, { headers: eng.auth, signal: AbortSignal.timeout(60_000) }),
      ]);
      if (!v.ok) return json(200, danceView(c, id, { status: "processing", stage: "upload" }));
      const up = await admin.storage.from(BUCKET).upload(vpath, new Uint8Array(await v.arrayBuffer()), { contentType: "video/mp4", upsert: true });
      if (up.error) return json(200, danceView(c, id, { status: "processing", stage: "upload" }));
      if (p.ok) await admin.storage.from(BUCKET).upload(ppath, new Uint8Array(await p.arrayBuffer()), { contentType: "image/jpeg", upsert: true });
    } catch {
      return json(200, danceView(c, id, { status: "processing", stage: "upload" }));
    }
  }
  const signed = existing.data?.signedUrl ? existing : await admin.storage.from(BUCKET).createSignedUrl(vpath, RESULT_TTL_S);
  if (!signed.data?.signedUrl) return json(200, danceView(c, id, { status: "processing", stage: "upload" }));
  const poster = await admin.storage.from(BUCKET).createSignedUrl(ppath, RESULT_TTL_S);
  const cfg = loadDanceConfig(e);
  const measured = st && typeof st.cost_usd === "number" ? st.cost_usd : c.c;
  const cost = Math.round(Math.min(measured, c.c) * 1e6) / 1e6;
  const billed = cfg.charge ? await chargeVideo(admin, row, { p: c.p, s: c.s, m: "dance" }, billing, cost) : null;
  return json(200, danceView(c, id, {
    status: "completed", video_url: signed.data.signedUrl, poster_url: poster.data?.signedUrl ?? null, expires_in: RESULT_TTL_S,
    ...(st ? { people: st.people ?? null, bpm: st.bpm ?? null, aligned_beats: st.aligned_beats ?? null, size: st.size ?? null, fps: st.fps ?? null, aspect: st.aspect ?? null, render_seconds: st.total_s ?? null } : {}),
    labels: { ai_generated: true }, billing: billed ? { credits: billed.credits, price_usd: billed.priceUsd } : null, charged: !!billed,
    cost_usd: cost, suggested_retail_price_usd: danceRetailPriceUsd(cfg, cost),
  }));
}

// ───────────────────────── AGENTES DA VERTAL (Vertal Chat) ─────────────────────────
// O agente do Vertal Chat chama os MESMOS modos da API (dança e cinema) em nome do usuário logado, sem chave de API:
// uma "chave virtual" por usuário (id = id do usuário) assina os jobs, então só ele acompanha os próprios vídeos.
// Quem pode usar decide o chamador (creative-video: VERTAL_DANCE_CHAT_* — padrão só a conta do Laércio).
// COBRANÇA: nenhuma por este caminho (dança sem preço aprovado; cinema só para a lista de teste). Os vídeos levam
// a logo Vertal Company + "Gerado por IA" (o motor grava no quadro).
export type AgentVideoKind = "dance" | "cinema";

export async function handleAgentVideo(
  req: Request, admin: any, userId: string, kind: AgentVideoKind, body: Record<string, unknown>, deps: MediaDeps = {},
): Promise<Response> {
  const e = env();
  const billing = loadBilling(e.VERTAL_BILLING_CONFIG).config;
  const row: KeyRow = { id: userId, owner_id: userId, rpm: 10, monthly_cap_credits: null };
  const k = { row, spentMicro: 0 };
  const statusId = body.action === "status" ? String(body.id ?? "") : "";
  try {
    if (kind === "dance") {
      if (statusId) return await statusDance(admin, row, billing, { ...e, VERTAL_VIDEO_API_DANCE_CHARGE: "false" }, statusId);
      return await createDance(req, { ...body, mode: "dance" }, admin, k, billing, { ...e, VERTAL_VIDEO_API_DANCE_CHARGE: "false" });
    }
    if (statusId) return await statusCinema(admin, row, billing, e, statusId, false);
    return await createCinema(req, { ...body, mode: "cinema" }, admin, k, billing, e, deps);
  } catch (err) {
    console.error("[vertal-ai-api/agent-video]", err instanceof Error ? err.message : err);
    return fail(500, "internal_error", "Internal error.");
  }
}
