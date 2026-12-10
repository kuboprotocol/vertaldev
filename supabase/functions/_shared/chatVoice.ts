// Vertal Chat · Voz — parte pura (sem Deno/Supabase), usada pela edge function creative-music
// (ações voice_chat_*) e pelo navegador (botão "Ouvir", "Falar respostas" e escolha da voz).
//
// O que faz: o Vertal Chat lê as respostas em voz alta com
//   - "Minha voz": a voz clonada no Clonador de voz (consentimento exigido lá, tabela vertal_voice_clones);
//   - uma voz pronta (feminina/masculina em pt-BR, en e es), referências em public/voices/presets/;
//   - a voz do navegador (speechSynthesis) só como reserva, sempre identificada como tal.
// O motor é o mesmo do Clonador (app Modal "vertal-voice", Chatterbox Multilingual, MIT).
//
// Liga/desliga (DESLIGADO por padrão; sem as chaves nada muda para ninguém), no segredo JSON VERTAL_GPU_CONFIG:
//   VERTAL_CHAT_VOICE_ENABLED=true             liga o recurso
//   VERTAL_CHAT_VOICE_USER_IDS="uuid,uuid"     quem pode usar (vazio = só a conta do Laércio; "*" = todos os logados, decisão dele 2026-12-07)
//   VERTAL_CHAT_VOICE_PRESET_BASE              endereço das referências (padrão https://vertal.dev/voices/presets)
// O motor e o preço vêm do Clonador: VERTAL_OWN_VOICE_URL/_TOKEN e VERTAL_OWN_VOICE_TTS_CREDITS (padrão 1).
//
// Preço: o preço de "falar" do Clonador a cada 1.500 caracteres da resposta (1 crédito por padrão),
// cobrado uma vez por resposta no primeiro trecho; se qualquer trecho falhar, ou se o usuário cancelar
// antes de ouvir qualquer trecho, o crédito volta.

import { VOICE_CLONE_DEFAULT_USER_IDS, VOICE_LIMITS } from "./voiceClone.ts";

type Env = Record<string, string | undefined>;
const truthy = (v?: string) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CHAT_VOICE_DEFAULT_PRESET_BASE = "https://vertal.dev/voices/presets";
/** Caracteres cobrados como um "falar" do Clonador. */
export const CHAT_VOICE_CHARS_PER_CHARGE = VOICE_LIMITS.maxTextChars;
/** Maior resposta que o chat lê inteira (o resto é cortado com aviso). */
export const CHAT_VOICE_MAX_REPLY_CHARS = 9_000;
/** Maior trecho enviado ao motor de uma vez. */
export const CHAT_VOICE_MAX_CHUNK_CHARS = 1_200;
/** Primeiro trecho curto: começa a tocar mais cedo (07/12/2026: 260 → 160; com o motor quente, 1º áudio em poucos segundos). */
export const CHAT_VOICE_FIRST_CHUNK_CHARS = 160;
/** Trechos seguintes ao primeiro só valem por este tempo. */
export const CHAT_VOICE_REPLY_TTL_MS = 30 * 60_000;

export type ChatVoiceGender = "female" | "male";
export interface ChatVoicePreset {
  id: string;
  gender: ChatVoiceGender;
  /** Idioma em que a voz soa natural (fala os 23 idiomas do motor). */
  lang: "pt" | "en" | "es";
  file: string;
  /** Nome mostrado no seletor (por idioma da tela). */
  label: { pt: string; en: string; es: string };
}

/**
 * Vozes prontas. Referências de ~11–13 s geradas com o Kokoro-82M (hexgrad, Apache-2.0; vozes sintéticas,
 * não são gravações de pessoas reais) a partir de textos originais do Vertal. Origem e licença:
 * public/voices/presets/LICENSE.md.
 */
export const CHAT_VOICE_PRESETS: readonly ChatVoicePreset[] = [
  { id: "pt-br-feminina", gender: "female", lang: "pt", file: "pt-br-feminina.mp3", label: { pt: "Feminina · Português (BR)", en: "Female · Portuguese (BR)", es: "Femenina · Portugués (BR)" } },
  { id: "pt-br-masculina", gender: "male", lang: "pt", file: "pt-br-masculina.mp3", label: { pt: "Masculina · Português (BR)", en: "Male · Portuguese (BR)", es: "Masculina · Portugués (BR)" } },
  { id: "en-female", gender: "female", lang: "en", file: "en-female.mp3", label: { pt: "Feminina · Inglês", en: "Female · English", es: "Femenina · Inglés" } },
  { id: "en-male", gender: "male", lang: "en", file: "en-male.mp3", label: { pt: "Masculina · Inglês", en: "Male · English", es: "Masculina · Inglés" } },
  { id: "es-femenina", gender: "female", lang: "es", file: "es-femenina.mp3", label: { pt: "Feminina · Espanhol", en: "Female · Spanish", es: "Femenina · Español" } },
  { id: "es-masculina", gender: "male", lang: "es", file: "es-masculina.mp3", label: { pt: "Masculina · Espanhol", en: "Male · Spanish", es: "Masculina · Español" } },
];

