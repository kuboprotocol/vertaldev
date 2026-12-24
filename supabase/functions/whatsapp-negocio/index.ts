// WHATSAPP_NEGOCIO · "Receber mensagens no Vertal Chat" (Conectores → WhatsApp). Ver docs/WHATSAPP-NEGOCIO.md.
//
// POST { op: "status" }                                   → flag, conexão do token, webhook (endereço + token de verificação)
// POST { op: "save", phoneNumberId, appSecret }           → liga/troca o webhook do número do cliente
// POST { op: "remove" }                                   → desliga o webhook (as mensagens já gravadas ficam)
// Fora da flag (VERTAL_WHATSAPP_NEGOCIO + _USER_IDS) → 404 not_enabled. O App Secret nunca volta para o navegador.
import { callerUser } from "../_shared/whatsappNegocio/edge.ts";
import { channelAdminClient } from "../_shared/virtualChat/adminClient.ts";
import { encryptionReady } from "../_shared/connectorCrypto.ts";
import {
  deriveVerifyToken, tokenStateOf, validateHookInput, WHATSAPP_NEGOCIO_APP, webhookUrl, whatsappNegocioAllowed,
} from "../_shared/whatsappNegocio/core.ts";
import { hookByUser, removeHook, saveHook, type HookRow } from "../_shared/whatsappNegocio/store.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } });

async function hookView(row: HookRow | null) {
  if (!row) return null;
  return {
    webhookUrl: webhookUrl(Deno.env.get("SUPABASE_URL") ?? "", row.hook_id),
    verifyToken: await deriveVerifyToken(row.hook_id, Deno.env.get("CONNECTOR_ENC_KEY") ?? ""),
    phoneNumberId: row.phone_number_id,
    lastEventAt: row.last_event_at,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  const user = await callerUser(req);
  if (!user) return json(401, { error: "unauthorized" });
  if (!whatsappNegocioAllowed((k) => Deno.env.get(k), user.id)) return json(404, { error: "not_enabled" });
  if (!encryptionReady()) return json(503, { error: "encryption_not_configured" });

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) ?? {};
  } catch {
    body = {};
  }

  try {
    const admin = channelAdminClient();
    if (body.op === "status") {
      const { data } = await admin.from("fluxos_connections").select("app_key,status").eq("user_id", user.id).eq("app_key", WHATSAPP_NEGOCIO_APP);
      return json(200, {
        ok: true,
        token: tokenStateOf((data ?? []) as Array<{ app_key: string; status: string | null }>),
        hook: await hookView(await hookByUser(admin, user.id)),
      });
    }
    if (body.op === "save") {
      const v = validateHookInput(body);
      if (!v.ok) return json(400, { error: "invalid_input", fields: v.errors });
      const row = await saveHook(admin, user.id, v.value.phoneNumberId, v.value.appSecret);
      return json(200, { ok: true, hook: await hookView(row) });
    }
    if (body.op === "remove") {
      await removeHook(admin, user.id);
      return json(200, { ok: true, hook: null });
    }
    return json(400, { error: "invalid_input" });
  } catch (e) {
    console.error(`whatsapp-negocio error: ${e instanceof Error ? e.message : "unknown"}`);
    return json(500, { error: "internal" });
  }
});
