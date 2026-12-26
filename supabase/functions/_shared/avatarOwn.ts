// Vertal Avatar AI na GPU própria (app Modal "vertal-avatar", MuseTalk 1.5, MIT) — parte pura (sem Deno/Supabase),
// usada pela edge function creative-video e pelo Vitest.
//
// Fluxo: foto do usuário (ou rosto gerado pela Vertal Imagem) + texto → voz própria (Clonador / vozes prontas,
// app "vertal-voice") ou áudio enviado → vídeo MP4 com o rosto falando. Sem fal.ai.
//
// Liga/desliga (DESLIGADO por padrão), no segredo JSON VERTAL_GPU_CONFIG (o avulso com o mesmo nome vence):
//   VERTAL_OWN_AVATAR_ENABLED=true           liga o caminho próprio
//   VERTAL_OWN_AVATAR_USER_IDS="uuid,uuid"   quem usa (vazio = só a conta do Laércio; "*" = todos — aprovado por ele
//                                            em 2026-12-07 ~19:58 BRT, mesmo padrão do vibeFastBuild.ts)
//   VERTAL_OWN_AVATAR_URL / _TOKEN           endpoint do app Modal vertal-avatar (Bearer). Opcionais: sem eles vale o
//                                            endereço padrão abaixo e o token do Clonador (VERTAL_OWN_VOICE_TOKEN), que
//                                            o app também aceita — assim ligar só exige VERTAL_OWN_AVATAR_ENABLED.
// Quem não está liberado continua no caminho antigo (fal.ai, só se FAL_KEY existir; sem ela, "Em breve").
//
// Preço = o mesmo do Avatar de antes (src/config/avatarPricing.ts): voz por caracteres + 4 créditos por segundo
// de vídeo. Cobrado na hora pelo tamanho estimado; quando o vídeo fica pronto, a diferença para o tamanho real
// (se menor) volta; se o trabalho falhar, tudo volta.

import { avatarVideoCredits, avatarVoiceCredits } from "./avatarConfig.ts";
import { CHAT_VOICE_PRESETS, chatVoicePreset, type ChatVoicePreset } from "./chatVoice.ts";
import { voiceEnvFrom } from "./voiceClone.ts";

type Env = Record<string, string | undefined>;
const truthy = (v?: string) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const AVATAR_OWN_DEFAULT_USER_IDS = ["5441b397-7be8-44fc-87e8-8057fdb79a0e"] as const;
/** Maior fala do caminho próprio (o app corta o áudio aqui). */
export const AVATAR_OWN_MAX_SECONDS = 60;
/** Texto máximo do caminho próprio (~53 s de fala em pt-BR a 15 caracteres/s). */
export const AVATAR_OWN_MAX_TEXT_CHARS = 800;
/** Trabalho que passa disso é dado como falho e devolvido. */
export const AVATAR_OWN_TIMEOUT_MINUTES = 20;
/** Margem de segundos cobrados a mais na estimativa da fala (o real costuma variar ±20%). */
const ESTIMATE_PAD = 1.15;
const CHARS_PER_SECOND = 15;

