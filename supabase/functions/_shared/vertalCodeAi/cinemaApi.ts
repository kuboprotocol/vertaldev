// VERTAL AI API · VÍDEO CINEMA e MÚSICA ESTÚDIO (marca branca) — regras puras (sem rede), testadas em
// src/lib/vertalCodeAi/__tests__/cinemaApi.test.ts.
//
// Vídeo cinema = POST /v1/videos/generations {mode:"cinema", …} (mesma rota do vídeo; os modos "ai"/"cover" não mudam).
//   SOM = IMAGEM (dez/2026): o diretor (LLM) lista as fontes sonoras de cada plano (sound.sources/playing) e a trilha
//   (score.lead/instruments/bpm); o motor põe o instrumento tocado como solo em destaque no ACE-Step, alinha seções e
//   andamento aos cortes e soma o "som da cena" (HunyuanVideo-Foley, sincronizado com o movimento; licença Tencent
//   Hunyuan Community — não vale na UE/Reino Unido/Coreia do Sul, então `region` desliga a camada lá).
//   roteiro (LLM da Vertal) → decupagem em planos com ângulos de câmera → personagens com bíblia + semente fixa →
//   quadro-chave FLUX → movimento Wan2.2-5B → nitidez Real-ESRGAN 1080p → trilha (ACE-Step) + falas (Chatterbox) +
//   boca sincronizada (MuseTalk, estilo avatar) → montagem. Motor: app Modal "vertal-cinema" (infra/vertal-gpu-modal/vertal_cinema.py).
// Música estúdio = POST /v1/music/generations, GET /v1/music/{id}: ACE-Step 1.5 XL SFT + estrutura + masterização
//   (-14 LUFS) + stems opcionais. Motor: app Modal "vertal-music" rota /studio ("standard" = Turbo, /submit de antes).
//
// Trava de custo do cinema (fail closed): custo real ≤ VERTAL_VIDEO_API_CINEMA_MAX_COST_USD_PER_MIN (padrão 3,00) ×
// max(minutos, VERTAL_VIDEO_API_CINEMA_MIN_MINUTES = 0,25). O motor recebe esse teto (budget_usd) e PARA antes de
// passar; a cobrança da API usa o custo medido (atacado = custo × 1,20, a regra de sempre) e nunca passa do teto.
// Preço de varejo PROPOSTO (não cobrado; os apps leem para mostrar): custo/min × VERTAL_VIDEO_API_CINEMA_RETAIL_MARKUP
// (padrão 4,333 = a margem do "vídeo de verdade" da MūskAI: US$1,30 de venda para US$0,30 de custo).
//
// Liga POR CHAVE (desligado por padrão): vertal_ai_api_keys.features {"cinema": true} / {"music": true}, ou as listas
// VERTAL_VIDEO_API_CINEMA_KEY_IDS / VERTAL_MUSIC_API_KEY_IDS (com _ENABLED=true) no VERTAL_GPU_CONFIG.
// Interruptores gerais: VERTAL_VIDEO_API_CINEMA_ENABLED=false / VERTAL_MUSIC_API_ENABLED=false desligam tudo.

type Env = Record<string, string | undefined>;

const truthy = (v: string | undefined) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());
const falsy = (v: string | undefined) => /^(0|false|no|off|nao|não)$/i.test((v ?? "").trim());
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function num(v: string | undefined, d: number, min: number, max: number): number {
  const n = Number((v ?? "").trim().replace(",", "."));
  return (v ?? "").trim() !== "" && Number.isFinite(n) && n >= min && n <= max ? n : d;
}
const clean = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");

