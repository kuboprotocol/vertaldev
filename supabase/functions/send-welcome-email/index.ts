import { createClient } from 'npm:@supabase/supabase-js@2'
import { logEmailSend } from '../_shared/email-send-log.ts'
import {
  buildWelcomeEmail,
  firstNameFrom,
  welcomeAppliesTo,
  welcomeConfig,
  WELCOME_V2_TEMPLATE,
} from '../_shared/vertalWelcome/welcomeEmail.ts'
import { runWelcomeV2, type WelcomeDeps } from '../_shared/vertalWelcome/welcomeFlow.ts'
import {
  bearerIs,
  modeNeedsServiceRole,
  testAllowed,
  welcomeMode,
  WELCOME_TEST_TEMPLATE,
} from '../_shared/vertalWelcome/welcomeRequest.ts'
import { safeFrom, sendViaResend } from '../_shared/vertalEmail/resend.ts'

// Envia o e-mail de boas-vindas de uma conta nova.
// O destinatário NUNCA vem do corpo da requisição — sai do registro do auth.users.
//
// Provedor: Resend (saímos da Lovable — não há chave dela no projeto). Chave: segredo RESEND_API_KEY se existir,
// senão a do Vault "resend_api_key_vertalrun" (lida pela RPC get_first_app_notice_config, só service_role).
// Remetente: Vertal <ola@vertalrun.com> (único domínio verificado no Resend).
//
// Só o v2 (VERTAL_GPU_CONFIG.VERTAL_WELCOME_EMAIL) envia. O "welcome" antigo (marca KUBO VIBE, domínio antigo)
// foi desligado: sem v2 para a conta → 200 { reason: "disabled" } (antes dava 500 para todo cadastro).
// Modos "dry_run" e "test" (service role): ver _shared/vertalWelcome/welcomeRequest.ts.

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

const WELCOME_CLAIM_TEMPLATE = 'vertal_welcome_claim'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

