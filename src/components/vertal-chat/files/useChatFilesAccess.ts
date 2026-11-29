// Vertal Chat · Arquivos — a conta pode usar os arquivos do chat? (VITE_VERTAL_CHAT_FILES ≠ off + allowlist do servidor).
import { useEffect, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { loadChatFilesConfig } from '@/lib/chatFiles/client';

/** A conta pode usar os arquivos do chat? (consulta o servidor uma vez; cache de 10 min). */
export function useChatFilesAccess(): boolean {
  const { user } = useAuth();
  const [on, setOn] = useState(false);
  useEffect(() => {
    let alive = true;
    void loadChatFilesConfig(user?.id).then((c) => alive && setOn(!!c.enabled));
    return () => {
      alive = false;
    };
  }, [user?.id]);
  return on;
}