export const CINEMA_STYLES = ["realista", "animacao_3d", "animacao_2d", "avatar", "micro_serie"] as const;
export type CinemaStyle = (typeof CINEMA_STYLES)[number];
export const CINEMA_CAMERAS = [
  "plano_geral", "plano_conjunto", "plano_americano", "plano_medio", "close", "primeirissimo", "detalhe", "contra_plongee", "plongee",
  "travelling", "dolly_in", "dolly_out", "panoramica", "drone", "ombro", "subjetiva", "holandes",
] as const;
export const CINEMA_VOICES = [
  "pt-br-feminina", "pt-br-masculina", "en-female", "en-male", "es-femenina", "es-masculina", "game-pt-br-menina", "game-pt-br-menino",
  "game-pt-br-idosa", "game-pt-br-idoso", "game-en-narrator", "game-en-girl", "game-en-boy",
] as const;

const STYLE_ALIAS: Record<string, CinemaStyle> = {
  realistic: "realista", real: "realista", live_action: "realista", filme: "realista", "3d": "animacao_3d", animation_3d: "animacao_3d",
  desenho_3d: "animacao_3d", pixar: "animacao_3d", "2d": "animacao_2d", animation_2d: "animacao_2d", desenho: "animacao_2d",
  desenho_2d: "animacao_2d", cartoon: "animacao_2d", anime: "animacao_2d", talking_avatar: "avatar", micro_series: "micro_serie",
  microserie: "micro_serie", micro_drama: "micro_serie", novelinha: "micro_serie", short_drama: "micro_serie", serie: "micro_serie",
};

export function normStyle(v: unknown): CinemaStyle {
  const k = String(v ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\s-]+/g, "_");
  if ((CINEMA_STYLES as readonly string[]).includes(k)) return k as CinemaStyle;
  return STYLE_ALIAS[k] ?? "realista";
}

export function normCamera(v: unknown): string {
  const k = String(v ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\s-]+/g, "_");
  return (CINEMA_CAMERAS as readonly string[]).includes(k) ? k : "plano_medio";
}

export interface CinemaConfig {
  maxSeconds: number;
  maxCostUsdPerMin: number;
  minBillMinutes: number;
  retailMarkup: number;
  wholesaleMarkup: number;
  /** Estimativa por segundo de vídeo pronto (só para o "estimate"; a cobrança usa o medido). */
  estCostUsdPerSec: number;
  steps: number;
  /** Camada de som da cena (HunyuanVideo-Foley). VERTAL_VIDEO_API_CINEMA_FOLEY_ENABLED=false desliga. */
  sceneSound: boolean;
}

export function loadCinemaConfig(env: Env, wholesaleMarkup = 1.2): CinemaConfig {
  return {
    maxSeconds: Math.floor(num(env.VERTAL_VIDEO_API_CINEMA_MAX_SECONDS, 180, 3, 300)),
    maxCostUsdPerMin: num(env.VERTAL_VIDEO_API_CINEMA_MAX_COST_USD_PER_MIN, 3.0, 0.05, 20),
    minBillMinutes: num(env.VERTAL_VIDEO_API_CINEMA_MIN_MINUTES, 0.25, 0.05, 5),
    retailMarkup: num(env.VERTAL_VIDEO_API_CINEMA_RETAIL_MARKUP, 1.3 / 0.3, 1, 20),
    wholesaleMarkup: wholesaleMarkup > 0 ? wholesaleMarkup : 1.2,
    estCostUsdPerSec: num(env.VERTAL_VIDEO_API_CINEMA_EST_USD_PER_SEC, 0.03, 0.001, 1),
    steps: Math.floor(num(env.VERTAL_VIDEO_API_CINEMA_STEPS, 30, 12, 50)),
    sceneSound: !falsy(env.VERTAL_VIDEO_API_CINEMA_FOLEY_ENABLED),
  };
}

