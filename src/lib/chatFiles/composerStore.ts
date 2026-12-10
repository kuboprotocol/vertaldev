// Vertal Chat · Arquivos — anexos do compositor (estado fora do React, lido pelo compositor e pelo envio).
//
// Fluxo de cada arquivo: conferir tamanho/quantidade → enviar ao bucket privado → ler o texto no navegador →
// registrar no servidor (que confere bytes, dono, cota e indexa) → imagens: Vertal Visão → compactados: arquivos
// de dentro registrados como filhos. O envio da mensagem espera os anexos ficarem prontos.
import { useSyncExternalStore } from 'react';
import { describeChatFile, isTranscribable } from '../../../supabase/functions/_shared/chatFiles/catalog';
import type { ChatFileRef } from '../../../supabase/functions/_shared/chatFiles/prompt';
import { rememberSentImages } from './sentMedia';
import {
  ChatFilesError, attachChatFiles, cachedChatFilesConfig, describeChatImage, registerChatFile, transcribeChatFile, uploadChatFileObject,
  type ChatFileRecord, type ChatFilesPublicConfig,
} from './client';
import { DEFAULT_EXTRACT_LIMITS, extractForChat, type ExtractLimits, type ExtractResult } from './extract';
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

/** Ganchos opcionais de uma instância (o Vibe Code guarda o texto exato de dentro dos ZIPs para importar). */
export interface AttachmentStoreOptions {
  /** Chamado depois que o arquivo foi registrado, com o que o navegador leu dele. */
  onExtracted?: (record: ChatFileRecord, ex: ExtractResult, file: File) => void | Promise<void>;
  /** Metadados extras gravados com cada arquivo (ex.: { origin: 'vibe_code' }). */
  meta?: Record<string, unknown>;
  /**
   * Imagens: o anexo fica "Pronto" assim que o arquivo está guardado e indexado; a descrição da Vertal Visão
   * termina em segundo plano (o servidor espera por ela antes de usar). O envio não espera a visão.
   */
  backgroundVision?: boolean;
  /**
   * Com `backgroundVision`: o envio (wait) também espera as descrições em andamento, até `visionWaitMs`.
   * O Vertal Chat usa isso (o servidor do chat não espera a visão; o Vibe Code espera no servidor).
   */
  awaitVisionOnSend?: boolean;
  /** Teto da espera pela visão no envio (padrão 30 s). */
  visionWaitMs?: number;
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

/**
 * Uma faixa de anexos independente. O Vertal Chat usa a instância padrão (exports abaixo, como antes);
 * o "+" do Vibe Code cria a sua (anexos de um não aparecem no outro).
 */
export function createAttachmentStore(opts: AttachmentStoreOptions = {}) {
  let items: Attachment[] = [];
  const listeners = new Set<Listener>();
  const work = new Map<string, Promise<void>>();
  /** Descrições da Vertal Visão em segundo plano (só com `backgroundVision`). */
  const vision = new Map<string, Promise<void>>();

  const emit = () => {
    for (const l of listeners) l();
  };
  const patch = (key: string, p: Partial<Attachment>) => {
    items = items.map((a) => (a.key === key ? { ...a, ...p } : a));
    emit();
  };
  const subscribe = (l: Listener): (() => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  };
  const get = () => items;

  const remove = (key: string): void => {
    const a = items.find((x) => x.key === key);
    if (a?.localUrl) URL.revokeObjectURL(a.localUrl);
    items = items.filter((x) => x.key !== key);
    work.delete(key);
    emit();
  };

  const clear = (): void => {
    for (const a of items) if (a.localUrl) URL.revokeObjectURL(a.localUrl);
    items = [];
    work.clear();
    emit();
  };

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
      const meta: Record<string, unknown> = { ...(opts.meta ?? {}), ...(ex.meta ?? {}) };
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
        if (opts.backgroundVision) {
          // Guardado e indexado: o chip já fica "Pronto" e o envio não espera a descrição.
          const pendingRecord = record;
          const image = ex.visionImage;
          const v = describeChatImage(pendingRecord.id, image)
            .then((r) => {
              // Ainda no compositor: atualiza o registro (se já foi enviado, o servidor relê do banco).
              if (items.some((a) => a.key === key)) patch(key, { record: r.file, excerpt: r.file.excerpt ?? undefined, ...(r.file.status === 'blocked' ? { state: 'blocked' as const } : {}) });
            })
            .catch(() => { /* sem visão agora: fica guardado */ })
            .finally(() => vision.delete(key));
          vision.set(key, v);
          try {
            await opts.onExtracted?.(pendingRecord, ex, file);
          } catch { /* gancho opcional */ }
          patch(key, { state: 'ready', record: pendingRecord, info: ex.info });
          return;
        }
        try {
          record = (await describeChatImage(record.id, ex.visionImage)).file;
        } catch { /* sem visão agora: fica guardado */ }
      }
      // Áudio/vídeo: transcrição no servidor (Whisper), o chip fica "Lendo…" até o texto chegar.
      if (record.status !== 'blocked' && record.meta?.openable !== false && cfg.transcribe && isTranscribable(file.name) && file.size <= (cfg.transcribe_max_bytes ?? 25 * 1024 * 1024)) {
        try {
          record = (await transcribeChatFile(record.id)).file;
        } catch { /* sem transcrição agora: fica guardado */ }
      }
      try {
        await opts.onExtracted?.(record, ex, file);
      } catch { /* gancho opcional */ }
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
  const add = (userId: string, files: File[], conversationId: string | null): string[] => {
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
  };

