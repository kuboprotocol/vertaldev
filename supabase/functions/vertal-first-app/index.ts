// vertal-first-app: quando a pessoa cria o PRIMEIRO app no Vertal Dev, manda UMA mensagem para a caixa do
// Vertal.dev (/emails) e UM e-mail para o e-mail do cadastro. Uma vez por pessoa, para sempre
// (tabela vertal_first_app_notices). Chamada pelo gatilho projects_vertal_first_app (pg_net).
// Liga/desliga e lista de contas: public.vertal_ecosystem_config, chave 'first_app_notice'. Docs: docs/VERTAL-ID.md
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { appNameFrom, buildFirstAppNotice, pickLang } from "../_shared/firstAppNotice.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GITHUB_CONNECT_URL = "https://vertal.dev/connectors/github";

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

const listHas = (list: unknown, email: string) =>
  Array.isArray(list) && (list.includes("*") || list.map((x) => String(x).toLowerCase()).includes(email));

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  const db = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });

  const { data: cfgRows, error: cfgErr } = await db.rpc("get_first_app_notice_config");
  const cfgRow = Array.isArray(cfgRows) ? cfgRows[0] : cfgRows;
  if (cfgErr || !cfgRow?.notice_secret) return json(503, { error: "not_configured" });
  const provided = req.headers.get("x-vertal-notice-secret") ?? "";
  if (!timingSafeEqual(provided, String(cfgRow.notice_secret))) return json(401, { error: "unauthorized" });

  const cfg = (cfgRow.config ?? {}) as Record<string, any>;
  const body = await req.json().catch(() => ({}));
  const projectId = String(body?.project_id ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(projectId)) return json(400, { error: "project_id" });

  const { data: project } = await db
    .from("projects")
    .select("id, user_id, title, generated_code, created_at")
    .eq("id", projectId)
    .maybeSingle();
  if (!project?.user_id) return json(404, { error: "project_not_found" });
  const userId = String(project.user_id);

  const { data: u } = await db.auth.admin.getUserById(userId);
  const email = String(u?.user?.email ?? "").toLowerCase();
  if (!email) return json(200, { skipped: "no_email" });
  if (!cfg.enabled || !listHas(cfg.emails, email)) return json(200, { skipped: "disabled_for_user" });

  // Dedupe: só quem conseguir criar a linha segue. Uma vez por pessoa, para sempre.
  const { data: claimed, error: claimErr } = await db
    .from("vertal_first_app_notices")
    .insert({ user_id: userId, project_id: projectId, status: "pending" })
    .select("user_id")
    .maybeSingle();
  if (claimErr || !claimed) return json(200, { skipped: "already_handled" });

  const finish = (patch: Record<string, unknown>) =>
    db.from("vertal_first_app_notices").update({ ...patch, updated_at: new Date().toISOString() }).eq("user_id", userId);

  // É mesmo o primeiro app? (contas de teste do dono recebem uma vez mesmo já tendo apps)
  const { count } = await db
    .from("projects")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .not("generated_code", "is", null);
  const isTest = listHas(cfg.test_emails, email);
  if ((count ?? 0) > 1 && !isTest) {
    await finish({ status: "skipped_not_first" });
    return json(200, { skipped: "not_first_app" });
  }

  const { data: sched } = await db.from("chat_scheduler_settings").select("lang").eq("user_id", userId).maybeSingle();
  const htmlLang = String(project.generated_code ?? "").match(/<html[^>]*\blang=["']?([a-zA-Z-]+)/i)?.[1];
  const meta = (u?.user?.user_metadata ?? {}) as Record<string, unknown>;
  const lang = pickLang(
    [sched?.lang && sched.lang !== "auto" ? String(sched.lang) : null, meta.locale as string, htmlLang],
    email,
    cfg.default_lang === "pt-BR" ? "pt-BR" : "en",
  );

  const notice = buildFirstAppNotice({
    name: (meta.full_name as string) ?? (meta.name as string) ?? null,
    appName: appNameFrom(project.title, project.generated_code),
    gitmoonUrl: String(cfg.gitmoon_url ?? "https://gitmoon.dev/api/auth/vertal/start?next=/dashboard"),
    githubUrl: GITHUB_CONNECT_URL,
    freeTokens: Number(cfg.free_tokens ?? 2500),
    lang,
    vertalAppReady: cfg.vertal_app_ready === true,
  });

  const result: Record<string, unknown> = { lang };
  const errors: string[] = [];

  // 1) Caixa do Vertal.dev (/emails): só se a pessoa já tem um endereço profissional.
  if (cfg.inbox !== false) {
    const { data: addr } = await db
      .from("mailbox_addresses")
      .select("id, address")
      .eq("user_id", userId)
      .eq("active", true)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle();
    if (addr?.id) {
      const { data: msg, error: mErr } = await db
        .from("mailbox_messages")
        .insert({
          user_id: userId,
          address_id: addr.id,
          direction: "in",
          folder: "inbox",
          status: "received",
          from_address: "ola@vertal.dev",
          from_name: "Vertal",
          to_addresses: [addr.address],
          subject: notice.subject,
          text_body: notice.text,
          html_body: notice.html,
          snippet: notice.text.slice(0, 160),
          size_bytes: notice.html.length,
          thread_key: `vertal-first-app:${userId}`,
        })
        .select("id")
        .single();
      if (mErr) errors.push(`inbox:${mErr.message}`);
      else result.inbox_message_id = msg.id;
    } else {
      result.inbox = "no_mailbox_address";
    }
  }

  // 2) E-mail para o endereço do cadastro (Resend, domínio verificado vertalrun.com).
  if (cfg.email !== false) {
    const key = String(cfgRow.resend_api_key ?? "");
    if (!key) errors.push("email:no_resend_key");
    else {
      const r = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          authorization: `Bearer ${key}`,
          "content-type": "application/json",
          "user-agent": "VertalDev/1.0",
          "idempotency-key": `vertal-first-app-${userId}`,
        },
        body: JSON.stringify({
          from: String(cfg.from ?? "Vertal <ola@vertalrun.com>"),
          to: [email],
          reply_to: cfg.reply_to ? String(cfg.reply_to) : undefined,
          subject: notice.subject,
          text: notice.text,
          html: notice.html,
          tags: [{ name: "kind", value: "first_app" }],
        }),
      });
      const rj = await r.json().catch(() => ({}));
      if (!r.ok || !rj?.id) errors.push(`email:${r.status}:${rj?.message ?? ""}`.slice(0, 300));
      else result.email_id = rj.id;
    }
  }

  const sentSomething = Boolean(result.inbox_message_id || result.email_id);
  await finish({
    status: sentSomething ? "sent" : "failed",
    inbox_message_id: (result.inbox_message_id as string) ?? null,
    email_id: (result.email_id as string) ?? null,
    email_to: result.email_id ? email : null,
    lang,
    error: errors.length ? errors.join(" | ") : null,
  });
  return json(200, { ok: sentSomething, ...result, errors });
});