function listed(env: Env, flag: string, list: string, id: string): boolean {
  if (!truthy(env[flag])) return false;
  const ids = (env[list] ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter((s) => UUID_RE.test(s));
  return ids.includes(id.toLowerCase());
}

/** Cinema: desligado por padrão; liga por chave (features.cinema) ou lista; VERTAL_VIDEO_API_CINEMA_ENABLED=false desliga tudo. */
export function cinemaEnabledFor(env: Env, key: { id: string; features?: unknown }): boolean {
  if (falsy(env.VERTAL_VIDEO_API_CINEMA_ENABLED) || falsy(env.VERTAL_VIDEO_API_ENABLED)) return false;
  const f = key.features as { cinema?: unknown } | null | undefined;
  if (f && typeof f === "object" && f.cinema === true) return true;
  return listed(env, "VERTAL_VIDEO_API_CINEMA_ENABLED", "VERTAL_VIDEO_API_CINEMA_KEY_IDS", key.id);
}

/** Música: desligada por padrão; liga por chave (features.music) ou lista; VERTAL_MUSIC_API_ENABLED=false desliga tudo. */
export function musicApiEnabledFor(env: Env, key: { id: string; features?: unknown }): boolean {
  if (falsy(env.VERTAL_MUSIC_API_ENABLED)) return false;
  const f = key.features as { music?: unknown } | null | undefined;
  if (f && typeof f === "object" && f.music === true) return true;
  return listed(env, "VERTAL_MUSIC_API_ENABLED", "VERTAL_MUSIC_API_KEY_IDS", key.id);
}

/** Teto de CUSTO (US$) de um vídeo cinema: teto/min × max(minutos, mínimo). */
export function cinemaCostCapUsd(cfg: CinemaConfig, seconds: number): number {
  return Math.round(cfg.maxCostUsdPerMin * Math.max(seconds / 60, cfg.minBillMinutes) * 1e6) / 1e6;
}

/** Preço de varejo proposto (não cobrado): custo × margem do vídeo de verdade. */
export function cinemaRetailPriceUsd(cfg: CinemaConfig, costUsd: number): number {
  return Math.round(costUsd * cfg.retailMarkup * 100) / 100;
}

export interface CinemaCharacter { id: string; name: string; description: string; voice?: string; seed?: number }
/** Som do plano (o diretor/LLM preenche): fontes visíveis, instrumento sendo tocado, ambiente e energia. */
export interface ShotSound { sources?: string[]; playing?: string; ambience?: string; energy?: string }
export interface CinemaScore { lead?: string; instruments?: string[]; mood?: string; bpm?: number }

export function normSound(raw: unknown): ShotSound | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  const out: ShotSound = {};
  const src = Array.isArray(o.sources) ? o.sources.map((x) => clean(x, 40).toLowerCase()).filter(Boolean).slice(0, 8) : [];
  if (src.length) out.sources = src;
  const playing = clean(o.playing, 40).toLowerCase();
  if (playing && playing !== "null" && playing !== "none") out.playing = playing;
  const amb = clean(o.ambience, 160);
  if (amb) out.ambience = amb;
  const en = clean(o.energy, 40);
  if (en) out.energy = en;
  return Object.keys(out).length ? out : undefined;
}

export function normScore(raw: unknown): CinemaScore | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  const out: CinemaScore = {};
  const lead = clean(o.lead, 40).toLowerCase();
  if (lead && lead !== "null" && lead !== "none") out.lead = lead;
  const ins = Array.isArray(o.instruments) ? o.instruments.map((x) => clean(x, 40).toLowerCase()).filter(Boolean).slice(0, 8) : [];
  if (ins.length) out.instruments = ins;
  const mood = clean(o.mood, 80);
  if (mood) out.mood = mood;
  const bpm = Number(o.bpm);
  if (Number.isInteger(bpm) && bpm >= 40 && bpm <= 220) out.bpm = bpm;
  return Object.keys(out).length ? out : undefined;
}

/** Região do usuário final (ISO-2) para a camada de som da cena (licença Hunyuan: fora da UE, Reino Unido e Coreia do Sul). */
export function normRegion(v: unknown): string {
  const r = String(v ?? "").trim().toUpperCase();
  return /^[A-Z]{2}$/.test(r) && r !== "XX" && r !== "T1" ? r : "";
}

