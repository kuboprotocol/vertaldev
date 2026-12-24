// WHATSAPP_NEGOCIO · partes com Deno e rede: quem está chamando, envio pelo número do cliente e a regra de
// prontidão do Vertal Chat. A lógica pura está em core.ts.
import { createClient } from "npm:@supabase/supabase-js@2";
import { channelAdminClient } from "../virtualChat/adminClient.ts";
import { handleFluxosApps } from "../fluxosAppsHandler.ts";
import { negocioReadinessLine, tokenStateOf, WHATSAPP_NEGOCIO_APP, whatsappNegocioAllowed, whatsappNegocioFlagOn } from "./core.ts";
import { hookByUser, type HookRow } from "./store.ts";
import { flagEnv as env, primeDbFlags } from "../vertalFlags/db.ts"; // VERTAL_FLAGS: chave do Supabase ou tabela vertal_flags

export interface CallerUser { id: string; email: string | null }

/** Usuário do JWT (ou null). Não lança. */
export async function callerUser(req: Request): Promise<CallerUser | null> {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return null;
  try {
    const client = createClient(env("SUPABASE_URL")!, env("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: authHeader } } });
    const { data: { user }, error } = await client.auth.getUser();
    if (error || !user) return null;
    return { id: user.id, email: user.email ?? null };
  } catch {
    return null;
  }
}

/** Flag ligada para a conta E webhook salvo → a caixa e o envio de WhatsApp são os do próprio cliente. */
export async function negocioCaller(req: Request): Promise<{ user: CallerUser; hook: HookRow } | null> {
  await primeDbFlags();
  if (!whatsappNegocioFlagOn(env)) return null; // flag desligada: nenhuma chamada a mais
  const user = await callerUser(req);
  if (!user || !whatsappNegocioAllowed(env, user.id)) return null;
  const hook = await hookByUser(channelAdminClient(), user.id);
  return hook ? { user, hook } : null;
}

export type OwnSendResult = { ok: true } | { ok: false; status: number; error: string };

/** Texto livre pelo número do cliente, com o token que ele salvou em Conectores (motor do Vertal Fluxos). Sem créditos. */
export async function sendOwnText(user: CallerUser, to: string, text: string): Promise<OwnSendResult> {
  const res = await handleFluxosApps(user, {
    op: "run", app: WHATSAPP_NEGOCIO_APP, kind: "action", key: "sendText", parameters: { to, body: text },
  });
  if (res.ok) return { ok: true };
  const data = await res.json().catch(() => ({})) as { error?: string };
  if (res.status === 409 || data.error === "not_connected") return { ok: false, status: 503, error: "channel_not_configured" };
  if (res.status === 429) return { ok: false, status: 429, error: "rate_limited" };
  return { ok: false, status: 502, error: "send_failed" };
}

/** Regra do Vertal Chat quando a conversa fala de WhatsApp (só com a flag ligada para a conta; erro → null). */
export async function whatsappNegocioReadinessEdge(user: { id: string }): Promise<string | null> {
  await primeDbFlags();
  if (!whatsappNegocioAllowed(env, user.id)) return null;
  try {
    const admin = channelAdminClient();
    const { data } = await admin.from("fluxos_connections").select("app_key,status").eq("user_id", user.id).eq("app_key", WHATSAPP_NEGOCIO_APP);
    const hook = await hookByUser(admin, user.id);
    return negocioReadinessLine({
      allowed: true,
      token: tokenStateOf((data ?? []) as Array<{ app_key: string; status: string | null }>),
      receiving: !!hook,
      lastEventAt: hook?.last_event_at ?? null,
    });
  } catch (e) {
    console.warn("[whatsapp-negocio] readiness falhou:", e instanceof Error ? e.message : "unknown");
    return null;
  }
}
