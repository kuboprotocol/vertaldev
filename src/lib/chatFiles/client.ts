// Vertal Chat · Arquivos — chamadas ao servidor (creative-router, tool "chat_files") e envio ao bucket privado.
//
// Liga/desliga na tela: VITE_VERTAL_CHAT_FILES ("off" desliga para todos) + o servidor dizer que a conta está
// liberada (op "config"; padrão: só a conta do Laércio). Fora da lista nada aparece e nada muda no chat.
import { supabase } from '@/integrations/supabase/client';
import { functionErrorCode } from '@/lib/functionError';
import { CHAT_FILES_BUCKET_NAME, chatFileStoragePath } from './paths';

export interface ChatFilesPublicConfig {
  enabled: boolean;
  max_bytes?: number;
  max_files?: number;
  quota_bytes?: number;
  max_text_chars?: number;
  vision?: boolean;
  /** Transcrição de áudio/vídeo (2026-12-09). */
  transcribe?: boolean;
  transcribe_max_bytes?: number;
  zip?: { max_entries: number; max_total_bytes: number; max_depth: number; max_ratio: number };
  /** Vibe Code · Arquivos: a conta também pode usar o "+" do Vibe Code. */
  vibe?: boolean;
}

export interface ChatFileRecord {
  id: string;
  conversation_id: string | null;
  parent_id: string | null;
  source: 'upload' | 'chat_generated';
  artifact_id: string | null;
  name: string;
  ext: string;
  mime: string;
  category: string;
  size_bytes: number;
  storage_path: string | null;
  status: 'pending' | 'ready' | 'stored_only' | 'failed' | 'blocked';
  status_detail: string | null;
  meta: Record<string, unknown>;
  text_chars: number;
  chunk_count: number;
  excerpt: string | null;
  created_at: string;
}

/** Interruptor da tela (build). Vazio = ligado (quem decide é a lista do servidor). */
export function chatFilesFrontEnabled(): boolean {
  const v = String(import.meta.env.VITE_VERTAL_CHAT_FILES ?? '').trim();
  return !/^(0|false|off|no|nao|não)$/i.test(v);
}

export class ChatFilesError extends Error {
  constructor(readonly code: string, readonly extra: Record<string, unknown> = {}) {
    super(code);
    this.name = 'ChatFilesError';
  }
}

export async function chatFilesOp<T = Record<string, unknown>>(files: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke('creative-router', { body: { tool: 'chat_files', files } });
  if (error) {
    const code = (await functionErrorCode(error)) ?? 'chat_files_failed';
    let extra: Record<string, unknown> = {};
    try {
      const ctx = (error as { context?: Response }).context;
      if (ctx && typeof ctx.clone === 'function') extra = await ctx.clone().json();
    } catch { /* sem corpo */ }
    throw new ChatFilesError(code, extra);
  }
  return (data ?? {}) as T;
}

let configCache: { at: number; userId: string; value: ChatFilesPublicConfig } | null = null;

/** Config da conta (cache de 10 min). Falha = desligado (a tela fica como antes). */
export async function loadChatFilesConfig(userId: string | null | undefined): Promise<ChatFilesPublicConfig> {
  if (!userId || !chatFilesFrontEnabled()) return { enabled: false };
  if (configCache && configCache.userId === userId && Date.now() - configCache.at < 600_000) return configCache.value;
  try {
    const value = await chatFilesOp<ChatFilesPublicConfig>({ op: 'config' });
    configCache = { at: Date.now(), userId, value: value?.enabled ? value : { enabled: false } };
  } catch {
    configCache = { at: Date.now(), userId, value: { enabled: false } };
  }
  return configCache.value;
}

export function cachedChatFilesConfig(): ChatFilesPublicConfig | null {
  return configCache?.value ?? null;
}

/** Só para testes. */
export function resetChatFilesConfigCache(): void {
  configCache = null;
}

/** Envia o arquivo ao bucket privado (pasta do próprio usuário). */
export async function uploadChatFileObject(userId: string, file: Blob, name: string, contentType: string): Promise<string> {
  const path = chatFileStoragePath(userId, name);
  const { error } = await supabase.storage.from(CHAT_FILES_BUCKET_NAME).upload(path, file, { contentType: contentType || 'application/octet-stream', upsert: false });
  if (error) throw new ChatFilesError('upload_failed', { message: error.message });
  return path;
}

export interface RegisterInput {
  path?: string;
  name: string;
  size: number;
  mime?: string;
  conversation_id?: string | null;
  parent_id?: string;
  zip_path?: string;
  source?: 'upload' | 'chat_generated';
  artifact_id?: string;
  text?: string;
  info?: string;
  meta?: Record<string, unknown>;
}

export async function registerChatFile(input: RegisterInput): Promise<{ file: ChatFileRecord; vision_pending?: boolean }> {
  return chatFilesOp({ op: 'register', ...input });
}

export async function describeChatImage(fileId: string, image: string): Promise<{ file: ChatFileRecord }> {
  return chatFilesOp({ op: 'describe_image', file_id: fileId, image });
}

/** Áudio/vídeo guardado → transcrição pesquisável (servidor; grátis). */
export async function transcribeChatFile(fileId: string): Promise<{ file: ChatFileRecord; skipped?: string }> {
  return chatFilesOp({ op: 'transcribe', file_id: fileId });
}

export async function attachChatFiles(fileIds: string[], conversationId: string): Promise<void> {
  if (!fileIds.length) return;
  await chatFilesOp({ op: 'attach', file_ids: fileIds, conversation_id: conversationId });
}

export async function listChatFiles(o: { conversation_id?: string; query?: string; parent_id?: string; limit?: number; offset?: number } = {}): Promise<ChatFileRecord[]> {
  const r = await chatFilesOp<{ files?: ChatFileRecord[] }>({ op: 'list', ...o });
  return r.files ?? [];
}

export async function getChatFile(fileId: string): Promise<{ file: ChatFileRecord; url: string | null; download_url: string | null; parent: ChatFileRecord | null }> {
  return chatFilesOp({ op: 'get', file_id: fileId });
}

export async function readChatFileText(fileId: string, part = 0): Promise<{ text: string; next: number | null }> {
  const r = await chatFilesOp<{ text?: string; next?: number | null }>({ op: 'read', file_id: fileId, part });
  return { text: r.text ?? '', next: r.next ?? null };
}

export async function deleteChatFile(fileId: string): Promise<void> {
  await chatFilesOp({ op: 'delete', file_id: fileId });
}
