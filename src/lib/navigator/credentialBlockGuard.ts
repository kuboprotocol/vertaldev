// Filtro anti-senha do Navigator (looksLikeCredentials) no chat: quando a tarefa é recusada por parecer ter
// uma senha/código em claro, o agente recebe o erro de verdade (nada foi aberto) e ganha UMA chance de reescrever.
// A mesma chamada não roda de novo no mesmo pedido, e depois de 2 bloqueios o chat para de tentar (incidente 27/12:
// 14 tentativas bloqueadas seguidas e a resposta "Abri a tela de login seguro" sem ter aberto nada).
import { looksLikeCredentials, NAVIGATOR_MESSAGES } from './navigatorCore';

/** Bloqueios por pedido antes de o chat parar de mandar tarefas ao navegador. */
export const CRED_BLOCK_MAX_PER_TURN = 2;

/** Resultado para o agente quando o filtro recusa a tarefa (antes de abrir o navegador). */
export const NAV_CREDENTIALS_BLOCKED_SUMMARY =
  'BLOQUEADO antes de abrir o navegador: o filtro de segurança achou que o texto da tarefa traz uma senha ou um código em claro ' +
  '(uma palavra como senha, código ou PIN seguida de ":" ou "=" e um valor). Nada foi enviado ao navegador e NENHUM cartão de login abriu. ' +
  'Não repita a mesma tarefa. Se o texto não tem senha de verdade, reescreva UMA vez sem "palavra: valor" ' +
  '(ex.: "se pedir código de verificação, chame request_user_code"). Se bloquear de novo, diga ao usuário este erro em uma frase ' +
  'e nunca diga que abriu a tela de login.';

/** Resultado quando o agente insiste na mesma tarefa bloqueada (ou passou do limite): não roda, não é "corrigível". */
// "não autoriza" faz a falha NÃO ser "corrigível" (isRetryableFailure): o agente não ganha rodada de conserto para insistir.
export const CRED_BLOCK_REPEAT_SUMMARY =
  'Esta tarefa do navegador já foi bloqueada pelo filtro de senha neste pedido e o Vertal não autoriza repetir agora. Nenhum cartão de login abriu. ' +
  'Não tente outra vez: diga ao usuário em uma frase que o filtro de segurança recusou o texto da tarefa (parecia ter uma senha) e espere ele pedir de novo.';

type LooseAction = { tool: string; op?: unknown; task?: unknown; args?: unknown };

const isNavRun = (a: LooseAction) => a.tool === 'navigator' && a.op === 'run';
const isSocialLogin = (a: LooseAction) => a.tool === 'social' && a.op === 'browser_login';

/** Chave da chamada para reconhecer a repetição (null = ação que nunca passa pelo filtro). */
export function credBlockKey(action: LooseAction): string | null {
  if (isNavRun(action)) return `navigator:${String(action.task ?? '').replace(/\s+/g, ' ').trim().toLowerCase()}`;
  if (action.tool === 'social' && (action.op === 'browser_login' || action.op === 'schedule' || action.op === 'resume')) {
    const args = (action.args && typeof action.args === 'object' ? action.args : {}) as Record<string, unknown>;
    const net = Array.isArray(args.networks) ? args.networks.map(String).sort().join('+') : String(args.network ?? '');
    return `social:${String(action.op)}:${net}`;
  }
  return null;
}

/** told: o agente já recebeu uma rodada para explicar a repetição barrada (as próximas não ganham rodada extra). */
export interface CredBlockGuard { keys: Set<string>; count: number; told: boolean }
export const newCredBlockGuard = (): CredBlockGuard => ({ keys: new Set(), count: 0, told: false });

/** Resultado da chamada barrada: só a 1ª barrada do pedido devolve uma rodada ao agente (para ele dizer o erro). */
export function credBlockRepeatOutcome(guard: CredBlockGuard, tool: string): { result: { tool: string; ok: false; summary: string }; needsFollowUp?: true } {
  const tell = !guard.told;
  guard.told = true;
  return { result: { tool, ok: false, summary: CRED_BLOCK_REPEAT_SUMMARY }, ...(tell ? { needsFollowUp: true as const } : {}) };
}

/** Esta chamada deve ser barrada sem rodar? (mesma tarefa já bloqueada, ou limite de bloqueios do pedido atingido). */
export function credBlockedAgain(guard: CredBlockGuard, action: LooseAction): boolean {
  const key = credBlockKey(action);
  if (!key) return false;
  if (guard.keys.has(key)) return true;
  return guard.count >= CRED_BLOCK_MAX_PER_TURN && (isNavRun(action) || isSocialLogin(action));
}

/** Guarda o bloqueio desta chamada (outcome.credentialsBlocked vem de runNavigator). */
export function recordCredBlock(guard: CredBlockGuard, action: LooseAction, outcome: { credentialsBlocked?: boolean }): void {
  if (!outcome.credentialsBlocked) return;
  const key = credBlockKey(action);
  if (key) guard.keys.add(key);
  guard.count++;
}

/** Saída de ferramenta (forma de ActionOutcome do chat) quando o filtro recusa a tarefa ANTES de abrir o navegador. */
export interface CredBlockedOutcome {
  result: { tool: string; ok: boolean; summary: string };
  needsFollowUp?: boolean;
  error?: string;
  credentialsBlocked?: boolean;
}

/** null = a tarefa passa no filtro. Senão: erro de verdade para o agente (nada aberto, nenhum cartão). */
export function navCredentialsBlocked(task: unknown): CredBlockedOutcome | null {
  if (!looksLikeCredentials(task)) return null;
  return {
    result: { tool: 'navigator', ok: false, summary: NAV_CREDENTIALS_BLOCKED_SUMMARY },
    needsFollowUp: true, error: NAVIGATOR_MESSAGES.credentials_in_task, credentialsBlocked: true,
  };
}

/**
 * Login na rede (ferramenta social) que falhou no navegador: o resumo NÃO pode começar com "Abrindo o navegador…"
 * (o agente lia isso e dizia que tinha aberto o login). Troca pelo erro real; com sucesso, nada muda.
 */
export function honestSocialLogin<T extends { result: { tool: string; ok: boolean; summary: string } }>(socialSummary: string, out: T): T {
  if (out.result.ok) return out;
  const full = String(out.result.summary ?? '');
  const navPart = full.startsWith(`${socialSummary}\n`) ? full.slice(socialSummary.length + 1) : full;
  const paused = /PAUSADA/.test(socialSummary) ? ' A série continua criada e PAUSADA esperando o login (nada publicado).' : '';
  return { ...out, result: { ...out.result, tool: 'social', summary: `O cartão de login NÃO abriu: a tarefa do navegador falhou. Não diga que abriu a tela de login.${paused}\n${navPart}` } };
}
