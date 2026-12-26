// Vertal Cantar (VERTAL_SING) — "desenho cantando" / foto cantando: voz cantada de verdade + boca sincronizada.
// Parte pura (sem Deno/Supabase/rede), usada pela API (vertal-ai-api /v1/sing), pelo creative-video (Vertal Chat)
// e pelo Vitest (src/test/vertal-sing.test.ts). Doc: docs/VERTAL-AI-CANTAR.md.
//
// Motor: app Modal "vertal-avatar" (MuseTalk 1.5, MIT) com `song` no /submit → ele chama o app "vertal-music"
// (ACE-Step 1.5, MIT) para a música com voz cantada, anima a boca na faixa e devolve o MP4 com a música.
//
// Preço (regras existentes, cobrança v2, nada novo): custo real medido (GPU da música + GPU do rosto + CPU do
// orquestrador + imagem gerada, se houve) com o piso do tipo "video", × 1,69 dentro do Vertal Dev (varejo) e × 1,20
// na API / apps de clientes (atacado, créditos pré-pagos). Nunca acima do teto do pior caso. Falhou = nada cobrado
// (API) ou tudo devolvido (Chat).
//
// Interruptores (dentro do VERTAL_GPU_CONFIG; o segredo avulso vence):
//   VERTAL_SING_API_ENABLED="false"   desliga /v1/sing para todas as chaves (padrão: ligado para chave com vídeo)
//   VERTAL_SING_CHAT_ENABLED="false"  desliga o "desenho cantando" no Vertal Chat
//   VERTAL_SING_CHAT_USER_IDS         quem usa no Chat (vazio = só a conta do Laércio; "*" = todos)
//   VERTAL_SING_MAX_PER_HOUR          trabalhos por chave (API) ou por conta (Chat) por hora (padrão 6)

type Env = Record<string, string | undefined>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const falsy = (v: string | undefined) => /^(0|false|no|off|nao|não|disabled?)$/i.test((v ?? "").trim());

export const VERTAL_SING_DEFAULT_USER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"] as const;

export const VERTAL_SING_LIMITS = {
  minSeconds: 10,
  maxSeconds: 30,
  defaultSeconds: 15,
  maxLyricsChars: 1200,
  maxStyleChars: 300,
  maxCharacterChars: 400,
  /** Foto enviada como data URL (o app do cliente lê o arquivo no navegador). */
  maxImageBytes: 8 * 1024 * 1024,
  /** Trabalho que passa disso é dado como falho (nada cobrado / tudo devolvido). */
  timeoutMinutes: 25,
  defaultMaxPerHour: 6,
} as const;

function num(v: string | undefined, d: number, min: number, max: number): number {
  const n = Number((v ?? "").trim().replace(",", "."));
  return (v ?? "").trim() !== "" && Number.isFinite(n) && n >= min && n <= max ? n : d;
}

