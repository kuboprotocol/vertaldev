// Vertal Game Kit 3D · Asset Studio step run by vibe-code-agent after the kit is applied (flag-gated).
//   VIBE_GAME_ASSETS: missing portraits, the cover and (cinematic games) surface textures with the Vertal image generator,
//                     plus a title/ending theme with the Vertal music generator when the game has none.
//   VIBE_GAME_VOICES: every spoken line recorded with the Vertal preset voices (voices.ts).
// All calls go out as the user (normal credits) and the results are written to src/game/assets.ts in the proposal.
// Never throws: a failure is reported as an event and the game keeps its fallbacks (3D portraits, procedural
// textures, generative music, subtitles with the soft murmur).
import { gameAssetsConfig, gameKitAllowed, gameKitConfig, gameVoicesConfig } from "./core.ts";
import { defaultOnline, GAME_ASSETS_PATH, type GameAssetsData, generateGameAssets, planGameAssets, readAssetsFile, readCharacters, readConfigArt, renderAssetsFile } from "./assets.ts";
import { vgkKilled, vgkQuotaRefund, vgkQuotaTake, type VgkQuotaFeature } from "./quota.ts";
import { castVoices, detectVoiceLang, dubVoiceLang, GAME_DUBS_PATH, readDubs, generateVoices, planVoiceReplies, readVoiceLines, VOICE_PRESETS, voicePlanCost } from "./voices.ts";

type Send = (e: Record<string, unknown>) => void;
/** Existing public audio bucket (audio/mpeg allowed); recordings live under game-voices/<user>/<game>/<key>.mp3. */
export const GAME_VOICES_BUCKET = "kubo-music";
type PublicBucket = {
  upload: (path: string, body: Uint8Array, o: { contentType: string; upsert: boolean }) => PromiseLike<{ error: { message?: string } | null }>;
  getPublicUrl: (path: string) => { data: { publicUrl: string } };
};
export interface AssetsStepCtx {
  userId: string;
  token: string;
  proposed: Map<string, { content: string; reason?: string }>;
  tree: string[];
  read: (path: string) => Promise<string>;
  send: Send;
  env?: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  max?: number;
  /** v3.1: folder name for the recordings (default: the game's title) and the public bucket (default: kubo-music, the public audio bucket). */
  projectId?: string | null;
  bucket?: PublicBucket;
  /** v3.1: at most this many lines recorded per run (default 120) and this much time for them (default 150 s). */
  maxVoiceLines?: number;
  voiceBudgetMs?: number;
  /** rollout 2026-12-10: service-role client for the daily quotas (default: creative.ts supaAdmin()). */
  // deno-lint-ignore no-explicit-any
  admin?: any;
}

