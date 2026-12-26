// Vibe Code · Arquivos — textos do "+" em pt/en/es (mesma regra de idioma dos arquivos do chat).
import { filesLang } from '@/lib/chatFiles/i18n';

const pt = {
  plus: 'Anexar arquivos',
  send: 'Enviar arquivos',
  sendHint: 'Imagens, MP3, MP4, PDF, docs, ZIP, código e +450 tipos',
  media: 'Fotos e vídeos',
  mediaHint: 'Da galeria do celular',
  folder: 'Enviar pasta',
  folderHint: 'Projeto já extraído: vira um ZIP e é lido do mesmo jeito',
  library: 'Meus arquivos',
  libraryHint: 'Toque para anexar ao pedido',
  done: 'Concluir',
  zipping: (n: number) => `Compactando ${n} arquivo(s) da pasta…`,
  zipped: (added: number, skipped: number) => `Pasta compactada: ${added} arquivo(s)${skipped ? `, ${skipped} ignorado(s) (node_modules, build, segredos ou limite)` : ''}.`,
  folderEmpty: 'Nenhum arquivo aproveitável na pasta.',
  manyZipped: (n: number) => `${n} arquivos viraram um ZIP (limite de anexos por vez).`,
  promptZip: 'Importe este projeto do ZIP e continue a partir dele.',
  promptImage: 'Use esta imagem no app.',
  promptImages: 'Use estas imagens no app.',
  promptMedia: 'Use este arquivo no app.',
  promptAny: 'Use estes arquivos como referência para o pedido.',
  limitAttach: 'Limite de anexos por pedido atingido.',
  waiting: 'Terminando de enviar os anexos…',
};

type Texts = typeof pt;

const en: Texts = {
  plus: 'Attach files',
  send: 'Upload files',
  sendHint: 'Images, MP3, MP4, PDF, docs, ZIP, code and 450+ types',
  media: 'Photos and videos',
  mediaHint: "From the phone's gallery",
  folder: 'Upload folder',
  folderHint: 'Already extracted project: zipped and read the same way',
  library: 'My files',
  libraryHint: 'Tap to attach to the request',
  done: 'Done',
  zipping: (n) => `Zipping ${n} file(s) from the folder…`,
  zipped: (added, skipped) => `Folder zipped: ${added} file(s)${skipped ? `, ${skipped} skipped (node_modules, build, secrets or limit)` : ''}.`,
  folderEmpty: 'No usable files in the folder.',
  manyZipped: (n) => `${n} files were zipped together (attachment limit per send).`,
  promptZip: 'Import this project from the ZIP and continue from it.',
  promptImage: 'Use this image in the app.',
  promptImages: 'Use these images in the app.',
  promptMedia: 'Use this file in the app.',
  promptAny: 'Use these files as reference for the request.',
  limitAttach: 'Attachment limit per request reached.',
  waiting: 'Finishing the uploads…',
};

const es: Texts = {
  plus: 'Adjuntar archivos',
  send: 'Enviar archivos',
  sendHint: 'Imágenes, MP3, MP4, PDF, docs, ZIP, código y +450 tipos',
  media: 'Fotos y videos',
  mediaHint: 'De la galería del móvil',
  folder: 'Enviar carpeta',
  folderHint: 'Proyecto ya extraído: se comprime en ZIP y se lee igual',
  library: 'Mis archivos',
  libraryHint: 'Toca para adjuntar al pedido',
  done: 'Listo',
  zipping: (n) => `Comprimiendo ${n} archivo(s) de la carpeta…`,
  zipped: (added, skipped) => `Carpeta comprimida: ${added} archivo(s)${skipped ? `, ${skipped} omitido(s) (node_modules, build, secretos o límite)` : ''}.`,
  folderEmpty: 'Ningún archivo aprovechable en la carpeta.',
  manyZipped: (n) => `${n} archivos se comprimieron en un ZIP (límite de adjuntos por envío).`,
  promptZip: 'Importa este proyecto del ZIP y continúa desde él.',
  promptImage: 'Usa esta imagen en la app.',
  promptImages: 'Usa estas imágenes en la app.',
  promptMedia: 'Usa este archivo en la app.',
  promptAny: 'Usa estos archivos como referencia para el pedido.',
  limitAttach: 'Límite de adjuntos por pedido alcanzado.',
  waiting: 'Terminando de enviar los adjuntos…',
};

export function vibeFilesText(): Texts {
  const l = filesLang();
  return l === 'en' ? en : l === 'es' ? es : pt;
}

/** Texto sugerido (editável) quando o campo está vazio, pelo tipo do que foi anexado. */
export function suggestedVibePrompt(cats: string[]): string {
  const t = vibeFilesText();
  if (!cats.length) return t.promptAny;
  if (cats.includes('archive')) return t.promptZip;
  if (cats.every((c) => c === 'image')) return cats.length > 1 ? t.promptImages : t.promptImage;
  if (cats.length === 1 && ['audio', 'video', 'font'].includes(cats[0])) return t.promptMedia;
  return t.promptAny;
}
