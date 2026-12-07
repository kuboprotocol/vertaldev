// Vibe Code · idioma da conversa quando ela veio do Vertal Chat (07/12/2026).
// Bug: no handoff Chat (inglês) → Vibe Code, a mensagem do "usuário" gravada no Vibe Code é a especificação que o
// chat escreveu (em português). O detector usava essa mensagem e o Vibe Code voltava ao português
// ("Ver o que o agente fez (60 passos)"). Agora: mensagens do usuário que vieram do Vertal Chat não contam;
// se nenhuma sobra, valem as respostas do agente (que já saem no idioma do usuário com VIBE_USER_LANG).
// Só é usado com a flag do idioma (navUiLang/useKycChatLangSync); desligada = nada muda.
export type VibeUiLang = 'pt' | 'en' | 'es';

type Step = { origin?: unknown; title?: unknown } | null | undefined;
type Msg = { role: string; content?: string | null; text?: string | null; steps?: Step[] | null };

const FROM_CHAT_TITLE = /^(Pedido vindo do Vertal Chat|Request from Vertal Chat|Pedido desde Vertal Chat)$/;

function fromChat(steps: Step[] | null | undefined): boolean {
  return (steps ?? []).some((s) => !!s && (s.origin === 'vertal_chat' || (typeof s.title === 'string' && FROM_CHAT_TITLE.test(s.title))));
}

/** Mensagens que dizem o idioma da conversa do Vibe Code (forma que o useKycChatLangSync entende). */
export function vibeLangSourceMessages<T extends Msg>(messages: ReadonlyArray<T>): Array<{ role: 'user'; text: string }> {
  const users: string[] = [];
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.role !== 'user') continue;
    const next = messages.slice(i + 1).find((x) => x.role === 'assistant');
    if (next && fromChat(next.steps)) continue; // especificação escrita pelo Vertal Chat
    users.push(String(m.text ?? m.content ?? ''));
  }
  if (users.length) return users.map((text) => ({ role: 'user', text }));
  // Só handoff do chat: as respostas do agente (no idioma do usuário) dizem o idioma.
  return messages
    .filter((m) => m.role === 'assistant' && fromChat(m.steps))
    .map((m) => ({ role: 'user' as const, text: String(m.text ?? m.content ?? '').slice(0, 600) }));
}

/** "Ver o que o agente fez (N passos)" no idioma da conversa. lang null/pt = texto de sempre. */
export function vibeActivityToggleLabel(show: boolean, n: number, lang: VibeUiLang | null | undefined): string {
  if (lang === 'en') return `${show ? 'Hide' : 'Show'} what the agent did (${n} step${n > 1 ? 's' : ''})`;
  if (lang === 'es') return `${show ? 'Ocultar' : 'Ver'} lo que hizo el agente (${n} paso${n > 1 ? 's' : ''})`;
  return `${show ? 'Ocultar' : 'Ver'} o que o agente fez (${n} passo${n > 1 ? 's' : ''})`;
}