export interface CinemaShot {
  action: string;
  camera: string;
  seconds: number;
  characters?: string[];
  setting?: string;
  dialogue?: { speaker: string; text: string; voice?: string } | null;
  sound?: ShotSound;
}
export interface CinemaRequest {
  style: CinemaStyle;
  aspect: "16:9" | "9:16";
  seconds: number;
  prompt: string;
  script: string;
  language: string;
  characters: CinemaCharacter[];
  shots: CinemaShot[];
  music: false | { prompt?: string; quality: "studio" | "standard" };
  narration: string;
  setting: string;
  series: { title: string; episode: number; previously: string } | null;
  /** País do usuário final (ISO-2), quando o app manda; senão o da requisição. */
  region: string;
  /** false = sem a camada de som da cena (foley). */
  sceneSound: boolean;
}

export type CinemaParse = { ok: true; req: CinemaRequest } | { ok: false; status: number; code: string; message: string };

export function normCharacters(raw: unknown): CinemaCharacter[] {
  const out: CinemaCharacter[] = [];
  for (const [i, c] of (Array.isArray(raw) ? raw : []).entries()) {
    if (!c || typeof c !== "object") continue;
    const o = c as Record<string, unknown>;
    const description = clean(o.description ?? o.look, 400);
    if (!description) continue;
    const id = clean(o.id ?? o.name, 40) || `p${i + 1}`;
    const ch: CinemaCharacter = { id, name: clean(o.name, 40) || id, description };
    const voice = clean(o.voice, 40);
    if (voice) ch.voice = voice;
    if (typeof o.seed === "number" && Number.isInteger(o.seed) && o.seed >= 0 && o.seed < 2 ** 31) ch.seed = o.seed;
    out.push(ch);
    if (out.length >= 6) break;
  }
  return out;
}

export function normShots(raw: unknown, maxShots = 72): CinemaShot[] {
  const out: CinemaShot[] = [];
  for (const s of Array.isArray(raw) ? raw : []) {
    if (!s || typeof s !== "object") continue;
    const o = s as Record<string, unknown>;
    const action = clean(o.action ?? o.prompt ?? o.description, 700);
    if (!action) continue;
    const secs = Number(o.seconds ?? 5);
    const shot: CinemaShot = { action, camera: normCamera(o.camera), seconds: Math.max(2, Math.min(5, Number.isFinite(secs) ? secs : 5)) };
    const chars = Array.isArray(o.characters) ? o.characters.map((x) => clean(x, 40)).filter(Boolean).slice(0, 3) : [];
    if (chars.length) shot.characters = chars;
    const setting = clean(o.setting, 300);
    if (setting) shot.setting = setting;
    const d = o.dialogue as Record<string, unknown> | null | undefined;
    if (d && typeof d === "object" && clean(d.text, 400)) {
      shot.dialogue = { speaker: clean(d.speaker, 40), text: clean(d.text, 400), ...(clean(d.voice, 40) ? { voice: clean(d.voice, 40) } : {}) };
    }
    const snd = normSound(o.sound);
    if (snd) shot.sound = snd;
    out.push(shot);
    if (out.length >= maxShots) break;
  }
  return out;
}

