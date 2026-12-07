// Liga o idioma da conversa ao "Continuar no celular" (só com a flag do KYC para este usuário; desligada = nada).
import { useEffect } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { kycHandoffClientAllowed } from './flags';
import { noteKycChatMessages } from './chatLangDetect';
import { setChatUiLangEnabled, setNavigatorI18n } from '@/lib/navigator/navLang';
import { chatUiLangAllowed } from '@/lib/chatUiLangFlag'; // CHAT_UI_LANG // painel do Navigator no idioma da conversa (mesma flag)

type ChatMsg = { role: string; text?: string | null; content?: string | null };

export function useKycChatLangSync(messages: ReadonlyArray<ChatMsg>): void {
  const { user } = useAuth();
  const on = kycHandoffClientAllowed(user?.id);
  const langOn = chatUiLangAllowed(user?.id); // CHAT_UI_LANG: idioma para todos ("*"), sem ligar o KYC
  useEffect(() => { setNavigatorI18n(on); }, [on]);
  useEffect(() => { setChatUiLangEnabled(langOn); }, [langOn]);
  useEffect(() => {
    if (!on && !langOn) return;
    noteKycChatMessages(messages.filter((m) => m.role === 'user').map((m) => m.text ?? m.content ?? ''));
  }, [on, langOn, messages]);
}
