// NAV_LOGIN_CARD (09/12/2026): tarefa agendada de "postar na rede" é só lembrete (a postagem automática não está ligada).
// Módulo puro (sem Supabase) para o teste rodar em Node.
import { SOCIAL_REMINDER_ONLY_NOTE, isSocialPostSchedule, navLoginCardClientAllowed } from '../../../supabase/functions/_shared/navLoginCard';

/** NAV_LOGIN_CARD: tarefa agendada de "postar na rede" vira lembrete honesto (a postagem automática não está ligada). */
export function socialReminderNote(spec: { title?: unknown; prompt?: unknown }, userId: string | null | undefined, lang: string,
  flags: Record<string, string | boolean | undefined> = import.meta.env as Record<string, string | boolean | undefined>): string | null {
  if (!navLoginCardClientAllowed(userId, flags)) return null;
  if (!isSocialPostSchedule(`${String(spec.title ?? '')} ${String(spec.prompt ?? '')}`)) return null;
  const k = lang.startsWith('en') ? 'en' : lang.startsWith('es') ? 'es' : 'pt';
  return SOCIAL_REMINDER_ONLY_NOTE[k];
}

