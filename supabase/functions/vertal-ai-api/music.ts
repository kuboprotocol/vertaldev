// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- cliente Supabase sem tipos gerados nas edge functions */
// VERTAL AI API · MÚSICA (marca branca). Rotas (Authorization: Bearer vtl_ai_…):
//
//   POST /v1/music/generations {prompt, lyrics?, instrumental?, duration_seconds? (10–240, padrão 60), language?, bpm?, key?,
//                               quality?: "studio"|"standard", stems?: bool, write_lyrics?: bool, seed?, end_user?}
//                              → 202 {id, object:"music.job", status:"processing", estimate, poll}
//   GET  /v1/music/{id}        status; pronto → audio_url (MP3 320 kbps masterizado, 7 dias), stems_url (zip, se pedido),
//                              lyrics e o preço cobrado
//
// Motor: app Modal "vertal-music" (o MESMO do painel Música): quality "studio" = rota /studio (ACE-Step 1.5 XL SFT,
// 50 passos, estrutura intro/verso/refrão/ponte, masterização -14 LUFS, stems Demucs); "standard" = /submit (Turbo, rápido).
// Sem letra e com vocal: a LLM da Vertal escreve a letra com seções antes (write_lyrics=false desliga).
// Cobrança (regra de sempre, cobrança v2): atacado = max(custo real de GPU medido, piso "singing") × 1,20 em créditos
// pré-pagos, só o que fica pronto (idempotente por job), nunca acima do teto do pior caso; saldo zero → 402.
// Liga por chave: features {"music": true} (ou VERTAL_MUSIC_API_ENABLED + _KEY_IDS). VERTAL_MUSIC_API_ENABLED=false desliga.
// Sem tabela nova: id assinado (HMAC) amarrado à chave; arquivos em uploads/{dono}/music/api/{job}.mp3|.zip.
import { checkSpend, MICRO } from "../_shared/vertalCodeAi/pricing.ts";
import { expandBillingEnv, loadBilling, pickBillingLocale, priceRequest, wholesaleBalanceGate, type BillingConfig } from "../_shared/vertalCodeAi/billing.ts";
import { cleanEndUser } from "../_shared/vertalCodeAi/voiceApi.ts";
import { resolveEnvForRun } from "../_shared/kuboSecrets.ts";
import {
  cleanLyrics, lyricsMessages, matchMusicRoute, mediaEnvFrom, musicApiEnabledFor, musicCostUsd, musicWorstCostUsd, parseMusicRequest,
  signMediaJob, verifyMediaJob, type MediaJobClaims,
} from "../_shared/vertalCodeAi/cinemaApi.ts";
import type { MediaDeps } from "./video.ts";
import { authKey, balanceOf, fail, json, pausedFail, type KeyRow } from "./voice.ts";
import { readEngineResponse } from "../_shared/vertalCodeAi/enginePaused.ts";

type Env = Record<string, string | undefined>;
const RESULT_TTL_S = 7 * 24 * 3600;
const BUCKET = "uploads";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const secret = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

let vault: { at: number; env: Record<string, string> } | null = null;
/** Motor de música: VERTAL_OWN_MUSIC_URL/_TOKEN (segredo avulso, VERTAL_GPU_CONFIG ou o cofre da conta dona, como o creative-music). */
async function musicEnv(admin: any): Promise<Env> {
  const base = expandBillingEnv(mediaEnvFrom(Deno.env.toObject()));
  const missing = ["VERTAL_OWN_MUSIC_URL", "VERTAL_OWN_MUSIC_TOKEN"].filter((k) => !(base[k] ?? "").trim());
  if (missing.length) {
    if (!vault || Date.now() - vault.at > 300_000) {
      const owner = (base.VERTAL_MUSIC_KEYS_OWNER ?? base.VERTAL_FREE_KEYS_OWNER ?? "").trim();
      let env: Record<string, string> = {};
      if (UUID_RE.test(owner)) {
        try {
          env = (await resolveEnvForRun(admin, owner, missing, { target: "vertal_ai_api_music" })).env;
        } catch (e) {
          console.warn(`[vertal-ai-api/music] vault: ${e instanceof Error ? e.message : "err"}`);
        }
      }
      vault = { at: Date.now(), env };
    }
    for (const k of missing) if (vault.env[k]) base[k] = vault.env[k];
  }
  return base;
}

