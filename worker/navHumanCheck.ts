// Verificação humana de 1 clique no Navigator (caixinha "Não sou um robô" / "Verify you are human").
// O Worker pergunta à edge function (que tem o VERTAL_GPU_CONFIG) se a flag VERTAL_NAV_HUMAN_CHECK_* vale para o
// usuário; só então manda humanCheck:true no /task do navd. Fora da flag o corpo do /task fica igual a sempre.
// Doc: docs/VERTAL-NAVIGATOR-HUMAN-CHECK.md
import type { NavigatorEnv } from './navigatorRoutes';

const accessCache = new Map<string, { ok: boolean; exp: number }>();

export async function navHumanCheckAccess(env: NavigatorEnv, authorization: string | null, userId: string, now = Date.now()): Promise<boolean> {
  const hit = accessCache.get(userId);
  if (hit && hit.exp > now) return hit.ok;
  let ok = false;
  try {
    const res = await fetch(`${String(env.SUPABASE_URL ?? '').replace(/\/+$/, '')}/functions/v1/creative-router`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: authorization ?? '', apikey: env.SUPABASE_PUBLISHABLE_KEY ?? '' },
      body: JSON.stringify({ tool: 'nav_human_check_access' }),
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
export async function navdHumanCheck(
  env: NavigatorEnv, authorization: string | null, userId: string,
  access: (env: NavigatorEnv, authorization: string | null, userId: string) => Promise<boolean> = navHumanCheckAccess,
): Promise<boolean> {
  return access(env, authorization, userId).catch(() => false);
}

export function __resetNavHumanCheckCache(): void {
  accessCache.clear();
}
