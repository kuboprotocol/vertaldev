import { BRAND } from '@/config/brand'

/** Comissão de afiliado sobre tudo que o indicado pagar (ver record_affiliate_commission). */
export const AFFILIATE_RATE = 0.05

/** Link público de indicação: sempre no domínio da marca. */
export function referralLink(code: string): string {
  return `https://${BRAND.domain}/auth?ref=${encodeURIComponent(code)}`
}

const REFERRAL_STORAGE_KEY = 'vertal:referral-code'
const REFERRAL_AT_KEY = 'vertal:referral-at'
const REFERRAL_COOKIE = 'vertal_ref'
const REFERRAL_CODE_PATTERN = /^[A-Za-z0-9_-]{4,64}$/
/** Janela do link de indicação: 90 dias desde o primeiro clique. */
export const REFERRAL_WINDOW_DAYS = 90

function readCookie(): { code: string; at: number } | null {
  try {
    const raw = document.cookie.split('; ').find((c) => c.startsWith(`${REFERRAL_COOKIE}=`))
    if (!raw) return null
    const [code, at] = decodeURIComponent(raw.slice(REFERRAL_COOKIE.length + 1)).split('.')
    return REFERRAL_CODE_PATTERN.test(code) ? { code, at: Number(at) || 0 } : null
  } catch {
    return null
  }
}

function expired(at: number, now = Date.now()): boolean {
  return at > 0 && now - at > REFERRAL_WINDOW_DAYS * 86_400_000
}

/**
 * Guarda o ?ref= (localStorage + cookie de 90 dias) para a indicação não se perder:
 * nem se o visitante sair de /auth, nem no cadastro com Google (o OAuth não leva
 * metadados; o código é aplicado depois do login). Vale o primeiro toque: um código
 * já guardado e dentro da janela não é trocado.
 */
export function storeReferralCode(code: string, now = Date.now()): void {
  if (!REFERRAL_CODE_PATTERN.test(code)) return
  const current = getStoredReferral(now)
  if (current.code && current.code !== code) return
  const at = current.code ? current.at : now
  try {
    localStorage.setItem(REFERRAL_STORAGE_KEY, code)
    localStorage.setItem(REFERRAL_AT_KEY, String(at))
  } catch {
    // Armazenamento bloqueado (aba privada): fica só o cookie.
  }
  try {
    const maxAge = REFERRAL_WINDOW_DAYS * 86_400
    document.cookie = `${REFERRAL_COOKIE}=${encodeURIComponent(`${code}.${at}`)}; Max-Age=${maxAge}; Path=/; SameSite=Lax${location.protocol === 'https:' ? '; Secure' : ''}`
  } catch {
    // Sem cookie: fica só o localStorage.
  }
}

/** Código guardado + quando foi o primeiro toque (ms). Vazio se não há ou passou dos 90 dias. */
export function getStoredReferral(now = Date.now()): { code: string; at: number } {
  let code = ''
  let at = 0
  try {
    code = localStorage.getItem(REFERRAL_STORAGE_KEY) ?? ''
    at = Number(localStorage.getItem(REFERRAL_AT_KEY)) || 0
  } catch {
    code = ''
  }
  if (!REFERRAL_CODE_PATTERN.test(code)) {
    const c = readCookie()
    code = c?.code ?? ''
    at = c?.at ?? 0
  }
  if (!REFERRAL_CODE_PATTERN.test(code) || expired(at, now)) return { code: '', at: 0 }
  return { code, at }
}

/** Código de indicação guardado, ou string vazia. */
export function getStoredReferralCode(): string {
  return getStoredReferral().code
}

/** Remove a indicação guardada depois do cadastro, para não valer para contas futuras. */
export function clearStoredReferralCode(): void {
  try {
    localStorage.removeItem(REFERRAL_STORAGE_KEY)
    localStorage.removeItem(REFERRAL_AT_KEY)
  } catch {
    // Nada a limpar se o armazenamento não está disponível.
  }
  try {
    document.cookie = `${REFERRAL_COOKIE}=; Max-Age=0; Path=/`
  } catch {
    // ok
  }
}

/** Centavos → "US$ 1,23" (ou a moeda informada). */
export function formatCents(cents: number, currency = 'usd'): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: currency.toUpperCase() }).format(cents / 100)
}
