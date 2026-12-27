// NEGOCIO_AUTOMACOES · parte com Deno e rede: o que roda quando chega mensagem (WhatsApp ou Telegram) e as operações
// da tela (configurar, Telegram, pedidos de horário). A lógica pura está em core.ts.
import { runGateway } from "../aiGateway.ts";
import { repairAgentJson } from "../chatOrchestrator.ts";
import { deductCredits } from "../creative.ts";
import { decryptSecret, encryptSecret } from "../connectorCrypto.ts";
import { handleFluxosApps } from "../fluxosAppsHandler.ts";
import { storeChannelMessage, lastInboundAt } from "../virtualChat/messageRepo.ts";
import { isFreeformWindowOpen } from "../virtualChat/whatsapp.ts";
import { newHookId } from "../whatsappNegocio/core.ts";
import { sendOwnText } from "../whatsappNegocio/edge.ts";
import { createAgendaEvent, postToChat } from "../../vertal-chat-scheduler/engine.ts";
import { notifyUser } from "../webPush/server.ts"; // WEB_PUSH: aviso no celular (flag VERTAL_WEB_PUSH)
import {
  AUTOMACOES_TABLE, AUTO_LIMITS, autoReplyDecision, autoReplyMessages, BOOKINGS_TABLE, bookingNotice, DEFAULT_SETTINGS, localDay,
  parseAutoReply, sheetRow, sheetRowParameters, TELEGRAM_TABLE, telegramSecret, telegramWebhookUrl,
  type AutomacoesSettings, type NegocioChannel,
} from "./core.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = any;
type User = { id: string; email: string | null };

const env = (k: string) => Deno.env.get(k);
const SETTINGS_COLS = "user_id,auto_reply,instructions,daily_limit,sheet_spreadsheet_id,sheet_worksheet_id,booking,booking_minutes,timezone,day,day_count";

export async function loadAutomacoes(admin: Admin, userId: string): Promise<AutomacoesSettings & { day: string | null; day_count: number }> {
  const { data, error } = await admin.from(AUTOMACOES_TABLE).select(SETTINGS_COLS).eq("user_id", userId).maybeSingle();
  if (error) throw new Error(`automacoes ${error.code ?? "error"}`);
  if (!data) return { ...DEFAULT_SETTINGS, day: null, day_count: 0 };
  return { ...DEFAULT_SETTINGS, ...data, instructions: data.instructions ?? "", day_count: data.day_count ?? 0 };
}

