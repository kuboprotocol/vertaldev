// Vertal Chat · rótulos dos cartões Vibe Code / app (Dev Code) no idioma da CONVERSA (07/12/2026).
// Bug: numa conversa em inglês o cartão do handoff dizia "Abrir no Vibe Code", "Arquivos na prévia…" e a
// ferramenta app (Dev Code) mostrava "Abrir no Dev Code", "Prévia interativa" e gerava o app em português.
// Idioma = navUiLang() (mesma flag e ordem do #441/#480: só a conta do Laércio hoje). null/pt = textos de sempre.
export type CardLang = 'pt' | 'en' | 'es';

const T = {
  open: { pt: 'Abrir', en: 'Open', es: 'Abrir' },
  openInVibe: { pt: 'Abrir no Vibe Code', en: 'Open in Vibe Code', es: 'Abrir en Vibe Code' },
  openInDevCode: { pt: 'Abrir no Dev Code', en: 'Open in Dev Code', es: 'Abrir en Dev Code' },
  downloadHtml: { pt: 'Baixar HTML', en: 'Download HTML', es: 'Descargar HTML' },
  interactivePreview: { pt: 'Prévia interativa', en: 'Interactive preview', es: 'Vista previa interactiva' },
  vibeProject: { pt: 'Projeto no Vibe Code', en: 'Project in Vibe Code', es: 'Proyecto en Vibe Code' },
  requestSent: { pt: 'Pedido enviado ao Vibe Code.', en: 'Request sent to Vibe Code.', es: 'Pedido enviado a Vibe Code.' },
  filesApplied: { pt: 'Arquivos gravados no projeto do Vibe Code', en: 'Files saved to the Vibe Code project', es: 'Archivos guardados en el proyecto de Vibe Code' },
  filesReview: { pt: 'Arquivos na prévia (revise e aplique no Vibe Code)', en: 'Files in the preview (review and apply them in Vibe Code)', es: 'Archivos en la vista previa (revísalos y aplícalos en Vibe Code)' },
  appSaved: { pt: 'Este app está salvo no Dev Code. Abra por lá para ver a prévia.', en: 'This app is saved in Dev Code. Open it there to see the preview.', es: 'Esta app está guardada en Dev Code. Ábrela allí para ver la vista previa.' },
  appKind: { pt: 'Aplicativo', en: 'App', es: 'Aplicación' },
  buildingApp: { pt: 'Construindo aplicativo no Dev Code', en: 'Building the app in Dev Code', es: 'Construyendo la app en Dev Code' },
} as const;

export type CardKey = keyof typeof T;

export function cardText(key: CardKey, lang: CardLang | null | undefined): string {
  const row = T[key];
  return row[lang ?? 'pt'] ?? row.pt;
}

/** "3 arquivos na prévia" / "3 files in the preview". */
export function filesInPreview(n: number, lang: CardLang | null | undefined): string {
  if (lang === 'en') return `${n} file${n === 1 ? '' : 's'} in the preview`;
  if (lang === 'es') return `${n} archivo${n === 1 ? '' : 's'} en la vista previa`;
  return `${n} arquivo${n === 1 ? '' : 's'} na prévia`;
}

/** "3 arquivos aplicados" / "3 files applied" (o Vibe Code gravou; não ficou só na prévia). */
export function filesApplied(n: number, lang: CardLang | null | undefined): string {
  if (lang === 'en') return `${n} file${n === 1 ? '' : 's'} applied`;
  if (lang === 'es') return `${n} archivo${n === 1 ? '' : 's'} aplicado${n === 1 ? '' : 's'}`;
  return `${n} arquivo${n === 1 ? '' : 's'} aplicado${n === 1 ? '' : 's'}`;
}

/** "+18 arquivos" depois da lista cortada. */
export function moreFiles(n: number, lang: CardLang | null | undefined): string {
  if (lang === 'en') return `+${n} more file${n === 1 ? '' : 's'}`;
  if (lang === 'es') return `+${n} archivo${n === 1 ? '' : 's'} más`;
  return `+${n} arquivo${n === 1 ? '' : 's'}`;
}

/** Rótulo do tipo no cartão (só app/vibe mudam; o resto fica como sempre). */
export function kindLabel(kind: string, fallback: string, lang: CardLang | null | undefined): string {
  if (kind === 'app') return cardText('appKind', lang);
  return fallback;
}

/**
 * Pedido ao gerador do Dev Code (ferramenta app) no idioma da conversa: uma linha a mais SÓ no que vai ao gerador
 * (o texto salvo e mostrado não muda). pt/null = pedido igual ao de sempre.
 */
export function appPromptWithLang(prompt: string, lang: CardLang | null | undefined): string {
  if (lang === 'en') return `${prompt}\n\nInterface language: English. Write every visible text of the app (title, labels, buttons, placeholders, messages, sample data) in English and use <html lang="en">, even if the request above is in Portuguese.`;
  if (lang === 'es') return `${prompt}\n\nIdioma de la interfaz: español. Escribe todo el texto visible de la app (título, etiquetas, botones, placeholders, mensajes, datos de ejemplo) en español y usa <html lang="es">, aunque el pedido de arriba esté en portugués.`;
  return prompt;
}
