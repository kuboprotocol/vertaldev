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

/**
 * VIBE_APPLY_BAR (10/12/2026): idioma dos textos da barra "Aplicar alterações" e do aviso do Preview.
 * Idioma da conversa (quando a flag do idioma está ligada) → idioma do app (Ajustes → perfil → navegador) → pt.
 */
export function vibeUiLangOrApp(conversationLang: VibeUiLang | null | undefined, appLang: string | null | undefined): VibeUiLang {
  if (conversationLang === 'pt' || conversationLang === 'en' || conversationLang === 'es') return conversationLang;
  const s = String(appLang ?? '').toLowerCase();
  if (s.startsWith('en')) return 'en';
  if (s.startsWith('es')) return 'es';
  return 'pt';
}

/** Barra das mudanças preparadas no fim do chat: contagem + botão (antes "N staged change(s) ready" / "Deploy Changes"). */
export function vibeApplyBarText(n: number, lang: VibeUiLang | null | undefined): { ready: string; button: string } {
  if (lang === 'en') return { ready: `${n} change${n > 1 ? 's' : ''} ready to apply`, button: 'Apply changes' };
  if (lang === 'es') return { ready: `${n} cambio${n > 1 ? 's' : ''} listo${n > 1 ? 's' : ''} para aplicar`, button: 'Aplicar cambios' };
  return { ready: `${n} alteraç${n > 1 ? 'ões prontas' : 'ão pronta'} para aplicar`, button: 'Aplicar alterações' };
}

/** Aviso do Preview quando o projeto ainda não tem arquivos salvos, mas a conversa tem mudanças esperando o "Aplicar". */
export function vibePreviewStagedText(lang: VibeUiLang | null | undefined): string {
  if (lang === 'en') return 'Apply the changes to see the preview.';
  if (lang === 'es') return 'Aplica los cambios para ver la vista previa.';
  return 'Aplique as alterações para ver a prévia.';
}

type StagedStep = { kind?: unknown; proposedContent?: unknown } | null | undefined;
/** Quantas mudanças da última resposta esperam o "Aplicar" (mesma regra do pendingEdits do chat). */
export function vibePendingStagedCount(messages: ReadonlyArray<{ steps?: ReadonlyArray<unknown> | null }>): number {
  const last = messages[messages.length - 1];
  return ((last?.steps ?? []) as StagedStep[]).filter((s) => !!s && s.kind === 'diff' && !!s.proposedContent).length;
}
