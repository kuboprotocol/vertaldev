// Leitura ao vivo por JSON-RPC puro (sem dependências). Só leitura: nada aqui assina ou envia transação.
export async function rpc<T>(url: string, method: string, params: unknown[] = [], timeoutMs = 6000): Promise<T> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: ctrl.signal,
    })
    const j = (await r.json()) as { result?: T; error?: { message?: string } }
    if (j.error) throw new Error(j.error.message ?? 'rpc error')
    return j.result as T
  } finally {
    clearTimeout(t)
  }
}

export const hexToNumber = (h: string) => Number.parseInt(h, 16)

export function formatUnits(raw: string, decimals = 18, digits = 2): string {
  const n = BigInt(raw)
  const base = 10n ** BigInt(decimals)
  const whole = n / base
  const frac = (n % base).toString().padStart(decimals, '0').slice(0, digits)
  return `${whole.toLocaleString()}${digits ? `.${frac}` : ''}`
}

export interface Eip1193 {
  request(args: { method: string; params?: unknown[] }): Promise<unknown>
}

export function injectedWallet(): Eip1193 | null {
  const w = window as unknown as { ethereum?: Eip1193 }
  return w.ethereum && typeof w.ethereum.request === 'function' ? w.ethereum : null
}