function engine(e: Env) {
  const url = (e.VERTAL_OWN_MUSIC_URL ?? "").trim().replace(/\/+$/, "");
  const token = (e.VERTAL_OWN_MUSIC_TOKEN ?? "").trim();
  return /^https:\/\//i.test(url) && token ? { url, auth: { Authorization: `Bearer ${token}` } } : null;
}

const path = (owner: string, c: MediaJobClaims, ext: "mp3" | "zip") => `${owner}/music/api/${c.p}.${ext}`;

export async function handleMusicApi(req: Request, admin: any, p: string, deps: MediaDeps = {}): Promise<Response | null> {
  const route = matchMusicRoute(req.method, p);
  if (route === "not_music") return null;
  if (route === null) return fail(405, "method_not_allowed", "Method not allowed for this route.");
  const k = await authKey(req, admin);
  if (k instanceof Response) return k;
  const e = await musicEnv(admin);
  const { data: feat } = await admin.from("vertal_ai_api_keys").select("features").eq("id", k.row.id).maybeSingle().then((r: any) => r, () => ({ data: null }));
  if (!musicApiEnabledFor(e, { id: k.row.id, features: feat?.features })) return fail(404, "music_api_disabled", "Music endpoints are not enabled for this key yet.");
  const billing = loadBilling(e.VERTAL_BILLING_CONFIG).config;
  try {
    return route.r === "create" ? await create(req, admin, k, billing, e, deps) : await status(admin, k.row, billing, e, route.id);
  } catch (err) {
    console.error("[vertal-ai-api/music]", err instanceof Error ? err.message : err);
    return fail(500, "internal_error", "Internal error.");
  }
}

async function create(req: Request, admin: any, k: { row: KeyRow; spentMicro: number }, billing: BillingConfig, e: Env, deps: MediaDeps): Promise<Response> {
  const eng = engine(e);
  if (!eng) return fail(503, "music_engine_unavailable", "The music engine is unavailable. Nothing was charged.");
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const parsed = parseMusicRequest(body);
  if (parsed.ok === false) return fail(parsed.status, parsed.code, parsed.message);
  const r = parsed.req;
  const endUser = body.end_user == null ? null : cleanEndUser(body.end_user);
  if (body.end_user != null && !endUser) return fail(400, "invalid_end_user", "end_user must be 1-128 chars [A-Za-z0-9._:@-].");

  const worstCost = musicWorstCostUsd(r);
  const balance = await balanceOf(admin, k.row.owner_id);
  const g = wholesaleBalanceGate(balance, pickBillingLocale([req.headers.get("Accept-Language")]));
  if (g.ok === false) return fail(g.status, g.code, g.message);
  const worst = priceRequest(billing, { channel: "wholesale", kind: "singing", costUsd: worstCost });
  const { data: carry } = await admin.from("vertal_ai_carry").select("carry_micro").eq("owner_id", k.row.owner_id).maybeSingle();
  const spend = checkSpend({
    balanceCredits: balance, carryMicro: Number(carry?.carry_micro ?? 0), maxCostMicro: worst.ok ? worst.micro : 0,
    keySpentMicroThisMonth: k.spentMicro, keyMonthlyCapCredits: k.row.monthly_cap_credits === null ? null : Number(k.row.monthly_cap_credits),
  });
  if (spend.ok === false) {
    const s = spend as { status: number; code: string; message: string };
    return fail(s.status, s.code, s.message);
  }

  let lyrics = r.lyrics;
  if (r.writeLyrics && deps.llm) {
    const m = lyricsMessages(r);
    lyrics = cleanLyrics(await deps.llm(m.system, m.user, 1200).catch(() => null));
  }
  const payload: Record<string, unknown> = {
    prompt: r.prompt, lyrics, instrumental: r.instrumental || !lyrics, seconds: r.seconds, language: r.language, stems: r.stems,
    ...(r.bpm ? { bpm: r.bpm } : {}), ...(r.key ? { key: r.key } : {}), ...(r.seed != null ? { seed: r.seed } : {}),
  };
  let providerId = "";
  let paused = false;
  try {
    const res = await fetch(`${eng.url}/${r.quality === "studio" ? "studio" : "submit"}`, {
      method: "POST", headers: { ...eng.auth, "Content-Type": "application/json" }, body: JSON.stringify(payload), signal: AbortSignal.timeout(30_000),
    });
    const { data: d, paused: p } = await readEngineResponse(res);
    paused = p;
    if (res.ok && typeof d?.id === "string" && /^fc-[A-Za-z0-9]+$/.test(d.id)) providerId = d.id;
  } catch { /* abaixo */ }
  if (!providerId && paused) return pausedFail("music", req);
  if (!providerId) return fail(503, "music_engine_unavailable", "The music engine is busy. Try again shortly. Nothing was charged.");

  const claims: MediaJobClaims = {
    p: providerId, k: k.row.id, m: r.quality, s: r.seconds, c: worstCost, t: Math.floor(Date.now() / 1000),
    ...(endUser ? { u: endUser } : {}), ...(r.stems && r.quality === "studio" ? { x: 1 } : {}),
  };
  const id = await signMediaJob(secret(), "mus", claims);
  const est = priceRequest(billing, { channel: "wholesale", kind: "singing", costUsd: worstCost * 0.6 });
  return json(202, {
    id, object: "music.job", status: "processing", quality: r.quality, duration_seconds: r.seconds, end_user: endUser,
    lyrics: lyrics || null, eta_seconds: r.quality === "studio" ? 60 + Math.round(r.seconds * 0.4) : 30,
    estimate: { price_usd: est.ok ? est.priceUsd : null, credits: est.ok ? est.credits : null, max_price_usd: worst.ok ? worst.priceUsd : null },
    poll: `/v1/music/${id}`,
  });
}