export async function saveAutomacoes(admin: Admin, userId: string, s: AutomacoesSettings): Promise<void> {
  const { error } = await admin.from(AUTOMACOES_TABLE).upsert({ user_id: userId, ...s, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) throw new Error(`automacoes save ${error.code ?? "error"}`);
}

// ─── Envio por canal ─────────────────────────────────────────────────────

interface TelegramBotRow { user_id: string; hook_id: string; bot_id: string; bot_username: string; token_ct: string; token_iv: string; token_tag: string; last_event_at: string | null }

async function telegramToken(row: TelegramBotRow): Promise<string> {
  return await decryptSecret({ ciphertext: row.token_ct, iv: row.token_iv, tag: row.token_tag });
}

async function telegramApi(token: string, method: string, body: Record<string, unknown>): Promise<{ ok: boolean; result?: unknown; description?: string }> {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  return await res.json().catch(() => ({ ok: false })) as { ok: boolean; result?: unknown; description?: string };
}

export async function telegramBotByUser(admin: Admin, userId: string): Promise<TelegramBotRow | null> {
  const { data } = await admin.from(TELEGRAM_TABLE).select("*").eq("user_id", userId).maybeSingle();
  return (data as TelegramBotRow | null) ?? null;
}

export async function telegramBotByHook(admin: Admin, hookId: string): Promise<TelegramBotRow | null> {
  if (!/^[a-f0-9]{32}$/.test(hookId)) return null;
  const { data } = await admin.from(TELEGRAM_TABLE).select("*").eq("hook_id", hookId).maybeSingle();
  return (data as TelegramBotRow | null) ?? null;
}

/** Manda texto pelo canal e guarda na caixa. WhatsApp: só dentro de 24 h (fora disso, template no Vertal Chat). */
export async function sendOnChannel(admin: Admin, user: User, channel: NegocioChannel, contact: string, text: string): Promise<{ ok: boolean; error?: string }> {
  if (channel === "whatsapp") {
    const last = await lastInboundAt(admin, "whatsapp", contact, { userId: user.id });
    if (!isFreeformWindowOpen(last, Date.now())) return { ok: false, error: "outside_window" };
    const r = await sendOwnText(user, contact, text);
    if (!r.ok) return { ok: false, error: r.error };
  } else {
    const bot = await telegramBotByUser(admin, user.id);
    if (!bot) return { ok: false, error: "telegram_not_connected" };
    const r = await telegramApi(await telegramToken(bot), "sendMessage", { chat_id: contact, text: text.slice(0, 4_096) });
    if (!r.ok) return { ok: false, error: "send_failed" };
  }
  await storeChannelMessage(admin, {
    channel, direction: "out", contact_id: contact, display_name: null, message_id: `out:${crypto.randomUUID()}`,
    kind: "text", body: text, occurred_at: new Date().toISOString(), owner_user_id: user.id,
  }).catch(() => undefined);
  return { ok: true };
}

// ─── Quando chega mensagem ───────────────────────────────────────────────

export interface InboundEvent {
  channel: NegocioChannel;
  contact: string;
  displayName: string | null;
  messageId: string;
  kind: string;
  text: string | null;
  receivedAt: number;
}

async function userEmail(admin: Admin, userId: string): Promise<string | null> {
  try {
    const { data } = await admin.auth.admin.getUserById(userId);
    return data?.user?.email ?? null;
  } catch {
    return null;
  }
}

/**
 * Roda as automações para uma mensagem que acabou de chegar (já gravada na caixa). Nunca lança.
 * Ordem: contato novo → Planilha; depois resposta automática (com pedido de horário, se ligado).
 */
export async function onInbound(admin: Admin, userId: string, ev: InboundEvent): Promise<void> {
  try {
    const settings = await loadAutomacoes(admin, userId);
    const user: User = { id: userId, email: await userEmail(admin, userId) };

    // Contato novo = esta é a única mensagem recebida dele nesta caixa.
    const { count: inboundTotal } = await admin.from("virtual_chat_channel_messages").select("id", { count: "exact", head: true })
      .eq("owner_user_id", userId).eq("channel", ev.channel).eq("contact_id", ev.contact).eq("direction", "in");
    if ((inboundTotal ?? 0) <= 1 && settings.sheet_spreadsheet_id && settings.sheet_worksheet_id) {
      const row = sheetRow({ channel: ev.channel, name: ev.displayName, contact: ev.contact, text: ev.text, when: new Date(ev.receivedAt), timezone: settings.timezone });
      const res = await handleFluxosApps(user, {
        op: "run", app: "google-sheets", kind: "action", key: "createSpreadsheetRow",
        parameters: sheetRowParameters(settings.sheet_spreadsheet_id, settings.sheet_worksheet_id, row),
      });
      if (!res.ok) console.warn(`[automacoes] planilha falhou: status=${res.status}`);
    }

    const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
    const { count: lastHour } = await admin.from("virtual_chat_channel_messages").select("id", { count: "exact", head: true })
      .eq("owner_user_id", userId).eq("channel", ev.channel).eq("contact_id", ev.contact).eq("direction", "in").gte("occurred_at", hourAgo);
    const today = localDay(new Date(), settings.timezone);
    const usedToday = settings.day === today ? settings.day_count : 0;
    const decision = autoReplyDecision({ settings, kind: ev.kind, text: ev.text, usedToday, inboundLastHour: lastHour ?? 0 });
    if (!decision.reply) return;

    // Limite diário no banco (atômico) e 1 crédito por resposta (idempotente por mensagem).
    const { data: took } = await admin.rpc("negocio_auto_reply_take", { p_user: userId, p_day: today, p_limit: settings.daily_limit });
    if (took !== true) return;
    const charge = await deductCredits(userId, AUTO_LIMITS.creditsPerReply, "automacao_resposta",
      { channel: ev.channel }, user.email, `auto-reply:${ev.channel}:${ev.messageId}`, { rateLimit: false });
    if (!charge.ok) return;

    const { data: hist } = await admin.from("virtual_chat_channel_messages").select("direction,body,occurred_at")
      .eq("owner_user_id", userId).eq("channel", ev.channel).eq("contact_id", ev.contact)
      .order("occurred_at", { ascending: false }).limit(AUTO_LIMITS.historyMessages);
    const history = ((hist ?? []) as Array<{ direction: "in" | "out"; body: string | null }>).reverse();
    const now = new Date();
    const gw = await runGateway({
      messages: autoReplyMessages({ settings, channel: ev.channel, contactName: ev.displayName, history, now }),
      kind: "chat", tier: "flash", json: true, temperature: 0.3, maxTokens: 700, noCache: true,
    });
    const parsed = parseAutoReply(repairAgentJson(gw.content)?.value ?? null, settings, now);
    if (!parsed) return;
    const sent = await sendOnChannel(admin, user, ev.channel, ev.contact, parsed.reply);
    if (!sent.ok) {
      console.warn(`[automacoes] resposta não saiu: ${sent.error}`);
      return;
    }
    if (parsed.booking) {
      const { data: bk } = await admin.from(BOOKINGS_TABLE).insert({
        user_id: userId, channel: ev.channel, contact_id: ev.contact, display_name: ev.displayName,
        starts_at: parsed.booking.start, ends_at: parsed.booking.end, title: parsed.booking.title, request_text: (ev.text ?? "").slice(0, 1_000),
      }).select("id").single();
      if (bk) {
        const when = new Intl.DateTimeFormat("pt-BR", { timeZone: settings.timezone, dateStyle: "full", timeStyle: "short" }).format(new Date(parsed.booking.start));
        await postToChat(admin, { user_id: userId, conversation_id: null },
          `📅 Pedido de horário pelo ${ev.channel === "whatsapp" ? "WhatsApp" : "Telegram"}: ${ev.displayName ?? ev.contact} quer ${when} (${parsed.booking.title}). Confirme ou recuse em Conectores → WhatsApp → Automações.`);
        // WEB_PUSH: o pedido de horário espera o dono confirmar.
        await notifyUser(admin, userId, {
          kind: "messages", title: "📅 Pedido de horário", body: `${ev.displayName ?? "Um contato"} quer ${when}. Confirme ou recuse no Vertal.`,
          url: "/connectors", tag: `booking:${bk.id}`,
        });
      }
    }
  } catch (e) {
    console.error(`[automacoes] onInbound: ${e instanceof Error ? e.message : "unknown"}`);
  }
}

// ─── Pedidos de horário ──────────────────────────────────────────────────

export async function listBookings(admin: Admin, userId: string) {
  const { data, error } = await admin.from(BOOKINGS_TABLE)
    .select("id,channel,contact_id,display_name,starts_at,ends_at,title,request_text,status,created_at")
    .eq("user_id", userId).order("created_at", { ascending: false }).limit(30);
  if (error) throw new Error(`bookings ${error.code ?? "error"}`);
  return data ?? [];
}

/** O dono confirma (evento na agenda + aviso ao cliente) ou recusa (aviso ao cliente). */
export async function decideBooking(admin: Admin, user: User, id: string, decision: "confirmed" | "declined"):
  Promise<{ ok: true; notified: boolean; agenda: "google" | "vertal" | null } | { ok: false; error: string }> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "invalid_input" };
  const { data: bk } = await admin.from(BOOKINGS_TABLE).select("*").eq("id", id).eq("user_id", user.id).maybeSingle();
  if (!bk) return { ok: false, error: "not_found" };
  if (bk.status !== "pending") return { ok: false, error: "already_decided" };
  const settings = await loadAutomacoes(admin, user.id);
  let agenda: "google" | "vertal" | null = null;
  let agendaId: string | null = null;
  if (decision === "confirmed") {
    const ev = await createAgendaEvent(admin, user, null, {
      title: `${bk.title} · ${bk.display_name ?? bk.contact_id}`, start: bk.starts_at, end: bk.ends_at,
      notes: `Pedido pelo ${bk.channel === "whatsapp" ? "WhatsApp" : "Telegram"} (${bk.contact_id}): ${bk.request_text ?? ""}`.slice(0, 1_500),
      remind_before_min: 30,
    }, settings.timezone);
    agenda = ev?.provider === "google" ? "google" : "vertal";
    agendaId = ev?.id ?? null;
  }
  await admin.from(BOOKINGS_TABLE).update({ status: decision, decided_at: new Date().toISOString(), agenda_event_id: agendaId }).eq("id", id);
  const sent = await sendOnChannel(admin, user, bk.channel, bk.contact_id, bookingNotice(decision, bk.starts_at, settings.timezone));
  return { ok: true, notified: sent.ok, agenda };
}

