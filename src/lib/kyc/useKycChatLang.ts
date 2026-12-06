// Liga o idioma da conversa ao "Continuar no celular" (só com a flag do KYC para este usuário; desligada = nada).
import { useEffect } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { kycHandoffClientAllowed } from './flags';
import { noteKycChatMessages } from './chatLangDetect';
import { setNavigatorI18n } from '@/lib/navigator/navLang'; // painel do Navigator no idioma da conversa (mesma flag)

type ChatMsg = { role: string; text?: string | null; content?: string | null };

export function useKycChatLangSync(messages: ReadonlyArray<ChatMsg>): void {
  const { user } = useAuth();
  const on = kycHandoffClientAllowed(user?.id);
  useEffect(() => { setNavigatorI18n(on); }, [on]);
  useEffect(() => {
    if (!on) return;
    noteKycChatMessages(messages.filter((m) => m.role === 'user').map((m) => m.text ?? m.content ?? ''));
  }, [on, messages]);
}
