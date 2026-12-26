// Login no cartão seguro em vez de parar (NAV_LOGIN_CARD). O Worker pergunta à edge function (que tem o
// VERTAL_GPU_CONFIG) se a flag VERTAL_NAV_LOGIN_CARD_* vale para o usuário; só então tira da tarefa o
// "pare na tela de login", acrescenta a regra e manda loginCard:true ao navd. Fora da flag nada muda.
// Doc: docs/VERTAL-NAVIGATOR-LOGIN-CARD.md
import type { NavigatorEnv } from './navigatorRoutes';
import { NAV_LOGIN_CARD_TASK_RULE, stripLoginStopClauses } from '../supabase/functions/_shared/navLoginCard';

const accessCache = new Map<string, { ok: boolean; exp: number }>();

export async function navLoginCardAccess(env: NavigatorEnv, authorization: string | null, userId: string, now = Date.now()): Promise<boolean> {
  const hit = accessCache.get(userId);
  if (hit && hit.exp > now) return hit.ok;
  let ok = false;
  try {
    const res = await fetch(`${String(env.SUPABASE_URL ?? '').replace(/\/+$/, '')}/functions/v1/creative-router`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authorization ?? '', apikey: env.SUPABASE_PUBLISHABLE_KEY ?? '' },
      body: JSON.stringify({ tool: 'nav_login_card_access' }),
      signal: AbortSignal.timeout(8_000),
    });
    const data = (await res.json().catch(() => null)) as { enabled?: unknown } | null;
    ok = res.status === 200 && data?.enabled === true;
  } catch {
    ok = false;
  }
  accessCache.set(userId, { ok, exp: now + 60_000 });
  if (accessCache.size > 2_000) accessCache.delete(accessCache.keys().next().value as string);
  return ok;
}

/** true só com a flag ligada para o usuário; erro na consulta = desligado. */
export async function navdLoginCard(
  env: NavigatorEnv, authorization: string | null, userId: string,
  access: (env: NavigatorEnv, authorization: string | null, userId: string) => Promise<boolean> = navLoginCardAccess,
): Promise<boolean> {
  return access(env, authorization, userId).catch(() => false);
}

/** Texto do usuário/chat sem "pare na tela de login" (só com a flag). */
export function loginCardUserTask(task: string, on: boolean): string {
  return on ? stripLoginStopClauses(task).task : task;
}

/** Tarefa já montada (framedNavigatorTask) + a regra de login no fim (vale mais que o que veio antes). */
export function loginCardFramedTask(framed: string, on: boolean): string {
  return on ? `${framed}\n${NAV_LOGIN_CARD_TASK_RULE}` : framed;
}

/** Eventos depois dos quais vale guardar os cookies já (login/código entrou): rotinas agendadas reaproveitam a sessão. */
export const LOGIN_SAVE_EVENTS = new Set(['login_filled', 'secret_filled', 'totp_filled', 'phone_filled', 'login_provider_chosen']);

export function shouldSaveCookiesNow(events: Array<{ type?: unknown; kind?: unknown }>, on: boolean): boolean {
  if (events.some((e) => e.type === 'done')) return true; // como sempre (todo mundo)
  if (!on) return false;
  return events.some((e) => LOGIN_SAVE_EVENTS.has(String(e.type)) || (e.type === 'input_received' && (e.kind === 'code' || e.kind === 'login')));
}

export function __resetNavLoginCardCache(): void {
  accessCache.clear();
}
