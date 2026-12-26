// Foto enviada pelo "+" do Vertal Chat → painel de mídia (Avatar IA, Video Studio) que o chat abre em seguida.
// Caso real (Laércio, 07/12 23:11): "não tem o + para fazer upload de fotos para criar avatares falantes, vídeos a
// partir de foto". O chat abria o painel do Avatar e a foto enviada ficava para trás (tinha que escolher de novo).
// Agora a última mensagem com imagem fica guardada (só na memória desta aba, 30 min) e o painel a usa como foto.
import type { ChatFileRef } from '../../../supabase/functions/_shared/chatFiles/prompt';
import { getChatFile } from './client';

const MAX_AGE_MS = 30 * 60_000;
let last: { refs: ChatFileRef[]; at: number } | null = null;

export function isImageRef(r: Pick<ChatFileRef, 'cat' | 'mime'>): boolean {
  return r.cat === 'image' || /^image\//i.test(r.mime ?? '');
}

/** Guarda as imagens da mensagem que acabou de ser enviada (sem imagem = não mexe). */
export function rememberSentImages(refs: ChatFileRef[], now = Date.now()): void {
  const imgs = (refs ?? []).filter((r) => r && r.id && isImageRef(r) && r.status !== 'blocked' && r.status !== 'failed');
  if (imgs.length) last = { refs: imgs, at: now };
}

/** Tira as imagens recentes (uma vez só: o próximo painel não reaproveita a mesma foto). */
export function takeRecentSentImages(now = Date.now()): ChatFileRef[] {
  const v = last && now - last.at <= MAX_AGE_MS ? last.refs : [];
  last = null;
  return v;
}

/** Só para testes. */
export function resetSentImages(): void {
  last = null;
}

/** Baixa a imagem guardada (link assinado do arquivo do chat) como File; falha = null. */
export async function chatImageAsFile(ref: ChatFileRef, fetcher: typeof fetch = fetch): Promise<File | null> {
  try {
    const { url } = await getChatFile(ref.id);
    if (!url) return null;
    const res = await fetcher(url);
    if (!res.ok) return null;
    const blob = await res.blob();
    const type = /^image\//i.test(blob.type) ? blob.type : /^image\//i.test(ref.mime ?? '') ? ref.mime : 'image/jpeg';
    return new File([blob], ref.name || 'foto.jpg', { type });
  } catch {
    return null;
  }
}
