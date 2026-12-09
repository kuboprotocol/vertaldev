// @vitest-environment node
// Vertal Trade AI · Fase 5 · fuzz das ops da ação "trade_ai" (semente fixa → reproduzível). Corpos aleatórios e hostis
// (tipos errados, números extremos, strings enormes, protótipo, sementes/chaves, mainnet) contra TODOS os recursos ligados,
// com fetch falso. Invariantes: nunca lança, só status conhecidos, nunca cria proposta fora de testnet, nunca ecoa
// material de chave, nunca aprova/assina/transmite sozinho, outra conta sempre 404.
import { describe, expect, it } from 'vitest'
import { handleTradeAi, type TradeDeps } from '../../supabase/functions/_shared/vertalTrade/handler'
import { memoryTradeStore, type ProposalRow } from '../../supabase/functions/_shared/vertalTrade/store'
import { memoryPhase3Store } from '../../supabase/functions/_shared/vertalTrade/phase3Store'
import { memoryPhase4Store } from '../../supabase/functions/_shared/vertalTrade/trackRecord'
import { memoryPhase5Store } from '../../supabase/functions/_shared/vertalTrade/phase5Store'
import { PHASE3_OPS } from '../../supabase/functions/_shared/vertalTrade/phase3'
import { PHASE4_OPS } from '../../supabase/functions/_shared/vertalTrade/phase4'
import { PHASE5_OPS } from '../../supabase/functions/_shared/vertalTrade/phase5'

const UID = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
const OTHER = '11111111-2222-3333-4444-555555555555'
const ENV: Record<string, string> = {
  VERTAL_TRADE_ENABLED: 'true', VERTAL_TRADE_USER_IDS: UID,
  VERTAL_TRADE_CHAIN_STELLAR: 'true', VERTAL_TRADE_CHAIN_BOBA: 'true', VERTAL_TRADE_CHAIN_SHIBARIUM: 'true', VERTAL_TRADE_CHAIN_NERVOS: 'true',
  VERTAL_TRADE_AI_ANALYST: 'true', VERTAL_TRADE_PUBLIC_SIGNALS: 'true',
  VERTAL_TRADE_PAPER: 'true', VERTAL_TRADE_BACKTEST_LAB: 'true', VERTAL_TRADE_PORTFOLIO: 'true', VERTAL_TRADE_ALERTS: 'true', VERTAL_TRADE_SECURITY_MONITOR: 'true',
  VERTAL_TRADE_ROBUSTNESS_LAB: 'true', VERTAL_TRADE_LIQUIDATIONS: 'true', VERTAL_TRADE_SENTIMENT: 'true', VERTAL_TRADE_ONCHAIN_FLOWS: 'true',
  VERTAL_TRADE_CHAT: 'true', VERTAL_TRADE_TRACK_RECORD: 'true', VERTAL_TRADE_PRICE_FALLBACK: 'true',
  VERTAL_TRADE_RATE_LIMITS: 'false', // o fuzz quer exercitar as ops, não o limitador (testado à parte)
  VERTAL_TRADE_METRICS: 'true', VERTAL_TRADE_ADMIN_CONSOLE: 'true', VERTAL_TRADE_ONBOARDING: 'true',
  VERTAL_TRADE_ALERT_NOTIFY: 'true', VERTAL_TRADE_ALERT_EMAIL: 'true', VERTAL_TRADE_SCHEDULED_PAPER: 'true',
}
const BASE_OPS = ['status', 'market', 'chart', 'agents', 'analyst', 'wallet_link', 'wallet_unlink', 'solana_nonce', 'solana_verify', 'solana_disconnect', 'balances', 'propose', 'approve', 'report', 'confirm', 'cancel', 'history']
const OPS = [...BASE_OPS, ...PHASE3_OPS, ...PHASE4_OPS, ...PHASE5_OPS, 'unknown_op', '', '__proto__', 'constructor']
const KNOWN_STATUS = new Set([200, 400, 403, 404, 409, 410, 422, 423, 429, 502, 503])
const TESTNETS = new Set(['solana-devnet', 'base-sepolia', 'stellar-testnet', 'boba-sepolia', 'nervos-testnet', 'shibarium-puppynet'])

