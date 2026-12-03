// Programa de afiliados único do ecossistema Vertal (affiliates_v2).
// Núcleo sem Deno/Supabase: tudo que fala com o banco passa por AffStore e tudo
// que fala com o Stripe passa por StripeApi, para testar com memória e com o
// Stripe em modo teste. Função HTTP: supabase/functions/vertal-affiliates.
// Docs: docs/AFILIADOS-V2.md

export type Env = 'live' | 'test'

export type AffConfig = {
  enabled: boolean
  rate: number
  hold_days: number
  cookie_days: number
  min_payout_brl_cents: number
  payouts_auto: boolean
  credits_auto: boolean
  require_mfa: boolean
  credit_usd: number
  brl_per_usd: number
}

export const DEFAULT_CONFIG: AffConfig = {
  enabled: false,
  rate: 0.05,
  hold_days: 30,
  cookie_days: 90,
  min_payout_brl_cents: 5000,
  payouts_auto: false,
  credits_auto: false,
  require_mfa: true,
  credit_usd: 0.03,
  brl_per_usd: 5.5,
}

export function readConfig(raw: unknown): AffConfig {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const num = (k: keyof AffConfig) => (typeof r[k] === 'number' && Number.isFinite(r[k] as number) ? (r[k] as number) : (DEFAULT_CONFIG[k] as number))
  const bool = (k: keyof AffConfig) => (typeof r[k] === 'boolean' ? (r[k] as boolean) : (DEFAULT_CONFIG[k] as boolean))
  return {
    enabled: bool('enabled'),
    rate: num('rate'),
    hold_days: num('hold_days'),
    cookie_days: num('cookie_days'),
    min_payout_brl_cents: num('min_payout_brl_cents'),
    payouts_auto: bool('payouts_auto'),
    credits_auto: bool('credits_auto'),
    // 2FA só sai se alguém desligar de propósito.
    require_mfa: r.require_mfa === false ? false : true,
    credit_usd: num('credit_usd'),
    brl_per_usd: num('brl_per_usd'),
  }
}

/** 5% (ou a taxa configurada) do valor bruto, arredondado ao centavo. */
export function commissionMinor(grossMinor: number, rate = DEFAULT_CONFIG.rate): number {
  if (!Number.isFinite(grossMinor) || grossMinor <= 0) return 0
  return Math.round(grossMinor * rate)
}

/** Centavos de real -> créditos Vertal (US$ 0,03 cada), sempre para baixo. */
export function brlCentsToCredits(brlCents: number, cfg: Pick<AffConfig, 'brl_per_usd' | 'credit_usd'>): number {
  if (brlCents <= 0 || cfg.brl_per_usd <= 0 || cfg.credit_usd <= 0) return 0
  const usd = brlCents / 100 / cfg.brl_per_usd
  return Math.floor(usd / cfg.credit_usd + 1e-9)
}

// ── Assinatura do webhook (mesmo esquema do Stripe: t=..., v1=HMAC-SHA256) ──
async function hmacHex(secret: string, payload: string): Promise<string> {
  const enc = new TextEncoder()
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(payload))
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let x = 0
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return x === 0
}

export async function signStripePayload(secret: string, body: string, t = Math.floor(Date.now() / 1000)): Promise<string> {
  return `t=${t},v1=${await hmacHex(secret, `${t}.${body}`)}`
}

/** true se a assinatura bate com algum dos segredos e não passou da tolerância. */
export async function verifyStripeSignature(
  body: string, header: string | null, secrets: string[], toleranceSec = 300, now = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (!header) return false
  const parts = header.split(',').map((p) => p.trim().split('='))
  const t = Number(parts.find(([k]) => k === 't')?.[1])
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v)
  if (!Number.isFinite(t) || !sigs.length || Math.abs(now - t) > toleranceSec) return false
  for (const secret of secrets.filter(Boolean)) {
    const expected = await hmacHex(secret, `${t}.${body}`)
    if (sigs.some((s) => safeEqual(s, expected))) return true
  }
  return false
}

// ── Stripe ─────────────────────────────────────────────────────────────────
export type StripeObj = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

export interface StripeApi {
  get(path: string, params?: Record<string, string>): Promise<StripeObj>
  post(path: string, params: Record<string, string>, idempotencyKey?: string): Promise<StripeObj>
  /** Accounts v2 (JSON). */
  postV2(path: string, body: unknown, idempotencyKey?: string): Promise<StripeObj>
}

