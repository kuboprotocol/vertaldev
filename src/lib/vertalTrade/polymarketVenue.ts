// Vertal Trade AI · venue Polymarket (Polygon) — SÓ NO NAVEGADOR DO USUÁRIO. Desligado e nunca ligado neste PR.
//
//   - Flag do front VITE_VERTAL_TRADE_POLYMARKET + flag do servidor VERTAL_TRADE_POLYMARKET (status.polymarketVenue).
//   - Antes de MOSTRAR ou PERMITIR qualquer ordem: checkPolymarketGeo() no endpoint oficial, a partir do IP do usuário.
//     Bloqueado, jurisdição restrita (inclui BR e US), erro ou timeout = nada aparece e nada é enviado.
//   - A ordem é assinada na carteira do usuário (EIP-712, eth_signTypedData_v4) e enviada do navegador direto ao CLOB.
//     Os servidores da Vertal nunca recebem, assinam ou repassam ordens do Polymarket.
//   - Mesmo pipeline: precisa de uma aprovação explícita (approvalNonce) emitida pela Aprovação; taxa 0,10% só
//     calculada/registrada sobre valor executado; nunca em ordem cancelada ou que falhou.
//   - Ligar exige parecer jurídico (Vertal é empresa brasileira; Res. CMN 5.298/2026). Não testado ao vivo (Brasil é bloqueado).
//   - Formatos (ClobAuth L1, cabeçalhos L2, corpo da ordem) seguem a documentação pública do CLOB; precisam ser
//     validados por um testador em país permitido antes de qualquer liberação.
import { buildPmOrderTypedData, checkPolymarketGeo, type GeoDecision, type PmOrderInput, POLYGON_CHAIN_ID, POLYMARKET_CLOB_URL } from '../../../supabase/functions/_shared/vertalTrade/polymarket'

export interface Eip1193 { request(a: { method: string; params?: unknown[] }): Promise<unknown> }
export interface ClobCreds { apiKey: string; secret: string; passphrase: string } // só na memória da aba; nunca enviado à Vertal

export function isPolymarketVenueBuildOn(env: Record<string, unknown> = import.meta.env as Record<string, unknown>): boolean {
  const v = String(env?.VITE_VERTAL_TRADE_POLYMARKET ?? '').trim().toLowerCase()
  return v === 'true' || v === '1' || v === 'on'
}

export type VenueGate = { ok: true; geo: GeoDecision } | { ok: false; reason: string; geo?: GeoDecision }

/** Porta única: flags + geo. Sem "ok", a UI não mostra nada da venue. */
export async function polymarketVenueGate(p: { buildOn: boolean; serverOn: boolean; fetchImpl?: typeof fetch }): Promise<VenueGate> {
  if (!p.buildOn || !p.serverOn) return { ok: false, reason: 'venue_disabled' }
  const geo = await checkPolymarketGeo(p.fetchImpl ?? fetch)
  return geo.allowed ? { ok: true, geo } : { ok: false, reason: geo.reason, geo }
}

const b64urlFromBytes = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_')
const bytesFromB64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))

/** Assinatura L2 (HMAC-SHA256 com o segredo da API do PRÓPRIO usuário), calculada no navegador. */
export async function l2Signature(secret: string, timestamp: string, method: string, path: string, body = ''): Promise<string> {
  const key = await crypto.subtle.importKey('raw', bytesFromB64(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return b64urlFromBytes(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}${method}${path}${body}`)))
}

/** Deriva as credenciais do CLOB com uma assinatura L1 (ClobAuth) da carteira do usuário. Tudo no navegador. */
export async function deriveClobCreds(wallet: Eip1193, address: string, f: typeof fetch = fetch): Promise<ClobCreds> {
  const timestamp = String(Math.floor(Date.now() / 1000))
  const typed = {
    domain: { name: 'ClobAuthDomain', version: '1', chainId: POLYGON_CHAIN_ID },
    types: { EIP712Domain: [{ name: 'name', type: 'string' }, { name: 'version', type: 'string' }, { name: 'chainId', type: 'uint256' }], ClobAuth: [{ name: 'address', type: 'address' }, { name: 'timestamp', type: 'string' }, { name: 'nonce', type: 'uint256' }, { name: 'message', type: 'string' }] },
    primaryType: 'ClobAuth',
    message: { address, timestamp, nonce: 0, message: 'This message attests that I control the given wallet' },
  }
  const sig = String(await wallet.request({ method: 'eth_signTypedData_v4', params: [address, JSON.stringify(typed)] }))
  const r = await f(`${POLYMARKET_CLOB_URL}/auth/derive-api-key`, { headers: { POLY_ADDRESS: address, POLY_SIGNATURE: sig, POLY_TIMESTAMP: timestamp, POLY_NONCE: '0' } })
  if (!r.ok) throw new Error('clob_auth_failed')
  const d = (await r.json()) as { apiKey: string; secret: string; passphrase: string }
  return { apiKey: d.apiKey, secret: d.secret, passphrase: d.passphrase }
}

/**
 * Assina (carteira do usuário) e envia (navegador do usuário) UMA ordem já aprovada no pipeline.
 * Recusa sem gate ok, sem aprovação, ou se o endereço não for o da carteira conectada.
 */
export async function placeApprovedPolymarketOrder(p: {
  gate: VenueGate; approvalNonce: string | null; wallet: Eip1193; address: string; order: PmOrderInput; creds: ClobCreds; fetchImpl?: typeof fetch
}): Promise<{ orderId: string }> {
  if (p.gate.ok !== true) throw new Error((p.gate as { reason: string }).reason)
  if (!p.approvalNonce) throw new Error('approval_required')
  if (p.order.maker.toLowerCase() !== p.address.toLowerCase()) throw new Error('account_mismatch')
  const typed = buildPmOrderTypedData(p.order)
  const full = { ...typed, types: { EIP712Domain: [{ name: 'name', type: 'string' }, { name: 'version', type: 'string' }, { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' }], ...typed.types } }
  const signature = String(await p.wallet.request({ method: 'eth_signTypedData_v4', params: [p.address, JSON.stringify(full)] }))
  const m = typed.message
  const body = JSON.stringify({
    order: { ...m, salt: Number(m.salt), side: m.side === 0 ? 'BUY' : 'SELL', signature },
    owner: p.creds.apiKey,
    orderType: 'GTC',
  })
  const ts = String(Math.floor(Date.now() / 1000))
  const sig = await l2Signature(p.creds.secret, ts, 'POST', '/order', body)
  const r = await (p.fetchImpl ?? fetch)(`${POLYMARKET_CLOB_URL}/order`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', POLY_ADDRESS: p.address, POLY_SIGNATURE: sig, POLY_TIMESTAMP: ts, POLY_API_KEY: p.creds.apiKey, POLY_PASSPHRASE: p.creds.passphrase },
    body,
  })
  const d = (await r.json().catch(() => ({}))) as { orderID?: string; errorMsg?: string; success?: boolean }
  if (!r.ok || !d.orderID) throw new Error(d.errorMsg || 'order_rejected')
  return { orderId: d.orderID }
}