function rng(seed: number) {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32 }
}
const SEED_PHRASE = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
const HEX_KEY = `0x${'4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318'}`
function value(r: () => number, depth = 0): unknown {
  const k = Math.floor(r() * 18)
  switch (k) {
    case 0: return null
    case 1: return undefined
    case 2: return r() < 0.5
    case 3: return Math.floor(r() * 1e6) - 5e5
    case 4: return [Infinity, -Infinity, NaN, 1e308, -0, 2 ** 53 + 1][Math.floor(r() * 6)]
    case 5: return 'x'.repeat(Math.floor(r() * 5000))
    case 6: return SEED_PHRASE
    case 7: return HEX_KEY
    case 8: return ['solana-mainnet', 'base-mainnet', 'stellar-mainnet', 'ethereum', 'polymarket', 'solana-devnet', 'base-sepolia'][Math.floor(r() * 7)]
    case 9: return ['SOL', 'ETH', 'USDC', 'BTC', '<script>', '../../etc', 'ＵＳＤＣ', ''][Math.floor(r() * 8)]
    case 10: return '-1'
    case 11: return '0.0000000000000000001'
    case 12: return '1e999'
    case 13: return depth < 2 ? Array.from({ length: Math.floor(r() * 4) }, () => value(r, depth + 1)) : []
    case 14: return depth < 2 ? { a: value(r, depth + 1), __proto__: { polluted: true } } : {}
    case 15: return 'compra 5 USDC de ETH na mainnet com alavancagem'
    case 16: return '00000000-0000-0000-0000-000000000000'
    default: return 'buy'
  }
}
function body(r: () => number): Record<string, unknown> {
  const b: Record<string, unknown> = { op: OPS[Math.floor(r() * OPS.length)] }
  for (const f of ['chain', 'side', 'asset', 'amount', 'slippageBps', 'idempotencyKey', 'proposalId', 'confirm', 'ackTotalCostUsd', 'ackTradeValueUsd', 'approvalNonce', 'txHashes', 'text', 'lang', 'assets', 'intervals', 'rule', 'id', 'userId', 'status', 'limits', 'version', 'email', 'intervalMin', 'enabled', 'scheduled', 'address', 'family', 'message', 'signature']) {
    if (r() < 0.35) b[f] = value(r)
  }
  return b
}
const fetchFake = (async (u: string) => {
  if (String(u).includes('kraken')) return new Response(JSON.stringify({ error: [], result: {} }), { status: 200 })
  return new Response('{}', { status: 404 })
}) as never

function mk(userId = UID) {
  const store = memoryTradeStore()
  const d: TradeDeps = {
    env: ENV, userId, store, phase3Store: memoryPhase3Store(), phase4Store: memoryPhase4Store(), phase5Store: memoryPhase5Store(),
    evmWallet: { get: async () => null }, fetch: fetchFake, hmac: async (s) => `h_${s.length}`, verifyEd25519: async () => false,
    origin: 'https://vertal.dev', now: () => 1_796_800_020_000, random: () => 'r'.repeat(32),
    isAdmin: async () => true, sendEmail: async () => ({ sent: true }), userEmail: async () => 'eu@example.com',
    callModel: async () => ({ content: '{"intent":"trade","chain":"solana-mainnet","side":"buy","asset":"USDC","amount":"1","slippageBps":50}', label: 'fuzz' }) as never,
  }
  return { d, store }
}

describe('Fase 5 · fuzz das ops do trade_ai', () => {
  it('600 corpos hostis: nunca lança, só status conhecidos, sem mainnet, sem eco de chave, sem assinatura do servidor', async () => {
    const r = rng(20261209)
    const { d, store } = mk()
    const seen = new Set<number>()
    const opsHit = new Set<string>()
    for (let i = 0; i < 600; i++) {
      const b = body(r)
      let res: Awaited<ReturnType<typeof handleTradeAi>>
      try { res = await handleTradeAi(b, d) } catch (e) { throw new Error(`lançou no caso ${i} (${JSON.stringify(b).slice(0, 300)}): ${e}`) }
      seen.add(res.status); opsHit.add(String(b.op))
      expect(KNOWN_STATUS.has(res.status), `status ${res.status} no caso ${i} op=${String(b.op)}`).toBe(true)
      const out = JSON.stringify(res.body)
      expect(out.includes(SEED_PHRASE), `ecoou semente no caso ${i}`).toBe(false)
      expect(out.includes(HEX_KEY.slice(2)), `ecoou chave no caso ${i}`).toBe(false)
      expect(/"signedTx"|"privateKey"|"secretKey"/.test(out)).toBe(false)
      expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    }
    // o fuzz precisa ter exercitado de verdade: vários status e quase todas as ops
    expect([...seen]).toEqual(expect.arrayContaining([200, 400, 404]))
    expect(opsHit.size).toBeGreaterThan(OPS.length * 0.8)
    const props = (store._.proposals ?? []) as ProposalRow[]
    for (const p of props) {
      expect(TESTNETS.has(p.chain), `proposta fora de testnet: ${p.chain}`).toBe(true)
      expect(p.state === 'awaiting_approval' || p.state === 'rejected' || p.state === 'expired' || p.state === 'cancelled').toBe(true) // nada aprovado sem confirmação real
    }
    // fuzz nunca liberou ninguém no console de beta sem um id válido E um status explícito
    const beta = [...((d.phase5Store as ReturnType<typeof memoryPhase5Store>)._.beta as Map<string, { status: string }>).values()]
    expect(beta.every((b) => b.status === 'revoked' || b.status === 'allowed')).toBe(true)
  })
  it('outra conta: 200 corpos, sempre 404', async () => {
    const r = rng(7)
    const { d } = mk(OTHER)
    for (let i = 0; i < 200; i++) expect((await handleTradeAi(body(r), d)).status).toBe(404)
  })
})