export function parseCinemaRequest(cfg: CinemaConfig, body: Record<string, unknown>): CinemaParse {
  const seconds = Number(body.duration_seconds ?? body.seconds);
  if (!Number.isInteger(seconds) || seconds < 3) return { ok: false, status: 400, code: "invalid_duration", message: "duration_seconds must be an integer ≥ 3 for mode=cinema." };
  if (seconds > cfg.maxSeconds) return { ok: false, status: 400, code: "video_too_long", message: `Max cinema duration is ${cfg.maxSeconds} seconds.` };
  const style = normStyle(body.style);
  const aspect = body.aspect === "9:16" || (style === "micro_serie" && body.aspect !== "16:9") ? "9:16" : "16:9";
  const prompt = clean(body.prompt, 2000);
  const script = typeof body.script === "string" ? body.script.trim().slice(0, 8000) : "";
  const shots = normShots(body.shots);
  if (prompt.length < 3 && !script && !shots.length) return { ok: false, status: 400, code: "invalid_prompt", message: "mode=cinema needs prompt (3-2000 chars), script or shots." };
  const mo = body.music && typeof body.music === "object" ? (body.music as Record<string, unknown>) : null;
  const mPrompt = clean(mo?.prompt, 400);
  const music: CinemaRequest["music"] = body.music === false ? false : { ...(mPrompt ? { prompt: mPrompt } : {}), quality: mo?.quality === "standard" ? "standard" : "studio" };
  const s = body.series && typeof body.series === "object" ? (body.series as Record<string, unknown>) : null;
  const ep = Number(s?.episode ?? 1);
  return {
    ok: true,
    req: {
      style, aspect, seconds, prompt, script, shots, music,
      language: (clean(body.language, 8) || "pt").toLowerCase(),
      characters: normCharacters(body.characters ?? (s ? s.characters : undefined)),
      narration: clean(body.narration, 1500),
      setting: clean(body.setting, 300),
      series: s ? { title: clean(s.title, 120), episode: Number.isInteger(ep) && ep > 0 && ep < 1000 ? ep : 1, previously: clean(s.previously, 800) } : null,
      region: normRegion(body.region ?? body.country),
      sceneSound: body.scene_sound !== false,
    },
  };
}

// ─── Roteirista: a LLM da Vertal escreve roteiro + decupagem (JSON estrito); sem LLM, o motor faz a decupagem padrão ───

export function screenplayMessages(r: CinemaRequest): { system: string; user: string } {
  const n = Math.max(1, Math.ceil(r.seconds / 5));
  const styleNote: Record<CinemaStyle, string> = {
    realista: "live-action feature film, photorealistic",
    animacao_3d: "high-end 3D animated family feature (stylized, expressive)",
    animacao_2d: "hand-drawn 2D animated feature",
    avatar: "a talking character speaking to camera; mostly close and medium shots, one line of dialogue per shot",
    micro_serie: "vertical 9:16 viral short-drama (micro-series/novelinha): strong hook in the first 2 seconds, emotional close-ups, twist, end on a cliffhanger",
  };
  const system = [
    "You are an award-winning film director, screenwriter and cinematographer. Write a shot list (decupagem) for an AI video engine.",
    "Return ONLY one JSON object, no markdown, with this shape:",
    '{"title":str,"logline":str,"setting":str,"characters":[{"id":str,"name":str,"description":str,"voice":str}],"shots":[{"camera":str,"seconds":number,"action":str,"characters":[str],"dialogue":{"speaker":str,"text":str}|null,"sound":{"sources":[str],"playing":str|null,"ambience":str,"energy":str}}],"music":str,"score":{"lead":str|null,"instruments":[str],"mood":str,"bpm":number}}',
    `Rules: exactly ${n} shots; seconds 3-5 each and the total close to ${r.seconds}; camera is one of ${CINEMA_CAMERAS.join(", ")};`,
    "vary the coverage like a real film (establishing → medium → close-up → reaction → insert/detail → movement), respect the 180-degree rule, motivate every cut;",
    "'action' and 'description' are vivid VISUAL descriptions in English (what the camera sees: subject, action, expression, lighting, lens, mood), no text on screen;",
    "character 'description' must be very specific and permanent (age, ethnicity, face, hair, clothes, colors) so the character looks identical in every shot; max 4 characters;",
    `'voice' is one of ${CINEMA_VOICES.join(", ")}; dialogue 'text' is in the user's language (${r.language}), short (max 14 words per shot), natural; use dialogue only where it helps;`,
    "'music' describes the instrumental score (genre, instruments, mood, tempo) in English.",
    "SOUND MUST MATCH THE PICTURE (sound director): for every shot fill 'sound': 'sources' = every sound source visible or implied in that shot, as simple English nouns (instruments like violin, piano, guitar, drums, cello, saxophone; and ambience/actions like rain, wind, city traffic, sea waves, crowd, footsteps, fire);",
    "'playing' = the musical instrument a character is visibly PLAYING in that shot (e.g. \"violin\"), else null; 'ambience' = short English description of the background sound; 'energy' = soft | building | intense | resolving.",
    "'score': if any character plays an instrument on screen, 'lead' MUST be that instrument (the score is a solo/featured piece for it, it must be clearly audible), 'instruments' lists every instrument seen in the film plus supporting ones, 'mood' in a few words, 'bpm' a tempo that fits the scene; 'music' must also name the lead instrument first.",
  ].join("\n");
  const user = [
    `Style: ${styleNote[r.style]}. Aspect ${r.aspect}. Duration ${r.seconds}s. Language of dialogue: ${r.language}.`,
    r.series ? `Series "${r.series.title}", episode ${r.series.episode}.${r.series.previously ? ` Previously: ${r.series.previously}` : ""}` : "",
    r.characters.length ? `Use these characters exactly (keep ids and descriptions): ${JSON.stringify(r.characters)}` : "",
    r.setting ? `Setting: ${r.setting}` : "",
    r.script ? `Screenplay from the user (follow it):\n${r.script}` : `Idea from the user:\n${r.prompt}`,
  ].filter(Boolean).join("\n");
  return { system, user };
}

