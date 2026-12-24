// WHATSAPP_NEGOCIO · "Receber mensagens no Vertal Chat" (Conectores → WhatsApp). Ver docs/WHATSAPP-NEGOCIO.md.
//
// POST { op: "status" }                                   → flag, conexão do token, webhook (endereço + token de verificação)
// POST { op: "save", phoneNumberId, appSecret }           → liga/troca o webhook do número do cliente
// POST { op: "remove" }                                   → desliga o webhook (as mensagens já gravadas ficam)
// Fora da flag (VERTAL_WHATSAPP_NEGOCIO + _USER_IDS) → 404 not_enabled. O App Secret nunca volta para o navegador.
// NEGOCIO_AUTOMACOES (flag VERTAL_AUTOMACOES + _USER_IDS): automacoes_status | automacoes_save | telegram_connect |
// telegram_disconnect | booking_decide. O token do bot do Telegram nunca volta para o navegador.
import { callerUser } from "../_shared/whatsappNegocio/edge.ts";
import { channelAdminClient } from "../_shared/virtualChat/adminClient.ts";
import { encryptionReady } from "../_shared/connectorCrypto.ts";
import {
  deriveVerifyToken, tokenStateOf, validateHookInput, WHATSAPP_NEGOCIO_APP, webhookUrl, whatsappNegocioAllowed,
} from "../_shared/whatsappNegocio/core.ts";
import { hookByUser, removeHook, saveHook, type HookRow } from "../_shared/whatsappNegocio/store.ts";
import { automacoesAllowed, TELEGRAM_TOKEN_RE, validateSettings } from "../_shared/negocioAutomacoes/core.ts"; // NEGOCIO_AUTOMACOES
import { flagEnvReady } from "../_shared/vertalFlags/db.ts"; // VERTAL_FLAGS
import { connectTelegram, decideBooking, disconnectTelegram, listBookings, loadAutomacoes, saveAutomacoes, telegramBotByUser } from "../_shared/negocioAutomacoes/server.ts"; // NEGOCIO_AUTOMACOES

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
  const envGet = await flagEnvReady(); // VERTAL_FLAGS: chave do Supabase ou tabela vertal_flags
  const waOn = whatsappNegocioAllowed(envGet, user.id);
  const autoOn = automacoesAllowed(envGet, user.id); // NEGOCIO_AUTOMACOES
  if (!waOn && !autoOn) return json(404, { error: "not_enabled" });
  if (!encryptionReady()) return json(503, { error: "encryption_not_configured" });

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) ?? {};
  } catch {
    body = {};
  }

  try {
    const admin = channelAdminClient();
    if (typeof body.op === "string" && /^(automacoes_|telegram_|booking_)/.test(body.op)) {
      if (!autoOn) return json(404, { error: "not_enabled" });
      return await automacoesOp(admin, { id: user.id, email: user.email }, body);
    }
    if (!waOn) return json(404, { error: "not_enabled" });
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

// NEGOCIO_AUTOMACOES: configuração das automações, bot do Telegram e pedidos de horário.
// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function automacoesOp(admin: any, user: { id: string; email: string | null }, body: Record<string, unknown>): Promise<Response> {
  if (body.op === "automacoes_status") {
    const settings = await loadAutomacoes(admin, user.id);
    const bot = await telegramBotByUser(admin, user.id);
    const { data: conns } = await admin.from("fluxos_connections").select("app_key,status").eq("user_id", user.id)
      .in("app_key", ["google-sheets", "instagram", "facebook", "whatsapp-cloud"]);
    const { day: _d, day_count, ...rest } = settings;
    return json(200, {
      ok: true,
      settings: rest,
      usedToday: _d === new Intl.DateTimeFormat("en-CA", { timeZone: settings.timezone }).format(new Date()) ? day_count : 0,
      telegram: bot ? { username: bot.bot_username, lastEventAt: bot.last_event_at } : null,
      connections: conns ?? [],
      bookings: await listBookings(admin, user.id),
    });
  }
  if (body.op === "automacoes_save") {
    const current = await loadAutomacoes(admin, user.id);
    const v = validateSettings(body.settings, current);
    if (!v.ok) return json(400, { error: "invalid_input", fields: v.errors });
    await saveAutomacoes(admin, user.id, v.value);
    return json(200, { ok: true, settings: v.value });
  }
  if (body.op === "telegram_connect") {
    const token = typeof body.token === "string" ? body.token.trim() : "";
    if (!TELEGRAM_TOKEN_RE.test(token)) return json(400, { error: "invalid_input", fields: ["token"] });
    const r = await connectTelegram(admin, user.id, token);
    return r.ok ? json(200, { ok: true, telegram: { username: r.username, lastEventAt: null } }) : json(400, { error: r.error });
  }
  if (body.op === "telegram_disconnect") {
    await disconnectTelegram(admin, user.id);
    return json(200, { ok: true, telegram: null });
  }
  if (body.op === "booking_decide") {
    const decision = body.decision === "confirmed" ? "confirmed" : body.decision === "declined" ? "declined" : null;
    if (!decision || typeof body.id !== "string") return json(400, { error: "invalid_input" });
    const r = await decideBooking(admin, user, body.id, decision);
    return r.ok ? json(200, r) : json(r.error === "not_found" ? 404 : 409, { error: r.error });
  }
  return json(400, { error: "invalid_input" });
}
