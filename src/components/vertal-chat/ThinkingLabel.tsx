import { useNavLang } from '@/lib/navigator/navLang';

// CHAT_LANG (07/12/2026): "Pensando…" no idioma da conversa. Flag desligada (navUiLang null) = "Pensando…" como sempre.
export const THINKING_TEXT = { pt: 'Pensando…', en: 'Thinking…', es: 'Pensando…' } as const;

export function thinkingText(lang: 'pt' | 'en' | 'es' | null | undefined): string {
  return THINKING_TEXT[lang ?? 'pt'] ?? THINKING_TEXT.pt;
}

export function ThinkingLabel() {
  return <>{thinkingText(useNavLang())}</>;
}