// ─── Telegram: ligar e desligar o bot ────────────────────────────────────

export async function connectTelegram(admin: Admin, userId: string, token: string): Promise<{ ok: true; username: string } | { ok: false; error: string }> {
  const me = await telegramApi(token, "getMe", {});
  const bot = me.result as { id?: number; username?: string; is_bot?: boolean } | undefined;
  if (!me.ok || !bot?.is_bot || !bot.id) return { ok: false, error: "telegram_token_invalid" };
  const current = await telegramBotByUser(admin, userId);
  const hookId = current?.hook_id ?? newHookId();
  const secret = await telegramSecret(hookId, env("CONNECTOR_ENC_KEY") ?? "");
  const hook = await telegramApi(token, "setWebhook", {
    url: telegramWebhookUrl(env("SUPABASE_URL") ?? "", hookId), secret_token: secret, allowed_updates: ["message"], drop_pending_updates: true,
  });
  if (!hook.ok) return { ok: false, error: "telegram_webhook_failed" };
  const enc = await encryptSecret(token);
  const { error } = await admin.from(TELEGRAM_TABLE).upsert({
    user_id: userId, hook_id: hookId, bot_id: String(bot.id), bot_username: bot.username ?? "",
    token_ct: enc.ciphertext, token_iv: enc.iv, token_tag: enc.tag, updated_at: new Date().toISOString(),
  }, { onConflict: "user_id" });
  if (error) return { ok: false, error: "internal" };
  return { ok: true, username: bot.username ?? "" };
}

export async function disconnectTelegram(admin: Admin, userId: string): Promise<void> {
  const bot = await telegramBotByUser(admin, userId);
  if (!bot) return;
  try { await telegramApi(await telegramToken(bot), "deleteWebhook", {}); } catch { /* segue: o registro sai mesmo assim */ }
  await admin.from(TELEGRAM_TABLE).delete().eq("user_id", userId);
}
