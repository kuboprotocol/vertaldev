// NEGOCIO_AUTOMACOES · webhook do bot do Telegram do PRÓPRIO cliente (Telegram Bot API). Ver docs/AUTOMACOES-NEGOCIO.md.
//
// Endereço: /functions/v1/telegram-negocio-webhook?h=<hook_id> (o Vertal registra com setWebhook ao conectar o bot).
// Confere X-Telegram-Bot-Api-Secret-Token (derivado do hook_id), guarda a mensagem na caixa do dono e roda as
// automações dele (planilha, resposta automática, pedido de horário). Responde 200 logo para o Telegram não reenviar.
// Flag desligada para a conta (VERTAL_AUTOMACOES + _USER_IDS) → 404. verify_jwt = false (o Telegram não manda JWT).
import { storeChannelMessage } from "../_shared/virtualChat/messageRepo.ts";
import { channelAdminClient } from "../_shared/virtualChat/adminClient.ts";
import { automacoesAllowed, parseTelegram, sameSecret, telegramSecret } from "../_shared/negocioAutomacoes/core.ts";
import { onInbound, telegramBotByHook } from "../_shared/negocioAutomacoes/server.ts";
import { flagEnv as env, primeDbFlags } from "../_shared/vertalFlags/db.ts"; // VERTAL_FLAGS: chave do Supabase ou tabela vertal_flags
import { notifyInbound } from "../_shared/webPush/server.ts"; // WEB_PUSH: aviso no celular (flag VERTAL_WEB_PUSH)

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });
  const hookId = new URL(req.url).searchParams.get("h") ?? "";
  const admin = channelAdminClient();
  await primeDbFlags(); // VERTAL_FLAGS
  const bot = await telegramBotByHook(admin, hookId).catch(() => null);
  if (!bot || !automacoesAllowed(env, bot.user_id)) return new Response("not found", { status: 404 });

  const expected = await telegramSecret(bot.hook_id, env("CONNECTOR_ENC_KEY") ?? "").catch(() => "");
  if (!sameSecret(req.headers.get("x-telegram-bot-api-secret-token"), expected)) return new Response("forbidden", { status: 403 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return new Response("bad json", { status: 400 });
  }
  const msg = parseTelegram(body);
  if (!msg) return new Response("ok", { status: 200 });

  const work = (async () => {
    try {
      const fresh = await storeChannelMessage(admin, {
        channel: "telegram",
        direction: "in",
        contact_id: msg.chatId,
        display_name: msg.displayName,
        // Id da mensagem só é único dentro do chat: junta bot e chat para não colidir na caixa.
        message_id: `${bot.bot_id}:${msg.chatId}:${msg.messageId}`,
        kind: msg.kind,
        body: msg.text,
        occurred_at: new Date(msg.receivedAt).toISOString(),
        owner_user_id: bot.user_id,
      });
      await admin.from("telegram_negocio_bots").update({ last_event_at: new Date().toISOString() }).eq("hook_id", bot.hook_id);
      // WEB_PUSH: avisa o dono no celular (só mensagem nova).
      if (fresh) await notifyInbound(admin, bot.user_id, { channel: "telegram", displayName: msg.displayName, contact: String(msg.chatId), text: msg.text });
      if (fresh) {
        await onInbound(admin, bot.user_id, {
          channel: "telegram", contact: msg.chatId, displayName: msg.displayName,
          messageId: `${bot.bot_id}:${msg.chatId}:${msg.messageId}`, kind: msg.kind, text: msg.text, receivedAt: msg.receivedAt,
        });
      }
    } catch (e) {
      console.error(`telegram-negocio-webhook: ${e instanceof Error ? e.message : "unknown"}`);
    }
  })();
  const edgeRuntime = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (edgeRuntime?.waitUntil) edgeRuntime.waitUntil(work);
  else await work;
  return new Response("ok", { status: 200 });
});
