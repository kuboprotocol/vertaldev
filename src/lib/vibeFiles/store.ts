// Vibe Code · Arquivos — anexos do "+" do Vibe Code (instância própria do compositor do Vertal Chat).
//
// Mesmo envio, leitura e segurança do chat (bucket privado chat-files, catálogo de 316 tipos, ZIP com limites);
// a diferença é o que vai no pedido ao vibe-code-agent: { vibeFiles: { ids, archives } }, onde `archives` leva o
// texto ORIGINAL dos arquivos de dentro de cada ZIP/TAR (para o agente importar o projeto sem perder nada).
import { useEffect, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { createAttachmentStore, type Attachment } from '@/lib/chatFiles/composerStore';
import { getChatFile, loadChatFilesConfig, type ChatFileRecord } from '@/lib/chatFiles/client';
import type { VibeArchiveFile } from '../../../supabase/functions/_shared/vibeFiles/core';
import { readArchiveTexts } from './archive';

const archiveTexts = new Map<string, VibeArchiveFile[]>();

async function captureArchive(record: ChatFileRecord, blob: Blob) {
  if (record.category !== 'archive' || record.status === 'blocked' || record.meta?.bomb) return;
  try {
    const files = await readArchiveTexts(blob, record.name);
    if (files.length) archiveTexts.set(record.id, files);
  } catch { /* sem texto exato: o servidor usa o índice */ }
}

export const vibeFilesStore = createAttachmentStore({
  meta: { origin: 'vibe_code' },
  // Imagem fica "Pronto" assim que está guardada; a Vertal Visão termina em segundo plano (o agente espera por ela).
  backgroundVision: true,
  onExtracted: async (record, ex, file) => {
    if (!ex.bomb) await captureArchive(record, file);
  },
});

/** Interruptor da tela (build). Vazio = ligado (quem decide é a lista do servidor). */
export function vibeFilesFrontEnabled(): boolean {
  const v = String(import.meta.env.VITE_VERTAL_VIBE_FILES ?? '').trim();
  return !/^(0|false|off|no|nao|não)$/i.test(v);
}

/** A conta pode usar o "+" do Vibe Code? (arquivos do chat liberados E o servidor marcou `vibe`). */
export function useVibeFilesAccess(): boolean {
  const { user } = useAuth();
  const [on, setOn] = useState(false);
  useEffect(() => {
    let alive = true;
    if (!vibeFilesFrontEnabled()) return;
    void loadChatFilesConfig(user?.id).then((c) => alive && setOn(!!c.enabled && c.vibe === true));
    return () => {
      alive = false;
    };
  }, [user?.id]);
  return on;
}

export function useVibeAttachments(): Attachment[] {
  return vibeFilesStore.useItems();
}

/** Arquivo de "Meus arquivos" entra no pedido; compactado: lê o texto original dele (download assinado). */
export async function addVibeLibraryFile(record: ChatFileRecord): Promise<boolean> {
  const ok = vibeFilesStore.addRecord(record);
  if (ok && record.category === 'archive' && !archiveTexts.has(record.id)) {
    try {
      const { url } = await getChatFile(record.id);
      if (url) {
        const r = await fetch(url);
        if (r.ok) await captureArchive(record, await r.blob());
      }
    } catch { /* o servidor reconstrói do índice */ }
  }
  return ok;
}

/** Envio do Vibe Code: espera os anexos em andamento. */
export async function vibeFilesWait(): Promise<void> {
  await vibeFilesStore.wait();
}

/**
 * Corpo extra do pedido (e limpa a faixa). Sem anexos → {} (o pedido sai exatamente como antes).
 * Chamado UMA vez por pedido novo ao agente.
 */
export function vibeFilesTakePayload(): { vibeFiles?: { ids: string[]; archives: Array<{ id: string; files: VibeArchiveFile[] }> } } {
  if (!vibeFilesStore.has()) return {};
  const refs = vibeFilesStore.take().filter((r) => r.status !== 'blocked' && r.status !== 'failed');
  if (!refs.length) return {};
  const ids = refs.map((r) => r.id);
  const archives = ids.filter((id) => archiveTexts.has(id)).map((id) => ({ id, files: archiveTexts.get(id)! }));
  for (const id of ids) archiveTexts.delete(id);
  return { vibeFiles: { ids, archives } };
}

/** Pedido novo ao agente (tem `prompt`, não é /plano nem /review): leva os anexos e limpa a faixa. */
export function vibeFilesAttachToPayload(payload: Record<string, unknown>): void {
  if (typeof payload.prompt !== 'string' || payload.plan !== undefined || payload.review !== undefined || payload.apply !== undefined) return;
  Object.assign(payload, vibeFilesTakePayload());
}