/**
 * Vozes de personagem dos jogos (Vertal Game Kit 3.5, 2026-12-09): só para o Asset Studio escalar um elenco com vozes
 * diferentes (crianças, idosos, narrador). Não aparecem no seletor do chat. Mesma origem/licença das vozes prontas
 * (Kokoro-82M, Apache-2.0), com tom ajustado por ffmpeg rubberband; detalhes em public/voices/presets/LICENSE.md.
 */
export const GAME_VOICE_PRESETS: readonly ChatVoicePreset[] = [
  { id: "en-boy", gender: "male", lang: "en", file: "game-en-boy.mp3", label: { pt: "Menino · Inglês", en: "Boy · English", es: "Niño · Inglés" } },
  { id: "en-boy-bold", gender: "male", lang: "en", file: "game-en-boy-bold.mp3", label: { pt: "Menino (firme) · Inglês", en: "Boy (bold) · English", es: "Niño (firme) · Inglés" } },
  { id: "en-boy-small", gender: "male", lang: "en", file: "game-en-boy-small.mp3", label: { pt: "Menino pequeno · Inglês", en: "Little boy · English", es: "Niño pequeño · Inglés" } },
  { id: "en-girl", gender: "female", lang: "en", file: "game-en-girl.mp3", label: { pt: "Menina · Inglês", en: "Girl · English", es: "Niña · Inglés" } },
  { id: "en-elder-male", gender: "male", lang: "en", file: "game-en-elder-male.mp3", label: { pt: "Idoso · Inglês", en: "Old man · English", es: "Anciano · Inglés" } },
  { id: "en-elder-female", gender: "female", lang: "en", file: "game-en-elder-female.mp3", label: { pt: "Idosa · Inglês", en: "Old woman · English", es: "Anciana · Inglés" } },
  { id: "en-narrator", gender: "female", lang: "en", file: "game-en-narrator.mp3", label: { pt: "Narradora · Inglês", en: "Narrator · English", es: "Narradora · Inglés" } },
  { id: "pt-br-menino", gender: "male", lang: "pt", file: "game-pt-br-menino.mp3", label: { pt: "Menino · Português (BR)", en: "Boy · Portuguese (BR)", es: "Niño · Portugués (BR)" } },
  { id: "pt-br-menina", gender: "female", lang: "pt", file: "game-pt-br-menina.mp3", label: { pt: "Menina · Português (BR)", en: "Girl · Portuguese (BR)", es: "Niña · Portugués (BR)" } },
  { id: "pt-br-idoso", gender: "male", lang: "pt", file: "game-pt-br-idoso.mp3", label: { pt: "Idoso · Português (BR)", en: "Old man · Portuguese (BR)", es: "Anciano · Portugués (BR)" } },
  { id: "pt-br-idosa", gender: "female", lang: "pt", file: "game-pt-br-idosa.mp3", label: { pt: "Idosa · Português (BR)", en: "Old woman · Portuguese (BR)", es: "Anciana · Portugués (BR)" } },
];

export function chatVoicePreset(id: unknown): ChatVoicePreset | null {
  if (typeof id !== "string") return null;
  return CHAT_VOICE_PRESETS.find((p) => p.id === id) ?? GAME_VOICE_PRESETS.find((p) => p.id === id) ?? null;
}

/** Voz pronta padrão para o idioma da conversa (feminina; o usuário troca no seletor). */
export function defaultPresetFor(lang: string | null | undefined): ChatVoicePreset {
  const base = (lang ?? "").toLowerCase().split(/[-_]/)[0];
  return CHAT_VOICE_PRESETS.find((p) => p.lang === base && p.gender === "female") ?? CHAT_VOICE_PRESETS[2];
}

/** "*" na lista = todos os usuários logados (decisão do Laércio, 2026-12-07). */
export function chatVoiceAllUsers(env: Env): boolean {
  return (env.VERTAL_CHAT_VOICE_USER_IDS ?? "").split(/[\s,;]+/).some((s) => s.trim() === "*");
}

