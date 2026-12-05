/**
 * Atitude Vertal v3 no navegador (Vertal Chat + Vibe Code). Só comportamento observável, nada de arquitetura nova.
 *
 * VITE_VERTAL_PERSONA_V3=true liga; VITE_VERTAL_PERSONA_V3_USER_IDS escolhe quem vê (vazio = só a conta do
 * Laércio; "*" = todos, decisão dele). Desligado = o chat e o Vibe Code ficam exatamente como antes.
 * A parte do servidor tem flag própria (VERTAL_PERSONA_V3_*, ver supabase/functions/_shared/vertalPersonaV3.ts).
 */
import { isDenialResult, vibeProgressLabel } from '../../../supabase/functions/_shared/vertalPersonaV3';

export { isDenialResult, vibeProgressLabel };

export const PERSONA_V3_CLIENT_OWNER_IDS = ['5441b397-7be8-44fc-87e8-8057fdb79a0e']; // Laércio

type Flags = Record<string, string | boolean | undefined>;

export function personaV3ClientAllowed(
  userId: string | null | undefined,
  flags: Flags = import.meta.env as Flags,
): boolean {
  const on = /^(1|true|yes|on|sim)$/i.test(String(flags.VITE_VERTAL_PERSONA_V3 ?? '').trim());
  if (!on || !userId) return false;
  const raw = String(flags.VITE_VERTAL_PERSONA_V3_USER_IDS ?? '').trim();
  const ids = (raw || PERSONA_V3_CLIENT_OWNER_IDS.join(',')).split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  return ids.includes('*') || ids.includes(String(userId).toLowerCase());
}

/**
 * Lê o stream SSE do Vibe Code em pedaços e avisa o rótulo de progresso a cada passo que vale mostrar
 * ("Vibe Code: escrevendo src/App.tsx · 2 arquivo(s) pronto(s)"). Rótulo repetido não é reenviado.
 */
export function createVibeProgressParser(onLabel: (label: string) => void): (chunk: string) => void {
  let buf = '';
  let last = '';
  const state = { files: new Set<string>() };
  return (chunk: string) => {
    buf += chunk;
    for (;;) {
      const i = buf.indexOf('\n\n');
      if (i < 0) break;
      const block = buf.slice(0, i);
      buf = buf.slice(i + 2);
      for (const line of block.split(/\r?\n/)) {
        if (!line.startsWith('data: ')) continue;
        try {
          const label = vibeProgressLabel(JSON.parse(line.slice(6)) as Record<string, unknown>, state);
          if (label && label !== last) {
            last = label;
            onLabel(label);
          }
        } catch {
          /* linha incompleta ou ping */
        }
      }
    }
  };
}

/** Erros que não adianta repetir sozinho (créditos, sessão, limite, mensagem vazia). */
const NOT_RETRYABLE = /cr[eé]ditos|sess[aã]o|muitas mensagens|escreva uma mensagem/i;

export const PERSONA_V3_AGENT_ERROR = 'Não consegui responder agora: tentei de novo sozinho e o serviço não respondeu. Sua mensagem ficou guardada aqui.';

/**
 * Chama o agente e, num erro passageiro, tenta UMA vez de novo sozinho (sem pedir "tente novamente").
 * `isStop` reconhece o "Parar" do usuário (esse nunca é repetido).
 */
export async function callWithOneRetry<T>(
  call: () => Promise<T>,
  opts: { isStop: (e: unknown) => boolean; sleep?: (ms: number) => Promise<void>; delayMs?: number },
): Promise<T> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  try {
    return await call();
  } catch (e) {
    if (opts.isStop(e) || (e instanceof Error && NOT_RETRYABLE.test(e.message))) throw e;
    await sleep(opts.delayMs ?? 1500);
    try {
      return await call();
    } catch (e2) {
      if (opts.isStop(e2) || (e2 instanceof Error && NOT_RETRYABLE.test(e2.message))) throw e2;
      throw new Error(PERSONA_V3_AGENT_ERROR);
    }
  }
}

const READ_OPS = new Set(['list', 'history', 'templates', 'agenda', 'status']);

/** Ação que o usuário já recusou no cartão neste pedido: não pergunta de novo. */
export function deniedAgain(action: { tool?: unknown; op?: unknown }, denied: Set<string>): boolean {
  return typeof action.tool === 'string' && denied.has(action.tool) && !READ_OPS.has(String(action.op ?? ''));
}
