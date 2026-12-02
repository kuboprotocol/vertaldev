// Afiliados v2 (um programa para o ecossistema Vertal, por Vertal ID). O servidor decide
// quem vê (vertal_ecosystem_config 'affiliates_v2'); aqui só chamadas e textos.
// Docs: docs/AFILIADOS-V2.md
import { supabase } from '@/integrations/supabase/client'
import { clearStoredReferralCode, getStoredReferral } from '@/lib/referral'

const FN_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/vertal-affiliates`

type RpcClient = { rpc: (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }> }
const rpcClient = () => supabase as unknown as RpcClient

export type AffAccess = { affiliates_v2: boolean; mfa: boolean }

export async function fetchAffAccess(): Promise<AffAccess> {
  const { data, error } = await rpcClient().rpc('aff_access')
  if (error || !data || typeof data !== 'object') return { affiliates_v2: false, mfa: false }
  const d = data as Record<string, unknown>
  return { affiliates_v2: d.affiliates_v2 === true, mfa: d.mfa === true }
}

export type AffBalance = { held: number; available: number; paid: number; reversed: number; blocked: number; total: number }
export type AffDashboard = {
  enabled: boolean
  enrolled?: boolean
  code?: string
  country?: string | null
  mfa?: boolean
  require_mfa?: boolean
  rate?: number
  hold_days?: number
  cookie_days?: number
  min_payout_brl_cents?: number
  payouts_auto?: boolean
  clicks?: number
  referred?: number
  balance?: AffBalance
  connect?: { connected: boolean; payouts_enabled: boolean; requirements_due: number } | null
  recent?: Array<{ created_at: string; product: string; entry_type: string; commission_minor: number; currency: string; status: string; available_at: string }>
  payouts?: Array<{ created_at: string; method: string; amount_minor: number; currency: string; credits: number | null; status: string }>
}

export async function fetchAffDashboard(): Promise<AffDashboard> {
  const { data, error } = await rpcClient().rpc('aff_dashboard')
  if (error) throw new Error(error.message)
  return (data ?? { enabled: false }) as AffDashboard
}

export async function enrollAffiliate(country: string): Promise<{ ok: boolean; reason?: string }> {
  const { data, error } = await rpcClient().rpc('aff_enroll', { p_country: country, p_terms_version: AFF_TERMS_VERSION })
  if (error) return { ok: false, reason: error.message }
  return data as { ok: boolean; reason?: string }
}

async function authHeader(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export async function startConnectOnboarding(): Promise<{ url?: string; error?: string }> {
  const res = await fetch(`${FN_URL}/connect/start`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
    body: '{}',
  })
  return (await res.json().catch(() => ({ error: 'network' }))) as { url?: string; error?: string }
}

export async function fetchConnectStatus(): Promise<{ connected: boolean; payouts_enabled?: boolean; requirements_due?: number | null }> {
  const res = await fetch(`${FN_URL}/connect/status`, { headers: await authHeader() })
  if (!res.ok) return { connected: false }
  return res.json()
}

/** Registra o clique do link (?ref=) — uma vez por código por sessão do navegador. */
export function recordReferralClick(code: string, product = 'vertal_dev'): void {
  try {
    const k = `vertal:ref-click:${code}`
    if (sessionStorage.getItem(k)) return
    sessionStorage.setItem(k, '1')
  } catch {
    // segue
  }
  const body = JSON.stringify({ code, product, landing: location.pathname, referrer: document.referrer || '' })
  fetch(`${FN_URL}/click`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => undefined)
}

/** Motivos em que o código guardado já não serve para esta conta (limpa). */
const FINAL_CLAIM_REASONS = new Set(['account_too_old', 'already_referred', 'already_attributed', 'self_referral', 'unknown_code', 'expired', 'bad_code'])

/**
 * Cadastro com Google: depois do login, aplica o ?ref guardado (cookie/localStorage).
 * O servidor só aceita em conta criada nas últimas 24 h e sem indicação.
 */
export async function claimStoredReferral(): Promise<{ ok: boolean; reason?: string } | null> {
  const { code, at } = getStoredReferral()
  if (!code) return null
  const { data, error } = await rpcClient().rpc('aff_claim_referral', {
    p_code: code,
    p_first_touch_at: at ? new Date(at).toISOString() : null,
  })
  if (error) return { ok: false, reason: error.message }
  const res = (data ?? {}) as { ok: boolean; reason?: string }
  if (res.ok || (res.reason && FINAL_CLAIM_REASONS.has(res.reason))) clearStoredReferralCode()
  return res
}

/** Links prontos para cada site do ecossistema (o mesmo código em todos). */
export const AFF_SITES = [
  { id: 'vertal_dev', label: 'vertal.dev', url: (c: string) => `https://vertal.dev/auth?ref=${encodeURIComponent(c)}` },
  { id: 'gitmoon', label: 'gitmoon.dev', url: (c: string) => `https://gitmoon.dev/?ref=${encodeURIComponent(c)}` },
  { id: 'vertal_app', label: 'vertal.app', url: (c: string) => `https://vertal.app/?ref=${encodeURIComponent(c)}` },
  { id: 'vertal_run', label: 'vertalrun.com', url: (c: string) => `https://vertalrun.com/?ref=${encodeURIComponent(c)}` },
] as const

