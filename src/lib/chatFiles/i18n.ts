// Vertal Chat · Arquivos (e o "+" do Vibe Code) — textos da tela em pt/en/es.
//
// Português é o idioma principal do Vertal: estes textos NÃO seguem o idioma do navegador (um brasileiro com
// navegador em inglês via o "+" em inglês no meio da tela em português). Ordem:
//   Ajustes → Idioma (≠ automático) → idioma do perfil → pt-BR.
// Inglês/espanhol continuam disponíveis escolhendo o idioma em Ajustes (ou no perfil).
import { getSchedulerLangSetting, getSchedulerProfileLocale } from '@/lib/chatScheduler/client';
import { normLang } from '../../../supabase/functions/_shared/chatSchedulerI18n';

export type FilesLang = 'pt' | 'en' | 'es';

/** Regra pura (testável): Ajustes → perfil → pt. Navegador fica de fora de propósito. */
export function pickFilesLang(setting: string | null | undefined, profile: string | null | undefined): FilesLang {
  const code = (normLang(setting ?? null) ?? normLang(profile ?? null) ?? 'pt-BR').toLowerCase();
  if (code.startsWith('pt')) return 'pt';
  if (code.startsWith('es')) return 'es';
  if (code.startsWith('en')) return 'en';
  // Outros idiomas escolhidos de propósito: inglês (não há textos completos deles aqui).
  return 'en';
}

export function filesLang(): FilesLang {
  try {
    return pickFilesLang(getSchedulerLangSetting(), getSchedulerProfileLocale());
  } catch {
    return 'pt';
  }
}

const pt = {
  menuSend: 'Enviar arquivos',
  menuSendHint: 'PDF, fotos, ZIP, planilhas, código e +300 tipos',
  menuLibrary: 'Meus arquivos',
  menuMedia: 'Fotos e vídeos',
  menuMediaHint: 'Da galeria do celular',
  dropHere: 'Solte os arquivos aqui',
  uploading: 'Enviando…',
  reading: 'Lendo…',
  ready: 'Pronto',
  storedOnly: 'Guardado para baixar',
  failed: 'Falhou',
  blocked: 'Bloqueado por segurança',
  remove: 'Remover',
  open: 'Abrir',
  download: 'Baixar',
  delete: 'Apagar',
  close: 'Fechar',
  tooBig: (max: string) => `Arquivo maior que ${max}.`,
  tooMany: (n: number) => `Envie até ${n} arquivos por vez.`,
  quota: 'Seu espaço de arquivos acabou. Apague arquivos antigos em Meus arquivos.',
  blockedMsg: 'Este arquivo parece um programa disfarçado e não foi guardado.',
  unknownType: 'Tipo que o chat não abre: fica guardado e você pode baixar.',
  noPreview: 'Não dá para pré-visualizar este arquivo aqui. Ele está guardado: use Baixar.',
  browserNoPreview: 'O navegador não mostra este formato. O arquivo está guardado: use Baixar.',
  defaultPromptOne: 'Leia este arquivo e me diga o que tem nele.',
  defaultPromptMany: 'Leia estes arquivos e me diga o que tem neles.',
  waiting: 'Terminando de ler os arquivos',
  library: 'Meus arquivos',
  libraryEmpty: 'Nenhum arquivo ainda. Use + → Enviar arquivos.',
  search: 'Buscar pelo nome',
  fromChat: 'Criado pelo chat',
  uploaded: 'Enviado',
  insideArchive: 'Dentro do compactado',
  entriesSkipped: (n: number) => `${n} arquivo(s) de dentro não foram lidos (limite de segurança).`,
  bomb: 'Compactado suspeito (taxa de compressão absurda): só guardado, não foi aberto.',
  loading: 'Carregando…',
  loadError: 'Não consegui abrir agora.',
  partialText: 'Texto parcial (formato antigo).',
  textCut: 'Mostrando o começo do arquivo.',
  sheetSample: 'Amostra das primeiras linhas.',
  archiveTree: 'Conteúdo do compactado',
  deleteConfirm: 'Apagar este arquivo? O chat deixa de consultá-lo.',
  more: 'Carregar mais',
  attach: 'Anexar arquivos',
  pages: (n: number) => `${n} página(s)`,
};

export type FilesText = typeof pt;