// deno-lint-ignore no-explicit-any
async function resendKey(admin: any): Promise<{ key: string; source: string }> {
  const env = Deno.env.get('RESEND_API_KEY')
  if (env) return { key: env, source: 'env:RESEND_API_KEY' }
  const { data, error } = await admin.rpc('get_first_app_notice_config')
  const row = Array.isArray(data) ? data[0] : data
  const key = String(row?.resend_api_key ?? '')
  if (error || !key) return { key: '', source: 'none' }
  return { key, source: 'vault:resend_api_key_vertalrun' }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405)

  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!supabaseUrl || !serviceKey) return json({ error: 'server_configuration_error' }, 500)

  // deno-lint-ignore no-explicit-any
  let body: any
  try {
    body = await req.json()
  } catch {
    return json({ error: 'invalid_json' }, 400)
  }
  const userId = String(body?.userId ?? '')
  const mode = welcomeMode(body)
  if (!UUID_RE.test(userId)) return json({ error: 'invalid_user_id' }, 400)
  if (modeNeedsServiceRole(mode) && !bearerIs(req.headers.get('Authorization'), serviceKey)) {
    return json({ error: 'unauthorized' }, 401)
  }

  const welcomeV2 = welcomeConfig({
    VERTAL_WELCOME_EMAIL: Deno.env.get('VERTAL_WELCOME_EMAIL'),
    VERTAL_GPU_CONFIG: Deno.env.get('VERTAL_GPU_CONFIG'),
  })
  const admin = createClient(supabaseUrl, serviceKey)

  if (mode === 'dry_run') {
    const { data: d } = await admin.auth.admin.getUserById(userId)
    const u = d?.user
    if (!u) return json({ error: 'user_not_found' }, 404)
    const provider = await resendKey(admin)
    const cfg = welcomeV2
    const email = cfg ? buildWelcomeEmail({ firstName: firstNameFrom(u.user_metadata ?? null), cfg }) : null
    return json({
      dryRun: true,
      sent: false,
      enabledForUser: welcomeAppliesTo(welcomeV2, userId),
      openToAll: Boolean(welcomeV2 && welcomeV2.userIds.length === 0),
      notBefore: welcomeV2?.notBefore ? new Date(welcomeV2.notBefore).toISOString() : null,
      accountCreatedAt: u.created_at ?? null,
      accountBeforeCutoff: Boolean(welcomeV2?.notBefore && u.created_at && Date.parse(u.created_at) < welcomeV2.notBefore),
      provider: provider.key ? 'resend' : null,
      providerKeySource: provider.source,
      from: safeFrom(cfg?.fromName ?? 'Vertal', cfg?.fromAddress),
      replyTo: cfg?.replyTo ?? null,
      toIsAccountEmail: Boolean(u.email),
      subject: email?.subject ?? null,
      links: email ? Array.from(new Set(email.html.match(/https:\/\/[^"'<>\s)]+/g) ?? [])) : [],
    })
  }

  const useV2 = welcomeAppliesTo(welcomeV2, userId)
  if (mode === 'test') {
    if (!welcomeV2 || !testAllowed(welcomeV2.userIds, userId)) return json({ error: 'test_not_allowed' }, 403)
  } else if (!useV2) {
    // Fluxo antigo desligado de propósito (era Lovable + marca KUBO VIBE + domínio antigo, fora do ar).
    return json({ success: false, reason: 'disabled' })
  }

  // Rate limit: at most a handful of attempts per user per hour.
  const { data: hits } = await admin.rpc('bump_rate_limit', {
    _bucket: mode === 'test' ? 'welcome_email_test' : 'welcome_email',
    _user: userId,
    _window_seconds: 3600,
  })
  if (typeof hits === 'number' && hits > 3) return json({ error: 'rate_limited' }, 429)

  const { data: v2Data, error: v2Error } = await admin.auth.admin.getUserById(userId)
  const u = v2Data?.user
  if (v2Error || !u) return json({ error: 'user_not_found' }, 404)
  const provider = await resendKey(admin)
  if (!provider.key) {
    console.error('send-welcome-email: no email provider key (RESEND_API_KEY / vault resend_api_key_vertalrun)')
    return json({ success: false, reason: 'no_provider_key' })
  }
  const outcome = await runWelcomeV2(
    welcomeV2!,
    {
      id: u.id,
      email: u.email ?? null,
      createdAt: u.created_at ?? null,
      emailConfirmedAt: u.email_confirmed_at ?? null,
      meta: (u.user_metadata as Record<string, unknown> | null) ?? null,
    },
    welcomeV2Deps(admin, provider.key),
    mode === 'test' ? { test: { template: WELCOME_TEST_TEMPLATE } } : {},
  )
  if (outcome.status === 'failed') {
    console.error('Welcome email send failed', { error: outcome.error })
    return json({ success: false, error: 'send_failed' }, 502)
  }
  return json(outcome.status === 'sent' ? { success: true, test: mode === 'test' } : { success: false, reason: outcome.reason })
})

// Dependências reais do v2 (o módulo do fluxo é puro e testado com dublês — nenhum teste envia e-mail).
// deno-lint-ignore no-explicit-any
function welcomeV2Deps(admin: any, apiKey: string): WelcomeDeps {
  return {
    async alreadySent(recipient, templates) {
      const { count, error } = await admin
        .from('email_send_log')
        .select('template_name', { count: 'exact', head: true })
        .eq('recipient_email', recipient)
        .eq('status', 'sent')
        .in('template_name', templates as string[])
      // Falha ao consultar = não envia (nunca arriscar mandar duas boas-vindas).
      if (error) return true
      return (count ?? 0) > 0
    },
    // Trava: linha "vertal_welcome_claim" com índice único (migração 20261208121500). Conflito = outra chamada já enviou/está enviando.
    async claim(recipient) {
      const { error } = await admin
        .from('email_send_log')
        .insert({ template_name: WELCOME_CLAIM_TEMPLATE, recipient_email: recipient.toLowerCase(), status: 'sent', metadata: { claim: true } })
      if (!error) return 'claimed'
      return error.code === '23505' ? 'taken' : 'error'
    },
    async release(recipient) {
      await admin
        .from('email_send_log')
        .delete()
        .eq('template_name', WELCOME_CLAIM_TEMPLATE)
        .eq('recipient_email', recipient.toLowerCase())
    },
    async send(input) {
      const r = await sendViaResend(
        apiKey,
        {
          from: safeFrom(input.fromName, input.fromAddress),
          to: input.to,
          subject: input.email.subject,
          html: input.email.html,
          text: input.email.text,
          replyTo: input.replyTo,
          idempotencyKey: input.idempotencyKey,
          tags: { kind: input.label },
        },
        fetch,
      )
      return r.sent ? { sent: true, id: r.id } : { sent: false, reason: r.reason }
    },
    async log(entry) {
      await logEmailSend(admin, {
        templateName: entry.template ?? WELCOME_V2_TEMPLATE,
        recipientEmail: entry.recipient,
        status: entry.status,
        errorMessage: entry.error ?? null,
        messageId: entry.messageId ?? null,
      })
    },
    now: () => Date.now(),
  }
}
