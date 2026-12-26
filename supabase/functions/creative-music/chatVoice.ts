// Vertal Chat · Voz — ações "voice_chat_*" da edge function creative-music (sem função nova: o projeto está
// no limite de funções). Regras puras em ../_shared/chatVoice.ts; motor = app Modal "vertal-voice" do Clonador.
//
//   voice_chat_config                          → liberado?, motor, vozes prontas, "Minha voz" (se o Clonador
//                                                 estiver liberado), preço por 1.500 caracteres
//   voice_chat_speak {text, reply_key, chunk_index, total_chars, voice, speech_language?}
//                                              → trecho 0 cobra a resposta inteira; os seguintes não cobram
//   voice_chat_status {job_id}                 → mesmo acompanhamento do Clonador (falhou → devolve)
//   voice_chat_cancel {reply_key, heard?}      → para os trechos; nada ouvido → devolve o crédito
//   voice_chat_warm                            → liga o motor antes (não cobra, não espera a GPU; 1×/min por usuário)
//
// Tudo exige VERTAL_CHAT_VOICE_ENABLED + estar em VERTAL_CHAT_VOICE_USER_IDS (vazio = só o Laércio).
// "Minha voz" exige também o Clonador liberado (VERTAL_OWN_VOICE_*), onde o consentimento foi dado.
import { deductCredits, keepCharges, refundCharge, supaAdmin } from "../_shared/creative.ts";
import {
  CHAT_VOICE_MAX_CHUNK_CHARS, CHAT_VOICE_MAX_REPLY_CHARS, CHAT_VOICE_PRESETS, CHAT_VOICE_REPLY_TTL_MS, chatChunkError,
  chatReplyCost, chatVoiceAllowed, chatVoicePrewarmOn, chunkFitsPaid, shouldSendWarm, parseChatVoiceChoice, presetReferenceUrl, REPLY_KEY_RE,
} from "../_shared/chatVoice.ts";
import {
  TTS_LANGUAGES, VOICE_LIMITS, isUnsupportedSpeech, resolveSpeechLanguage, voiceCloneAllowed, voiceCloneCosts, voiceMessage,
  type VoiceLang,
} from "../_shared/voiceClone.ts";
import { corsHeaders } from "../_shared/cors.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;
type Env = Record<string, string | undefined>;
type JobStatusFn = (admin: Loose, user: Loose, body: Loose, lang: VoiceLang, env: Env) => Promise<Response>;

const truthy = (v?: string) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());

function j(s: number, b: unknown) {
  return new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
const err = (s: number, code: string, lang: VoiceLang) => j(s, { error: voiceMessage(code, lang), code });
const missingTable = (e: Loose) => !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|schema cache/i.test(String(e.message ?? "")));

