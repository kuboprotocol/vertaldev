// KYC no celular: idioma da CONVERSA (o idioma em que o usuário escreve), não o do navegador.
// O Vertal Chat e o Vibe Code avisam aqui as mensagens do usuário (só com a flag do KYC ligada para ele);
// o "Continuar no celular" usa esse idioma ao abrir a passagem, e ele fica gravado com o link
// (a página do celular, as frases de fim e a aprovação saem no mesmo idioma).
// Guardado também na aba (sessionStorage) para valer depois de recarregar.
// (A detecção do idioma do texto fica em chatLangDetect.ts, fora do caminho do Navigator.)
import { isKycLang, pickKycLang, type KycLang } from '../../../supabase/functions/_shared/kycHandoff';
import { storedUiLang } from '@/lib/vertalUiLang';

const KEY = 'vertal-kyc-chat-lang';
let current: KycLang | null = null;
let loaded = false;
// Quem quer saber quando o idioma da conversa muda (painel do Navigator, com a flag).
const listeners = new Set<() => void>();
/** Avisa quando o idioma da conversa muda. Devolve a função que para de avisar. */
export function onKycChatLangChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

function load(): KycLang | null {
  if (loaded) return current;
  loaded = true;
  try {
    const v = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(KEY) : null;
    current = isKycLang(v) ? v : null;
  } catch {
    current = null;
  }
  return current;
}

/** Idioma da conversa (o chat já detectou). null/inválido: mantém o último conhecido. */
export function setKycChatLang(l: KycLang | null | undefined): void {
  if (!l || !isKycLang(l)) return;
  const changed = load() !== l;
  current = l;
  loaded = true;
  try {
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(KEY, l);
  } catch { /* modo privado */ }
  if (changed) listeners.forEach((fn) => fn());
}

/** Idioma da conversa conhecido nesta aba (ou null). */
export function kycChatLang(): KycLang | null {
  return load();
}

/** Idioma para abrir uma passagem agora: conversa → idioma salvo da conta → navegador → pt-BR. */
export function kycHandoffLang(): KycLang {
  return pickKycLang({ chat: kycChatLang(), setting: storedUiLang(), browser: typeof navigator !== 'undefined' ? navigator.language : null });
}

// Idioma da passagem já aberta numa sessão do Navigator (o cartão de aprovação que vem depois usa o mesmo).
const sessionLang = new Map<string, KycLang>();
let recent: { lang: KycLang; at: number } | null = null;
/** A aprovação de envio que vem logo depois de uma passagem usa o idioma dela por até 30 min. */
export const KYC_APPROVAL_LANG_MS = 30 * 60_000;
export function noteKycSessionLang(sessionId: string | null | undefined, lang: KycLang | null | undefined, now = Date.now()): void {
  if (!sessionId || !lang || !isKycLang(lang)) return;
  sessionLang.set(sessionId, lang);
  recent = { lang, at: now };
}
/** Idioma da última passagem vista nesta aba (null se não houve nenhuma há pouco: o Navigator fica como sempre). */
export function kycRecentHandoffLang(now = Date.now()): KycLang | null {
  return recent && now - recent.at < KYC_APPROVAL_LANG_MS ? recent.lang : null;
}
/** null quando não houve passagem nesta sessão (o Navigator segue exatamente como antes). */
export function kycSessionLang(sessionId: string | null | undefined): KycLang | null {
  return sessionId ? sessionLang.get(sessionId) ?? null : null;
}

/** Só para testes. */
export function __resetKycChatLang(): void {
  current = null;
  loaded = false;
  sessionLang.clear();
  recent = null;
  try {
    sessionStorage.removeItem(KEY);
  } catch { /* sem storage */ }
}
