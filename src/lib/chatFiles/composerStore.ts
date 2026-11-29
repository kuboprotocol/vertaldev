// Vertal Chat · Arquivos — anexos do compositor (estado fora do React, lido pelo compositor e pelo envio).
//
// Fluxo de cada arquivo: conferir tamanho/quantidade → enviar ao bucket privado → ler o texto no navegador →
// registrar no servidor (que confere bytes, dono, cota e indexa) → imagens: Vertal Visão → compactados: arquivos
// de dentro registrados como filhos. O envio da mensagem espera os anexos ficarem prontos.
import { useSyncExternalStore } from 'react';
import { describeChatFile } from '../../../supabase/functions/_shared/chatFiles/catalog';
import type { ChatFileRef } from '../../../supabase/functions/_shared/chatFiles/prompt';
import {
  ChatFilesError, attachChatFiles, cachedChatFilesConfig, describeChatImage, registerChatFile, uploadChatFileObject,
  type ChatFileRecord, type ChatFilesPublicConfig,
} from './client';
import { DEFAULT_EXTRACT_LIMITS, extractForChat, type ExtractLimits } from './extract';
import { filesText, formatBytes } from './i18n';

export type AttachmentState = 'uploading' | 'reading' | 'ready' | 'stored_only' | 'failed' | 'blocked';

export interface Attachment {
  key: string;
  name: string;
  size: number;
  mime: string;
  cat: string;
  state: AttachmentState;
  error?: string;
  record?: ChatFileRecord;
  /** Prévia local (imagens) enquanto o envio acontece. */
  localUrl?: string;
  info?: string;
  excerpt?: string;
}

type Listener = () => void;
let items: Attachment[] = [];
const listeners = new Set<Listener>();
const work = new Map<string, Promise<void>>();

function emit() {
  for (const l of listeners) l();
}
function patch(key: string, p: Partial<Attachment>) {
  items = items.map((a) => (a.key === key ? { ...a, ...p } : a));
  emit();
}

export function subscribeAttachments(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}
export const getAttachments = () => items;

export function useAttachments(): Attachment[] {
  return useSyncExternalStore(subscribeAttachments, getAttachments, getAttachments);
}

export function removeAttachment(key: string): void {
  const a = items.find((x) => x.key === key);
  if (a?.localUrl) URL.revokeObjectURL(a.localUrl);
  items = items.filter((x) => x.key !== key);
  work.delete(key);
  emit();
}

export function clearAttachments(): void {
  for (const a of items) if (a.localUrl) URL.revokeObjectURL(a.localUrl);
  items = [];
  work.clear();
  emit();
}

function limitsFrom(cfg: ChatFilesPublicConfig | null): ExtractLimits {
  return {
    maxTextChars: cfg?.max_text_chars ?? DEFAULT_EXTRACT_LIMITS.maxTextChars,
    zip: cfg?.zip
      ? { maxEntries: cfg.zip.max_entries, maxTotalBytes: cfg.zip.max_total_bytes, maxDepth: cfg.zip.max_depth, maxRatio: cfg.zip.max_ratio }
      : DEFAULT_EXTRACT_LIMITS.zip,
    maxVisionImages: cfg?.vision === false ? 0 : DEFAULT_EXTRACT_LIMITS.maxVisionImages,
  };
}

function errorMessage(e: unknown): { state: AttachmentState; error: string } {
  const t = filesText();
  if (e instanceof ChatFilesError) {
    if (e.code === 'blocked') return { state: 'blocked', error: t.blockedMsg };
    if (e.code === 'quota_exceeded') return { state: 'failed', error: t.quota };
    if (e.code === 'too_big') return { state: 'failed', error: t.tooBig(formatBytes(Number(e.extra.max_bytes) || 0)) };
  }
  return { state: 'failed', error: t.loadError };
}