export function formEncode(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue
    const key = prefix ? `${prefix}[${k}]` : k
    if (typeof v === 'object' && !Array.isArray(v)) Object.assign(out, formEncode(v as Record<string, unknown>, key))
    else if (Array.isArray(v)) v.forEach((item, i) => {
      if (typeof item === 'object') Object.assign(out, formEncode(item as Record<string, unknown>, `${key}[${i}]`))
      else out[`${key}[${i}]`] = String(item)
    })
    else out[key] = String(v)
  }
  return out
}

/** Cliente mínimo do Stripe por fetch (sem SDK). `auth` = chave secreta; vazio quando o proxy injeta. */
export function fetchStripe(auth: string, fetchImpl: typeof fetch = fetch, base = 'https://api.stripe.com'): StripeApi {
  const headers = (extra: Record<string, string> = {}): Record<string, string> => ({
    ...(auth ? { Authorization: `Bearer ${auth}` } : {}),
    'Stripe-Version': '2024-06-20',
    ...extra,
  })
  const handle = async (res: Response) => {
    const json = await res.json().catch(() => ({}))
    if (!res.ok) {
      const msg = (json as StripeObj)?.error?.message || `Stripe ${res.status}`
      const err = new Error(msg) as Error & { status?: number; code?: string }
      err.status = res.status
      err.code = (json as StripeObj)?.error?.code
      throw err
    }
    return json as StripeObj
  }
  return {
    async get(path, params) {
      const qs = params ? `?${new URLSearchParams(params)}` : ''
      return handle(await fetchImpl(`${base}${path}${qs}`, { headers: headers() }))
    },
    async post(path, params, idem) {
      return handle(await fetchImpl(`${base}${path}`, {
        method: 'POST',
        headers: headers({ 'Content-Type': 'application/x-www-form-urlencoded', ...(idem ? { 'Idempotency-Key': idem } : {}) }),
        body: new URLSearchParams(params).toString(),
      }))
    },
    async postV2(path, body, idem) {
      return handle(await fetchImpl(`${base}${path}`, {
        method: 'POST',
        headers: { ...headers({ 'Content-Type': 'application/json', ...(idem ? { 'Idempotency-Key': idem } : {}) }), 'Stripe-Version': '2026-03-25.dahlia' },
        body: JSON.stringify(body),
      }))
    },
  }
}

// ── Banco ──────────────────────────────────────────────────────────────────
export type RpcResult = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any

export interface AffStore {
  config(): Promise<AffConfig>
  /** true = evento novo (gravado agora); false = já processado. */
  beginEvent(id: string, type: string, livemode: boolean): Promise<boolean>
  finishEvent(id: string, result: string, detail?: unknown): Promise<void>
  recordCommission(p: CommissionInput): Promise<RpcResult>
  recordReversal(p: { env: Env; kind: 'refund' | 'dispute' | 'dispute_won'; chargeId: string; sourceKey: string; eventId: string; totalMinor: number }): Promise<RpcResult>
  markReversed(ledgerId: string, payoutId: string, reversedMinor: number): Promise<void>
  // repasses
  affiliatesWithBalance(env: Env): Promise<Array<{ user_id: string; country: string; available_minor: number }>>
  userAllowed(userId: string): Promise<boolean>
  mfaOk(userId: string): Promise<boolean>
  payoutAccount(userId: string, env: Env): Promise<{ stripe_account_id: string; payouts_enabled: boolean } | null>
  savePayoutAccount(userId: string, env: Env, accountId: string, payoutsEnabled: boolean, due: number): Promise<void>
  claimPayout(userId: string, env: Env, method: 'stripe_transfer' | 'vertal_credits', minMinor: number, triggeredBy: string): Promise<RpcResult>
  finishPayout(payoutId: string, status: 'paid' | 'credited' | 'failed', transferId: string | null, accountId: string | null, credits: number | null, error: string | null): Promise<void>
  creditTopup(userId: string, credits: number, payoutId: string, amountMinor: number): Promise<void>
}

export type CommissionInput = {
  env: Env
  product: string
  referredUserId: string | null
  referredEmail: string | null
  chargeId: string
  eventId: string
  grossMinor: number
  currency: string
  settledGrossMinor: number | null
  settledCurrency: string | null
  cardFingerprint: string | null
  refCode: string | null
  refAt: string | null
}

