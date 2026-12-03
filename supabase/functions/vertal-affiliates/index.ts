// vertal-affiliates — programa de afiliados único do ecossistema Vertal (affiliates_v2).
// Rotas:
//   POST /webhook            Stripe (conta Vertal Company, todos os produtos): charge.succeeded,
//                            charge.refunded, charge.dispute.created/closed. Confere a assinatura (Vault)
//                            ou, sem segredo, relê o evento no Stripe pelo id.
//   GET|POST /click          clique num link ?ref= de qualquer site do ecossistema (público).
//   POST /connect/start      onboarding Stripe Connect (Accounts v2, só Brasil). Exige 2FA (sessão aal2).
//   GET  /connect/status     estado da conta Connect do afiliado logado.
//   POST /payouts/run        job diário (pg_cron, cabeçalho x-vertal-aff-cron). Só transfere com
//                            payouts_auto=true; senão devolve o que faria ("record_only").
// Liga/desliga em public.vertal_ecosystem_config 'affiliates_v2'. Docs: docs/AFILIADOS-V2.md
import { createClient } from 'npm:@supabase/supabase-js@^2'
import {
  connectReady,
  fetchStripe,
  formEncode,
  handleStripeEvent,
  jwtAal,
  readConfig,
  runPayouts,
  v2AccountBody,
  verifyStripeSignature,
  type AffStore,
  type Env,
  type StripeApi,
} from '../_shared/affiliates/core.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } })

const ALLOWED_ORIGINS = [
  'https://vertal.dev', 'https://www.vertal.dev', 'https://kubovibe.dev',
  'https://gitmoon.dev', 'https://www.gitmoon.dev', 'https://vertal.app', 'https://www.vertal.app',
  'https://vertalrun.com', 'https://www.vertalrun.com',
]
function cors(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? ''
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) || origin.startsWith('http://localhost') ? origin : 'https://vertal.dev',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    Vary: 'Origin',
  }
}
const json = (req: Request, body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json' } })

async function rpc<T = any>(fn: string, args: Record<string, unknown> = {}): Promise<T> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const { data, error } = await admin.rpc(fn, args)
  if (error) throw new Error(`${fn}: ${error.message}`)
  return data as T
}

const secretCache = new Map<string, string>()
async function secret(name: string): Promise<string> {
  if (secretCache.has(name)) return secretCache.get(name)!
  const v = (await rpc<string | null>('aff_get_secret', { p_name: name })) ?? ''
  if (v) secretCache.set(name, v)
  return v
}

async function stripeFor(env: Env): Promise<StripeApi> {
  const key = env === 'live' ? Deno.env.get('STRIPE_SECRET_KEY') ?? '' : await secret('stripe_test_secret_key')
  if (!key) throw new Error(`stripe_key_missing_${env}`)
  return fetchStripe(key)
}

