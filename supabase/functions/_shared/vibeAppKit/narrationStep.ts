// Vertal Dev · Fase 7 · passo de narração rodado pelo vibe-code-agent depois da entrega (apps que não são jogo do kit).
// Lê src/narration.ts (proposta ou cofre), grava o que falta com as vozes prontas do Vertal (mesmo motor, preço, cota
// voice_lines e bucket público dos jogos) e escreve src/narration.audio.ts + src/lib/vertalNarration.ts na proposta.
// Nunca lança: falha vira evento e o app usa a voz do aparelho.
import { generateVoices, planVoiceReplies, voicePlanCost } from "../vibeGameKit/voices.ts";
import { vgkKilled, vgkQuotaRefund, vgkQuotaTake } from "../vibeGameKit/quota.ts";
import {
  NARRATION_AUDIO_PATH, NARRATION_MANAGED_PATHS, NARRATION_PATH, NARRATION_RUNTIME, NARRATION_RUNTIME_PATH, narrationEnabled, narrationPreset,
  pendingNarration, pruneNarrationAudio, readNarration, readNarrationAudio, renderNarrationAudio, type NarrationAudio,
} from "./narration.ts";

type Send = (e: Record<string, unknown>) => void;
export const APP_VOICES_BUCKET = "kubo-music";
type PublicBucket = {
  upload: (path: string, body: Uint8Array, o: { contentType: string; upsert: boolean }) => PromiseLike<{ error: { message?: string } | null }>;
  getPublicUrl: (path: string) => { data: { publicUrl: string } };
};
export interface NarrationStepCtx {
  userId: string; token: string; projectId?: string | null;
  proposed: Map<string, { content: string; reason?: string }>;
  tree: string[];
  read: (path: string) => Promise<string>;
  send: Send;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  bucket?: PublicBucket;
  // deno-lint-ignore no-explicit-any
  admin?: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  budgetMs?: number;
}