export function formatBrl(cents: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format((cents || 0) / 100)
}

// ── Textos (PT-BR e inglês). Curtos e diretos. ──
export type AffLang = 'pt' | 'en'
export function affLang(): AffLang {
  try {
    return (navigator.language || '').toLowerCase().startsWith('pt') ? 'pt' : 'en'
  } catch {
    return 'en'
  }
}

/** Versão das regras aceita na inscrição (aff_affiliates.terms_version). */
export const AFF_TERMS_VERSION = 'v2-2026-12-recorrente'

export const AFF_TEXT = {
  pt: {
    title: 'Programa de afiliados',
    subtitle: 'Indique quem você conhece. Você recebe 5% de tudo o que essa pessoa pagar em qualquer produto Vertal, todo mês, enquanto ela continuar cliente.',
    mfaTitle: 'Ative a verificação em duas etapas',
    mfaBody: 'Para receber comissões, sua conta precisa do Google Authenticator (ou outro app de código). Até lá, suas comissões continuam sendo registradas, mas não dá para cadastrar a conta de recebimento nem receber.',
    mfaCta: 'Ativar agora',
    mfaOn: 'Verificação em duas etapas ativa',
    mfaOnBody: 'Seu Google Authenticator está ligado a esta conta.',
    mfaStepUp: 'Digite o código do app para confirmar que é você nesta sessão.',
    mfaScan: 'Abra o Google Authenticator, toque em + e leia o QR code. Depois digite o código de 6 dígitos.',
    mfaManual: 'Não consegue ler? Use esta chave:',
    mfaCode: 'Código de 6 dígitos',
    mfaVerify: 'Confirmar',
    mfaWrong: 'Código não confere. Tente o código novo que aparece no app.',
    mfaDone: 'Pronto. A verificação em duas etapas está ativa.',
    enrollTitle: 'Entrar no programa',
    enrollBody: 'Seu link vale para vertal.dev, gitmoon.dev, vertal.app e vertalrun.com. Quem chegar por ele em até 90 dias fica ligado a você.',
    country: 'País onde você recebe',
    countryBR: 'Brasil (recebe em reais, na sua conta)',
    countryOther: 'Outro país (recebe em créditos Vertal.dev)',
    enrollCta: 'Quero participar',
    yourLink: 'Seu link',
    copy: 'Copiar',
    copied: 'Link copiado',
    clicks: 'Cliques',
    referred: 'Pessoas indicadas',
    held: 'Em carência',
    heldHint: (d: number) => `Liberado ${d} dias depois do pagamento`,
    available: 'Disponível',
    availableHint: (min: string) => `Repasse automático a partir de ${min}`,
    paid: 'Já recebido',
    payoutTitle: 'Conta de recebimento',
    payoutBody: 'Os repasses vão para uma conta Stripe no seu nome (CPF ou CNPJ). O cadastro leva uns 5 minutos.',
    payoutCta: 'Cadastrar conta de recebimento',
    payoutContinue: 'Continuar cadastro',
    payoutReady: 'Conta pronta para receber',
    payoutPending: (n: number) => `Faltam ${n} informação(ões) no cadastro da Stripe`,
    payoutNeedsMfa: 'Ative a verificação em duas etapas para liberar este passo.',
    foreignBody: 'Fora do Brasil, a comissão vira créditos Vertal.dev (US$ 0,03 por crédito). Não há repasse em dinheiro.',
    recordOnly: 'Os repasses automáticos ainda não começaram. Suas comissões já estão sendo registradas.',
    history: 'Últimos movimentos',
    none: 'Nada por aqui ainda.',
    status: { held: 'em carência', available: 'disponível', paid: 'pago', credited: 'em créditos', reversed: 'estornado', blocked: 'bloqueado', void: 'anulado' } as Record<string, string>,
    type: { commission: 'Comissão', refund: 'Reembolso', dispute: 'Contestação', dispute_won: 'Contestação revertida', adjustment: 'Ajuste' } as Record<string, string>,
    termsTitle: 'Como funciona',
    terms: [
      '5% de cada pagamento de quem você indicou, em qualquer produto Vertal: Vertal.dev, GitMoon, Vertal App e Vertal Run.',
      'A comissão se repete a cada pagamento, sem prazo para acabar. Se a pessoa cancelar, as comissões param.',
      'Quem chega pelo seu link fica ligado a você por 90 dias. Vale o primeiro link que a pessoa usou.',
      'Cada comissão fica 30 dias em carência. Reembolso ou contestação no cartão descontam a comissão daquele pagamento, mesmo que ela já tenha sido paga.',
      'No Brasil, o repasse vai para a sua conta Stripe a partir de R$ 50, com a verificação em duas etapas ligada. Fora do Brasil, a comissão vira créditos Vertal.dev.',
      'Indicar a si mesmo ou pagar com o mesmo cartão do afiliado não gera comissão.',
    ],
    settingsTitle: 'Segurança da conta',
  },
  en: {
    title: 'Affiliate program',
    subtitle: 'Refer people you know. You get 5% of everything they pay for any Vertal product, every month, for as long as they stay a customer.',
    mfaTitle: 'Turn on two-step verification',
    mfaBody: 'To get paid, your account needs Google Authenticator (or another code app). Until then your commissions are still recorded, but you can’t add a payout account or receive payouts.',
    mfaCta: 'Turn it on',
    mfaOn: 'Two-step verification is on',
    mfaOnBody: 'Your Google Authenticator is linked to this account.',
    mfaStepUp: 'Enter the code from the app to confirm it’s you in this session.',
    mfaScan: 'Open Google Authenticator, tap + and scan the QR code. Then type the 6-digit code.',
    mfaManual: 'Can’t scan it? Use this key:',
    mfaCode: '6-digit code',
    mfaVerify: 'Confirm',
    mfaWrong: 'That code doesn’t match. Try the new code shown in the app.',
    mfaDone: 'Done. Two-step verification is on.',
    enrollTitle: 'Join the program',
    enrollBody: 'Your link works on vertal.dev, gitmoon.dev, vertal.app and vertalrun.com. Anyone who comes through it within 90 days is linked to you.',
    country: 'Country where you get paid',
    countryBR: 'Brazil (paid in reais, to your account)',
    countryOther: 'Another country (paid in Vertal.dev credits)',
    enrollCta: 'Join',
    yourLink: 'Your link',
    copy: 'Copy',
    copied: 'Link copied',
    clicks: 'Clicks',
    referred: 'People referred',
    held: 'On hold',
    heldHint: (d: number) => `Released ${d} days after payment`,
    available: 'Available',
    availableHint: (min: string) => `Paid out automatically from ${min}`,
    paid: 'Paid to you',
    payoutTitle: 'Payout account',
    payoutBody: 'Payouts go to a Stripe account in your name (Brazilian CPF or CNPJ). Setup takes about 5 minutes.',
    payoutCta: 'Set up payout account',
    payoutContinue: 'Continue setup',
    payoutReady: 'Ready to receive payouts',
    payoutPending: (n: number) => `${n} item(s) still missing in your Stripe setup`,
    payoutNeedsMfa: 'Turn on two-step verification to unlock this step.',
    foreignBody: 'Outside Brazil, commissions turn into Vertal.dev credits (US$0.03 each). There are no cash payouts.',
    recordOnly: 'Automatic payouts haven’t started yet. Your commissions are already being recorded.',
    history: 'Recent activity',
    none: 'Nothing here yet.',
    status: { held: 'on hold', available: 'available', paid: 'paid', credited: 'as credits', reversed: 'reversed', blocked: 'blocked', void: 'void' } as Record<string, string>,
    type: { commission: 'Commission', refund: 'Refund', dispute: 'Chargeback', dispute_won: 'Chargeback won', adjustment: 'Adjustment' } as Record<string, string>,
    termsTitle: 'How it works',
    terms: [
      '5% of every payment from people you referred, on any Vertal product: Vertal.dev, GitMoon, Vertal App and Vertal Run.',
      'You earn on every payment they make, with no end date. If they cancel, the commissions stop.',
      'Anyone who comes through your link is linked to you for 90 days. The first link they used is the one that counts.',
      'Each commission is held for 30 days. Refunds and chargebacks take that payment’s commission back, even if it was already paid out.',
      'In Brazil, payouts go to your Stripe account once you reach R$50, with two-step verification turned on. Outside Brazil, commissions turn into Vertal.dev credits.',
      'Referring yourself, or paying with the affiliate’s own card, doesn’t earn a commission.',
    ],
    settingsTitle: 'Account security',
  },
} as const
