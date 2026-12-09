// Phantom e Solflare pelo Wallet Standard (sem dependência nova): descobre as carteiras instaladas, conecta,
// assina a mensagem de vínculo e manda a carteira ASSINAR E ENVIAR a transação (o servidor nunca assina nem envia).
import { b58encode, fromBase64, toBase64 } from '../../../supabase/functions/_shared/vertalTrade/b58'

export interface StdAccount { address: string; publicKey: Uint8Array }
export interface StdWallet {
  name: string
  icon?: string
  accounts: StdAccount[]
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  features: Record<string, any>
}

export type SolanaWalletKind = 'phantom' | 'solflare'

export function kindOf(name: string): SolanaWalletKind | null {
  const n = name.toLowerCase()
  return n.includes('phantom') ? 'phantom' : n.includes('solflare') ? 'solflare' : null
}

/** Descobre carteiras Wallet Standard (Phantom/Solflare registram-se sozinhas). */
export function discoverSolanaWallets(win: Window = window, waitMs = 300): Promise<StdWallet[]> {
  return new Promise((resolve) => {
    const found: StdWallet[] = []
    const register = (...ws: StdWallet[]) => {
      for (const w of ws) if (w && kindOf(w.name) && !found.includes(w)) found.push(w)
      return () => {}
    }
    const api = { register }
    const onRegister = (e: Event) => {
      const cb = (e as CustomEvent).detail
      if (typeof cb === 'function') cb(api)
    }
    win.addEventListener('wallet-standard:register-wallet', onRegister as EventListener)
    try {
      win.dispatchEvent(new CustomEvent('wallet-standard:app-ready', { detail: api }))
    } catch { /* ambiente sem CustomEvent */ }
    setTimeout(() => {
      win.removeEventListener('wallet-standard:register-wallet', onRegister as EventListener)
      resolve(found.filter((w) => w.features['solana:signAndSendTransaction'] && w.features['standard:connect']))
    }, waitMs)
  })
}

export async function connectWallet(w: StdWallet): Promise<StdAccount> {
  const r = await w.features['standard:connect'].connect()
  const acc = (r?.accounts ?? w.accounts)[0] as StdAccount | undefined
  if (!acc) throw new Error('no_account')
  return acc
}

/** Assina a mensagem de vínculo (texto legível) e devolve a assinatura em base64. */
export async function signLinkMessage(w: StdWallet, account: StdAccount, message: string): Promise<string> {
  const f = w.features['solana:signMessage']
  if (!f) throw new Error('sign_message_not_supported')
  const [out] = await f.signMessage({ account, message: new TextEncoder().encode(message) })
  return toBase64(out.signature as Uint8Array)
}

/** A carteira mostra a transação, o usuário assina e a própria carteira transmite. Devolve a assinatura (base58). */
export async function signAndSend(w: StdWallet, account: StdAccount, txBase64: string, chain = 'solana:devnet'): Promise<string> {
  const f = w.features['solana:signAndSendTransaction']
  const [out] = await f.signAndSendTransaction({ account, chain, transaction: fromBase64(txBase64) })
  return b58encode(out.signature as Uint8Array)
}