async function charge(admin: any, row: KeyRow, c: MediaJobClaims, billing: BillingConfig, costUsd: number) {
  const price = priceRequest(billing, { channel: "wholesale", kind: "singing", costUsd });
  if (!price.ok) return null;
  const { data: rec, error } = await admin.rpc("vertal_ai_record_usage", {
    _key_id: row.id, _owner_id: row.owner_id, _request_id: `music-job:${c.p}`, _model: `vertal-music-${c.m}`, _cost_class: "singing",
    _prompt_tokens: 0, _completion_tokens: 0, _cost_micro: price.micro, _response: { kind: "music", quality: c.m, seconds: c.s, cost_usd: costUsd },
  });
  if (error) {
    console.error("[vertal-ai-api/music] record usage:", error.message);
    return null;
  }
  if (rec?.replayed) {
    const { data: u } = await admin.from("vertal_ai_usage").select("cost_micro").eq("id", rec.usage_id).maybeSingle();
    const micro = Number(u?.cost_micro ?? price.micro);
    return { credits: micro / MICRO, priceUsd: Math.round((micro / MICRO) * 0.03 * 1e6) / 1e6 };
  }
  if (rec?.debit_credits > 0) {
    const { error: chErr } = await admin.rpc("execute_atomic_credit_deduction", {
      _user_id: row.owner_id, _amount: rec.debit_credits, _reason: "vertal_ai_api:music", _category: "vertal_ai_api",
      _metadata: { key_id: row.id, usage_id: rec.usage_id, quality: c.m, seconds: c.s }, _idempotency_key: `vai-${rec.usage_id}`,
    });
    await admin.from("vertal_ai_usage").update({ charge_status: chErr ? "owed" : "charged" }).eq("id", rec.usage_id);
  }
  if (rec?.usage_id) await admin.from("vertal_ai_usage").update({ kind: "singing", markup: price.markup, cost_usd: price.billedCostUsd }).eq("id", rec.usage_id).then(() => {}, () => {});
  return { credits: price.credits, priceUsd: price.priceUsd };
}