/** Traz VERTAL_SING_* de dentro do VERTAL_GPU_CONFIG (o avulso com o mesmo nome vence). */
export function vertalSingEnvFrom(env: Env): Env {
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
    if (!/^VERTAL_SING_[A-Z_]+$/.test(k) || (out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
  }
  return out;
}

/** /v1/sing: ligado por padrão para chaves com vídeo; VERTAL_SING_API_ENABLED=false desliga tudo. */
export function vertalSingApiEnabledFor(env: Env, key: { features?: unknown }): boolean {
  if (falsy(env.VERTAL_SING_API_ENABLED)) return false;
  const f = key.features as { video?: unknown; sing?: unknown } | null | undefined;
  if (f && typeof f === "object" && f.sing === false) return false;
  return !!f && typeof f === "object" && (f.video === true || f.sing === true);
}

/** Vertal Chat: kill switch + allowlist (vazio = só a conta do Laércio; "*" = todos). */
export function vertalSingChatAllowed(env: Env, userId: string | null | undefined): boolean {
  if (!userId || falsy(env.VERTAL_SING_CHAT_ENABLED)) return false;
  const raw = (env.VERTAL_SING_CHAT_USER_IDS ?? "").trim();
  if (raw === "*") return true;
  const ids = raw.split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter((s) => UUID_RE.test(s));
  return (ids.length ? ids : [...VERTAL_SING_DEFAULT_USER_IDS]).includes(userId.toLowerCase());
}

export function vertalSingMaxPerHour(env: Env): number {
  return Math.floor(num(env.VERTAL_SING_MAX_PER_HOUR, VERTAL_SING_LIMITS.defaultMaxPerHour, 1, 120));
}

// ─────────────────────────────── custo ───────────────────────────────

/** Preço Modal por hora de cada GPU (público, dez/2026). GPU desconhecida = a mais cara da lista (nunca cobra menos). */
export const VERTAL_SING_GPU_USD_HOUR: Record<string, number> = { T4: 0.59, L4: 0.8, A10G: 1.1, A10: 1.1, L40S: 1.95, A100: 2.5, H100: 3.95 };

export interface VertalSingCostConfig {
  /** GPU da música quando o motor não diz qual foi (lista do vertal-music: L4, A10G, L40S → a mais cara). */
  musicFallbackUsdHour: number;
  /** GPU do rosto quando o motor não diz (lista do vertal-avatar: L4, A10G → a mais cara). */
  faceFallbackUsdHour: number;
  /** CPU do orquestrador (1 núcleo + 1 GiB no Modal), US$/s. */
  cpuUsdPerSecond: number;
  /** Imagem gerada quando não veio foto (FLUX próprio), US$ por imagem. */
  imageUsd: number;
  /** Pior caso (teto): segundos de GPU da música a frio, do rosto a frio + por segundo de vídeo, e de CPU. */
  worstMusicGpuS: number;
  worstFaceColdS: number;
  worstFacePerSecondS: number;
  worstCpuS: number;
}

export function loadVertalSingCost(env: Env): VertalSingCostConfig {
  return {
    musicFallbackUsdHour: num(env.VERTAL_SING_MUSIC_GPU_USD_HOUR, 1.95, 0.1, 20),
    faceFallbackUsdHour: num(env.VERTAL_SING_FACE_GPU_USD_HOUR, 1.1, 0.1, 20),
    cpuUsdPerSecond: num(env.VERTAL_SING_CPU_USD_PER_S, 0.000016, 0, 0.01),
    imageUsd: num(env.VERTAL_SING_IMAGE_USD, 0.003, 0, 1),
    worstMusicGpuS: num(env.VERTAL_SING_WORST_MUSIC_S, 150, 10, 1800),
    worstFaceColdS: num(env.VERTAL_SING_WORST_FACE_COLD_S, 120, 0, 1800),
    worstFacePerSecondS: num(env.VERTAL_SING_WORST_FACE_PER_S, 4, 0.5, 60),
    worstCpuS: num(env.VERTAL_SING_WORST_CPU_S, 480, 30, 3600),
  };
}

export function gpuUsdPerHour(name: unknown, fallback: number): number {
  const s = typeof name === "string" ? name.toUpperCase() : "";
  // "NVIDIA L4", "NVIDIA A10G", "NVIDIA L40S", "NVIDIA A100-SXM4-80GB"…
  for (const k of ["L40S", "A10G", "A100", "H100", "L4", "T4", "A10"]) if (new RegExp(`\\b${k}\\b`).test(s) || s.includes(k)) return VERTAL_SING_GPU_USD_HOUR[k];
  return fallback;
}

const secs = (v: unknown, max = 7200) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.min(v, max) : 0);
const r6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Custo real (US$) de um trabalho pronto, pelo que o motor mediu. */
export function vertalSingCostUsd(cfg: VertalSingCostConfig, m: {
  musicGpuS?: unknown; musicGpu?: unknown; faceGpuS?: unknown; faceGpu?: unknown; totalS?: unknown; imageGenerated?: boolean;
}): number {
  const music = (secs(m.musicGpuS) / 3600) * gpuUsdPerHour(m.musicGpu, cfg.musicFallbackUsdHour);
  const face = (secs(m.faceGpuS) / 3600) * gpuUsdPerHour(m.faceGpu, cfg.faceFallbackUsdHour);
  const cpu = secs(m.totalS) * cfg.cpuUsdPerSecond;
  return r6(music + face + cpu + (m.imageGenerated ? cfg.imageUsd : 0));
}