// ── Contexto de um pagamento ───────────────────────────────────────────────
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const REF = /^[A-Za-z0-9_-]{4,64}$/
const KNOWN_PRODUCTS = ['vertal_dev', 'gitmoon', 'vertal_app', 'vertal_run', 'muskai', 'dona_maria', 'vertal_solutions']

export function normalizeProduct(raw: unknown): string {
  const v = String(raw ?? '').trim().toLowerCase().replace(/[\s.-]+/g, '_')
  if (!v) return 'unknown'
  if (v === 'vertal' || v === 'vertal_app' || v === 'vertalapp') return 'vertal_app'
  if (v === 'vertaldev' || v === 'vertal_dev' || v === 'kubovibe') return 'vertal_dev'
  if (v === 'vertalrun' || v === 'vertal_run') return 'vertal_run'
  if (v === 'gitmoon' || v === 'gitmoom') return 'gitmoon'
  return KNOWN_PRODUCTS.includes(v) ? v : v.slice(0, 40)
}

export type PaymentContext = {
  product: string
  vertalUserId: string | null
  email: string | null
  refCode: string | null
  refAt: string | null
}

/** Junta metadados (cobrança > checkout > assinatura/fatura > cliente) e acha produto, Vertal ID, e-mail e ?ref. */
export function resolveContext(sources: {
  charge: StripeObj
  paymentIntent?: StripeObj | null
  session?: StripeObj | null
  invoice?: StripeObj | null
  customer?: StripeObj | null
}): PaymentContext {
  const { charge, paymentIntent, session, invoice, customer } = sources
  const subMeta = invoice?.subscription_details?.metadata ?? invoice?.parent?.subscription_details?.metadata ?? {}
  const meta: Record<string, string> = {
    ...(customer?.metadata ?? {}),
    ...subMeta,
    ...(invoice?.metadata ?? {}),
    ...(session?.metadata ?? {}),
    ...(paymentIntent?.metadata ?? {}),
    ...(charge?.metadata ?? {}),
  }
  const uid = [meta.vertal_user_id, meta.supabase_user_id].find((v) => typeof v === 'string' && UUID.test(v)) ?? null
  let product = meta.product ?? meta.vertal_product
  if (!product && meta.supabase_user_id) product = 'vertal_dev'
  const email = [meta.vertal_email, charge?.billing_details?.email, charge?.receipt_email, session?.customer_details?.email, customer?.email, invoice?.customer_email]
    .find((v) => typeof v === 'string' && v.includes('@')) ?? null
  const refCode = typeof meta.vertal_ref === 'string' && REF.test(meta.vertal_ref) ? meta.vertal_ref : null
  let refAt: string | null = null
  if (meta.vertal_ref_at) {
    const n = Number(meta.vertal_ref_at)
    const d = Number.isFinite(n) && n > 0 ? new Date(n < 1e12 ? n * 1000 : n) : new Date(meta.vertal_ref_at)
    refAt = Number.isNaN(d.getTime()) ? null : d.toISOString()
  }
  return { product: normalizeProduct(product), vertalUserId: uid, email: email ? email.toLowerCase() : null, refCode, refAt }
}

/** Cobranças que não são receita da Vertal (vendas de terceiros via Connect, repasses) ficam de fora. */
export function isPlatformRevenue(charge: StripeObj): boolean {
  if (!charge || charge.object !== 'charge') return false
  if (charge.status !== 'succeeded' || charge.paid !== true) return false
  if (charge.transfer_data || charge.on_behalf_of || charge.application_fee_amount) return false
  if (charge.metadata?.vertal_aff_skip === 'true') return false
  return (charge.amount_captured ?? charge.amount ?? 0) > 0
}

async function maybe<T>(fn: () => Promise<T>): Promise<T | null> {
  try { return await fn() } catch { return null }
}

const idOf = (v: unknown): string | null => (typeof v === 'string' ? v : v && typeof v === 'object' && typeof (v as StripeObj).id === 'string' ? (v as StripeObj).id : null)

