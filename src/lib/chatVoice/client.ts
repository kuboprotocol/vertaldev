// Vertal Chat · Voz — chamadas ao servidor (ações voice_chat_* do creative-music), preferências e liberação.
// Liga/desliga: VITE_VERTAL_CHAT_VOICE=true no build E VERTAL_CHAT_VOICE_ENABLED (+ lista) no servidor.
// Sem as duas, nada aparece e nenhuma chamada extra é feita.
import { useEffect, useState } from 'react';
import { callVoice } from '@/lib/voiceClone/client';
import { voiceUiLangCode } from '@/lib/voiceClone/i18n';
import { detectSpeechLanguage, ttsLangCode } from '../../../supabase/functions/_shared/voiceClone';
import { defaultPresetFor } from '../../../supabase/functions/_shared/chatVoice';

export interface ChatVoicePresetInfo {
  id: string;
  gender: 'female' | 'male';
  lang: 'pt' | 'en' | 'es';
  label: { pt: string; en: string; es: string };
}
export interface ChatVoiceConfig {
  enabled: boolean;
  engine?: boolean;
  own_voice?: boolean;
  voices?: Array<{ id: string; name: string; language: string }>;
  presets?: ChatVoicePresetInfo[];
  cost_per_charge?: number;
  chars_per_charge?: number;
  max_reply_chars?: number;
}

export const chatVoiceBuildEnabled = (): boolean => import.meta.env.VITE_VERTAL_CHAT_VOICE === 'true';

let cache: { at: number; cfg: ChatVoiceConfig } | null = null;
let inflight: Promise<ChatVoiceConfig> | null = null;
const listeners = new Set<(c: ChatVoiceConfig) => void>();

export async function loadChatVoiceConfig(force = false): Promise<ChatVoiceConfig> {
  if (!chatVoiceBuildEnabled()) return { enabled: false };
  if (!force && cache && Date.now() - cache.at < 10 * 60_000) return cache.cfg;
  if (!inflight) {
    inflight = callVoice<ChatVoiceConfig>({ action: 'voice_chat_config' }, { timeoutMs: 20_000 })
      .catch(() => ({ enabled: false }) as ChatVoiceConfig)
      .then((cfg) => {
        cache = { at: Date.now(), cfg };
        listeners.forEach((l) => l(cfg));
        return cfg;
      })
      .finally(() => { inflight = null; });
  }
  return inflight;
}

/** Configuração da voz no chat (null enquanto carrega). Atualiza quando alguém chama loadChatVoiceConfig(true). */
export function useChatVoiceConfig(): ChatVoiceConfig | null {
  const [cfg, setCfg] = useState<ChatVoiceConfig | null>(() => (chatVoiceBuildEnabled() ? cache?.cfg ?? null : { enabled: false }));
  useEffect(() => {
    if (!chatVoiceBuildEnabled()) return;
    listeners.add(setCfg);
    void loadChatVoiceConfig().then(setCfg);
    return () => { listeners.delete(setCfg); };
  }, []);
  return cfg;
}

// ─── Preferências (neste aparelho) ──────────────────────────────────────

/** "preset:<id>" | "mine:<uuid>" | "browser" */
export type ChatVoiceSelection = string;
export interface ChatVoicePrefs {
  voice: ChatVoiceSelection | null;
  auto: boolean;
}
const PREFS_KEY = 'vertal-chat-voice';
const prefListeners = new Set<(p: ChatVoicePrefs) => void>();

export function getChatVoicePrefs(): ChatVoicePrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    const p = raw ? JSON.parse(raw) : null;
    return { voice: typeof p?.voice === 'string' ? p.voice : null, auto: p?.auto === true };
  } catch {
    return { voice: null, auto: false };
  }
}
export function setChatVoicePrefs(patch: Partial<ChatVoicePrefs>): ChatVoicePrefs {
  const next = { ...getChatVoicePrefs(), ...patch };
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(next)); } catch { /* modo privado */ }
  prefListeners.forEach((l) => l(next));
  return next;
}
export function useChatVoicePrefs(): ChatVoicePrefs {
  const [p, setP] = useState(getChatVoicePrefs);
  useEffect(() => {
    prefListeners.add(setP);
    return () => { prefListeners.delete(setP); };
  }, []);
  return p;
}

/** Voz efetiva: a escolhida (se ainda existir) ou a voz pronta do idioma da conversa. */
export function effectiveVoice(cfg: ChatVoiceConfig | null, prefs: ChatVoicePrefs, lang: string): ChatVoiceSelection {
  const v = prefs.voice;
  if (v === 'browser') return v;
  if (v?.startsWith('preset:') && cfg?.presets?.some((p) => `preset:${p.id}` === v)) return v;
  if (v?.startsWith('mine:') && cfg?.own_voice && cfg.voices?.some((x) => `mine:${x.id}` === v)) return v;
  return `preset:${defaultPresetFor(lang).id}`;
}