const store: AffStore = {
  config: async () => readConfig(await rpc('aff_config')),
  beginEvent: (id, type, livemode) => rpc<boolean>('aff_begin_event', { p_id: id, p_type: type, p_livemode: livemode }),
  finishEvent: async (id, result, detail) => { await rpc('aff_finish_event', { p_id: id, p_result: result, p_detail: detail ?? null }) },
  recordCommission: (p) => rpc('aff_record_commission', {
    p_env: p.env, p_product: p.product, p_referred_user: p.referredUserId, p_referred_email: p.referredEmail,
    p_charge_id: p.chargeId, p_event_id: p.eventId, p_gross_minor: p.grossMinor, p_currency: p.currency,
    p_settled_gross_minor: p.settledGrossMinor, p_settled_currency: p.settledCurrency,
    p_card_fingerprint: p.cardFingerprint, p_ref_code: p.refCode, p_ref_at: p.refAt,
  }),
  recordReversal: (p) => rpc('aff_record_reversal', {
    p_env: p.env, p_kind: p.kind, p_charge_id: p.chargeId, p_source_key: p.sourceKey, p_event_id: p.eventId, p_total_reversed_minor: p.totalMinor,
  }),
  markReversed: async (ledgerId, payoutId, reversed) => { await rpc('aff_mark_reversed', { p_ledger_id: ledgerId, p_payout_id: payoutId, p_reversed_minor: reversed }) },
  affiliatesWithBalance: async (env) => ((await rpc('aff_affiliates_with_balance', { p_env: env })) ?? []).map((r: any) => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
    user_id: r.user_id, country: r.country, available_minor: Number(r.available_minor),
  })),
  userAllowed: (u) => rpc<boolean>('aff_user_allowed', { p_user: u }),
  mfaOk: (u) => rpc<boolean>('aff_mfa_ok', { p_user: u }),
  payoutAccount: async (u, env) => {
    const { data } = await admin.from('aff_payout_accounts').select('stripe_account_id,payouts_enabled').eq('user_id', u).eq('environment', env).maybeSingle()
    return data ?? null
  },
  savePayoutAccount: async (u, env, acct, enabled, due) => { await rpc('aff_save_payout_account', { p_user: u, p_env: env, p_account: acct, p_enabled: enabled, p_due: due }) },
  claimPayout: (u, env, method, min, by) => rpc('aff_claim_payout', { p_user: u, p_env: env, p_method: method, p_min_minor: min, p_triggered_by: by }),
  finishPayout: async (id, status, tr, acct, credits, err) => { await rpc('aff_finish_payout', { p_payout_id: id, p_status: status, p_transfer_id: tr, p_account_id: acct, p_credits: credits, p_error: err }) },
  creditTopup: async (u, credits, payoutId, amount) => { await rpc('aff_credit_topup', { p_user: u, p_credits: credits, p_payout_id: payoutId, p_amount_minor: amount }) },
}

async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

async function currentUser(req: Request) {
  const auth = req.headers.get('authorization') ?? ''
  const token = auth.replace(/^Bearer\s+/i, '')
  if (!token) return null
  const { data } = await admin.auth.getUser(token)
  return data.user ? { user: data.user, aal: jwtAal(auth) } : null
}

