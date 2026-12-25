// WHATSAPP_NEGOCIO · webhook do número do PRÓPRIO cliente (WhatsApp Business Cloud API da Meta). Ver docs/WHATSAPP-NEGOCIO.md.
//
// Endereço: /functions/v1/whatsapp-negocio-webhook?h=<hook_id> (o cliente cola na Meta, com o token de verificação).
// GET  → handshake (hub.challenge) com o token derivado do hook_id.
// POST → valida X-Hub-Signature-256 com o App Secret do cliente, guarda só as mensagens do número dele na caixa
//        (virtual_chat_channel_messages.owner_user_id) e responde 200 logo. Sem as automações ligadas, não responde
//        sozinho: quem responde é o Vertal Chat, com a aprovação do cliente no cartão. Com NEGOCIO_AUTOMACOES ligada e
//        a resposta automática ligada pelo dono, responde sozinho (limite diário, 1 crédito por resposta).
// Flag desligada para a conta (VERTAL_WHATSAPP_NEGOCIO + _USER_IDS) → 404. verify_jwt = false (a Meta não manda JWT).
import { parseWhatsAppWebhook, verifyWhatsAppSignature, verifyWhatsAppSubscription } from "../_shared/virtualChat/whatsapp.ts";
import { storeChannelMessage } from "../_shared/virtualChat/messageRepo.ts";
import { channelAdminClient } from "../_shared/virtualChat/adminClient.ts";
import { deriveVerifyToken, onlyPhone, whatsappNegocioAllowed } from "../_shared/whatsappNegocio/core.ts";
import { hookAppSecret, hookById, touchHook } from "../_shared/whatsappNegocio/store.ts";
import { automacoesAllowed } from "../_shared/negocioAutomacoes/core.ts"; // NEGOCIO_AUTOMACOES
import { onInbound } from "../_shared/negocioAutomacoes/server.ts"; // NEGOCIO_AUTOMACOES
import { flagEnv as env, primeDbFlags } from "../_shared/vertalFlags/db.ts"; // VERTAL_FLAGS: chave do Supabase ou tabela vertal_flags
import { notifyInbound } from "../_shared/webPush/server.ts"; // WEB_PUSH: aviso no celular (flag VERTAL_WEB_PUSH)

Deno.serve(async (req) => {
  const url = new URL(req.url);
  const hookId = url.searchParams.get("h") ?? "";
  const admin = channelAdminClient();
  await primeDbFlags(); // VERTAL_FLAGS

  let hook;
  try {
    hook = await hookById(admin, hookId);
  } catch (e) {
    console.error(`whatsapp-negocio-webhook lookup: ${e instanceof Error ? e.message : "unknown"}`);
    return new Response("unavailable", { status: 503 });
  }
  if (!hook || !whatsappNegocioAllowed(env, hook.user_id)) return new Response("not found", { status: 404 });

  if (req.method === "GET") {
    const expected = await deriveVerifyToken(hook.hook_id, env("CONNECTOR_ENC_KEY") ?? "").catch(() => "");
    const challenge = verifyWhatsAppSubscription(Object.fromEntries(url.searchParams.entries()), expected);
    if (challenge === null) return new Response("forbidden", { status: 403 });
    return new Response(challenge, { status: 200 });
  }
  if (req.method !== "POST") return new Response("method not allowed", { status: 405 });

  const raw = await req.text();
  const secret = await hookAppSecret(hook).catch(() => "");
  if (!(await verifyWhatsAppSignature(raw, req.headers.get("x-hub-signature-256"), secret))) {
    return new Response("invalid signature", { status: 401 });
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("bad json", { status: 400 });
  }

  const messages = parseWhatsAppWebhook(onlyPhone(body, hook.phone_number_id));
  const work = (async () => {
    for (const m of messages) {
      try {
        const fresh = await storeChannelMessage(admin, {
          channel: "whatsapp",
          direction: "in",
          contact_id: m.externalUserId,
          display_name: m.displayName,
          message_id: m.messageId,
          kind: m.kind === "text" || m.kind === "image" || m.kind === "document" ? m.kind : "other",
          body: m.text,
          occurred_at: new Date(m.receivedAt).toISOString(),
          owner_user_id: hook.user_id,
        });
        // WEB_PUSH: avisa o dono no celular (só mensagem nova; reenvio da Meta não avisa de novo).
        if (fresh) await notifyInbound(admin, hook.user_id, { channel: "whatsapp", displayName: m.displayName, contact: m.externalUserId, text: m.text });
        // NEGOCIO_AUTOMACOES: planilha, resposta automática e pedido de horário (flag própria; reenvio da Meta não roda de novo).
        if (fresh && automacoesAllowed(env, hook.user_id)) {
          await onInbound(admin, hook.user_id, {
            channel: "whatsapp", contact: m.externalUserId, displayName: m.displayName, messageId: m.messageId,
            kind: m.kind, text: m.text, receivedAt: m.receivedAt,
          });
        }
      } catch (e) {
        // Sem corpo nos logs: pode ter dado do cliente.
        console.error(`whatsapp-negocio-webhook store: ${e instanceof Error ? e.message : "unknown"}`);
      }
    }
    await touchHook(admin, hook.hook_id).catch(() => undefined);
  })();

  const edgeRuntime = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (edgeRuntime?.waitUntil) edgeRuntime.waitUntil(work);
  else await work;
  return new Response("ok", { status: 200 });
});
