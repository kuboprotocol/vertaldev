// Freighter (carteira Stellar) SEM o pacote @stellar/freighter-api: o mesmo protocolo de mensagens que o pacote usa,
// copiado do código-fonte oficial (github.com/stellar/freighter, @shared/api/external.ts,
// @shared/api/helpers/extensionMessaging.ts e @shared/constants/services.ts, lidos em 09/12/2026):
//   página → window.postMessage({ source: "FREIGHTER_EXTERNAL_MSG_REQUEST", messageId, type, ... }, origin)
//   extensão → mensagem { source: "FREIGHTER_EXTERNAL_MSG_RESPONSE", messagedId, ... }   (sic: "messagedId")
// A Freighter assina; a Vertal nunca vê a chave. O envio ao Horizon sai do navegador do usuário.

const REQ = 'FREIGHTER_EXTERNAL_MSG_REQUEST'
const RES = 'FREIGHTER_EXTERNAL_MSG_RESPONSE'

type FreighterResponse = Record<string, unknown> & { apiError?: { code?: number; message?: string } | string }

export function freighterMessage(msg: Record<string, unknown>, timeoutMs = 120_000, w: Window = window): Promise<FreighterResponse> {
  const messageId = Date.now() + Math.random()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { w.removeEventListener('message', onMsg); reject(new Error('freighter_timeout')) }, timeoutMs)
    function onMsg(ev: MessageEvent) {
      if (ev.source !== w) return
      const d = ev.data as Record<string, unknown> | null
      if (!d || d.source !== RES || d.messagedId !== messageId) return
      clearTimeout(timer)
      w.removeEventListener('message', onMsg)
      resolve(d as FreighterResponse)
    }
    w.addEventListener('message', onMsg, false)
    w.postMessage({ source: REQ, messageId, ...msg }, w.location.origin)
  })
}

const apiErr = (r: FreighterResponse) => (r.apiError ? (typeof r.apiError === 'string' ? r.apiError : r.apiError.message ?? 'freighter_error') : null)

/** Pede acesso e devolve o endereço G... (a Freighter abre a janela de permissão). Sem extensão = erro em 3 s. */
export async function freighterAddress(): Promise<string> {
  // sem a extensão nada responde: o pacote oficial usa o mesmo teste (REQUEST_CONNECTION_STATUS com prazo curto)
  const st = await freighterMessage({ type: 'REQUEST_CONNECTION_STATUS' }, 2_500).catch(() => null)
  if (!st || st.isConnected === false) throw new Error('freighter_not_found')
  const r = await freighterMessage({ type: 'REQUEST_ACCESS' }, 120_000).catch(() => null)
  if (!r) throw new Error('freighter_not_found')
  const e = apiErr(r)
  if (e) throw new Error(e)
  const pk = String(r.publicKey ?? '')
  if (!/^G[A-Z2-7]{55}$/.test(pk)) throw new Error('freighter_no_account')
  return pk
}

export async function freighterNetworkPassphrase(): Promise<string> {
  const r = await freighterMessage({ type: 'REQUEST_NETWORK_DETAILS' }, 5_000)
  const nd = (r.networkDetails ?? {}) as { networkPassphrase?: string }
  return String(nd.networkPassphrase ?? '')
}

/** Assina o envelope XDR (base64) na Freighter e devolve o XDR assinado. */
export async function freighterSign(xdr: string, networkPassphrase: string, address: string): Promise<string> {
  const r = await freighterMessage({ type: 'SUBMIT_TRANSACTION', transactionXdr: xdr, network: undefined, networkPassphrase, accountToSign: address })
  const e = apiErr(r)
  if (e) throw new Error(e)
  const signed = String(r.signedTransaction ?? '')
  if (!signed) throw new Error('freighter_declined')
  return signed
}

/** Envia o XDR assinado ao Horizon (do navegador do usuário) e devolve o hash. */
export async function submitToHorizon(horizon: string, signedXdr: string, f: typeof fetch = fetch): Promise<string> {
  const r = await f(`${horizon.replace(/\/+$/, '')}/transactions`, {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `tx=${encodeURIComponent(signedXdr)}`,
  })
  const d = (await r.json().catch(() => ({}))) as { hash?: string; extras?: { result_codes?: unknown } }
  if (!r.ok || !d.hash) throw new Error(`horizon_rejected:${JSON.stringify(d.extras?.result_codes ?? r.status)}`)
  return d.hash
}