const has = (tree: string[], p: string) => tree.some((t) => t.replace(/^\.?\//, "") === p);

/**
 * v3.9 (fase 8): liga o motor de voz enquanto o agente ainda escreve o app (creative-music voice_chat_warm: não cobra,
 * não espera a GPU, 1×/min por usuário no servidor). Não sobe capacidade nova: só acorda o contêiner que já existe.
 * Nunca lança; false = não deu (o passo de narração segue igual).
 */
export async function warmNarrationVoices(opts: { token: string; env?: Record<string, string | undefined>; fetchImpl?: typeof fetch }): Promise<boolean> {
  try {
    const env = opts.env ?? Deno.env.toObject();
    if (!narrationEnabled(env) || vgkKilled(env, "narration") || vgkKilled(env, "voices") || !env.SUPABASE_URL) return false;
    if (/^(0|false|off|no)$/i.test(String(env.VERTAL_VIBE_NARRATION_FAST ?? "").trim())) return false;
    const r = await (opts.fetchImpl ?? fetch)(`${env.SUPABASE_URL}/functions/v1/creative-music`, {
      method: "POST", headers: { Authorization: `Bearer ${opts.token}`, apikey: env.SUPABASE_ANON_KEY ?? "", "Content-Type": "application/json" },
      body: JSON.stringify({ action: "voice_chat_warm" }), signal: AbortSignal.timeout(8_000),
    });
    const b = (await r.json().catch(() => ({}))) as { warming?: boolean };
    return r.ok && b.warming !== false;
  } catch { return false; }
}

/** v3.9: kill switch VERTAL_VIBE_NARRATION_FAST=false volta ao passo antigo (uma língua por vez, sondagem de 2 s, sem cache). */
export function narrationFastOn(env: Record<string, string | undefined>): boolean { return !/^(0|false|off|no)$/i.test(String(env.VERTAL_VIBE_NARRATION_FAST ?? "").trim()); }
const safeSeg = (v: string) => v.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").slice(0, 60) || "x";

/** Arquivos do Vertal que o agente não escreve (descartados da proposta antes do passo). */
export function dropManagedNarration(proposed: Map<string, unknown>): string[] {
  const out: string[] = [];
  for (const p of NARRATION_MANAGED_PATHS) if (proposed.delete(p)) out.push(p);
  return out;
}

export async function appNarrationStep(ctx: NarrationStepCtx): Promise<{ made: number; failed: number; left: number; stopped?: string } | null> {
  const env = ctx.env ?? Deno.env.toObject();
  const touched = ctx.proposed.has(NARRATION_PATH);
  if (!touched && !has(ctx.tree, NARRATION_PATH)) return null;
  dropManagedNarration(ctx.proposed);
  try {
    const src = ctx.proposed.get(NARRATION_PATH)?.content ?? await ctx.read(NARRATION_PATH).catch(() => "");
    const langs = readNarration(src);
    const existing = has(ctx.tree, NARRATION_AUDIO_PATH) ? readNarrationAudio(await ctx.read(NARRATION_AUDIO_PATH).catch(() => "")) : {};
    let audio: NarrationAudio = pruneNarrationAudio(langs, existing);
    // o runtime entra sempre que falta (o import do app precisa compilar mesmo sem nenhuma gravação)
    if (!has(ctx.tree, NARRATION_RUNTIME_PATH)) ctx.proposed.set(NARRATION_RUNTIME_PATH, { content: NARRATION_RUNTIME, reason: "Vertal: narração (vozes do Vertal + voz do aparelho)" });
    const writeAudio = () => ctx.proposed.set(NARRATION_AUDIO_PATH, { content: renderNarrationAudio(audio), reason: "Vertal: gravações da narração" });
    if (!langs.length) { if (!has(ctx.tree, NARRATION_AUDIO_PATH)) writeAudio(); return { made: 0, failed: 0, left: 0 }; }
    const pending = pendingNarration(langs, audio);
    const want = pending.reduce((n, p) => n + p.lines.length, 0);
    const off = !narrationEnabled(env) || vgkKilled(env, "narration") || vgkKilled(env, "voices");
    if (!want || off) {
      if (off && want) ctx.send({ kind: "app_narration", status: "error", title: "Narração gravada está pausada", detail: "o app lê as falas com a voz do aparelho" });
      if (!touched && JSON.stringify(audio) === JSON.stringify(existing) && has(ctx.tree, NARRATION_AUDIO_PATH)) return { made: 0, failed: 0, left: want };
      writeAudio(); return { made: 0, failed: 0, left: want };
    }
    const f = ctx.fetchImpl ?? fetch;
    // deno-lint-ignore no-explicit-any
    const admin: any = ctx.admin // eslint-disable-line @typescript-eslint/no-explicit-any
      ?? (env.SUPABASE_SERVICE_ROLE_KEY ? await import("../creative.ts").then((m) => m.supaAdmin()).catch(() => null) : null);
    const q = await vgkQuotaTake(admin, env, ctx.userId, "voice_lines", want);
    if (!q.granted) {
      ctx.send({ kind: "app_narration", status: "error", title: `Limite diário de falas gravadas atingido (${q.limit}/dia)`, detail: "o app usa a voz do aparelho; amanhã o Vertal grava o que faltou" });
      writeAudio(); return { made: 0, failed: 0, left: want, stopped: "daily_quota" };
    }
    const call = async (body: Record<string, unknown>, ms: number) => {
      const r = await f(`${env.SUPABASE_URL}/functions/v1/creative-music`, {
        method: "POST", headers: { Authorization: `Bearer ${ctx.token}`, apikey: env.SUPABASE_ANON_KEY ?? "", "Content-Type": "application/json" },
        body: JSON.stringify(body), signal: AbortSignal.timeout(ms),
      });
      return { status: r.status, body: (await r.json().catch(() => ({}))) as Record<string, unknown> };
    };
    const bucket: PublicBucket | null = ctx.bucket ?? (admin ? admin.storage.from(APP_VOICES_BUCKET) as PublicBucket : null);
    const proj = String(ctx.projectId ?? "app").toLowerCase().replace(/[^a-z0-9-]+/g, "-").slice(0, 40) || "app";
    let budget = q.granted, made = 0, failed = 0, stopped: string | undefined;
    const deadline = Date.now() + (ctx.budgetMs ?? 150_000);
    const fast = narrationFastOn(env);
    if (fast) void warmNarrationVoices({ token: ctx.token, env, fetchImpl: f }); // já foi pedido no começo da rodada; aqui cobre o passo chamado sozinho
    // v3.9: cache por conteúdo — a mesma fala (língua + voz + texto) já gravada por este usuário não é gravada (nem cobrada) de novo
    const cachePath = (lang: string, preset: string, key: string) => `app-voices/${ctx.userId}/_lines/${safeSeg(lang)}/${safeSeg(preset)}/${safeSeg(key)}.mp3`;
    const cached = async (path: string): Promise<string | null> => {
      if (!bucket) return null;
      const url = bucket.getPublicUrl(path).data.publicUrl; if (!url) return null;
      const r = await f(url, { method: "HEAD", signal: AbortSignal.timeout(5_000) }).catch(() => null);
      return r && r.ok && /audio|octet/.test(r.headers.get("content-type") ?? "audio") ? url : null;
    };
    const plans = pending.map((p) => {
      const preset = narrationPreset(p.lang);
      const replies = planVoiceReplies(p.lines, undefined, { narrator: preset }, preset, Math.max(0, budget));
      budget -= replies.reduce((k, r) => k + r.lines.length, 0);
      return { p, preset, replies };
    });
    const runLang = async ({ p, preset, replies }: typeof plans[number]) => {
      const rec: Record<string, { url: string; k: string }> = {};
      let hit = 0;
      if (fast && bucket) {
        const urls = await Promise.all(p.lines.map((l) => cached(cachePath(p.lang.lang, preset, l.key))));
        p.lines.forEach((l, i) => { const u = urls[i]; if (u) { rec[l.id] = { url: u, k: l.key }; hit++; } });
        if (hit) replies = planVoiceReplies(p.lines.filter((l) => !rec[l.id]), undefined, { narrator: preset }, preset, replies.reduce((k, r) => k + r.lines.length, 0));
      }
      const n = replies.reduce((k, r) => k + r.lines.length, 0);
      if (n) ctx.send({ kind: "app_narration", status: "running", title: `Vertal gravando a narração ${p.lang.label ?? p.lang.lang}: ${n} fala(s)`, detail: `vozes prontas do Vertal, ~${voicePlanCost(replies)} crédito(s)${hit ? ` · ${hit} já gravada(s)` : ""}` });
      const folder = `app-voices/${ctx.userId}/${proj}/${p.lang.lang.toLowerCase()}`;
      const res = n ? await generateVoices(replies, {
        speak: async (b) => { const r = await call(b, 60_000); return { status: r.status, job_id: typeof r.body.job_id === "string" ? r.body.job_id : undefined, code: typeof r.body.code === "string" ? r.body.code : undefined }; },
        status: async (job) => { const r = await call({ action: "voice_chat_status", job_id: job }, 95_000); return { audio_url: typeof r.body.audio_url === "string" ? r.body.audio_url : null, failed: r.body.status === "failed" }; },
        host: async (url, key) => {
          if (!bucket) return null;
          const r = await f(url); if (!r.ok) return null;
          const path = fast ? cachePath(p.lang.lang, preset, key) : `${folder}/${key}.mp3`;
          const up = await bucket.upload(path, new Uint8Array(await r.arrayBuffer()), { contentType: "audio/mpeg", upsert: true });
          return up.error ? null : bucket.getPublicUrl(path).data.publicUrl || null;
        },
        deadline,
        ...(fast ? { pollMs: 800, submitConcurrency: 4 } : {}),
      }) : { voices: {} as Record<string, string>, made: [] as string[], failed: [] as string[], stopped: undefined as string | undefined };
      for (const l of p.lines) { const url = res.voices[l.key]; if (url) rec[l.id] = { url, k: l.key }; }
      return { lang: p.lang.lang, rec, made: res.made.length, failed: res.failed.length, stopped: res.stopped, hit };
    };
    // v3.9: todas as línguas ao mesmo tempo (antes: uma depois da outra)
    const results = fast ? await Promise.all(plans.map(runLang)) : await (async () => { const out: Array<Awaited<ReturnType<typeof runLang>>> = []; for (const pl of plans) { if (Date.now() > deadline || out.some((o) => o.stopped)) break; out.push(await runLang(pl)); } return out; })();
    let hits = 0;
    for (const r of results) {
      audio = { ...audio, [r.lang]: { ...(audio[r.lang] ?? {}), ...r.rec } };
      made += r.made; failed += r.failed; hits += r.hit; stopped = stopped ?? r.stopped;
    }
    await vgkQuotaRefund(admin, ctx.userId, "voice_lines", q.granted - made);
    writeAudio();
    made += hits; // cache hits count as recorded lines for the app (they were not charged again)
    const left = Math.max(0, want - made);
    ctx.send({ kind: "app_narration", status: made ? "success" : "error", title: made ? `Narração gravada: ${made} fala(s)` : "Narração não gravada agora",
      detail: [stopped === "insufficient_credits" ? "créditos acabaram" : stopped ? `parou: ${stopped}` : "", left ? `${left} fala(s) ficam para a próxima rodada (o app usa a voz do aparelho)` : ""].filter(Boolean).join(" · ") || undefined });
    return { made, failed, left, stopped };
  } catch (e) {
    ctx.send({ kind: "app_narration", status: "error", title: "Narração não gravada agora", detail: String((e as Error)?.message ?? e).slice(0, 200) });
    if (!has(ctx.tree, NARRATION_AUDIO_PATH) && !ctx.proposed.has(NARRATION_AUDIO_PATH)) ctx.proposed.set(NARRATION_AUDIO_PATH, { content: renderNarrationAudio({}), reason: "Vertal: gravações da narração" });
    return null;
  }
}