export interface Screenplay {
  title: string;
  logline: string;
  setting: string;
  characters: CinemaCharacter[];
  shots: CinemaShot[];
  music: string;
  score?: CinemaScore;
}

export function parseScreenplay(text: string | null | undefined, r: CinemaRequest): Screenplay | null {
  if (!text) return null;
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a < 0 || b <= a) return null;
  let o: Record<string, unknown>;
  try {
    o = JSON.parse(text.slice(a, b + 1));
  } catch {
    return null;
  }
  const shots = normShots(o.shots);
  if (!shots.length) return null;
  // Personagens do cliente vencem (continuidade entre episódios); os novos da LLM entram depois.
  const llmChars = normCharacters(o.characters);
  const ids = new Set(r.characters.map((c) => c.id.toLowerCase()));
  const characters = [...r.characters, ...llmChars.filter((c) => !ids.has(c.id.toLowerCase()))].slice(0, 6);
  // Ajusta a soma à duração pedida.
  let total = 0;
  const fit: CinemaShot[] = [];
  for (const s of shots) {
    if (total >= r.seconds) break;
    const left = r.seconds - total;
    fit.push({ ...s, seconds: left >= 2 ? Math.min(s.seconds, left) : s.seconds });
    total += fit[fit.length - 1].seconds;
  }
  const score = normScore(o.score);
  return {
    title: clean(o.title, 120), logline: clean(o.logline, 300), setting: clean(o.setting, 300) || r.setting, characters, shots: fit, music: clean(o.music, 400),
    ...(score ? { score } : {}),
  };
}

