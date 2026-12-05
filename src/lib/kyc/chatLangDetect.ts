// Idioma em que o usuário escreve (KYC no celular). Usa o mesmo detector do Agendador do chat (pt/en/es + escrita).
import { detectLang } from '../../../supabase/functions/_shared/chatScheduler';
import { kycLang, type KycLang } from '../../../supabase/functions/_shared/kycHandoff';
import { setKycChatLang } from './chatLang';

/** Idioma de uma mensagem; null quando não dá para dizer ("ok", um link, um número). Fora de pt/en/es: inglês. */
export function kycLangOfText(text: string | null | undefined): KycLang | null {
  // Links e e-mails não contam ("example.com" parece português pelo "com").
  const clean = String(text ?? '').replace(/\b(?:https?:\/\/|www\.)\S+/gi, ' ').replace(/\S+@\S+/g, ' ').replace(/\b[\w-]+(?:\.[\w-]+)+(?:\/\S*)?/g, ' ');
  const l = detectLang(clean);
  return l ? kycLang(l) : null;
}

/** Idioma da conversa: a mensagem mais recente do usuário cujo idioma dá para dizer. */
export function kycLangFromUserTexts(texts: ReadonlyArray<string | null | undefined>): KycLang | null {
  for (let i = texts.length - 1; i >= 0; i--) {
    const l = kycLangOfText(texts[i]);
    if (l) return l;
  }
  return null;
}

/** O chat mostra estas mensagens do usuário (em ordem). Sem idioma reconhecível: mantém o último conhecido. */
export function noteKycChatMessages(userTexts: ReadonlyArray<string | null | undefined>): void {
  setKycChatLang(kycLangFromUserTexts(userTexts));
}