const en: FilesText = {
  menuSend: 'Upload files',
  menuSendHint: 'PDF, photos, ZIP, spreadsheets, code and 300+ types',
  menuLibrary: 'My files',
  menuMedia: 'Photos and videos',
  menuMediaHint: "From the phone's gallery",
  dropHere: 'Drop files here',
  uploading: 'Uploading…',
  reading: 'Reading…',
  ready: 'Ready',
  storedOnly: 'Stored for download',
  failed: 'Failed',
  blocked: 'Blocked for safety',
  remove: 'Remove',
  open: 'Open',
  download: 'Download',
  delete: 'Delete',
  close: 'Close',
  tooBig: (max: string) => `File larger than ${max}.`,
  tooMany: (n: number) => `Send up to ${n} files at a time.`,
  quota: 'Your file space is full. Delete old files in My files.',
  blockedMsg: 'This file looks like a disguised program and was not stored.',
  unknownType: 'The chat can’t open this type: it’s stored and you can download it.',
  noPreview: 'This file can’t be previewed here. It’s stored: use Download.',
  browserNoPreview: 'Your browser can’t show this format. The file is stored: use Download.',
  defaultPromptOne: 'Read this file and tell me what’s in it.',
  defaultPromptMany: 'Read these files and tell me what’s in them.',
  waiting: 'Finishing reading the files',
  library: 'My files',
  libraryEmpty: 'No files yet. Use + → Upload files.',
  search: 'Search by name',
  fromChat: 'Made by the chat',
  uploaded: 'Uploaded',
  insideArchive: 'Inside the archive',
  entriesSkipped: (n: number) => `${n} file(s) inside were not read (safety limit).`,
  bomb: 'Suspicious archive (absurd compression ratio): stored only, not opened.',
  loading: 'Loading…',
  loadError: 'Couldn’t open it right now.',
  partialText: 'Partial text (old format).',
  textCut: 'Showing the start of the file.',
  sheetSample: 'Sample of the first rows.',
  archiveTree: 'Archive contents',
  deleteConfirm: 'Delete this file? The chat will stop using it.',
  more: 'Load more',
  attach: 'Attach files',
  pages: (n: number) => `${n} page(s)`,
};

const es: FilesText = {
  menuSend: 'Subir archivos',
  menuSendHint: 'PDF, fotos, ZIP, hojas de cálculo, código y +300 tipos',
  menuLibrary: 'Mis archivos',
  menuMedia: 'Fotos y videos',
  menuMediaHint: 'De la galería del móvil',
  dropHere: 'Suelta los archivos aquí',
  uploading: 'Subiendo…',
  reading: 'Leyendo…',
  ready: 'Listo',
  storedOnly: 'Guardado para descargar',
  failed: 'Falló',
  blocked: 'Bloqueado por seguridad',
  remove: 'Quitar',
  open: 'Abrir',
  download: 'Descargar',
  delete: 'Borrar',
  close: 'Cerrar',
  tooBig: (max: string) => `Archivo mayor que ${max}.`,
  tooMany: (n: number) => `Sube hasta ${n} archivos a la vez.`,
  quota: 'Tu espacio de archivos se llenó. Borra archivos antiguos en Mis archivos.',
  blockedMsg: 'Este archivo parece un programa disfrazado y no se guardó.',
  unknownType: 'El chat no abre este tipo: queda guardado y puedes descargarlo.',
  noPreview: 'Este archivo no se puede previsualizar aquí. Está guardado: usa Descargar.',
  browserNoPreview: 'El navegador no muestra este formato. El archivo está guardado: usa Descargar.',
  defaultPromptOne: 'Lee este archivo y dime qué contiene.',
  defaultPromptMany: 'Lee estos archivos y dime qué contienen.',
  waiting: 'Terminando de leer los archivos',
  library: 'Mis archivos',
  libraryEmpty: 'Aún no hay archivos. Usa + → Subir archivos.',
  search: 'Buscar por nombre',
  fromChat: 'Creado por el chat',
  uploaded: 'Subido',
  insideArchive: 'Dentro del comprimido',
  entriesSkipped: (n: number) => `${n} archivo(s) de adentro no se leyeron (límite de seguridad).`,
  bomb: 'Comprimido sospechoso (tasa de compresión absurda): solo guardado, no se abrió.',
  loading: 'Cargando…',
  loadError: 'No pude abrirlo ahora.',
  partialText: 'Texto parcial (formato antiguo).',
  textCut: 'Mostrando el inicio del archivo.',
  sheetSample: 'Muestra de las primeras filas.',
  archiveTree: 'Contenido del comprimido',
  deleteConfirm: '¿Borrar este archivo? El chat dejará de consultarlo.',
  more: 'Cargar más',
  attach: 'Adjuntar archivos',
  pages: (n: number) => `${n} página(s)`,
};

const T: Record<FilesLang, FilesText> = { pt, en, es };

export function filesText(lang: FilesLang = filesLang()): FilesText {
  return T[lang] ?? pt;
}

export function formatBytes(n: number, lang: FilesLang = filesLang()): string {
  const locale = lang === 'pt' ? 'pt-BR' : lang === 'es' ? 'es' : 'en';
  if (n >= 1024 * 1024 * 1024) return `${(n / 1024 / 1024 / 1024).toLocaleString(locale, { maximumFractionDigits: 1 })} GB`;
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toLocaleString(locale, { maximumFractionDigits: 1 })} MB`;
  return `${Math.max(1, Math.round(n / 1024)).toLocaleString(locale)} KB`;
}