export async function gameAssetsStep(ctx: AssetsStepCtx): Promise<{ made: string[]; failed: string[]; voices?: { made: number; failed: number; left: number; stopped?: string } } | null> {
  const env = ctx.env ?? Deno.env.toObject();
  const artOn = gameKitAllowed(gameAssetsConfig(env), ctx.userId) && !vgkKilled(env, "images");
  const musicOn = artOn && !vgkKilled(env, "music");
  const voicesOn = gameKitAllowed(gameVoicesConfig(env), ctx.userId) && !vgkKilled(env, "voices");
  const onlineOn = gameKitAllowed(gameKitConfig(env, "VERTAL_VGK_ONLINE"), ctx.userId); // v3.4: online by default
  if (!artOn && !voicesOn && !onlineOn) return null;
  const f = ctx.fetchImpl ?? fetch;
  // daily quotas per user (rollout to all users, 2026-12-10): reserve before spending, refund what did not happen
  // deno-lint-ignore no-explicit-any
  let adminP: Promise<any> | null = null;
  const admin = () => (adminP ??= ctx.admin ? Promise.resolve(ctx.admin) : env.SUPABASE_SERVICE_ROLE_KEY ? import("../creative.ts").then((m) => m.supaAdmin()).catch(() => null) : Promise.resolve(null));
  const take = async (feature: VgkQuotaFeature, n: number) => vgkQuotaTake(await admin(), env, ctx.userId, feature, n);
  const refund = async (feature: VgkQuotaFeature, n: number) => { if (n > 0) await vgkQuotaRefund(await admin(), ctx.userId, feature, n); };
  const quotaNote = (what: string, limit: number) => ctx.send({ kind: "game_assets", status: "error", title: `Limite diário de ${what} atingido (${limit}/dia)`, detail: "o jogo usa os recursos próprios do motor; amanhã o Vertal continua de onde parou" });
  const call = async (fn: string, body: Record<string, unknown>, ms = 120_000) => {
    const r = await f(`${env.SUPABASE_URL}/functions/v1/${fn}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${ctx.token}`, apikey: env.SUPABASE_ANON_KEY ?? "", "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(ms),
    });
    const j = await r.json().catch(() => ({})) as Record<string, unknown>;
    return { status: r.status, body: j };
  };
  const inTree = (p: string) => ctx.tree.some((t) => t.replace(/^\.?\//, "") === p);
  const readF = async (p: string) => ctx.proposed.get(p)?.content ?? (inTree(p) ? await ctx.read(p).catch(() => null) : null);
  let made: string[] = [], failed: string[] = [];
  let data: GameAssetsData = {};
  let changed = false;
  let voiceOut: { made: number; failed: number; left: number; stopped?: string } | undefined;
  try {
    const src = { world: (await readF("src/game/world.ts")) ?? "", config: (await readF("src/game/config.ts")) ?? "", assets: await readF(GAME_ASSETS_PATH) };
    data = readAssetsFile(src.assets);
    if (onlineOn && !data.online) { const on = defaultOnline(src.config, ctx.projectId); if (on) { data.online = on; changed = true; ctx.send({ kind: "game_assets", status: "success", title: "Online ligado: save na nuvem, conquistas e placar" }); } }

    // ---- images (portraits, cover, textures) ----
    if (artOn) {
      let jobs = planGameAssets(src, ctx.max ?? 8);
      const iq = jobs.length ? await take("images", jobs.length) : { granted: 0, limit: 0, ok: true };
      if (jobs.length && !iq.granted) quotaNote("imagens do jogo", iq.limit);
      jobs = jobs.slice(0, iq.granted);
      if (jobs.length) {
        ctx.send({ kind: "game_assets", status: "running", title: `Vertal gerando ${jobs.length} imagem(ns) do jogo`, detail: jobs.map((j) => (j.kind === "cover" ? "capa" : j.kind === "texture" ? `textura ${j.id}` : `retrato ${j.id}`)).join(", ") });
        const image = async (prompt: string, size: string) => {
          const r = await call("creative-image", { prompt, size });
          return r.status === 200 && typeof r.body.image_url === "string" ? r.body.image_url : null;
        };
        const res = await generateGameAssets(jobs, data, image);
        made = res.made; failed = res.failed;
        await refund("images", jobs.length - res.made.length);
        if (res.made.length) { data = res.data; changed = true; }
        ctx.send({
          kind: "game_assets",
          status: res.made.length ? "success" : "error",
          title: res.made.length ? `Imagens do jogo prontas: ${res.made.length}` : "Não consegui gerar as imagens do jogo agora",
          detail: res.failed.length ? `Sem imagem: ${res.failed.join(", ")} (o jogo usa o retrato 3D / a textura própria do motor)` : undefined,
        });
      }

      // ---- theme (title/ending music) when the game has none ----
      const cfg = readConfigArt(src.config);
      const mq = musicOn && !cfg.music && !data.music ? await take("music", 1) : null;
      if (mq && !mq.granted) quotaNote("temas musicais", mq.limit);
      if (mq?.granted) {
        ctx.send({ kind: "game_assets", status: "running", title: "Vertal compondo o tema do jogo", detail: "música instrumental para a tela de título e o final" });
        const g = await call("creative-music", { action: "generate", instrumental: true, title: cfg.title ? `${cfg.title} · Theme` : "Game theme", prompt: `Warm instrumental theme for a ${cfg.genre ?? "story adventure"} game${cfg.title ? ` called "${cfg.title}"` : ""}: gentle, hopeful, memorable melody, family friendly, loopable.` }).catch(() => null);
        const assetId = g && g.status === 200 && typeof g.body.asset_id === "string" ? g.body.asset_id : null;
        let music: string | null = null;
        for (let i = 0; assetId && i < 30 && !music; i++) {
          await new Promise((r) => setTimeout(r, 5_000));
          const s = await call("creative-music", { action: "status", asset_id: assetId }, 30_000).catch(() => null);
          const items = (s?.body.items ?? []) as Array<{ audio_url?: string }>;
          music = items.find((x) => typeof x.audio_url === "string" && /^https:\/\//.test(x.audio_url))?.audio_url ?? null;
          if (s?.body.status === "failed") break;
        }
        if (!music) await refund("music", 1);
        if (music) { data.music = music; changed = true; data.notes = [...new Set([...(data.notes ?? []), "Theme music made with the Vertal Music Generator for this game."])]; }
        ctx.send({ kind: "game_assets", status: music ? "success" : "error", title: music ? "Tema do jogo pronto" : "Tema do jogo: fica a música gerada pelo motor", detail: !assetId && g ? String(g.body.error ?? g.status).slice(0, 120) : undefined });
      }
    }

    // ---- voiced dialogue ----
    if (voicesOn) {
      const gameFiles: string[] = [];
      for (const p of new Set([...ctx.tree.map((t) => t.replace(/^\.?\//, "")), ...ctx.proposed.keys()])) {
        if (!/^src\/game\/.*\.ts$/.test(p) || p === GAME_ASSETS_PATH) continue;
        const c = await readF(p); if (c) gameFiles.push(c);
      }
      const lines = readVoiceLines(gameFiles);
      const lang = detectVoiceLang(lines);
      const chars = readCharacters(src.world);
      const cast = castVoices(chars, lang);
      const want = planVoiceReplies(lines, data.voices, cast, VOICE_PRESETS[lang].male, ctx.maxVoiceLines ?? 120).reduce((n, r) => n + r.lines.length, 0);
      const vq = want ? await take("voice_lines", want) : { granted: 0, limit: 0, ok: true };
      if (want && !vq.granted) quotaNote("falas gravadas", vq.limit);
      const replies = vq.granted ? planVoiceReplies(lines, data.voices, cast, VOICE_PRESETS[lang].male, vq.granted) : [];
      const todo = replies.reduce((n, r) => n + r.lines.length, 0);
      const missing = lines.filter((l) => !data.voices?.[l.key]).length;
      if (todo) {
        ctx.send({ kind: "game_assets", status: "running", title: `Vertal gravando ${todo} fala(s) do jogo`, detail: `vozes prontas do Vertal (${lang}), ~${voicePlanCost(replies)} crédito(s)` });
        const gameId = (ctx.projectId ?? readConfigArt(src.config).title ?? "game").toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "game";
        const folder = `game-voices/${ctx.userId}/${gameId}`;
        // the public audio bucket the recordings are copied to (service role; public-assets only takes images/video)
        const bucket: PublicBucket | null = ctx.bucket ?? await import("../creative.ts").then((m) => m.supaAdmin().storage.from(GAME_VOICES_BUCKET) as unknown as PublicBucket).catch(() => null);
        const res = await generateVoices(replies, {
          speak: async (b) => { const r = await call("creative-music", b, 60_000); return { status: r.status, job_id: typeof r.body.job_id === "string" ? r.body.job_id : undefined, code: typeof r.body.code === "string" ? r.body.code : undefined }; },
          status: async (job) => { const r = await call("creative-music", { action: "voice_chat_status", job_id: job }, 95_000); return { audio_url: typeof r.body.audio_url === "string" ? r.body.audio_url : null, failed: r.body.status === "failed" }; },
          host: async (url, key) => {
            if (!bucket) return null;
            const r = await f(url); if (!r.ok) return null;
            const bytes = new Uint8Array(await r.arrayBuffer());
            const path = `${folder}/${key}.mp3`;
            const up = await bucket.upload(path, bytes, { contentType: "audio/mpeg", upsert: true });
            return up.error ? null : bucket.getPublicUrl(path).data.publicUrl || null;
          },
          deadline: Date.now() + (ctx.voiceBudgetMs ?? 150_000),
        });
        await refund("voice_lines", todo - res.made.length);
        if (res.made.length) {
          data.voices = { ...(data.voices ?? {}), ...res.voices }; changed = true;
          data.notes = [...new Set([...(data.notes ?? []), "Voices: Vertal preset voices (synthetic; reference voices made with Kokoro-82M, Apache-2.0)."])];
        }
        voiceOut = { made: res.made.length, failed: res.failed.length, left: Math.max(0, missing - res.made.length), stopped: res.stopped };
        ctx.send({
          kind: "game_assets",
          status: res.made.length ? "success" : "error",
          title: res.made.length ? `Falas gravadas: ${res.made.length}` : "Não consegui gravar as falas agora",
          detail: [res.stopped === "insufficient_credits" ? "créditos acabaram" : res.stopped ? `parou: ${res.stopped}` : "", voiceOut.left ? `${voiceOut.left} fala(s) ficam para a próxima rodada (o jogo mostra a legenda)` : ""].filter(Boolean).join(" · ") || undefined,
        });
      }
    }

    // ---- v3.6 dubbed voice tracks (src/game/dubs.ts): same voices, same price and the same daily line quota ----
    if (voicesOn) {
      const specs = readDubs(await readF(GAME_DUBS_PATH));
      if (specs.length) {
        const gameFiles: string[] = [];
        for (const p of new Set([...ctx.tree.map((t) => t.replace(/^\.?\//, "")), ...ctx.proposed.keys()])) {
          if (!/^src\/game\/.*\.ts$/.test(p) || p === GAME_ASSETS_PATH || p === GAME_DUBS_PATH) continue;
          const c = await readF(p); if (c) gameFiles.push(c);
        }
        const lines = readVoiceLines(gameFiles);
        const chars = readCharacters(src.world).map((c) => ({ ...c, voicePreset: undefined }));
        for (const spec of specs.slice(0, 2)) {
          const vl = dubVoiceLang(spec.lang); if (!vl) continue;
          const have = data.dubs?.[spec.lang] ?? { label: spec.label, voices: {}, text: {} };
          const text: Record<string, string> = { ...(have.text ?? {}) };
          const dubLines = lines.flatMap((l) => { const t = spec.lines[l.text.replace(/\s+/g, " ").trim()]; if (!t) return []; text[l.key] = t; return [{ key: l.key, who: l.who, text: t }]; });
          const want = planVoiceReplies(dubLines, have.voices, castVoices(chars, vl), VOICE_PRESETS[vl].male, ctx.maxVoiceLines ?? 120).reduce((n, r) => n + r.lines.length, 0);
          const dq = want ? await take("voice_lines", want) : { granted: 0, limit: 0, ok: true };
          if (want && !dq.granted) { quotaNote("falas gravadas", dq.limit); }
          const replies = dq.granted ? planVoiceReplies(dubLines, have.voices, castVoices(chars, vl), VOICE_PRESETS[vl].male, dq.granted) : [];
          const todo = replies.reduce((n, r) => n + r.lines.length, 0);
          let rec: Record<string, string> = {}; let madeN = 0;
          if (todo) {
            ctx.send({ kind: "game_assets", status: "running", title: `Vertal gravando a dublagem ${spec.label ?? spec.lang}: ${todo} fala(s)`, detail: `~${voicePlanCost(replies)} crédito(s)` });
            const gameId = (ctx.projectId ?? readConfigArt(src.config).title ?? "game").toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "game";
            const folder = `game-voices/${ctx.userId}/${gameId}/dub-${spec.lang.toLowerCase()}`;
            const bucket: PublicBucket | null = ctx.bucket ?? await import("../creative.ts").then((m) => m.supaAdmin().storage.from(GAME_VOICES_BUCKET) as unknown as PublicBucket).catch(() => null);
            const res = await generateVoices(replies, {
              speak: async (b) => { const r = await call("creative-music", b, 60_000); return { status: r.status, job_id: typeof r.body.job_id === "string" ? r.body.job_id : undefined, code: typeof r.body.code === "string" ? r.body.code : undefined }; },
              status: async (job) => { const r = await call("creative-music", { action: "voice_chat_status", job_id: job }, 95_000); return { audio_url: typeof r.body.audio_url === "string" ? r.body.audio_url : null, failed: r.body.status === "failed" }; },
              host: async (url, key) => {
                if (!bucket) return null;
                const r = await f(url); if (!r.ok) return null;
                const path = `${folder}/${key}.mp3`;
                const up = await bucket.upload(path, new Uint8Array(await r.arrayBuffer()), { contentType: "audio/mpeg", upsert: true });
                return up.error ? null : bucket.getPublicUrl(path).data.publicUrl || null;
              },
              deadline: Date.now() + (ctx.voiceBudgetMs ?? 150_000),
            });
            rec = res.voices; madeN = res.made.length;
            await refund("voice_lines", todo - res.made.length);
          }
          // v3.9 (VIBE_GAME_KIT fase 8): the story's other words in this language (free: text only, no recording)
          const strings = spec.ui ?? (have as { strings?: Record<string, string> }).strings;
          const stringsChanged = JSON.stringify(strings ?? null) !== JSON.stringify((have as { strings?: Record<string, string> }).strings ?? null);
          if (madeN || stringsChanged || Object.keys(text).length !== Object.keys(have.text ?? {}).length) {
            data.dubs = { ...(data.dubs ?? {}), [spec.lang]: { label: spec.label ?? have.label, voices: { ...have.voices, ...rec }, text, ...(strings ? { strings } : {}) } };
            changed = true;
          }
          if (todo) ctx.send({ kind: "game_assets", status: madeN ? "success" : "error", title: madeN ? `Dublagem ${spec.label ?? spec.lang}: ${madeN} fala(s) gravada(s)` : "Não consegui gravar a dublagem agora" });
        }
      }
    }

    if (changed) ctx.proposed.set(GAME_ASSETS_PATH, { content: renderAssetsFile(data), reason: "Vertal: arte, tema e vozes gerados para o jogo" });
    return { made, failed, ...(voiceOut ? { voices: voiceOut } : {}) };
  } catch (e) {
    if (changed) ctx.proposed.set(GAME_ASSETS_PATH, { content: renderAssetsFile(data), reason: "Vertal: arte, tema e vozes gerados para o jogo" });
    ctx.send({ kind: "game_assets", status: "error", title: "Estúdio de assets do jogo: falhou", detail: String((e as Error)?.message ?? e).slice(0, 200) });
    return null;
  }
}