/** Custo do pior caso (tudo a frio, na GPU mais cara): é o teto do pedido. */
export function vertalSingWorstCostUsd(cfg: VertalSingCostConfig, seconds: number, imageGenerated: boolean): number {
  return vertalSingCostUsd(cfg, {
    musicGpuS: cfg.worstMusicGpuS,
    faceGpuS: cfg.worstFaceColdS + seconds * cfg.worstFacePerSecondS,
    totalS: cfg.worstCpuS,
    imageGenerated,
  });
}

// ─────────────────────────────── pedido ───────────────────────────────

export function parseSingSeconds(v: unknown): number {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || v === undefined || v === null || v === "") return VERTAL_SING_LIMITS.defaultSeconds;
  return Math.max(VERTAL_SING_LIMITS.minSeconds, Math.min(VERTAL_SING_LIMITS.maxSeconds, n));
}

export function cleanSingLyrics(v: unknown): string {
  if (typeof v !== "string") return "";
  return v.replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, VERTAL_SING_LIMITS.maxLyricsChars);
}

export function cleanSingText(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

/** Idiomas de letra do ACE-Step 1.5 (o motor recusa o resto como "unknown"). */
const ACE_LANGS = new Set([
  "ar", "az", "bg", "bn", "ca", "cs", "da", "de", "el", "en", "es", "fa", "fi", "fr", "he", "hi", "hr", "ht", "hu", "id",
  "is", "it", "ja", "ko", "la", "lt", "ms", "ne", "nl", "no", "pa", "pl", "pt", "ro", "ru", "sa", "sk", "sr", "sv", "sw",
  "ta", "te", "th", "tl", "tr", "uk", "ur", "vi", "yue", "zh",
]);

/** Idioma da letra: pedido → detectado (detector do Clonador, passado por quem chama) → "unknown" (o motor canta assim mesmo). */
export function vertalSingLanguage(requested: unknown, detected: string | null | undefined): string {
  const r = typeof requested === "string" ? requested.toLowerCase().split(/[-_]/)[0] : "";
  if (ACE_LANGS.has(r)) return r;
  const d = (detected ?? "").toLowerCase().split(/[-_]/)[0];
  return ACE_LANGS.has(d) ? d : "unknown";
}

/** Bicho, brinquedo ou objeto: o lip-sync (MuseTalk + face-alignment) só anima rosto HUMANO. */
const NON_HUMAN_RE = /\b(gat[ao]s?|gatinh\w*|gatit\w*|cachorr\w*|c[ãa]o|c[ãa]ozinho|urs[ao]s?|ursinh\w*|coelh\w*|p[áa]ssar\w*|passarinh\w*|peix\w*|le[ãa]o|leoa|tigre|macac\w*|sapo\w*|pat[ao]s?|patinh\w*|galinh\w*|vac[ao]\w*|porc\w*|cavalo\w*|unic[óo]rnio|drag[ãa]o|dinossaur\w*|rob[ôo]\w*|bich\w*|animal\w*|pinguim|raposa|lob[ao]|elefante|girafa|panda|coruja|abelha|borboleta|tartaruga|banana|abacaxi|cats?|kittens?|kitty|dogs?|pupp(?:y|ies)|bears?|bunn(?:y|ies)|rabbits?|birds?|fish|lions?|tigers?|monkeys?|frogs?|ducks?|chickens?|cows?|pigs?|horses?|unicorns?|dragons?|dinosaurs?|robots?|fox(?:es)?|wolf|wolves|penguins?|owls?|bees?|perr[oa]s?|perrit\w*|osos?|osit\w*|conej\w*|p[áa]jar\w*|monos?|ranas?|pollit\w*)\b/i;

export function vertalSingNonHuman(character: unknown): boolean {
  return NON_HUMAN_RE.test(cleanSingText(character, VERTAL_SING_LIMITS.maxCharacterChars));
}

/**
 * Prompt da imagem do personagem quando não vem foto: desenho com rosto HUMANO frontal e boca visível. Bicho/objeto vira
 * uma criança fantasiada dele (orelhas, capuz, cores) — visto ao vivo em 08/12: gatinho com focinho dá "no_face".
 */
export function vertalSingCartoonPrompt(character: unknown): string {
  const desc = cleanSingText(character, VERTAL_SING_LIMITS.maxCharacterChars);
  const subject = !desc
    ? "A cheerful cartoon kid singer"
    : vertalSingNonHuman(desc)
      ? `A cute cartoon human child wearing a cosy costume with a hood that looks like: ${desc} (ears, colors and accessories on the hood and clothes). The child has a normal HUMAN face with human eyes, human nose and human lips, no animal snout, no muzzle, no whiskers`
      : `Cartoon character: ${desc}, with a human face`;
  return [
    `${subject}.`,
    "Colorful 3D cartoon portrait, Pixar-like animated movie style, head and shoulders, looking straight at the camera,",
    "big friendly expressive eyes, clearly visible mouth, mouth closed, face centered and fully visible, soft studio light,",
    "simple plain background, sharp focus, no text, no microphone, no hands near the face.",
  ].join(" ");
}

/** Estilo padrão quando o pedido não diz (vai para o ACE-Step em inglês, que é o que ele entende melhor). */
export function vertalSingStyle(style: unknown): string {
  return cleanSingText(style, VERTAL_SING_LIMITS.maxStyleChars) || "catchy upbeat pop song, clear expressive lead vocal, cartoon soundtrack";
}

/** Letra curta de reserva quando o pedido do Chat não trouxe letra (nunca falha por falta de letra). */
export function vertalSingDefaultLyrics(lang: string, theme: string): string {
  const t = cleanSingText(theme, 60);
  if (lang === "en") return `[verse]\n${t ? `Sing along with ${t}` : "Sing along with me"}\nEvery day a brand new song\n[chorus]\nLa la la, we sing together\nLa la la, all day long`;
  if (lang === "es") return `[verse]\n${t ? `Canta conmigo, ${t}` : "Canta conmigo hoy"}\nCada día una canción\n[chorus]\nLa la la, cantamos juntos\nLa la la, de corazón`;
  return `[verse]\n${t ? `Canta comigo, ${t}` : "Canta comigo agora"}\nTodo dia uma canção\n[chorus]\nLá lá lá, vamos cantar juntos\nLá lá lá, de coração`;
}

// ─────────────────────────────── intenção (Chat) ───────────────────────────────

/** "crie um desenho cantando", "personagem cantando", "make a singing cartoon", "un dibujo cantando", "esta foto cantando". */
const SING_RE = new RegExp(
  [
    String.raw`\b(desenho|personagem|boneco|bonequinho|mascote|avatar|cartoon|foto|rosto|bichinho|animal(?:zinho)?|ursinho|gatinho|cachorrinho|dibujo|caricatura|figura|mu[ñn]eco|character|drawing|photo|face|toon)s?\b[^.!?\n]{0,60}\b(cantando|cantar|que cante|cante|canta|singing|sings?|sing)\b`,
    String.raw`\b(cantando|singing)\b[^.!?\n]{0,40}\b(desenho|personagem|avatar|cartoon|foto|dibujo|character|drawing|photo|toon)s?\b`,
  ].join("|"),
  "i",
);

export function wantsVertalSing(text: string | null | undefined): boolean {
  return SING_RE.test(text ?? "");
}

/** O pedido fala de usar a foto enviada (esta foto, minha foto, the photo)? */
export function singUsesPhoto(text: string | null | undefined): boolean {
  return /\b(esta|essa|minha|nesta|nessa|da|com a|this|my|the|esta|mi)\s+(foto|imagem|photo|picture|image|selfie)\b/i.test(text ?? "");
}

// ─────────────────────────────── mensagens ───────────────────────────────

export type SingLang = "pt" | "en" | "es";

export function vertalSingLang(v: unknown): SingLang {
  const s = typeof v === "string" ? v.toLowerCase() : "";
  return s.startsWith("en") ? "en" : s.startsWith("es") ? "es" : "pt";
}

const STAGES: Record<SingLang, Record<string, string>> = {
  pt: { queue: "Na fila da GPU…", song: "Compondo e cantando a música…", face: "Sincronizando a boca com a música…", cold: " (a 1ª vez do dia liga a GPU: 2–5 min)" },
  en: { queue: "Waiting for the GPU…", song: "Composing and singing the song…", face: "Syncing the mouth to the song…", cold: " (the first run of the day starts the GPU: 2–5 min)" },
  es: { queue: "En la cola de la GPU…", song: "Componiendo y cantando la canción…", face: "Sincronizando la boca con la canción…", cold: " (la 1ª vez del día enciende la GPU: 2–5 min)" },
};

export function vertalSingStageMessage(stage: string | null | undefined, elapsedMs: number, lang: SingLang = "pt"): string {
  const t = STAGES[lang];
  const base = stage === "song" ? t.song : stage === "face" ? t.face : t.queue;
  return elapsedMs > 40_000 && stage !== "face" ? `${base}${t.cold}` : base;
}

/** Erros do motor → códigos estáveis. */
export function vertalSingErrorCode(e: unknown): string {
  const s = String(e ?? "");
  for (const c of ["no_face", "invalid_image", "url_not_allowed", "file_too_large", "lyrics_required", "empty_audio", "timeout", "expired"]) if (s.includes(c)) return c;
  return "generation_failed";
}

// ─────────────────────────────── id do trabalho (API, sem tabela nova) ───────────────────────────────

export interface SingJobClaims {
  /** id do job no motor (FunctionCall da Modal, "fc-…") */
  p: string;
  /** id da chave da API */
  k: string;
  /** segundos pedidos */
  s: number;
  /** teto de preço do pedido (US$, já com o markup) */
  c: number;
  /** imagem gerada pelo Vertal (custa a imagem) */
  g: 0 | 1;
  /** criado em (epoch s) */
  t: number;
  /** end_user opcional do cliente */
  u?: string;
}

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (s.length % 4)) % 4)), (c) => c.charCodeAt(0));