export async function handleChatVoice(
  user: Loose, body: Loose, lang: VoiceLang, env: Env, idem: string | undefined, deps: { jobStatus: JobStatusFn },
): Promise<Response> {
  const action = String(body.action);
  const allowed = chatVoiceAllowed(env, user.id);
  const engine = Boolean((env.VERTAL_OWN_VOICE_URL ?? "").trim() && (env.VERTAL_OWN_VOICE_TOKEN ?? "").trim());
  const ownVoice = voiceCloneAllowed(env, user.id);
  const costs = voiceCloneCosts(env);

  if (action === "voice_chat_config") {
    if (!allowed) return j(200, { ok: true, enabled: false });
    let voices: Loose[] = [];
    if (ownVoice) {
      const { data } = await supaAdmin().from("vertal_voice_clones").select("id,name,language,created_at")
        .eq("user_id", user.id).is("deleted_at", null).order("created_at", { ascending: false }).limit(VOICE_LIMITS.maxVoicesPerUser);
      voices = data ?? [];
    }
    return j(200, {
      ok: true, enabled: true, engine, own_voice: ownVoice, voices,
      presets: CHAT_VOICE_PRESETS.map((p) => ({ id: p.id, gender: p.gender, lang: p.lang, label: p.label })),
      cost_per_charge: costs.speak, chars_per_charge: VOICE_LIMITS.maxTextChars,
      max_reply_chars: CHAT_VOICE_MAX_REPLY_CHARS, max_chunk_chars: CHAT_VOICE_MAX_CHUNK_CHARS,
    });
  }
  if (!allowed) return err(403, "disabled", lang);

  // Pré-aquecimento: sem banco, sem cobrança.
  if (action === "voice_chat_warm") {
    if (!engine) return j(200, { ok: true, warming: false, reason: "no_engine" });
    try { return await warmEngine(user, env); } catch { return j(200, { ok: true, warming: false }); }
  }
  const admin = supaAdmin();
  try {
    switch (action) {
      case "voice_chat_speak":
        if (!engine) return err(503, "unavailable", lang);
        return await speakChunk(admin, user, body, lang, env, costs.speak, ownVoice, idem);
      case "voice_chat_status":
        return await deps.jobStatus(admin, user, body, lang, env);
      case "voice_chat_cancel":
        return await cancelReply(admin, user, body);
      default:
        return j(400, { error: "invalid action" });
    }
  } catch (e) {
    console.error("[creative-music/chatVoice] error:", e instanceof Error ? e.message : e);
    return err(500, "unavailable", lang);
  }
}

const warmSent = new Map<string, number>();