const RETURN_URL = 'https://vertal.dev/affiliate-program?connect=return'
const REFRESH_URL = 'https://vertal.dev/affiliate-program?connect=refresh'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors(req) })
  const url = new URL(req.url)
  const route = url.pathname.replace(/^.*\/vertal-affiliates/, '') || '/'

  try {
    // ── Webhook do Stripe ──
    if (route === '/webhook' && req.method === 'POST') {
      const body = await req.text()
      const [liveSecret, testSecret] = await Promise.all([secret('stripe_aff_whsec_live'), secret('stripe_aff_whsec_test')])
      let event: Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
      let stripe: StripeApi
      if (liveSecret || testSecret) {
        if (!(await verifyStripeSignature(body, req.headers.get('stripe-signature'), [liveSecret, testSecret]))) {
          return json(req, { error: 'bad_signature' }, 400)
        }
        event = JSON.parse(body)
        stripe = await stripeFor(event.livemode ? 'live' : 'test')
      } else {
        // Sem segredo de assinatura guardado: só confia na cópia do evento lida direto do
        // Stripe com a nossa chave (o corpo recebido serve apenas para saber o id).
        const claimed = JSON.parse(body)
        if (typeof claimed?.id !== 'string' || !claimed.id.startsWith('evt_')) return json(req, { error: 'bad_event' }, 400)
        stripe = await stripeFor(claimed.livemode ? 'live' : 'test')
        try {
          event = await stripe.get(`/v1/events/${claimed.id}`)
        } catch {
          return json(req, { error: 'event_not_found' }, 400)
        }
      }
      const out = await handleStripeEvent(event, { store, stripe })
      return json(req, out.body, out.status)
    }

    // ── Clique (?ref=) ──
    if (route === '/click') {
      const p = req.method === 'POST' ? await req.json().catch(() => ({})) : Object.fromEntries(url.searchParams)
      const code = String(p.code ?? '')
      if (!/^[A-Za-z0-9_-]{4,64}$/.test(code)) return json(req, { ok: false }, 400)
      const cfg = readConfig(await rpc('aff_config'))
      if (!cfg.enabled) return json(req, { ok: true, recorded: false })
      const ip = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? ''
      const visitor = await sha256Hex(`${ip}|${req.headers.get('user-agent') ?? ''}|${new Date().toISOString().slice(0, 10)}`)
      // Um clique por visitante por código por dia.
      const { count } = await admin.from('aff_clicks').select('id', { count: 'exact', head: true })
        .eq('code', code).eq('visitor_hash', visitor)
      if (!count) {
        const ref = req.headers.get('referer') ?? String(p.referrer ?? '')
        let host: string | null = null
        try { host = ref ? new URL(ref).host : null } catch { host = null }
        await admin.from('aff_clicks').insert({
          code, product: String(p.product ?? '').slice(0, 40) || null, landing: String(p.landing ?? '').slice(0, 300) || null,
          referrer_host: host, visitor_hash: visitor,
        })
      }
      return json(req, { ok: true })
    }

    // ── Connect: começar / continuar o cadastro ──
    if (route === '/connect/start' && req.method === 'POST') {
      const me = await currentUser(req)
      if (!me) return json(req, { error: 'not_signed_in' }, 401)
      if (!(await store.userAllowed(me.user.id))) return json(req, { error: 'not_enabled' }, 403)
      const cfg = await store.config()
      if (cfg.require_mfa) {
        if (!(await store.mfaOk(me.user.id))) return json(req, { error: 'mfa_required' }, 403)
        if (me.aal !== 'aal2') return json(req, { error: 'mfa_session_required' }, 403)
      }
      const { data: aff } = await admin.from('aff_affiliates').select('country').eq('user_id', me.user.id).maybeSingle()
      if (!aff) return json(req, { error: 'not_enrolled' }, 400)
      if ((aff.country ?? 'BR') !== 'BR') return json(req, { error: 'connect_br_only' }, 400)
      const body = await req.json().catch(() => ({}))
      const env: Env = body?.environment === 'test' ? 'test' : 'live'
      const stripe = await stripeFor(env)
      let acct = await store.payoutAccount(me.user.id, env)
      if (!acct) {
        const created = await stripe.postV2('/v2/core/accounts', v2AccountBody({ email: me.user.email ?? null, userId: me.user.id, env }), `vertal-aff-acct-${env}-${me.user.id}`)
        await store.savePayoutAccount(me.user.id, env, created.id, false, 0)
        acct = { stripe_account_id: created.id, payouts_enabled: false }
      }
      const link = await stripe.post('/v1/account_links', formEncode({ account: acct.stripe_account_id, type: 'account_onboarding', refresh_url: REFRESH_URL, return_url: RETURN_URL }))
      return json(req, { url: link.url })
    }

    if (route === '/connect/status') {
      const me = await currentUser(req)
      if (!me) return json(req, { error: 'not_signed_in' }, 401)
      if (!(await store.userAllowed(me.user.id))) return json(req, { error: 'not_enabled' }, 403)
      const env: Env = url.searchParams.get('environment') === 'test' ? 'test' : 'live'
      const acct = await store.payoutAccount(me.user.id, env)
      if (!acct) return json(req, { connected: false })
      try {
        const a = await (await stripeFor(env)).get(`/v1/accounts/${acct.stripe_account_id}`)
        const st = connectReady(a)
        await store.savePayoutAccount(me.user.id, env, acct.stripe_account_id, st.eligible, st.due)
        return json(req, { connected: true, payouts_enabled: st.eligible, requirements_due: st.due })
      } catch {
        return json(req, { connected: true, payouts_enabled: acct.payouts_enabled, requirements_due: null })
      }
    }

    // ── Repasses (pg_cron) ──
    if (route === '/payouts/run' && req.method === 'POST') {
      const key = await secret('vertal_affiliates_cron_key')
      if (!key || req.headers.get('x-vertal-aff-cron') !== key) return json(req, { error: 'forbidden' }, 403)
      const body = await req.json().catch(() => ({}))
      const env: Env = body?.environment === 'test' ? 'test' : 'live'
      const report = await runPayouts({ store, stripe: await stripeFor(env) }, { env, dryRun: body?.dry_run === true, triggeredBy: 'schedule', onlyUser: body?.only_user })
      return json(req, report)
    }

    return json(req, { error: 'not_found' }, 404)
  } catch (e) {
    console.error('vertal-affiliates', e)
    return json(req, { error: e instanceof Error ? e.message : 'error' }, 500)
  }
})