/** Traz VERTAL_OWN_AVATAR_* (e as chaves de voz) de dentro do VERTAL_GPU_CONFIG. O avulso vence. */
export function avatarEnvFrom(env: Env): Env {
  const out: Env = voiceEnvFrom(env);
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
    if (!/^VERTAL_OWN_AVATAR_[A-Z_]+$/.test(k) || (out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
  }
  return out;
}

export function avatarOwnUserIds(env: Env): string[] {
  const ids = (env.VERTAL_OWN_AVATAR_USER_IDS ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter((s) => UUID_RE.test(s));
  return ids.length ? ids : [...AVATAR_OWN_DEFAULT_USER_IDS];
}

/** Endereço do app Modal "vertal-avatar" no workspace kuboprotocol (não é segredo). */
export const AVATAR_OWN_DEFAULT_URL = "https://kuboprotocol--vertal-avatar-web.us-east.modal.run";

/** Motor configurado (URL https + token)? URL vazia = padrão; token vazio = token do Clonador de voz. */
export function avatarOwnEngine(env: Env): { url: string; token: string } | null {
  const url = ((env.VERTAL_OWN_AVATAR_URL ?? "").trim() || AVATAR_OWN_DEFAULT_URL).replace(/\/+$/, "");
  const token = (env.VERTAL_OWN_AVATAR_TOKEN ?? "").trim() || (env.VERTAL_OWN_VOICE_TOKEN ?? "").trim();
  return /^https:\/\/\S+$/i.test(url) && token ? { url, token } : null;
}

/** Caminho próprio liberado para este usuário: flag ligada, motor configurado e conta na lista. */
export function avatarOwnAllowed(env: Env, userId: string | null | undefined): boolean {
  if (!userId || !truthy(env.VERTAL_OWN_AVATAR_ENABLED) || !avatarOwnEngine(env)) return false;
  if ((env.VERTAL_OWN_AVATAR_USER_IDS ?? "").trim() === "*") return true;
  return avatarOwnUserIds(env).includes(userId.toLowerCase());
}

/** Voz pedida: voz pronta, "Minha voz" (clonada) ou áudio enviado. Os nomes antigos (Male/Female/Neutral) viram voz pronta. */
export type AvatarVoiceChoice =
  | { kind: "preset"; preset: ChatVoicePreset }
  | { kind: "mine"; voiceId?: string }
  | { kind: "upload" };

const LEGACY: Record<string, string> = { Male: "pt-br-masculina", Female: "pt-br-feminina", Neutral: "pt-br-feminina" };

export function parseAvatarVoice(v: unknown): AvatarVoiceChoice | null {
  if (v === undefined || v === null || v === "") return { kind: "preset", preset: chatVoicePreset("pt-br-masculina")! };
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (LEGACY[s]) return { kind: "preset", preset: chatVoicePreset(LEGACY[s])! };
  if (s === "upload") return { kind: "upload" };
  if (s === "mine") return { kind: "mine" };
  if (s.startsWith("mine:") && UUID_RE.test(s.slice(5))) return { kind: "mine", voiceId: s.slice(5).toLowerCase() };
  const id = s.startsWith("preset:") ? s.slice(7) : s;
  const p = chatVoicePreset(id);
  return p ? { kind: "preset", preset: p } : null;
}

/** Lista de vozes prontas para a tela (id "preset:<id>"). */
export function avatarPresetOptions() {
  return CHAT_VOICE_PRESETS.map((p) => ({ id: `preset:${p.id}`, label: p.label, lang: p.lang, gender: p.gender }));
}

/** Segundos de fala estimados para um texto (com margem), dentro do limite. */
export function estimateSpeechSeconds(chars: number): number {
  const s = Math.ceil((Math.max(1, chars) / CHARS_PER_SECOND) * ESTIMATE_PAD);
  return Math.max(1, Math.min(AVATAR_OWN_MAX_SECONDS, s));
}

/** Créditos cobrados na hora. Fala gerada: voz + vídeo estimado. Áudio enviado: só o vídeo dos segundos declarados. */
export function avatarOwnCharge(i: { chars: number; uploadSeconds?: number | null }): { voice: number; video: number; seconds: number } {
  if (i.uploadSeconds !== undefined && i.uploadSeconds !== null) {
    const seconds = Math.max(1, Math.min(AVATAR_OWN_MAX_SECONDS, Math.ceil(i.uploadSeconds)));
    return { voice: 0, video: avatarVideoCredits(seconds), seconds };
  }
  const seconds = estimateSpeechSeconds(i.chars);
  return { voice: avatarVoiceCredits(i.chars), video: avatarVideoCredits(seconds), seconds };
}

/** Quanto devolver quando o vídeo real saiu mais curto que o cobrado (nunca cobra a mais). */
export function avatarOwnAdjustRefund(chargedVideo: number, realSeconds: number): number {
  if (!(chargedVideo > 0) || !(realSeconds > 0)) return 0;
  return Math.max(0, chargedVideo - avatarVideoCredits(realSeconds));
}

/** Segundos declarados de um áudio enviado (o navegador mede antes de enviar). */
export function parseUploadSeconds(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0.3 && n <= 600 ? n : null;
}

/** Prompt do rosto quando não vem foto (Vertal Imagem / FLUX próprio). */
export function avatarPortraitPrompt(appearance: unknown): string {
  const desc = typeof appearance === "string" ? appearance.replace(/\s+/g, " ").trim().slice(0, 300) : "";
  return [
    "Photorealistic head-and-shoulders portrait of one person looking straight at the camera, mouth closed, neutral",
    "friendly expression, face centered and fully visible, soft studio light, plain background, sharp focus, no text,",
    "no hands near the face.",
    desc ? `Person: ${desc}.` : "Person: a friendly adult presenter.",
  ].join(" ");
}

/** Erros do app → códigos que a tela entende. */
export function avatarOwnErrorCode(e: unknown): string {
  const s = String(e ?? "");
  if (s.includes("no_face")) return "no_face";
  if (s.includes("invalid_image")) return "invalid_image_url";
  if (s.includes("empty_audio")) return "empty_audio";
  if (s.includes("expired")) return "timeout";
  return "generation_failed";
}

/** Texto do andamento (partida a frio incluída) para o cartão "Gerando vídeo…". */
export function avatarStageMessage(stage: string | null | undefined, elapsedMs: number): string {
  const cold = elapsedMs > 25_000;
  if (stage === "voice") return cold ? "Gerando a voz… o motor de voz está ligando (a 1ª vez pode levar até 2 min)." : "Gerando a voz…";
  if (stage === "audio") return "Preparando o seu áudio…";
  if (stage === "face") return cold ? "Animando o rosto… a GPU está ligando (pode levar 1–2 min na 1ª vez)." : "Animando o rosto com a voz…";
  return cold ? "Ligando a GPU do avatar (a 1ª vez do dia pode levar 2–4 min)…" : "Na fila da GPU do avatar…";
}
