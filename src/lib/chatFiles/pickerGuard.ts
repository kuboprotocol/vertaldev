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

// Bug 2026-12-08 (Android/Chrome, Realme): foto escolhida no celular sem extensão no nome E sem tipo (ex.: "1000012345",
// type "" — acontece com alguns apps de galeria/arquivos via content://) virava "Tipo que o chat não abre": ficava
// guardada só para baixar, o chat não via a imagem e ela não seguia para Avatar/Video Studio. Agora os primeiros bytes
// dizem o tipo (JPEG, PNG, GIF, WEBP, HEIC/HEIF, AVIF, MP4/MOV, PDF) e o arquivo ganha nome e tipo certos.

interface SniffHit { mime: string; ext: string }

function ascii(b: Uint8Array, from: number, len: number): string {
  let s = '';
  for (let i = from; i < from + len && i < b.length; i++) s += String.fromCharCode(b[i]);
  return s;
}

/** Tipo pelo começo do arquivo (assinatura). null = não reconhecido. */
export function sniffFileHead(b: Uint8Array): SniffHit | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (b.length >= 8 && b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') return { mime: 'image/png', ext: 'png' };
  if (b.length >= 6 && ascii(b, 0, 4) === 'GIF8') return { mime: 'image/gif', ext: 'gif' };
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  if (b.length >= 5 && ascii(b, 0, 5) === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
  if (b.length >= 12 && ascii(b, 4, 4) === 'ftyp') {
    const brand = ascii(b, 8, 4).toLowerCase();
    if (['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx'].includes(brand)) return { mime: 'image/heic', ext: 'heic' };
    if (['mif1', 'msf1', 'heif'].includes(brand)) return { mime: 'image/heif', ext: 'heif' };
    if (['avif', 'avis'].includes(brand)) return { mime: 'image/avif', ext: 'avif' };
    if (brand === 'qt  ') return { mime: 'video/quicktime', ext: 'mov' };
    if (brand.startsWith('3gp')) return { mime: 'video/3gpp', ext: '3gp' };
    return { mime: 'video/mp4', ext: 'mp4' };
  }
  return null;
}

/** Primeiros bytes do arquivo (Blob.arrayBuffer; FileReader onde ele não existe). */
function readHead(file: Blob, len: number): Promise<Uint8Array> {
  const part = file.slice(0, len);
  if (typeof part.arrayBuffer === 'function') return part.arrayBuffer().then((b) => new Uint8Array(b));
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.onerror = () => reject(r.error);
    r.readAsArrayBuffer(part);
  });
}

/** Precisa olhar os bytes? (nome e tipo não dizem o que é o arquivo). */
export function needsSniff(file: File): boolean {
  return !describeChatFile(file.name, file.type).known;
}

/**
 * normalizePickedFile + assinatura: arquivo ainda sem tipo reconhecido tem os primeiros bytes lidos; reconhecido,
 * vira um File com a extensão e o tipo certos (mesmo conteúdo). Falha ao ler = o arquivo como veio.
 */
export async function sniffPickedFile(file: File): Promise<File> {
  const n = normalizePickedFile(file);
  if (!needsSniff(n)) return n;
  try {
    const head = await readHead(n, 16);
    const hit = sniffFileHead(head);
    if (!hit || !describeChatFile(`x.${hit.ext}`).known) return n;
    const base = String(n.name ?? '').trim() || 'arquivo';
    return new File([n], `${base}.${hit.ext}`, { type: hit.mime, lastModified: n.lastModified });
  } catch {
    return n;
  }
}