/** Busca no Stripe o que falta para saber de quem e de qual produto é a cobrança. */
export async function loadPaymentSources(stripe: StripeApi, charge: StripeObj) {
  const piId = idOf(charge.payment_intent)
  const paymentIntent = piId ? await maybe(() => stripe.get(`/v1/payment_intents/${piId}`)) : null
  let invoiceId = idOf(charge.invoice) ?? idOf(paymentIntent?.invoice)
  if (!invoiceId && piId) {
    const ip = await maybe(() => stripe.get('/v1/invoice_payments', { 'payment[type]': 'payment_intent', 'payment[payment_intent]': piId, limit: '1' }))
    invoiceId = idOf(ip?.data?.[0]?.invoice)
  }
  const invoice = invoiceId ? await maybe(() => stripe.get(`/v1/invoices/${invoiceId}`)) : null
  const sessions = piId ? await maybe(() => stripe.get('/v1/checkout/sessions', { payment_intent: piId, limit: '1' })) : null
  const session = sessions?.data?.[0] ?? null
  const customerId = idOf(charge.customer) ?? idOf(paymentIntent?.customer) ?? idOf(invoice?.customer)
  const customer = customerId ? await maybe(() => stripe.get(`/v1/customers/${customerId}`)) : null
  const btId = idOf(charge.balance_transaction)
  const bt = btId ? await maybe(() => stripe.get(`/v1/balance_transactions/${btId}`)) : null
  return { paymentIntent, invoice, session, customer: customer?.deleted ? null : customer, balanceTransaction: bt }
}

// ── Webhook ────────────────────────────────────────────────────────────────
export const HANDLED_EVENTS = ['charge.succeeded', 'charge.refunded', 'charge.dispute.created', 'charge.dispute.closed'] as const

export type WebhookOutcome = { status: number; body: Record<string, unknown> }

export async function handleStripeEvent(event: StripeObj, deps: { store: AffStore; stripe: StripeApi }): Promise<WebhookOutcome> {
  const { store, stripe } = deps
  const env: Env = event.livemode ? 'live' : 'test'
  if (!(HANDLED_EVENTS as readonly string[]).includes(event.type)) return { status: 200, body: { received: true, ignored: event.type } }
  const fresh = await store.beginEvent(event.id, event.type, !!event.livemode)
  if (!fresh) return { status: 200, body: { received: true, duplicate: true } }
  const cfg = await store.config()
  if (!cfg.enabled) {
    await store.finishEvent(event.id, 'disabled')
    return { status: 200, body: { received: true, disabled: true } }
  }
  try {
    const obj = event.data?.object ?? {}
    let result: RpcResult = {}
    if (event.type === 'charge.succeeded') {
      if (!isPlatformRevenue(obj)) result = { ok: false, reason: 'not_platform_revenue' }
      else {
        const src = await loadPaymentSources(stripe, obj)
        const ctx = resolveContext({ charge: obj, ...src })
        const bt = src.balanceTransaction
        result = await store.recordCommission({
          env,
          product: ctx.product,
          referredUserId: ctx.vertalUserId,
          referredEmail: ctx.email,
          chargeId: obj.id,
          eventId: event.id,
          grossMinor: Number(obj.amount_captured ?? obj.amount),
          currency: String(obj.currency ?? 'brl'),
          settledGrossMinor: bt && typeof bt.amount === 'number' ? bt.amount : null,
          settledCurrency: bt?.currency ?? null,
          cardFingerprint: obj.payment_method_details?.card?.fingerprint ?? null,
          refCode: ctx.refCode,
          refAt: ctx.refAt,
        })
      }
    } else if (event.type === 'charge.refunded') {
      const total = Number(obj.amount_refunded ?? 0)
      result = await store.recordReversal({ env, kind: 'refund', chargeId: obj.id, sourceKey: `${obj.id}:refund:${total}`, eventId: event.id, totalMinor: total })
      result = await reverseTransferIfPaid(result, { store, stripe, env, eventId: event.id, chargeId: obj.id })
    } else if (event.type === 'charge.dispute.created') {
      const chargeId = idOf(obj.charge)
      if (chargeId) {
        result = await store.recordReversal({ env, kind: 'dispute', chargeId, sourceKey: obj.id, eventId: event.id, totalMinor: Number(obj.amount ?? 0) })
        result = await reverseTransferIfPaid(result, { store, stripe, env, eventId: event.id, chargeId })
      }
    } else if (event.type === 'charge.dispute.closed') {
      const chargeId = idOf(obj.charge)
      if (chargeId && obj.status === 'won') {
        result = await store.recordReversal({ env, kind: 'dispute_won', chargeId, sourceKey: `${obj.id}:won`, eventId: event.id, totalMinor: Number(obj.amount ?? 0) })
      } else result = { ok: true, nothing: true, dispute_status: obj.status }
    }
    await store.finishEvent(event.id, result.ok ? (result.duplicate ? 'duplicate' : 'done') : String(result.reason ?? 'skipped'), result)
    return { status: 200, body: { received: true, result } }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    await store.finishEvent(event.id, 'error', { error: msg })
    // 500 => o Stripe reenvia; beginEvent precisa deixar reprocessar eventos com erro.
    return { status: 500, body: { error: msg } }
  }
}

