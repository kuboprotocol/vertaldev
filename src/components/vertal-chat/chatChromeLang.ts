// CHAT_CHROME_LANG (08/12/2026): aviso abaixo do campo do Vertal Chat no idioma da conversa.
// Mesmo idioma dos cartões (useNavLang/navUiLang). null/pt = texto de sempre, igual ao de antes.
export type ChatChromeLang = 'pt' | 'en' | 'es';

export const CHAT_DISCLAIMER = {
  pt: 'O Vertal Chat pode errar. Cada criação usa os créditos da ferramenta correspondente.',
  en: 'Vertal Chat can make mistakes. Each creation uses the credits of the matching tool.',
  es: 'Vertal Chat puede equivocarse. Cada creación usa los créditos de la herramienta correspondiente.',
} as const;

export function chatDisclaimerText(lang: ChatChromeLang | null | undefined): string {
  return CHAT_DISCLAIMER[lang ?? 'pt'] ?? CHAT_DISCLAIMER.pt;
}