async function hmac(secret: string, msg: string): Promise<string> {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret || "vertal-sing"), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(msg)));
  return b64url(sig).slice(0, 32);
}

export async function signSingJob(secret: string, c: SingJobClaims): Promise<string> {
  const body = b64url(new TextEncoder().encode(JSON.stringify(c)));
  return `sng_${body}.${await hmac(secret, `sing:${body}`)}`;
}

export async function verifySingJob(secret: string, token: string, keyId: string): Promise<SingJobClaims | null> {
  if (typeof token !== "string" || !token.startsWith("sng_") || token.length > 500) return null;
  const i = token.lastIndexOf(".");
  if (i <= 4) return null;
  const body = token.slice(4, i);
  if (!/^[A-Za-z0-9_-]+$/.test(body) || (await hmac(secret, `sing:${body}`)) !== token.slice(i + 1)) return null;
  try {
    const c = JSON.parse(new TextDecoder().decode(fromB64url(body))) as SingJobClaims;
    if (!c || c.k !== keyId || typeof c.p !== "string" || !/^fc-[A-Za-z0-9]+$/.test(c.p)) return null;
    return c;
  } catch {
    return null;
  }
}

export type SingRoute = { r: "create" } | { r: "job"; id: string };

/** POST /v1/sing · GET /v1/sing/{id}. Fora disso "not_sing"; método errado null. */
export function matchSingRoute(method: string, path: string): SingRoute | null | "not_sing" {
  if (/\/v1\/sing$/.test(path)) return method === "POST" ? { r: "create" } : null;
  const m = path.match(/\/v1\/sing\/([A-Za-z0-9_.-]{10,500})$/);
  if (!m) return "not_sing";
  return method === "GET" ? { r: "job", id: m[1] } : null;
}

/** data:image/…;base64,… → bytes (≤ 8 MB, só png/jpeg/webp). null se não for. */
export function decodeSingImageDataUrl(v: unknown): { bytes: Uint8Array; type: string; ext: string } | null {
  if (typeof v !== "string" || v.length > Math.ceil(VERTAL_SING_LIMITS.maxImageBytes * 1.37) + 100) return null;
  const m = /^data:(image\/(png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i.exec(v);
  if (!m) return null;
  try {
    const bin = atob(m[3].replace(/\s+/g, ""));
    if (bin.length < 100 || bin.length > VERTAL_SING_LIMITS.maxImageBytes) return null;
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const type = m[1].toLowerCase().replace("jpg", "jpeg");
    return { bytes, type, ext: type.endsWith("png") ? "png" : type.endsWith("webp") ? "webp" : "jpg" };
  } catch {
    return null;
  }
}