/** Reembolso/chargeback depois do repasse: reverte no transfer o que for possível. */
async function reverseTransferIfPaid(
  result: RpcResult,
  p: { store: AffStore; stripe: StripeApi; env: Env; eventId: string; chargeId: string },
): Promise<RpcResult> {
  if (!result?.ok || !result.stripe_transfer_id || result.payout_method !== 'stripe_transfer') return result
  const want = -Number(result.delta_minor ?? 0)
  const room = Number(result.payout_amount_minor ?? 0) - Number(result.payout_reversed_minor ?? 0)
  const amount = Math.min(want, room)
  if (amount <= 0) return result
  try {
    const rev = await p.stripe.post(`/v1/transfers/${result.stripe_transfer_id}/reversals`, formEncode({
      amount,
      metadata: { source: 'vertal_affiliate_reversal', charge_id: p.chargeId, ledger_id: result.ledger_id },
    }), `vertal-aff-rev-${p.env}-${result.ledger_id}`)
    await p.store.markReversed(String(result.ledger_id), String(result.payout_id), amount)
    return { ...result, transfer_reversal: rev.id, reversed_minor: amount }
  } catch (e) {
    // Sem reversão (saldo do conectado etc.): o negativo fica no razão e desconta do próximo repasse.
    return { ...result, transfer_reversal_error: e instanceof Error ? e.message : String(e) }
  }
}

// ── Connect (Accounts v2, só Brasil) ───────────────────────────────────────
export function connectReady(account: StripeObj): { eligible: boolean; due: number } {
  const due = (account?.requirements?.currently_due ?? []).length
  return {
    eligible: account?.payouts_enabled === true && account?.capabilities?.transfers === 'active' && due === 0 && !account?.requirements?.disabled_reason,
    due,
  }
}

/** Corpo da criação da conta v2 (mesmo arranjo do Vertal App: Express, plataforma paga taxas e perdas). */
export function v2AccountBody(p: { email: string | null; userId: string; env: Env }) {
  return {
    ...(p.email ? { contact_email: p.email } : {}),
    dashboard: 'express',
    identity: { country: 'BR' },
    defaults: { responsibilities: { fees_collector: 'application', losses_collector: 'application' } },
    configuration: {
      merchant: { capabilities: { card_payments: { requested: true } } },
      recipient: { capabilities: { stripe_balance: { stripe_transfers: { requested: true } } } },
    },
    metadata: { product: 'vertal_ecosystem', source: 'affiliate_v2', vertal_user_id: p.userId, environment: p.env },
  }
}

/** Lê o "aal" do JWT da sessão (sem validar a assinatura: a função já validou o usuário pelo Auth). */
export function jwtAal(authorization: string | null): string | null {
  const token = authorization?.replace(/^Bearer\s+/i, '') ?? ''
  const part = token.split('.')[1]
  if (!part) return null
  try {
    const json = JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '=')))
    return typeof json.aal === 'string' ? json.aal : null
  } catch {
    return null
  }
}

// ── Repasses ───────────────────────────────────────────────────────────────
export type PayoutReport = {
  mode: 'record_only' | 'live_run' | 'disabled'
  env: Env
  paid: Array<{ user: string; amount_minor: number; transfer: string }>
  credited: Array<{ user: string; credits: number }>
  skipped: Array<{ user: string; reason: string; available_minor?: number }>
  failed: Array<{ user: string; error: string }>
}

