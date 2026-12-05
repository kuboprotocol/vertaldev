// Vertal Chat · Arquivos — o arquivo escolhido no celular "segura" no compositor.
//
// Bug 2026-12-05 (Android/Chrome e app Vertal Dev, Realme): no Vertal Chat o upload de fotos/arquivos não segurava.
// Duas causas, as duas corrigidas aqui e no compositor (ChatFilesComposer.tsx):
//  1. Seletor: o "+" era um Popover (Radix, em portal) que chamava input.click() num <input type=file> com
//     display:none e fechava no mesmo toque (o mesmo bug do Vibe Code, PR #411). Agora cada opção é um
//     <label htmlFor> de um input sempre montado e só visualmente escondido.
//  2. Recarga: escolher um arquivo esconde a aba; ao voltar, swAutoReload pede atualização do service worker e,
//     com uma versão nova publicada (vários deploys por dia), recarregava a página na hora — e os anexos, que
//     vivem só na memória, sumiam. Agora a página fica "ocupada" (pageBusy) enquanto o seletor está aberto e
//     enquanto houver anexo no compositor; a versão nova entra depois do envio.
//  Vibe Code (/vibe-code, "+" dos PRs #403/#411) usa a mesma trava desde 2026-12-05 (VibeFilesBar.tsx, slot "vibe"),
//  e também segura enquanto o agente responde ao pedido que levou os anexos (slot "vibe-run").
//  Extra: foto do celular sem extensão no nome (ex.: "1000012345" vindo de content://) ganha a extensão do tipo
//  (image/jpeg → .jpg), senão ela era guardada como "outro" sem prévia nem leitura.
import { beginPageBusy } from '@/lib/pageBusy';
import { describeChatFile } from '../../../supabase/functions/_shared/chatFiles/catalog';

/** Tempo máximo segurando a página com o seletor aberto (quem cancela sem evento "cancel"). */
export const PICKER_HOLD_MS = 3 * 60_000;
/** Folga ao soltar a página depois que os anexos saem do compositor (o envio já marcou a página como ocupada). */
export const ATTACHMENTS_RELEASE_DELAY_MS = 1_500;

let pickerRelease: (() => void) | null = null;
let pickerTimer: ReturnType<typeof setTimeout> | null = null;

/** Seletor do aparelho abrindo: nada recarrega a página até o arquivo voltar (ou o seletor ser cancelado). */
export function holdPageForPicker(maxMs = PICKER_HOLD_MS): void {
  releasePickerHold();
  pickerRelease = beginPageBusy();
  pickerTimer = setTimeout(releasePickerHold, maxMs);
}

/** Seletor fechou (arquivo escolhido ou cancelado). */
export function releasePickerHold(): void {
  if (pickerTimer) clearTimeout(pickerTimer);
  pickerTimer = null;
  const r = pickerRelease;
  pickerRelease = null;
  r?.();
}

// Uma trava por compositor ("chat" = Vertal Chat, "vibe" = Vibe Code, "vibe-run" = agente do Vibe Code trabalhando):
// cada um segura e solta só a própria, sem soltar a do outro.
const slots = new Map<string, { release: (() => void) | null; timer: ReturnType<typeof setTimeout> | null }>();

/**
 * Com anexo no compositor a página não recarrega; sem anexo, solta (com uma pequena folga).
 * `slot` separa os compositores (Vertal Chat usa o padrão "chat"; Vibe Code usa "vibe").
 */
export function syncAttachmentsBusy(count: number, delayMs = ATTACHMENTS_RELEASE_DELAY_MS, slot = 'chat'): void {
  let s = slots.get(slot);
  if (!s) {
    s = { release: null, timer: null };
    slots.set(slot, s);
  }
  if (count > 0) {
    if (s.timer) clearTimeout(s.timer);
    s.timer = null;
    if (!s.release) s.release = beginPageBusy();
    return;
  }
  if (!s.release || s.timer) return;
  const cur = s;
  cur.timer = setTimeout(() => {
    cur.timer = null;
    const r = cur.release;
    cur.release = null;
    r?.();
  }, delayMs);
}

/** Só para testes. */
export function __resetPickerGuardForTests(): void {
  if (pickerTimer) clearTimeout(pickerTimer);
  pickerTimer = null;
  pickerRelease = null;
  for (const s of slots.values()) if (s.timer) clearTimeout(s.timer);
  slots.clear();
}

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/pjpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'video/3gpp': '3gp',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/ogg': 'ogg',
  'application/pdf': 'pdf',
};

/**
 * Arquivo vindo do celular sem extensão conhecida mas com tipo conhecido: mesmo conteúdo, nome com a extensão
 * do tipo ("1000012345" → "1000012345.jpg"). Nome já reconhecido (ou tipo vazio/desconhecido): o próprio arquivo.
 */
export function normalizePickedFile(file: File): File {
  if (describeChatFile(file.name, file.type).known) return file;
  const type = String(file.type ?? '').toLowerCase().split(';')[0].trim();
  const ext = MIME_EXT[type];
  if (!ext || !describeChatFile(`x.${ext}`).known) return file;
  const base = String(file.name ?? '').trim() || 'arquivo';
  try {
    return new File([file], `${base}.${ext}`, { type: file.type, lastModified: file.lastModified });
  } catch {
    return file;
  }
}
