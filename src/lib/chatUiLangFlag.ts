// Idioma da conversa no Vertal Chat / Vibe Code para TODOS (aprovado pelo Laércio 07/12 19:58), separado do KYC.
// VITE_VERTAL_CHAT_UI_LANG=true + VITE_VERTAL_CHAT_UI_LANG_USER_IDS ("*" = todos; vazio = só a conta dele).
// Liga só o idioma (navUiLang: cartões, rótulos, app gerado, linha de status); NÃO liga o "KYC no celular".
type Flags = Record<string, string | boolean | undefined>;
const ON = /^(1|true|yes|on|sim)$/i;
export const CHAT_UI_LANG_OWNER_IDS = ['5441b397-7be8-44fc-87e8-8057fdb79a0e'];

export function chatUiLangAllowed(userId: string | null | undefined, flags: Flags = import.meta.env as Flags): boolean {
  if (!ON.test(String(flags.VITE_VERTAL_CHAT_UI_LANG ?? '').trim()) || !userId) return false;
  const raw = String(flags.VITE_VERTAL_CHAT_UI_LANG_USER_IDS ?? '').trim();
  const ids = (raw || CHAT_UI_LANG_OWNER_IDS.join(',')).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return ids.includes('*') || ids.includes(String(userId).toLowerCase());
}