/** Semente estável por personagem (mesma cara em todos os planos e episódios): hash do id + descrição. */
export function characterSeed(c: CinemaCharacter): number {
  if (typeof c.seed === "number") return c.seed;
  let h = 2166136261;
  for (const ch of `${c.id}|${c.description}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h % 2 ** 31;
}

export function withSeeds(chars: CinemaCharacter[]): CinemaCharacter[] {
  return chars.map((c) => ({ ...c, seed: characterSeed(c) }));
}

/** Corpo para o motor (POST {VERTAL_OWN_CINEMA_URL}/cinema). */
export function cinemaEnginePayload(cfg: CinemaConfig, r: CinemaRequest, sp: Screenplay | null, budgetUsd: number) {
  const characters = withSeeds(sp?.characters ?? r.characters);
  const music = r.music === false ? false : {
    ...(r.music.prompt || sp?.music ? { prompt: r.music.prompt || sp?.music } : {}), quality: r.music.quality, ...(sp?.score ? { score: sp.score } : {}),
  };
  return {
    seconds: r.seconds, style: r.style, aspect: r.aspect, prompt: r.prompt || r.script.slice(0, 2000), language: r.language,
    characters, shots: sp?.shots ?? r.shots, setting: sp?.setting || r.setting, narration: r.narration, music,
    budget_usd: Math.round(budgetUsd * 1e4) / 1e4, steps: cfg.steps, title: sp?.title ?? r.series?.title ?? "",
    region: r.region, scene_sound: r.sceneSound && cfg.sceneSound,
  };
}

/** URL do motor de cinema: VERTAL_OWN_CINEMA_URL ou a do vídeo trocando o app (mesmo workspace/token). */
export function cinemaEngineUrl(env: Env): string {
  const own = (env.VERTAL_OWN_CINEMA_URL ?? "").trim().replace(/\/+$/, "");
  if (/^https:\/\//i.test(own)) return own;
  const v = (env.VERTAL_OWN_VIDEO_URL ?? "").trim().replace(/\/+$/, "");
  return /^https:\/\/.+--vertal-video-web\./i.test(v) ? v.replace("--vertal-video-web.", "--vertal-cinema-web.") : "";
}

// ─── Música ───

export interface MusicApiRequest {
  prompt: string;
  lyrics: string;
  instrumental: boolean;
  seconds: number;
  language: string;
  bpm?: number;
  key?: string;
  quality: "studio" | "standard";
  stems: boolean;
  writeLyrics: boolean;
  seed?: number;
}

export type MusicParse = { ok: true; req: MusicApiRequest } | { ok: false; status: number; code: string; message: string };

export function parseMusicRequest(body: Record<string, unknown>): MusicParse {
  const prompt = clean(body.prompt ?? body.style, 1200);
  if (prompt.length < 3) return { ok: false, status: 400, code: "invalid_prompt", message: "prompt (style/description, 3-1200 chars) is required." };
  const seconds = Number(body.duration_seconds ?? body.seconds ?? 60);
  if (!Number.isInteger(seconds) || seconds < 10 || seconds > 240) return { ok: false, status: 400, code: "invalid_duration", message: "duration_seconds must be an integer between 10 and 240." };
  const lyrics = typeof body.lyrics === "string" ? body.lyrics.trim().slice(0, 4000) : "";
  const instrumental = body.instrumental === true;
  const bpm = Number(body.bpm);
  const key = clean(body.key, 20);
  const seed = Number(body.seed);
  return {
    ok: true,
    req: {
      prompt, lyrics, instrumental, seconds,
      language: (clean(body.language, 8) || "pt").toLowerCase(),
      ...(Number.isInteger(bpm) && bpm >= 40 && bpm <= 220 ? { bpm } : {}),
      ...(key ? { key } : {}),
      ...(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 31 ? { seed } : {}),
      quality: body.quality === "standard" ? "standard" : "studio",
      stems: body.stems === true,
      writeLyrics: !instrumental && !lyrics && body.write_lyrics !== false,
    },
  };
}

export function lyricsMessages(r: MusicApiRequest): { system: string; user: string } {
  return {
    system: "You are a hit songwriter. Write original song lyrics with clear sections in square brackets: [intro] (empty), [verse], [pre-chorus], [chorus], [verse], [chorus], [bridge], [chorus], [outro] (empty). Short singable lines with rhyme, a memorable hook repeated in the chorus. Return ONLY the lyrics.",
    user: `Language: ${r.language}. Length: about ${r.seconds} seconds of song. Style and theme: ${r.prompt}`,
  };
}

export function cleanLyrics(text: string | null | undefined): string {
  if (!text) return "";
  return text.replace(/```[a-z]*\n?|```/gi, "").split("\n").map((l) => l.trimEnd()).join("\n").trim().slice(0, 4000);
}

/** GPU por segundo (Modal, dez/2026) para estimar/cobrar a música pelo tempo medido. */
export const GPU_USD_PER_S: Record<string, number> = { H100: 0.001097, A100: 0.000694, L40S: 0.000542, A10G: 0.000306, A10: 0.000306, L4: 0.000222 };
export function gpuUsdPerSecond(name: unknown): number {
  const n = String(name ?? "").toUpperCase();
  for (const k of ["H100", "A100", "L40S", "A10G", "A10", "L4"]) if (n.includes(k)) return GPU_USD_PER_S[k];
  return GPU_USD_PER_S.L40S;
}
export function musicCostUsd(gpuName: unknown, gpuSeconds: unknown, cpuSeconds = 5): number {
  const g = typeof gpuSeconds === "number" && Number.isFinite(gpuSeconds) && gpuSeconds > 0 ? Math.min(gpuSeconds, 3600) : 0;
  return Math.round((g * gpuUsdPerSecond(gpuName) + cpuSeconds * 0.000016) * 1e6) / 1e6;
}
/** Pior caso da música (teto do pedido): estúdio ~ (subida 60 s + 1,2 s de GPU por segundo de música) em L40S. */
export function musicWorstCostUsd(r: Pick<MusicApiRequest, "seconds" | "quality" | "stems">): number {
  const gpuS = r.quality === "studio" ? 90 + r.seconds * 1.5 + (r.stems ? 40 : 0) : 60 + r.seconds * 0.4;
  return Math.round(gpuS * (r.quality === "studio" ? GPU_USD_PER_S.A100 : GPU_USD_PER_S.L40S) * 1.25 * 1e6) / 1e6;
}

// ─── ids de trabalho assinados (sem tabela nova), iguais aos do vídeo ───

export interface MediaJobClaims {
  p: string; // id no motor (fc-…)
  k: string; // chave
  m: string; // modo (cinema | studio | standard)
  s: number; // segundos
  c: number; // teto de custo (US$)
  t: number; // criado em
  u?: string; // end_user
  x?: number; // stems (1)
}

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));

async function hmac(secret: string, msg: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret || "vertal-media"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg)))).slice(0, 32);
}

export async function signMediaJob(secret: string, prefix: "cin" | "mus" | "dnc", c: MediaJobClaims): Promise<string> {
  const body = b64url(new TextEncoder().encode(JSON.stringify(c)));
  return `${prefix}_${body}.${await hmac(secret, `${prefix}:${body}`)}`;
}

export async function verifyMediaJob(secret: string, prefix: "cin" | "mus" | "dnc", token: string, keyId: string): Promise<MediaJobClaims | null> {
  if (typeof token !== "string" || !token.startsWith(`${prefix}_`) || token.length > 500) return null;
  const i = token.lastIndexOf(".");
  if (i <= 4) return null;
  const body = token.slice(4, i);
  if (!/^[A-Za-z0-9_-]+$/.test(body) || (await hmac(secret, `${prefix}:${body}`)) !== token.slice(i + 1)) return null;
  try {
    const c = JSON.parse(new TextDecoder().decode(fromB64url(body))) as MediaJobClaims;
    if (!c || c.k !== keyId || typeof c.p !== "string" || !/^fc-[A-Za-z0-9]+$/.test(c.p)) return null;
    return c;
  } catch {
    return null;
  }
}

export type MusicRoute = { r: "create" } | { r: "job"; id: string };
export function matchMusicRoute(method: string, path: string): MusicRoute | null | "not_music" {
  if (/\/v1\/music\/generations$/.test(path)) return method === "POST" ? { r: "create" } : null;
  const m = path.match(/\/v1\/music\/(mus_[A-Za-z0-9_.-]{10,480})$/);
  if (!m) return "not_music";
  return method === "GET" ? { r: "job", id: m[1] } : null;
}

/** Lê as chaves de cinema/música do VERTAL_GPU_CONFIG (segredo avulso com o mesmo nome vence). */
export function mediaEnvFrom(env: Env): Env {
  const out: Env = { ...env };
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return out;
  let cfg: unknown;
  try {
    cfg = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return out;
  for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
    if (!/^VERTAL_(VIDEO_API_[A-Z_]+|MUSIC_API_[A-Z_]+|OWN_(VIDEO|CINEMA|MUSIC)_(URL|TOKEN)|FREE_KEYS_OWNER|MUSIC_KEYS_OWNER)$/.test(k) || (out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
  }
  return out;
}