async function processOne(userId: string, key: string, file: File, cfg: ChatFilesPublicConfig, conversationId: string | null) {
  const desc = describeChatFile(file.name, file.type);
  try {
    const path = await uploadChatFileObject(userId, file, file.name, file.type || desc.mime);
    patch(key, { state: 'reading' });
    const limits = limitsFrom(cfg);
    let ex: Awaited<ReturnType<typeof extractForChat>> = { text: '' };
    try {
      ex = await extractForChat(file, file.name, limits);
    } catch {
      ex = { text: '' }; // texto ilegível: o arquivo fica guardado mesmo assim
    }
    const t = filesText();
    const meta: Record<string, unknown> = { ...(ex.meta ?? {}) };
    if (ex.partial) meta.partial = true;
    if (ex.tree) meta.tree = ex.tree.slice(0, 500);
    const { file: rec } = await registerChatFile({
      path, name: file.name, size: file.size, mime: file.type || desc.mime, conversation_id: conversationId,
      text: ex.bomb ? '' : ex.text, info: ex.info, meta,
    });
    let record = rec;
    // Arquivos de dentro do compactado (texto já lido): cada um vira um filho pesquisável.
    if (!ex.bomb && ex.children?.length) {
      for (const c of ex.children.slice(0, cfg.zip?.max_entries ?? 500)) {
        try {
          const { file: child } = await registerChatFile({ parent_id: record.id, zip_path: c.path, name: c.name, size: c.size, text: c.text, info: c.info, meta: c.partial ? { partial: true } : {} });
          if (c.visionImage && cfg.vision !== false && child.status === 'pending') await describeChatImage(child.id, c.visionImage).catch(() => undefined);
        } catch { /* segue com os outros */ }
      }
    }
    if (record.status === 'pending' && ex.visionImage) {
      try {
        record = (await describeChatImage(record.id, ex.visionImage)).file;
      } catch { /* sem visão agora: fica guardado */ }
    }
    const state: AttachmentState = record.status === 'ready' ? 'ready' : record.status === 'blocked' ? 'blocked' : 'stored_only';
    patch(key, {
      state, record, info: ex.info, excerpt: record.excerpt ?? undefined,
      ...(ex.bomb ? { error: t.bomb } : ex.skipped ? { error: t.entriesSkipped(ex.skipped) } : !desc.known ? { error: t.unknownType } : {}),
    });
  } catch (e) {
    patch(key, errorMessage(e));
  }
}

/** Adiciona arquivos ao compositor e começa a enviá-los. Devolve mensagens de erro imediatas (limites). */
export function addFiles(userId: string, files: File[], conversationId: string | null): string[] {
  const cfg = cachedChatFilesConfig();
  if (!cfg?.enabled) return [];
  const t = filesText();
  const errors: string[] = [];
  const maxFiles = cfg.max_files ?? 10;
  const room = Math.max(0, maxFiles - items.length);
  if (files.length > room) errors.push(t.tooMany(maxFiles));
  for (const file of files.slice(0, room)) {
    const maxBytes = cfg.max_bytes ?? 50 * 1024 * 1024;
    if (file.size > maxBytes) {
      errors.push(`${file.name}: ${t.tooBig(formatBytes(maxBytes))}`);
      continue;
    }
    const desc = describeChatFile(file.name, file.type);
    const key = crypto.randomUUID();
    const localUrl = desc.cat === 'image' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : undefined;
    items = [...items, { key, name: file.name, size: file.size, mime: file.type || desc.mime, cat: desc.cat, state: 'uploading', localUrl }];
    emit();
    work.set(key, processOne(userId, key, file, cfg, conversationId));
  }
  return errors;
}

/** Espera os anexos em andamento (até `timeoutMs`). */
export async function waitAttachments(timeoutMs = 120_000): Promise<void> {
  const pending = [...work.values()];
  if (!pending.length) return;
  await Promise.race([Promise.allSettled(pending), new Promise((r) => setTimeout(r, timeoutMs))]);
}

export function hasAttachments(): boolean {
  return items.length > 0;
}

/** Tira os anexos do compositor para a mensagem (só os que foram guardados). */
export function takeAttachments(): ChatFileRef[] {
  const refs: ChatFileRef[] = items
    .filter((a) => a.record)
    .map((a) => ({
      id: a.record!.id, name: a.record!.name, size: a.record!.size_bytes, mime: a.record!.mime, cat: a.record!.category,
      status: a.record!.status, ...(a.info ? { info: a.info } : {}), ...(a.excerpt ? { excerpt: a.excerpt } : {}),
    }));
  clearAttachments();
  return refs;
}

/** Conversa criada no envio: os anexos sem conversa passam a pertencer a ela. */
export async function bindAttachments(refs: ChatFileRef[], conversationId: string): Promise<void> {
  try {
    await attachChatFiles(refs.map((r) => r.id), conversationId);
  } catch { /* secundário: os arquivos continuam pesquisáveis */ }
}