export async function runPayouts(deps: { store: AffStore; stripe: StripeApi }, opts: { env: Env; dryRun?: boolean; triggeredBy?: string; onlyUser?: string }): Promise<PayoutReport> {
  const { store, stripe } = deps
  const cfg = await store.config()
  const report: PayoutReport = { mode: 'record_only', env: opts.env, paid: [], credited: [], skipped: [], failed: [] }
  if (!cfg.enabled) return { ...report, mode: 'disabled' }
  const act = cfg.payouts_auto && !opts.dryRun
  report.mode = act ? 'live_run' : 'record_only'
  const rows = await store.affiliatesWithBalance(opts.env)
  for (const row of rows) {
    if (opts.onlyUser && row.user_id !== opts.onlyUser) continue
    const user = row.user_id
    if (!(await store.userAllowed(user))) { report.skipped.push({ user, reason: 'not_in_program' }); continue }
    // 2FA (TOTP verificado) é checado de novo aqui, antes de qualquer transfer.
    if (cfg.require_mfa && !(await store.mfaOk(user))) { report.skipped.push({ user, reason: 'mfa_required', available_minor: row.available_minor }); continue }
    const isBR = (row.country || 'BR').toUpperCase() === 'BR'
    if (!isBR) {
      // Fora do Brasil: créditos Vertal.dev (padrão que o Laércio pode mudar: foreign_payout).
      if (!cfg.credits_auto || !act) { report.skipped.push({ user, reason: act ? 'credits_auto_off' : 'record_only', available_minor: row.available_minor }); continue }
      const claim = await store.claimPayout(user, opts.env, 'vertal_credits', 1, opts.triggeredBy ?? 'schedule')
      if (!claim.ok) { report.skipped.push({ user, reason: String(claim.reason), available_minor: claim.available_minor }); continue }
      const credits = brlCentsToCredits(Number(claim.amount_minor), cfg)
      try {
        if (credits <= 0) throw new Error('below_one_credit')
        await store.creditTopup(user, credits, String(claim.payout_id), Number(claim.amount_minor))
        await store.finishPayout(String(claim.payout_id), 'credited', null, null, credits, null)
        report.credited.push({ user, credits })
      } catch (e) {
        await store.finishPayout(String(claim.payout_id), 'failed', null, null, null, e instanceof Error ? e.message : String(e))
        report.failed.push({ user, error: e instanceof Error ? e.message : String(e) })
      }
      continue
    }
    const acct = await store.payoutAccount(user, opts.env)
    if (!acct) { report.skipped.push({ user, reason: 'no_connect_account', available_minor: row.available_minor }); continue }
    let ready = acct.payouts_enabled
    try {
      const live = await stripe.get(`/v1/accounts/${acct.stripe_account_id}`)
      const st = connectReady(live)
      ready = st.eligible
      await store.savePayoutAccount(user, opts.env, acct.stripe_account_id, st.eligible, st.due)
    } catch { /* mantém o que está salvo */ }
    if (!ready) { report.skipped.push({ user, reason: 'connect_account_not_ready', available_minor: row.available_minor }); continue }
    if (row.available_minor < cfg.min_payout_brl_cents) { report.skipped.push({ user, reason: 'below_minimum', available_minor: row.available_minor }); continue }
    if (!act) { report.skipped.push({ user, reason: 'record_only', available_minor: row.available_minor }); continue }
    const claim = await store.claimPayout(user, opts.env, 'stripe_transfer', cfg.min_payout_brl_cents, opts.triggeredBy ?? 'schedule')
    if (!claim.ok) { report.skipped.push({ user, reason: String(claim.reason), available_minor: claim.available_minor }); continue }
    try {
      const tr = await stripe.post('/v1/transfers', formEncode({
        amount: Number(claim.amount_minor),
        currency: 'brl',
        destination: acct.stripe_account_id,
        transfer_group: `vertal_aff_${opts.env}_${claim.payout_id}`,
        description: 'Vertal affiliate commissions',
        metadata: { source: 'vertal_affiliate_payout', payout_id: claim.payout_id, vertal_user_id: user, environment: opts.env },
      }), `vertal-aff-payout-${opts.env}-${claim.payout_id}`)
      await store.finishPayout(String(claim.payout_id), 'paid', tr.id, acct.stripe_account_id, null, null)
      report.paid.push({ user, amount_minor: Number(claim.amount_minor), transfer: tr.id })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      await store.finishPayout(String(claim.payout_id), 'failed', null, acct.stripe_account_id, null, msg)
      report.failed.push({ user, error: msg })
    }
  }
  return report
}
