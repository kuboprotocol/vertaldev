// WEB_PUSH · partes com Deno e rede: chave VAPID do servidor e "avisar a pessoa" (notifyUser).
// A lógica pura está em core.ts. Ver docs/PUSH-VERTAL-DEV.md.
import { parseEncKey } from "../encKey.ts";
import { flagEnv, primeDbFlags } from "../vertalFlags/db.ts"; // VERTAL_FLAGS
import {
  buildPayload, DEFAULT_VAPID_SUBJECT, inboundMessage, kindEnabled, normalizeSettings, type PushMessage, type PushSettings, type PushSub,
  resolveVapid, sendToSubscription, type VapidPair, vapidSigningKey, WEB_PUSH_LIMITS, WEB_PUSH_SETTINGS_TABLE, WEB_PUSH_SUBS_TABLE,
  webPushAllowed, webPushFlagOn,
} from "./core.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = any;

let vapidCache: { pair: VapidPair; key: CryptoKey } | null = null;

/** Chave VAPID deste servidor (cache por instância). null = sem CONNECTOR_ENC_KEY e sem chaves próprias. */
export async function serverVapid(): Promise<{ pair: VapidPair; key: CryptoKey } | null> {
  if (vapidCache) return vapidCache;
  const pair = await resolveVapid((k) => Deno.env.get(k), parseEncKey(Deno.env.get("CONNECTOR_ENC_KEY")));
  if (!pair) return null;
  vapidCache = { pair, key: await vapidSigningKey(pair) };
  return vapidCache;
}

export async function loadPushSettings(admin: Admin, userId: string): Promise<PushSettings> {
  const { data } = await admin.from(WEB_PUSH_SETTINGS_TABLE).select("reminders,chat_tasks,messages,builds,show_preview").eq("user_id", userId).maybeSingle();
  return normalizeSettings(data);
}

/** A conta está liberada para push agora? (lê a tabela vertal_flags com cache de 30 s) */
export async function webPushReady(userId: string): Promise<boolean> {
  await primeDbFlags();
  return webPushAllowed(flagEnv, userId);
}

export interface NotifyResult {
  sent: number;
  failed: number;
  removed: number;
  skipped?: "flag" | "kind" | "no_devices" | "no_key" | "bad_message";
}

interface SubRow extends PushSub {
  id: string;
  fail_count: number | null;
}

/**
 * Avisa a pessoa em todos os aparelhos que ela ligou (Web Push). Nunca lança e nunca atrasa quem chamou por erro:
 * sem flag, tipo desligado ou nenhum aparelho → não faz nada. Assinaturas que o serviço de push diz que acabaram
 * (404/410) ou que falharam 5 vezes seguidas são apagadas. Cada envio entra em push_deliveries (sem o texto da mensagem).
 */
export async function notifyUser(admin: Admin, userId: string, msg: PushMessage, opts: { force?: boolean; fetcher?: typeof fetch } = {}): Promise<NotifyResult> {
  const empty: NotifyResult = { sent: 0, failed: 0, removed: 0 };
  try {
    await primeDbFlags();
    if (!webPushFlagOn(flagEnv) || !webPushAllowed(flagEnv, userId)) return { ...empty, skipped: "flag" };
    if (!opts.force) {
      const settings = await loadPushSettings(admin, userId);
      if (!kindEnabled(settings, msg.kind)) return { ...empty, skipped: "kind" };
    }
    const payload = buildPayload(msg);
    if (!payload) return { ...empty, skipped: "bad_message" };
    const { data } = await admin.from(WEB_PUSH_SUBS_TABLE).select("id,endpoint,p256dh,auth,fail_count").eq("user_id", userId)
      .order("created_at", { ascending: false }).limit(WEB_PUSH_LIMITS.maxSubsPerUser);
    const subs = (data ?? []) as SubRow[];
    if (!subs.length) return { ...empty, skipped: "no_devices" };
    const vapid = await serverVapid();
    if (!vapid) return { ...empty, skipped: "no_key" };
    const subject = Deno.env.get("VERTAL_WEB_PUSH_VAPID_SUBJECT") || DEFAULT_VAPID_SUBJECT;

    const results = await Promise.all(subs.map((s) => sendToSubscription(s, payload, { publicKey: vapid.pair.publicKey, key: vapid.key, subject }, opts.fetcher)));
    const out: NotifyResult = { ...empty };
    const nowIso = new Date().toISOString();
    for (let i = 0; i < subs.length; i++) {
      const s = subs[i];
      const r = results[i];
      if (r.outcome === "sent") {
        out.sent++;
        await admin.from(WEB_PUSH_SUBS_TABLE).update({ last_ok_at: nowIso, fail_count: 0 }).eq("id", s.id);
      } else if (r.outcome === "gone" || (s.fail_count ?? 0) + 1 >= WEB_PUSH_LIMITS.maxFails) {
        out.removed++;
        await admin.from(WEB_PUSH_SUBS_TABLE).delete().eq("id", s.id);
      } else {
        out.failed++;
        await admin.from(WEB_PUSH_SUBS_TABLE).update({ fail_count: (s.fail_count ?? 0) + 1 }).eq("id", s.id);
      }
    }
    await admin.from("push_deliveries").insert({
      user_id: userId,
      kind: `web_${msg.kind}`,
      title: payload.title,
      body: msg.kind === "messages" ? "" : payload.body, // mensagem de cliente não fica no registro
      status: out.sent > 0 ? "delivered" : "failed",
      metadata: { channel: "web", sent: out.sent, failed: out.failed, removed: out.removed, statuses: results.map((r) => r.status) },
    }).then(() => undefined, () => undefined);
    return out;
  } catch (e) {
    console.warn(`[web-push] notifyUser: ${e instanceof Error ? e.message : "unknown"}`);
    return empty;
  }
}

/** Mensagem nova do WhatsApp/Telegram do cliente → aviso (texto só com "Mostrar o texto das mensagens"). Nunca lança. */
export async function notifyInbound(admin: Admin, userId: string, ev: { channel: "whatsapp" | "telegram"; displayName: string | null; contact: string; text: string | null }): Promise<void> {
  try {
    if (!(await webPushReady(userId))) return;
    const settings = await loadPushSettings(admin, userId);
    if (!settings.messages) return;
    await notifyUser(admin, userId, inboundMessage({ ...ev, showPreview: settings.show_preview }));
  } catch {
    /* melhor esforço */
  }
}
