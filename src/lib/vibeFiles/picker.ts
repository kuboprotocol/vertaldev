// Vibe Code · Arquivos — como abrir o seletor de arquivos do aparelho sem falhar no celular.
//
// Bug 2026-12-04 (Android/Chrome, Realme): "+" → "Enviar arquivos" não abria o seletor do celular. O menu era um
// Popover (Radix, em portal) que chamava input.click() num <input type=file> com display:none e fechava o menu no
// mesmo toque. No computador funcionava; no Android o seletor não aparecia. Agora:
//  - cada opção do menu é um <label htmlFor> do próprio input (o navegador abre o seletor sozinho, sem click()
//    programático), o input fica montado fora do menu e só visualmente escondido (sem display:none);
//  - o menu é simples (sem portal, sem foco preso) e só fecha depois do toque;
//  - no celular: "Fotos e vídeos" (galeria) além de "Enviar arquivos"; "Enviar pasta" some onde o aparelho não
//    escolhe pastas (Android/iOS).

export interface DeviceInfo {
  userAgent?: string;
  maxTouchPoints?: number;
  coarsePointer?: boolean;
  /** O <input type=file> deste navegador entende webkitdirectory. */
  directoryInput?: boolean;
}

/** Galeria do celular (Android abre o seletor de fotos/vídeos). */
export const MOBILE_MEDIA_ACCEPT = 'image/*,video/*';

export function readDevice(): DeviceInfo {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return {};
  let coarse = false;
  try {
    coarse = !!window.matchMedia?.('(pointer: coarse)')?.matches;
  } catch { /* sem matchMedia */ }
  let dir = false;
  try {
    dir = 'webkitdirectory' in document.createElement('input');
  } catch { /* sem DOM */ }
  return { userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints ?? 0, coarsePointer: coarse, directoryInput: dir };
}

/** Celular/tablet (Android, iPhone/iPad, ou tela de toque como ponteiro principal). */
export function isMobileDevice(d: DeviceInfo): boolean {
  const ua = d.userAgent ?? '';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(ua)) return true;
  // iPadOS se apresenta como Mac: Mac com toque = iPad.
  if (/Macintosh/i.test(ua) && (d.maxTouchPoints ?? 0) > 1) return true;
  return !!d.coarsePointer;
}

/** "Enviar pasta" só onde dá para escolher uma pasta de verdade (computador com webkitdirectory). */
export function canPickFolder(d: DeviceInfo): boolean {
  return !isMobileDevice(d) && !!d.directoryInput;
}

/** Opções do menu "+", na ordem em que aparecem. */
export type VibePickOption = 'files' | 'media' | 'folder' | 'library';

export function pickOptions(d: DeviceInfo): VibePickOption[] {
  const mobile = isMobileDevice(d);
  const out: VibePickOption[] = ['files'];
  if (mobile) out.push('media');
  if (canPickFolder(d)) out.push('folder');
  out.push('library');
  return out;
}
