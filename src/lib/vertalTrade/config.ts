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

export type TradeBaseTab = 'wallet' | 'dashboard' | 'chat' | 'agents' | 'approvals' | 'history' | 'fees' | 'networks' | 'security'
/** Fase 3: abas que só aparecem quando o servidor liga o recurso (status.phase3). */
export type TradeP3Tab = 'paper' | 'lab' | 'portfolio' | 'alerts' | 'monitor'
/** Fase 4: idem (status.phase4). A aba 'intel' aparece se qualquer um dos três recursos estiver ligado. */
export type TradeP4Tab = 'robust' | 'intel' | 'record'
/** Fase 5: console de beta (só admin, status.phase5.adminConsole + status.isAdmin). */
export type TradeP5Tab = 'beta'
/** Fase 6: cada aba com o próprio flag do servidor (status.phase6). */
export type TradeP6Tab = 'research' | 'risk' | 'leaders' | 'devswap'
/** Fase 7: recibos da taxa (status.phase7.feeReconcile) e painel de taxas só para admin (status.phase7Admin). */
export type TradeP7Tab = 'receipts' | 'feeadmin'
/** Fase 8: histórico unificado (status.phase8.unifiedHistory) e permissões de tokens (status.phase8.approvalsV2). */
export type TradeP8Tab = 'unified' | 'permissions'
export type TradeTab = TradeBaseTab | TradeP3Tab | TradeP4Tab | TradeP5Tab | TradeP6Tab | TradeP7Tab | TradeP8Tab
export const TRADE_TABS: TradeBaseTab[] = ['wallet', 'dashboard', 'chat', 'agents', 'approvals', 'history', 'fees', 'networks', 'security']
export const TRADE_P3_TABS: Array<{ tab: TradeP3Tab; flag: 'paper' | 'backtestLab' | 'portfolio' | 'alerts' | 'securityMonitor' }> = [
  { tab: 'paper', flag: 'paper' }, { tab: 'lab', flag: 'backtestLab' }, { tab: 'portfolio', flag: 'portfolio' }, { tab: 'alerts', flag: 'alerts' }, { tab: 'monitor', flag: 'securityMonitor' },
]

export type P4Flag = 'robustnessLab' | 'liquidations' | 'sentiment' | 'onchainFlows' | 'tradeChat' | 'trackRecord' | 'priceFallback'
export const TRADE_P4_TABS: Array<{ tab: TradeP4Tab; flags: P4Flag[] }> = [
  { tab: 'robust', flags: ['robustnessLab'] }, { tab: 'intel', flags: ['liquidations', 'sentiment', 'onchainFlows'] }, { tab: 'record', flags: ['trackRecord'] },
]
export const p4TabOn = (tab: TradeP4Tab, phase4: Partial<Record<P4Flag, boolean>> | null | undefined): boolean =>
  !!phase4 && (TRADE_P4_TABS.find((x) => x.tab === tab)?.flags.some((f) => phase4[f] === true) ?? false)

export const TRADE_P5_TABS: TradeP5Tab[] = ['beta']
export const p5TabOn = (tab: TradeP5Tab, status: { phase5?: { adminConsole?: boolean } | null; isAdmin?: boolean } | null | undefined): boolean =>
  tab === 'beta' && !!status?.phase5?.adminConsole && status?.isAdmin === true

type P6Flag = 'aiAnalystV2' | 'labV2' | 'riskAnalytics' | 'leaderboard' | 'solanaDevnetSwap'
export const TRADE_P6_TABS: Array<{ tab: TradeP6Tab; flags: P6Flag[] }> = [
  { tab: 'research', flags: ['aiAnalystV2', 'labV2'] }, { tab: 'risk', flags: ['riskAnalytics'] }, { tab: 'leaders', flags: ['leaderboard'] }, { tab: 'devswap', flags: ['solanaDevnetSwap'] },
]
export const p6TabOn = (tab: TradeP6Tab, phase6: Partial<Record<P6Flag, boolean>> | null | undefined): boolean =>
  !!phase6 && (TRADE_P6_TABS.find((x) => x.tab === tab)?.flags.some((f) => phase6[f] === true) ?? false)

export function tabFromSearch(search: string): TradeTab {
  const t = new URLSearchParams(search).get('tab') as TradeTab | null
  return t && ((TRADE_TABS as string[]).includes(t) || TRADE_P3_TABS.some((x) => x.tab === t) || TRADE_P4_TABS.some((x) => x.tab === t) || (TRADE_P5_TABS as string[]).includes(t) || TRADE_P6_TABS.some((x) => x.tab === t) || (TRADE_P7_TABS as string[]).includes(t) || (TRADE_P8_TABS as string[]).includes(t)) ? t : 'wallet'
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

export const TRADE_P7_TABS: TradeP7Tab[] = ['receipts', 'feeadmin']
export const p7TabOn = (tab: TradeP7Tab, status: { phase7?: { feeReconcile?: boolean; adminFees?: boolean } | null; phase7Admin?: boolean } | null | undefined): boolean =>
  tab === 'receipts' ? !!status?.phase7?.feeReconcile : !!status?.phase7?.adminFees && status?.phase7Admin === true

export const TRADE_P8_TABS: TradeP8Tab[] = ['unified', 'permissions']
export interface Phase8Status { humanReasons?: boolean; walletGuide?: boolean; mantleFeeLeg?: boolean; unifiedHistory?: boolean; approvalsV2?: boolean; suspiciousContracts?: boolean }
export const p8TabOn = (tab: TradeP8Tab, status: { phase8?: Phase8Status | null } | null | undefined): boolean =>
  tab === 'unified' ? !!status?.phase8?.unifiedHistory : !!status?.phase8?.approvalsV2
