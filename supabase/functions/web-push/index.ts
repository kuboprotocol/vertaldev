// WEB_PUSH · notificação por push do vertal.dev (Perfil → Notificações no celular). Ver docs/PUSH-VERTAL-DEV.md.
//
// POST { op: "status" }                         → { enabled, publicKey, devices, settings }  (enabled=false fora da flag)
// POST { op: "subscribe", subscription, label? } → grava este aparelho (PushSubscription.toJSON())
// POST { op: "unsubscribe", endpoint }           → apaga este aparelho
// POST { op: "settings", settings }              → liga/desliga os tipos de aviso
// POST { op: "test" }                            → manda um aviso de teste para os aparelhos da própria pessoa
// Flag VERTAL_WEB_PUSH=on + VERTAL_WEB_PUSH_USER_IDS (chave do Supabase ou tabela vertal_flags). Desligado por padrão.
import { callerUser } from "../_shared/whatsappNegocio/edge.ts";
import { channelAdminClient } from "../_shared/virtualChat/adminClient.ts";
import { normalizeSettings, parseSubscription, WEB_PUSH_LIMITS, WEB_PUSH_SETTINGS_TABLE, WEB_PUSH_SUBS_TABLE } from "../_shared/webPush/core.ts";
import { loadPushSettings, notifyUser, serverVapid, webPushReady } from "../_shared/webPush/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  const user = await callerUser(req);
  if (!user) return json(401, { error: "unauthorized" });

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) ?? {};
  } catch {
    body = {};
  }

  // Fora da flag a tela nem aparece: status responde enabled=false (sem erro), o resto 404.
  if (!(await webPushReady(user.id))) return body.op === "status" ? json(200, { ok: true, enabled: false }) : json(404, { error: "not_enabled" });

  try {
    const admin = channelAdminClient();
    const vapid = await serverVapid();
    if (!vapid) return json(503, { error: "not_configured" });

    if (body.op === "status") {
      const { count } = await admin.from(WEB_PUSH_SUBS_TABLE).select("id", { count: "exact", head: true }).eq("user_id", user.id);
      return json(200, { ok: true, enabled: true, publicKey: vapid.pair.publicKey, devices: count ?? 0, settings: await loadPushSettings(admin, user.id) });
    }

    if (body.op === "subscribe") {
      const sub = parseSubscription(body.subscription);
      if (!sub) return json(400, { error: "bad_subscription" });
      const label = typeof body.label === "string" ? body.label.replace(/[^\p{L}\p{N} .,()/_-]/gu, "").slice(0, 80) : null;
      // O mesmo endereço não pode ficar com outra conta (aparelho emprestado / troca de login).
      await admin.from(WEB_PUSH_SUBS_TABLE).delete().eq("endpoint", sub.endpoint).neq("user_id", user.id);
      const { error } = await admin.from(WEB_PUSH_SUBS_TABLE).upsert(
        { user_id: user.id, endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth, label, public_key: vapid.pair.publicKey, fail_count: 0 },
        { onConflict: "endpoint" },
      );
      if (error) return json(500, { error: "save_failed" });
      // No máximo 10 aparelhos por conta: os mais antigos saem.
      const { data: rows } = await admin.from(WEB_PUSH_SUBS_TABLE).select("id").eq("user_id", user.id).order("created_at", { ascending: false });
      const extra = ((rows ?? []) as Array<{ id: string }>).slice(WEB_PUSH_LIMITS.maxSubsPerUser).map((r) => r.id);
      if (extra.length) await admin.from(WEB_PUSH_SUBS_TABLE).delete().in("id", extra);
      return json(200, { ok: true });
    }

    if (body.op === "unsubscribe") {
      const endpoint = typeof body.endpoint === "string" ? body.endpoint : "";
      if (endpoint) await admin.from(WEB_PUSH_SUBS_TABLE).delete().eq("user_id", user.id).eq("endpoint", endpoint);
      return json(200, { ok: true });
    }

    if (body.op === "settings") {
      const current = await loadPushSettings(admin, user.id);
      const next = normalizeSettings({ ...current, ...(body.settings && typeof body.settings === "object" ? body.settings : {}) });
      const { error } = await admin.from(WEB_PUSH_SETTINGS_TABLE).upsert({ user_id: user.id, ...next, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
      if (error) return json(500, { error: "save_failed" });
      return json(200, { ok: true, settings: next });
    }

    if (body.op === "test") {
      const r = await notifyUser(admin, user.id, {
        kind: "chat_tasks",
        title: "Vertal Dev",
        body: "Pronto! Os avisos do Vertal chegam neste aparelho.",
        url: "/profile#notificacoes",
        tag: "vertal-test",
      }, { force: true });
      return json(200, { ok: r.sent > 0, ...r });
    }

    return json(400, { error: "unknown_op" });
  } catch (e) {
    console.error(`[web-push] ${e instanceof Error ? e.message : "unknown"}`);
    return json(500, { error: "internal" });
  }
});
