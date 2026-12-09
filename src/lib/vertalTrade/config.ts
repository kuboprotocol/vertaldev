/**
 * Vertal Trade AI (aditivo, dez/2026). Front DESLIGADO por padrão: VITE_VERTAL_TRADE.
 * Mesmo ligado, a tela só abre para quem o servidor libera (VERTAL_TRADE_ENABLED + VERTAL_TRADE_USER_IDS no
 * VERTAL_GPU_CONFIG). Carteira não custodial: a Vertal nunca vê chave nem frase-semente; a IA nunca assina.
 */
export const VERTAL_TRADE_ROUTE = '/trade'

export function isVertalTradeEnabled(env: Record<string, unknown> = import.meta.env as Record<string, unknown>): boolean {
  const v = String(env?.VITE_VERTAL_TRADE ?? '').trim().toLowerCase()
  return v === 'true' || v === '1' || v === 'on'
}

export type TradeTab = 'wallet' | 'dashboard' | 'chat' | 'agents' | 'approvals' | 'history' | 'fees' | 'networks' | 'security'
export const TRADE_TABS: TradeTab[] = ['wallet', 'dashboard', 'chat', 'agents', 'approvals', 'history', 'fees', 'networks', 'security']

export function tabFromSearch(search: string): TradeTab {
  const t = new URLSearchParams(search).get('tab') as TradeTab | null
  return t && TRADE_TABS.includes(t) ? t : 'wallet'
}

/** Pedido de trade em linguagem natural (pt-BR, en, es) → intenção. Só monta a intenção: a ordem passa pelo pipeline. */
export interface ParsedTradeIntent { side: 'buy' | 'sell'; amount: string; asset: string; chain: 'solana-devnet' | 'base-sepolia' }

const SOL_ASSETS = ['USDC', 'JUP', 'BONK']
const BASE_ASSETS = ['USDC']

export function parseTradePrompt(text: string): ParsedTradeIntent | null {
  const s = String(text ?? '').trim().toLowerCase().replace(',', '.')
  if (!s || s.length > 300) return null
  const side = /^(\/trade\s+)?(compr\w*|buy|purchase|adquir\w*)\b/.test(s) ? 'buy' : /^(\/trade\s+)?(vend\w*|sell)\b/.test(s) ? 'sell' : null
  if (!side) return null
  const amount = /(\d+(?:\.\d+)?)/.exec(s)?.[1]
  if (!amount) return null
  const wantsBase = /\bbase\b|\beth\b|metamask/.test(s)
  const wantsSol = /\bsol(ana)?\b|phantom|solflare|devnet/.test(s)
  const tokens = (s.toUpperCase().match(/\b(USDC|JUP|BONK)\b/g) ?? [])
  const asset = tokens[0]
  if (!asset) return null
  const chain = wantsBase && !wantsSol ? 'base-sepolia' : 'solana-devnet'
  if (chain === 'base-sepolia' && !BASE_ASSETS.includes(asset)) return null
  if (chain === 'solana-devnet' && !SOL_ASSETS.includes(asset)) return null
  return { side, amount, asset, chain }
}

/** Chave de idempotência por clique (o servidor devolve a mesma proposta se o pedido repetir). */
export function newIdempotencyKey(): string {
  const r = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`
  return `vt-${r.replace(/[^A-Za-z0-9]/g, '')}`.slice(0, 64)
}