/** Pré-aquecimento: pede ao app Modal para subir o motor (POST /warm). Nunca cobra; falha calada. */
async function warmEngine(user: Loose, env: Env) {
  if (!chatVoicePrewarmOn(env)) return j(200, { ok: true, warming: false, reason: "off" });
  if (!shouldSendWarm(warmSent, user.id, Date.now())) return j(200, { ok: true, warming: true, throttled: true });
  const base = String(env.VERTAL_OWN_VOICE_URL).replace(/\/+$/, "");
  try {
    const r = await fetch(`${base}/warm`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.VERTAL_OWN_VOICE_TOKEN}` },
      signal: AbortSignal.timeout(8_000),
    });
    await r.body?.cancel().catch(() => {});
    return j(200, { ok: true, warming: r.ok });
  } catch {
    return j(200, { ok: true, warming: false });
  }
}

const chunkText = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

async function speakChunk(
  admin: Loose, user: Loose, body: Loose, lang: VoiceLang, env: Env, speakCost: number, ownVoice: boolean, _idem?: string,
) {
  const text = chunkText(body.text);
  const bad = chatChunkError({ replyKey: body.reply_key, chunkIndex: body.chunk_index, totalChars: body.total_chars, text });
  if (bad) return j(400, { error: bad, code: bad });
  const replyKey = String(body.reply_key);
  const chunkIndex = Number(body.chunk_index);
  const totalChars = Number(body.total_chars);

  const choice = parseChatVoiceChoice(body.voice);
  if (!choice) return j(400, { error: "invalid_voice", code: "invalid_voice" });

  // Referência da voz: pronta (arquivo público) ou a voz clonada do próprio usuário (consentimento no Clonador).
  let referenceUrl = "";
  let voiceId: string | null = null;
  let voiceLanguage: string | undefined;
  const input: Record<string, unknown> = { source: "vertal_chat", reply_key: replyKey, chunk_index: chunkIndex };
  if (choice.kind === "preset") {
    referenceUrl = presetReferenceUrl(env, choice.preset);
    voiceLanguage = choice.preset.lang;
    input.preset = choice.preset.id;
    input.voice_name = choice.preset.id;
  } else {
    if (!ownVoice) return err(403, "disabled", lang);
    let q = admin.from("vertal_voice_clones").select("id,name,sample_path,language").eq("user_id", user.id).is("deleted_at", null);
    if (choice.voiceId) q = q.eq("id", choice.voiceId);
    const { data: voice, error: vErr } = await q.order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (vErr) return missingTable(vErr) ? err(503, "unavailable", lang) : j(500, { error: "voice_lookup_failed" });
    if (!voice) return err(404, "no_voice", lang);
    const ref = await admin.storage.from("uploads").createSignedUrl(voice.sample_path, 60 * 60);
    if (ref.error || !ref.data?.signedUrl) return err(404, "no_voice", lang);
    referenceUrl = ref.data.signedUrl;
    voiceId = voice.id;
    voiceLanguage = voice.language;
    input.voice_name = voice.name;
  }

  // Idioma da fala = idioma da conversa (enviado pelo chat); sem ele, detectado no texto.
  const sl = resolveSpeechLanguage({ requested: body.speech_language, text, voiceLanguage });
  if (isUnsupportedSpeech(sl)) {
    return j(422, { error: voiceMessage("language_unsupported", lang), code: "language_unsupported", detected: sl.unsupported, speech_languages: TTS_LANGUAGES });
  }
  input.text = text;
  input.speech_language = sl.language;
  input.language_fallback = sl.fallback;

  let charged = false;
  let credits = 0;
  let chargeKey: string | null = null;
  if (chunkIndex === 0) {
    // Já existe o trecho 0 desta resposta? Não cobra de novo.
    const { data: dup, error: dErr } = await admin.from("vertal_voice_jobs").select("id").eq("user_id", user.id)
      .eq("input->>reply_key", replyKey).eq("input->>chunk_index", "0").limit(1).maybeSingle();
    if (dErr) return missingTable(dErr) ? err(503, "unavailable", lang) : j(500, { error: "lookup_failed" });
    if (dup) return j(409, { error: "duplicate_request", code: "duplicate_request" });
    credits = chatReplyCost(totalChars, speakCost);
    input.total_chars = totalChars;
    chargeKey = `voice:chat:${user.id}:${replyKey}`;
    const ded = await deductCredits(user.id, credits, "voice_chat_speak", { reply_key: replyKey, chars: totalChars }, user.email, chargeKey, { chargeAdmins: truthy(env.VERTAL_OWN_VOICE_CHARGE_ADMINS) });
    if (!ded.ok) {
      if ((ded as Loose).error === "duplicate_request") return j(409, { error: "duplicate_request", code: "duplicate_request" });
      return err((ded as Loose).status === 429 ? 429 : 402, "insufficient_credits", lang);
    }
    charged = Boolean((ded as Loose).charged);
  } else {
    // Trecho seguinte: só dentro do que foi pago no trecho 0, enquanto a resposta não falhou nem foi cancelada.
    const { data: rows, error } = await admin.from("vertal_voice_jobs").select("id,status,refunded,created_at,input")
      .eq("user_id", user.id).eq("input->>reply_key", replyKey).limit(80);
    if (error) return missingTable(error) ? err(503, "unavailable", lang) : j(500, { error: "lookup_failed" });
    const list = rows ?? [];
    const first = list.find((r: Loose) => String(r.input?.chunk_index) === "0");
    if (!first) return j(409, { error: "reply_not_started", code: "reply_not_started" });
    if (first.refunded || first.input?.cancelled) return j(409, { error: "reply_closed", code: "reply_closed" });
    if (Date.now() - new Date(first.created_at).getTime() > CHAT_VOICE_REPLY_TTL_MS) return j(409, { error: "reply_expired", code: "reply_expired" });
    if (list.some((r: Loose) => Number(r.input?.chunk_index) === chunkIndex)) return j(409, { error: "duplicate_request", code: "duplicate_request" });
    const already = list.reduce((n: number, r: Loose) => n + String(r.input?.text ?? "").length, 0);
    if (!chunkFitsPaid(already, text.length, Number(first.input?.total_chars ?? 0))) return j(409, { error: "over_paid_length", code: "over_paid_length" });
  }

  const base = String(env.VERTAL_OWN_VOICE_URL).replace(/\/+$/, "");
  let providerId = "";
  try {
    const res = await fetch(`${base}/submit`, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.VERTAL_OWN_VOICE_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "speak", text, language: sl.language, reference_url: referenceUrl }),
      signal: AbortSignal.timeout(30_000),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok && typeof d?.id === "string") providerId = d.id;
    else console.error("[creative-music/chatVoice] submit failed", res.status, JSON.stringify(d).slice(0, 200));
  } catch (e) {
    console.error("[creative-music/chatVoice] submit error", e instanceof Error ? e.message : e);
  }
  if (!providerId) {
    // Trecho 0: a resposta não-2xx faz o withRefundOnFailure devolver. Trecho seguinte: devolve a resposta.
    if (chunkIndex > 0) await refundChatReplyIfNeeded(admin, user.id, replyKey);
    return err(502, "unavailable", lang);
  }

  const { data: job, error: jErr } = await admin.from("vertal_voice_jobs").insert({
    user_id: user.id, voice_id: voiceId, kind: "speak", status: "processing", provider_job_id: providerId, input,
    credits: charged ? credits : 0, charged, charge_key: chargeKey,
  }).select("id,created_at").single();
  if (jErr || !job) return err(500, "unavailable", lang);
  keepCharges(); // daqui em diante o crédito é da resposta: falhou/cancelou sem ouvir → devolve
  return j(200, {
    ok: true, job_id: job.id, chunk_index: chunkIndex, cost: chunkIndex === 0 ? credits : 0, charged,
    speech_language: sl.language, language_fallback: sl.fallback, eta_seconds: 20,
  });
}

/** Devolve o crédito da resposta (pago no trecho 0) uma única vez. Idempotente pela chave da cobrança. */
export async function refundChatReplyIfNeeded(admin: Loose, userId: string, replyKey: string): Promise<boolean> {
  if (!REPLY_KEY_RE.test(replyKey)) return false;
  const { data: first } = await admin.from("vertal_voice_jobs").select("id,charged,charge_key,credits,refunded")
    .eq("user_id", userId).eq("input->>reply_key", replyKey).eq("input->>chunk_index", "0").limit(1).maybeSingle();
  if (!first) return false;
  if (first.refunded) return true;
  if (!first.charged || !first.charge_key) return false;
  const ok = await refundCharge(userId, Number(first.credits ?? 0), "voice_chat_speak", first.charge_key);
  if (ok) await admin.from("vertal_voice_jobs").update({ refunded: true }).eq("id", first.id);
  return ok;
}

async function cancelReply(admin: Loose, user: Loose, body: Loose) {
  const replyKey = String(body.reply_key ?? "");
  if (!REPLY_KEY_RE.test(replyKey)) return j(400, { error: "invalid_reply_key" });
  const { data: rows, error } = await admin.from("vertal_voice_jobs").select("id,status,input")
    .eq("user_id", user.id).eq("input->>reply_key", replyKey).limit(80);
  if (error) return j(500, { error: "cancel_failed" });
  const list = rows ?? [];
  const heard = body.heard !== false && list.some((r: Loose) => r.status === "completed");
  const now = new Date().toISOString();
  for (const r of list) {
    if (r.status === "processing") {
      await admin.from("vertal_voice_jobs").update({ status: "failed", error: "cancelled", finished_at: now })
        .eq("id", r.id).eq("status", "processing");
    }
    if (String(r.input?.chunk_index) === "0") {
      await admin.from("vertal_voice_jobs").update({ input: { ...r.input, cancelled: true } }).eq("id", r.id);
    }
  }
  // Nada foi ouvido (ex.: a voz demorou e o chat leu com a voz do navegador) → devolve o crédito.
  const refunded = heard ? false : await refundChatReplyIfNeeded(admin, user.id, replyKey);
  return j(200, { ok: true, cancelled: list.length, refunded });
}