function view(c: MediaJobClaims, id: string, extra: Record<string, unknown>) {
  return { id, object: "music.job", quality: c.m, duration_seconds: c.s, end_user: c.u ?? null, created_at: new Date(c.t * 1000).toISOString(), ...extra };
}

async function status(admin: any, row: KeyRow, billing: BillingConfig, e: Env, id: string): Promise<Response> {
  const c = await verifyMediaJob(secret(), "mus", id, row.id);
  if (!c) return fail(404, "not_found", "Music job not found.");
  const mp3 = path(row.owner_id, c, "mp3");
  const zip = path(row.owner_id, c, "zip");
  const eng = engine(e);
  const existing = await admin.storage.from(BUCKET).createSignedUrl(mp3, RESULT_TTL_S);
  let st: any = null;
  if (eng) {
    try {
      const r = await fetch(`${eng.url}/status?id=${encodeURIComponent(c.p)}`, { headers: eng.auth, signal: AbortSignal.timeout(15_000) });
      st = await r.json().catch(() => null);
      if (!existing.data?.signedUrl && (r.status === 404 || st?.status === "failed" || st?.status === "expired")) {
        return json(200, view(c, id, { status: "failed", error: String(st?.status ?? "job_not_found"), message: "Generation failed. Nothing was charged." }));
      }
    } catch { /* abaixo */ }
  }
  if (!existing.data?.signedUrl) {
    if (!eng || st?.status !== "completed") {
      if (Date.now() / 1000 - c.t > 3600) return json(200, view(c, id, { status: "failed", error: "timeout", message: "Generation failed. Nothing was charged." }));
      return json(200, view(c, id, { status: "processing" }));
    }
    try {
      const a = await fetch(`${eng.url}/result?id=${encodeURIComponent(c.p)}`, { headers: eng.auth, signal: AbortSignal.timeout(60_000) });
      if (!a.ok) return json(200, view(c, id, { status: "processing" }));
      const up = await admin.storage.from(BUCKET).upload(mp3, new Uint8Array(await a.arrayBuffer()), { contentType: "audio/mpeg", upsert: true });
      if (up.error) return json(200, view(c, id, { status: "processing" }));
      if (c.x) {
        const z = await fetch(`${eng.url}/result?id=${encodeURIComponent(c.p)}&part=stems`, { headers: eng.auth, signal: AbortSignal.timeout(90_000) });
        if (z.ok) await admin.storage.from(BUCKET).upload(zip, new Uint8Array(await z.arrayBuffer()), { contentType: "application/zip", upsert: true });
      }
    } catch {
      return json(200, view(c, id, { status: "processing" }));
    }
  }
  const signed = existing.data?.signedUrl ? existing : await admin.storage.from(BUCKET).createSignedUrl(mp3, RESULT_TTL_S);
  if (!signed.data?.signedUrl) return json(200, view(c, id, { status: "processing" }));
  const stems = c.x ? await admin.storage.from(BUCKET).createSignedUrl(zip, RESULT_TTL_S) : null;
  // Custo real: GPU medida (estúdio: gpu_s com subida; padrão: geração + carga), nunca acima do teto.
  const gpuS = st ? Number(st.gpu_s ?? ((Number(st.gen_ms ?? 0) / 1000) + Number(st.load_s ?? 0) + 60)) : 0;
  const measured = st ? musicCostUsd(st.gpu ?? (c.m === "studio" ? "L40S" : "L4"), gpuS) : c.c;
  const cost = Math.round(Math.min(measured, c.c) * 1e6) / 1e6;
  const billed = await charge(admin, row, c, billing, cost);
  return json(200, view(c, id, {
    status: "completed",
    audio_url: signed.data.signedUrl,
    stems_url: stems?.data?.signedUrl ?? null,
    expires_in: RESULT_TTL_S,
    ...(st ? { loudness_lufs: st.lufs ?? null, seed: st.seed ?? null } : {}),
    billing: billed ? { credits: billed.credits, price_usd: billed.priceUsd } : null,
  }));
}
