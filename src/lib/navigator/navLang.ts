// Idioma do painel do Vertal Navigator (textos em volta da tela ao vivo, passos, som, controles).
// Só com a flag do "KYC no celular" ligada para este usuário (VITE_VERTAL_KYC_HANDOFF, hoje só a conta do Laércio):
// a mesma ordem do #441 — idioma da conversa → idioma salvo da conta → navegador → pt-BR.
// Desligada: navUiLang() = null e cada texto fica exatamente como sempre foi.
import { useSyncExternalStore } from 'react';
import { kycHandoffLang, onKycChatLangChange } from '@/lib/kyc/chatLang';

export type NavLang = 'pt' | 'en' | 'es';

let enabled = false;
const subs = new Set<() => void>();
const emit = () => subs.forEach((fn) => fn());
onKycChatLangChange(emit);

/** Liga/desliga o painel no idioma da conversa (o chat chama com a flag do usuário). */
export function setNavigatorI18n(on: boolean): void {
  if (enabled === on) return;
  enabled = on;
  emit();
}

let langOnly = false; // CHAT_UI_LANG: idioma da conversa sem o KYC (flag própria, pode ser "*")
/** Liga só o idioma (não muda navigatorKycFlagOn). */
export function setChatUiLangEnabled(on: boolean): void {
  if (langOnly === on) return;
  langOnly = on;
  emit();
}

/** null = flag desligada (textos de sempre). */
export function navUiLang(): NavLang | null {
  return enabled || langOnly ? kycHandoffLang() : null;
}

function subscribe(fn: () => void): () => void {
  subs.add(fn);
  return () => { subs.delete(fn); };
}

/** A flag do KYC no celular está ligada para este usuário (o chat chamou setNavigatorI18n(true)). */
export function navigatorKycFlagOn(): boolean {
  return enabled;
}

/** Versão React de navigatorKycFlagOn (atualiza quando a flag muda). */
export function useNavigatorKycFlag(): boolean {
  return useSyncExternalStore(subscribe, navigatorKycFlagOn, () => false);
}

/** Idioma do painel para componentes React (atualiza quando a conversa muda de idioma). */
export function useNavLang(): NavLang | null {
  return useSyncExternalStore(subscribe, navUiLang, () => null);
}

/** Flag (idioma da conversa): a resposta final ao usuário sai no idioma da conversa, não no dos DADOS acima. pt/off = nada. */
export function navigatorReplyLangLine(lang: 'pt' | 'en' | 'es' | null | undefined): string {
  if (lang === 'en') return '\nIdioma da resposta ao usuário: INGLÊS (a conversa é em inglês; os dados acima em português não mudam isso).';
  if (lang === 'es') return '\nIdioma da resposta ao usuário: ESPANHOL (a conversa é em espanhol; os dados acima em português não mudam isso).';
  return '';
}

const NAV_ACTION_LABEL: Record<NavLang, { stop: string; open: string; task: string }> = {
  pt: { stop: 'Fechando o navegador (salvando o login)', open: 'Abrindo o navegador na nuvem', task: 'Navegando no site (você acompanha ao vivo)' },
  en: { stop: 'Closing the browser (saving your login)', open: 'Opening the cloud browser', task: 'Browsing the site (watch it live)' },
  es: { stop: 'Cerrando el navegador (guardando el inicio de sesión)', open: 'Abriendo el navegador en la nube', task: 'Navegando en el sitio (lo ves en vivo)' },
};

/** Linha de status do chat para a ação navigator. lang null (flag desligada) = textos de sempre (pt). */
export function navigatorActionLabel(op: string | undefined, lang: NavLang | null | undefined): string {
  const t = NAV_ACTION_LABEL[lang ?? 'pt'] ?? NAV_ACTION_LABEL.pt;
  return op === 'stop' ? t.stop : op === 'open' ? t.open : t.task;
}

/** Só para testes. */
export function __resetNavigatorI18n(): void {
  enabled = false;
  langOnly = false;
  emit();
}