export function chatVoiceUserIds(env: Env): string[] {
  const ids = (env.VERTAL_CHAT_VOICE_USER_IDS ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter((s) => UUID_RE.test(s));
  return ids.length ? ids : [...VOICE_CLONE_DEFAULT_USER_IDS];
}

/** Liberado para este usuário? Flag ligada E (lista "*" OU estar na lista; vazia = só o Laércio). Sempre exige login. */
export function chatVoiceAllowed(env: Env, userId: string | null | undefined): boolean {
  if (!userId || !truthy(env.VERTAL_CHAT_VOICE_ENABLED)) return false;
  if (chatVoiceAllUsers(env)) return true;
  return chatVoiceUserIds(env).includes(userId.toLowerCase());
}

/** Endereço https da referência de uma voz pronta. */
export function presetReferenceUrl(env: Env, preset: ChatVoicePreset): string {
  const raw = (env.VERTAL_CHAT_VOICE_PRESET_BASE ?? "").trim();
  const base = /^https:\/\/\S+$/i.test(raw) ? raw.replace(/\/+$/, "") : CHAT_VOICE_DEFAULT_PRESET_BASE;
  return `${base}/${preset.file}`;
}

/** Créditos de uma resposta inteira: o preço de "falar" a cada 1.500 caracteres (mínimo um). */
export function chatReplyCost(totalChars: number, speakCost: number): number {
  if (!(speakCost > 0)) return 0;
  const chars = Math.max(0, Math.min(totalChars, CHAT_VOICE_MAX_REPLY_CHARS));
  return Math.max(1, Math.ceil(chars / CHAT_VOICE_CHARS_PER_CHARGE)) * speakCost;
}

/** Escolha de voz vinda do navegador: "preset:<id>" | "mine" | "mine:<uuid>". */
export type ChatVoiceChoice = { kind: "preset"; preset: ChatVoicePreset } | { kind: "mine"; voiceId?: string };
export function parseChatVoiceChoice(v: unknown): ChatVoiceChoice | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (s.startsWith("preset:")) {
    const p = chatVoicePreset(s.slice(7));
    return p ? { kind: "preset", preset: p } : null;
  }
  if (s === "mine") return { kind: "mine" };
  if (s.startsWith("mine:") && UUID_RE.test(s.slice(5))) return { kind: "mine", voiceId: s.slice(5).toLowerCase() };
  return null;
}

export const REPLY_KEY_RE = /^[A-Za-z0-9_-]{8,80}$/;

/** Valida os campos de um trecho (sem banco). Devolve o código do erro ou null. */
export function chatChunkError(i: { replyKey: unknown; chunkIndex: unknown; totalChars: unknown; text: string }): string | null {
  if (typeof i.replyKey !== "string" || !REPLY_KEY_RE.test(i.replyKey)) return "invalid_reply_key";
  const idx = Number(i.chunkIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx > 60) return "invalid_chunk";
  const total = Number(i.totalChars);
  if (!Number.isInteger(total) || total < 2 || total > CHAT_VOICE_MAX_REPLY_CHARS) return "invalid_total";
  if (i.text.length < 2) return "text_required";
  if (i.text.length > CHAT_VOICE_MAX_CHUNK_CHARS + 40 || i.text.length > total + 40) return "chunk_too_long";
  return null;
}

/** Um trecho seguinte cabe no que foi pago no primeiro? (soma dos trechos ≤ total + folga de espaços). */
export function chunkFitsPaid(alreadyChars: number, chunkChars: number, paidTotal: number): boolean {
  return alreadyChars + chunkChars <= paidTotal + 40;
}

// ─── Pré-aquecimento do motor (07/12/2026) ──────────────────────────────
// O motor (GPU Modal, scale-to-zero) levava ~75–81 s para a 1ª voz a frio. O chat agora pede "voice_chat_warm" ao abrir
// o seletor de voz, ao ligar a leitura automática e ao enviar com ela ligada: a GPU sobe enquanto o usuário lê/digita e
// fica quente só pela janela curta do app (scaledown 180 s). Nunca fica ligada sem uso.
// Desligar sem deploy: VERTAL_CHAT_VOICE_PREWARM="false" (segredo ou no VERTAL_GPU_CONFIG). Padrão: ligado.
export const CHAT_VOICE_WARM_MIN_INTERVAL_MS = 60_000;

export function chatVoicePrewarmOn(env: Env): boolean {
  return !/^(0|false|no|off|nao|não)$/i.test((env.VERTAL_CHAT_VOICE_PREWARM ?? "").trim());
}

/** Limita pedidos de aquecimento por usuário (por isolate): no máximo um a cada CHAT_VOICE_WARM_MIN_INTERVAL_MS. */
export function shouldSendWarm(last: Map<string, number>, userId: string, now: number, minMs = CHAT_VOICE_WARM_MIN_INTERVAL_MS): boolean {
  const prev = last.get(userId) ?? 0;
  if (now - prev < minMs) return false;
  last.set(userId, now);
  if (last.size > 2_000) for (const [k, t] of last) if (now - t > minMs) last.delete(k);
  return true;
}