  /** Arquivo que já está em "Meus arquivos": entra pronto (sem novo envio). Repetido = ignorado. */
  const addRecord = (record: ChatFileRecord): boolean => {
    if (items.some((a) => a.record?.id === record.id)) return false;
    const cfg = cachedChatFilesConfig();
    if ((cfg?.max_files ?? 10) <= items.length) return false;
    const state: AttachmentState = record.status === 'ready' ? 'ready' : record.status === 'blocked' ? 'blocked' : record.status === 'failed' ? 'failed' : 'stored_only';
    items = [...items, { key: crypto.randomUUID(), name: record.name, size: record.size_bytes, mime: record.mime, cat: record.category, state, record, info: typeof record.meta?.info === 'string' ? record.meta.info : undefined, excerpt: record.excerpt ?? undefined }];
    emit();
    return true;
  };

  /** Espera os anexos em andamento (até `timeoutMs`). */
  const wait = async (timeoutMs = 120_000): Promise<void> => {
    const pending = [...work.values()];
    if (pending.length) await Promise.race([Promise.allSettled(pending), new Promise((r) => setTimeout(r, timeoutMs))]);
    if (opts.backgroundVision && opts.awaitVisionOnSend && vision.size) {
      const v = [...vision.values()];
      await Promise.race([Promise.allSettled(v), new Promise((r) => setTimeout(r, Math.min(timeoutMs, opts.visionWaitMs ?? 30_000)))]);
    }
  };

  const busy = (): boolean => items.some((a) => a.state === 'uploading' || a.state === 'reading');

  /** Tira os anexos do compositor para a mensagem (só os que foram guardados). */
  const take = (): ChatFileRef[] => {
    const refs: ChatFileRef[] = items
      .filter((a) => a.record)
      .map((a) => ({
        id: a.record!.id, name: a.record!.name, size: a.record!.size_bytes, mime: a.record!.mime, cat: a.record!.category,
        status: a.record!.status, ...(a.info ? { info: a.info } : {}), ...(a.excerpt ? { excerpt: a.excerpt } : {}),
      }));
    clear();
    return refs;
  };

  const useItems = (): Attachment[] => useSyncExternalStore(subscribe, get, get);

  /** Descrições de imagem ainda em andamento (segundo plano). */
  const visionPending = (): number => vision.size;

  return { subscribe, get, useItems, remove, clear, add, addRecord, wait, busy, has: () => items.length > 0, take, visionPending };
}

export type AttachmentStore = ReturnType<typeof createAttachmentStore>;

/** Instância do Vertal Chat (mesmos exports de antes). */
// Imagem "Pronto" assim que guardada (como no Vibe Code); a descrição termina em segundo plano e o envio a espera.
const chatStore = createAttachmentStore({ backgroundVision: true, awaitVisionOnSend: true });

export const subscribeAttachments = chatStore.subscribe;
export const getAttachments = chatStore.get;
export function useAttachments(): Attachment[] {
  return chatStore.useItems();
}
export const removeAttachment = chatStore.remove;
export const clearAttachments = chatStore.clear;
/** Adiciona arquivos ao compositor e começa a enviá-los. Devolve mensagens de erro imediatas (limites). */
export const addFiles = chatStore.add;
/** Espera os anexos em andamento (até `timeoutMs`). */
export const waitAttachments = chatStore.wait;
export const hasAttachments = chatStore.has;
/** Tira os anexos do compositor para a mensagem (só os que foram guardados). */
export const takeAttachments = (): ChatFileRef[] => {
  const refs = chatStore.take();
  rememberSentImages(refs); // foto do "+" segue para o Avatar IA / Video Studio que o chat abrir (sentMedia.ts)
  return refs;
};

/** Conversa criada no envio: os anexos sem conversa passam a pertencer a ela. */
export async function bindAttachments(refs: ChatFileRef[], conversationId: string): Promise<void> {
  try {
    await attachChatFiles(refs.map((r) => r.id), conversationId);
  } catch { /* secundário: os arquivos continuam pesquisáveis */ }
}
