// /builder (VERTAL FLOW AI, para onde /chat redireciona) · perguntas de conta/ferramenta e idioma (07/12/2026).
//
// Bug ao vivo: no /builder, "a importação do splittpecas no GitMoon terminou?" foi respondida EM INGLÊS dizendo que
// não tem acesso e oferecendo uma tela de mentira — o /builder é o gerador de HTML (generate-code), sem ferramentas.
// Correção (só interface, o motor não muda):
//   1. Pergunta sobre conta/ferramentas (GitMoon, GitHub, repositório/espelho, domínio/DNS) que NÃO pede para construir
//      nada → vai para o Vertal Chat (/creative/chat), que tem as ferramentas, e é enviada lá sozinha.
//      A pergunta passa pela aba (sessionStorage), nunca pelo endereço: link de fora não envia nada em nome de ninguém.
//   2. O resto segue para o gerador como sempre, com UMA linha a mais só no que vai ao gerador (não na conversa salva):
//      responder e escrever os textos do app no idioma em que o usuário escreveu.
// Flag: VITE_VERTAL_BUILDER_ASK=true + VITE_VERTAL_BUILDER_ASK_USER_IDS (vazio = só a conta do Laércio; "*" = todos,
// decisão dele). Desligada = o /builder fica exatamente como antes.
import { kycLangOfText } from '@/lib/kyc/chatLangDetect';

type Flags = Record<string, string | boolean | undefined>;
const ON = /^(1|true|yes|on|sim)$/i;
export const BUILDER_ASK_OWNER_IDS = ['5441b397-7be8-44fc-87e8-8057fdb79a0e']; // Laércio
export const BUILDER_ASK_STORAGE_KEY = 'vertal-builder-ask';
export const BUILDER_ASK_CHAT_HREF = '/creative/chat?from=builder';

export function builderAskAllowed(userId: string | null | undefined, flags: Flags = import.meta.env as Flags): boolean {
  if (!ON.test(String(flags.VITE_VERTAL_BUILDER_ASK ?? '').trim()) || !userId) return false;
  const raw = String(flags.VITE_VERTAL_BUILDER_ASK_USER_IDS ?? '').trim();
  const ids = (raw || BUILDER_ASK_OWNER_IDS.join(',')).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return ids.includes('*') || ids.includes(String(userId).toLowerCase());
}

const ACCOUNT_TOPIC =
  /\b(git ?moon|github|reposit[óo]rios?|repositor(?:y|ies)|repos?|espelh\w*|mirror\w*|dom[íi]nios?|domains?|dns|nameservers?|registro\.br)\b/i;
const QUESTION =
  /\?|^\s*(?:e\s+)?(?:o\s+que|que|qual|quais|quando|como|cad[êe]|onde|por\s*que|j[áa]|terminou|acabou|deu|est[áa]|t[áa]|funcionou|tem|existe|consegue|pode\s+(?:ver|checar|conferir|olhar)|veja|olh[ae]|confer\w*|verifi\w*|cheq\w*|status|what|which|when|how|where|why|did|does|is|are|was|has|have|can\s+you\s+(?:check|see|tell)|check|qu[ée]|cu[áa]ndo|c[óo]mo|d[óo]nde)\b|\b(terminou|acabou|conclu[íi]\w*|finished|done|status|andamento|progress|deu\s+erro|falhou|failed|error|importa[çc][ãa]o|import(?:ed|ing)?|sincroniz\w*|sync\w*)\b/i;
const BUILD_ASK =
  /\b(cri[ae]r?|crie|fa[çz]a|fazer|monte|montar|ger[ae]r?|gere|desenh\w*|construa|construir|build|make|create|generate|design|clone|clonar|copie)\b[^.\n?]{0,60}\b(app|aplicativo|site|p[áa]gina|page|landing|dashboard|painel|tela|screen|sistema|loja|store|jogo|game|formul[áa]rio|form|ui|interface|componente|component)s?\b/i;

/** Pergunta sobre conta/ferramenta (GitMoon, GitHub, domínio…) que não pede para construir nada. */
export function isBuilderAccountQuestion(text: string | null | undefined): boolean {
  const t = String(text ?? '').trim();
  if (!t || t.length > 600) return false;
  if (!ACCOUNT_TOPIC.test(t) || BUILD_ASK.test(t)) return false;
  return QUESTION.test(t);
}

/** Guarda a pergunta na aba para o Vertal Chat enviar ao abrir. */
export function stashBuilderAsk(text: string): void {
  try {
    sessionStorage.setItem(BUILDER_ASK_STORAGE_KEY, JSON.stringify({ text: String(text).slice(0, 2000), at: Date.now() }));
  } catch {
    /* sem armazenamento: o chat abre vazio */
  }
}

/** O Vertal Chat pega (e apaga) a pergunta vinda do /builder nesta aba; vale 2 min. */
export function takeBuilderAsk(now: number = Date.now()): string | null {
  try {
    const raw = sessionStorage.getItem(BUILDER_ASK_STORAGE_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(BUILDER_ASK_STORAGE_KEY);
    const v = JSON.parse(raw) as { text?: unknown; at?: unknown };
    if (typeof v.text !== 'string' || !v.text.trim() || typeof v.at !== 'number' || now - v.at > 120_000) return null;
    return v.text;
  } catch {
    return null;
  }
}

const LANG_LINE: Record<'pt' | 'en' | 'es', string> = {
  pt: 'Idioma: o usuário escreveu em português. Qualquer texto fora do código e todos os textos visíveis do app (títulos, botões, rótulos, mensagens, dados de exemplo) em português do Brasil, com <html lang="pt-BR">, a menos que ele peça outro idioma.',
  en: 'Language: the user wrote in English. Any text outside the code and every visible text of the app (titles, buttons, labels, messages, sample data) in English, with <html lang="en">, unless they ask for another language.',
  es: 'Idioma: el usuario escribió en español. Cualquier texto fuera del código y todos los textos visibles de la app (títulos, botones, etiquetas, mensajes, datos de ejemplo) en español, con <html lang="es">, salvo que pida otro idioma.',
};

/** Mensagens para o gerador: a última do usuário ganha a linha de idioma (só com a flag; senão as mesmas). */
export function builderLangMessages<T extends { role: string; content: string }>(messages: T[], allowed: boolean): T[] {
  if (!allowed || !messages.length) return messages;
  const i = messages.length - 1;
  const last = messages[i];
  if (last.role !== 'user') return messages;
  const lang = kycLangOfText(last.content);
  if (!lang) return messages;
  return messages.map((m, n) => (n === i ? { ...m, content: `${m.content}\n\n${LANG_LINE[lang]}` } : m));
}