// ─── Idioma ──────────────────────────────────────────────────────────────

/** Idioma da conversa (Ajustes → último pedido no chat → navegador → perfil → pt-BR), em BCP-47. */
export function chatLangCode(): string {
  return voiceUiLangCode();
}

/** Idioma em que a resposta deve ser falada: o do próprio texto; senão o da conversa. */
export function replySpeechLang(text: string): string {
  return ttsLangCode(detectSpeechLanguage(text)) ?? ttsLangCode(chatLangCode()) ?? 'pt';
}

/** BCP-47 para a voz do navegador / ditado a partir do código curto. */
export function bcp47(lang: string): string {
  const base = lang.toLowerCase().split(/[-_]/)[0];
  const full = chatLangCode();
  if (full.toLowerCase().startsWith(`${base}-`)) return full;
  const map: Record<string, string> = { pt: 'pt-BR', en: 'en-US', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', it: 'it-IT', ja: 'ja-JP', zh: 'zh-CN', ko: 'ko-KR', ru: 'ru-RU', ar: 'ar-SA', hi: 'hi-IN', nl: 'nl-NL', pl: 'pl-PL', tr: 'tr-TR', sv: 'sv-SE' };
  return map[base] ?? lang;
}

// ─── Servidor ────────────────────────────────────────────────────────────

export interface ChatVoiceJob {
  job_id: string;
  status: 'processing' | 'completed' | 'failed' | string;
  audio_url: string | null;
  refunded?: boolean;
  error?: string | null;
}

export const speakChunk = (b: {
  text: string; replyKey: string; chunkIndex: number; totalChars: number; voice: string; speechLanguage: string;
}) => callVoice<{ job_id: string; cost: number; charged: boolean }>({
  action: 'voice_chat_speak', text: b.text, reply_key: b.replyKey, chunk_index: b.chunkIndex,
  total_chars: b.totalChars, voice: b.voice, speech_language: b.speechLanguage,
}, { timeoutMs: 40_000 });

export const chunkStatus = (jobId: string) => callVoice<ChatVoiceJob>({ action: 'voice_chat_status', job_id: jobId }, { timeoutMs: 90_000 });

export const cancelReply = (replyKey: string, heard: boolean) =>
  callVoice<{ refunded: boolean }>({ action: 'voice_chat_cancel', reply_key: replyKey, heard }, { timeoutMs: 20_000 }).catch(() => ({ refunded: false }));

// ─── Pré-aquecimento do motor (07/12/2026) ──────────────────────────────
// A GPU do motor dorme sem uso (scale-to-zero) e levava ~75–81 s para a 1ª voz. Pedimos para ela subir quando o
// usuário mostra que vai ouvir: abriu o seletor de voz, ligou "Falar automaticamente" ou enviou com ela ligada.
// No máximo um pedido por minuto; nunca para "Voz do navegador". Desligar: VITE_VERTAL_CHAT_VOICE_PREWARM=false
// (no build) ou VERTAL_CHAT_VOICE_PREWARM=false (no servidor, sem deploy).
export const CHAT_VOICE_WARM_EVERY_MS = 60_000;
let lastWarm = 0;

export function chatVoicePrewarmBuildOn(): boolean {
  return import.meta.env.VITE_VERTAL_CHAT_VOICE_PREWARM !== 'false';
}

/** true = pedido enviado agora. Erro de rede: falha calada (a voz ainda funciona, só a frio). */
export function warmChatVoice(
  reason: 'picker' | 'auto' | 'send',
  now = Date.now(),
  send: (b: Record<string, unknown>) => Promise<unknown> = (b) => callVoice(b, { timeoutMs: 10_000 }),
): boolean {
  if (!chatVoiceBuildEnabled() || !chatVoicePrewarmBuildOn()) return false;
  const cfg = cache?.cfg;
  if (!cfg?.enabled || cfg.engine === false) return false;
  if (getChatVoicePrefs().voice === 'browser') return false;
  if (now - lastWarm < CHAT_VOICE_WARM_EVERY_MS) return false;
  lastWarm = now;
  void Promise.resolve().then(() => send({ action: 'voice_chat_warm', reason })).catch(() => {});
  return true;
}

/** Só para testes. */
export function __resetChatVoiceWarm(cfg?: ChatVoiceConfig): void {
  lastWarm = 0;
  cache = cfg ? { at: Date.now(), cfg } : null;
}
