// Vertal Chat · Arquivos — caminho no bucket privado "chat-files": sempre <user_id>/… (a política RLS exige).
import { chatFileExt } from '../../../supabase/functions/_shared/chatFiles/catalog';

export const CHAT_FILES_BUCKET_NAME = 'chat-files';

/** Nome seguro para chave de storage (ASCII, sem espaços), mantendo a extensão. */
export function storageSafeName(name: string): string {
  const ext = chatFileExt(name);
  const base = String(name ?? '').split(/[\\/]/).pop() ?? 'arquivo';
  const stem = (ext && base.toLowerCase().endsWith(`.${ext}`) ? base.slice(0, -(ext.length + 1)) : base)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-+/g, '-').replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 80) || 'arquivo';
  const safeExt = ext.replace(/[^a-z0-9]/g, '').slice(0, 12);
  return safeExt ? `${stem}.${safeExt}` : stem;
}

export function chatFileStoragePath(userId: string, name: string, now: Date = new Date(), id: string = crypto.randomUUID()): string {
  return `${userId}/${now.toISOString().slice(0, 7)}/${id}-${storageSafeName(name)}`;
}

export function generatedFileStoragePath(userId: string, conversationId: string | null, artifactId: string, name: string, id: string = crypto.randomUUID()): string {
  return `${userId}/gerados/${conversationId ?? 'sem-conversa'}/${artifactId}-${id.slice(0, 8)}-${storageSafeName(name)}`;
}
