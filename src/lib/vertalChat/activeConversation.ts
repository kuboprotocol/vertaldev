/**
 * Conversa aberta no Vertal Chat, guardada na aba (sessionStorage).
 *
 * Se a página recarrega (versão nova do site, erro com "Tentar de novo", voltar de outra tela), o chat
 * reabre a MESMA conversa com as mensagens, em vez de mostrar um chat vazio. "Nova conversa" limpa.
 * Por aba: uma aba nova continua começando do zero.
 */
const PREFIX = 'vertal-chat:active-conversation';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStore(): Store | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null; // modo privado/bloqueado: o chat funciona, só não lembra
  }
}

export function activeConversationKey(userId: string, scope = 'vertal'): string {
  return `${PREFIX}:${scope}:${userId}`;
}

export function readActiveConversation(key: string, store: Store | null = defaultStore()): string | null {
  try {
    const id = store?.getItem(key) ?? null;
    return id && /^[0-9a-f-]{8,64}$/i.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function writeActiveConversation(key: string, id: string | null, store: Store | null = defaultStore()): void {
  try {
    if (id) store?.setItem(key, id);
    else store?.removeItem(key);
  } catch {
    /* só nesta visita */
  }
}
