// @vitest-environment node
// Vertal Trade AI · Fase 8 (tudo desligado por padrão; só testnet): motivo humano na proposta recusada, guia das carteiras de
// teste, perna da taxa na Mantle Sepolia (roteador v1, sobre a saída), histórico unificado com CSV e conferência na rede,
// permissões de tokens (allowance) + revogar (o usuário assina) e avisos de contrato suspeito. Fetch falso — nenhuma rede real.
import { describe, expect, it } from 'vitest'
import { handleTradeAi, type TradeDeps } from '../../supabase/functions/_shared/vertalTrade/handler'
import { memoryTradeStore, type ProposalRow } from '../../supabase/functions/_shared/vertalTrade/store'
import { phase8Flags } from '../../supabase/functions/_shared/vertalTrade/config'
import { buildRegistry } from '../../supabase/functions/_shared/vertalTrade/adapters/registry'
import { encodeSweepWithFeeV1, encodeUnwrapWithFeeV1, EVM_TESTNETS, evmTestnetAdapter, validFeeBips } from '../../supabase/functions/_shared/vertalTrade/adapters/evmTestnet'
import {
  allowanceTargets, buildUnifiedHistory, csvCell, encodeAllowanceCall, encodeRevoke, explorerTx, integrityVerdict, onchainStatus, PERMIT2, PHASE8_OPS,
  summarizeUnified, unifiedCsv, INTEGRITY_BATCH, loadScamList, _resetScamCache,
} from '../../supabase/functions/_shared/vertalTrade/phase8'
import { memoryPhase7Store } from '../../supabase/functions/_shared/vertalTrade/phase7Store'
import { BASE_SEPOLIA_DEX, BASE_SEPOLIA_TOKENS } from '../../supabase/functions/_shared/vertalTrade/adapters/base'
import { humanRejection, simulationKind } from '../../src/lib/vertalTrade/humanReasons'
import { buildGuide, faucetLinks, GUIDE_UI, hasFeeBalance, MIN_FEE_BALANCE } from '../../src/lib/vertalTrade/walletGuide'
import { TRADE_P8_UI } from '../../src/lib/vertalTrade/i18nPhase8'
import { p8TabOn, tabFromSearch, TRADE_P8_TABS } from '../../src/lib/vertalTrade/config'
import { TRADE_AI_DOCS } from '../../src/config/tradeAiDocs'

const UID = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
const T0 = 1_796_800_000_000
const EVM_FEE = '0x9b3ac4Ac787Da2FeeB2Dc6D70378970659f6Bc5A'
const USER_EVM = '0x05629f8826a5a8db48b7e28c4d047925b2ea9aff'
const SCAM = '0x101ce0cedd142f199c9ef61739ae59b6611a0fc0'
const TXH = '0x' + 'ab'.repeat(32)
const j = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } })
const pad = (h: string) => h.replace(/^0x/, '').toLowerCase().padStart(64, '0')
const hex = (n: bigint) => '0x' + n.toString(16)
const BASE = { VERTAL_TRADE_ENABLED: 'true', VERTAL_TRADE_USER_IDS: UID }
const ALL8 = {
  ...BASE, VERTAL_TRADE_HUMAN_REASONS: 'true', VERTAL_TRADE_WALLET_GUIDE: 'true', VERTAL_TRADE_MANTLE_FEE_LEG: 'true',
  VERTAL_TRADE_UNIFIED_HISTORY: 'true', VERTAL_TRADE_APPROVALS_V2: 'true', VERTAL_TRADE_SUSPICIOUS_CONTRACTS: 'true',
}

type RpcHandler = (method: string, params: unknown[], url: string) => unknown
function rpcFetch(h: RpcHandler, extra: (u: string) => Response | null = () => null) {
  return (async (u: string, init?: RequestInit) => {
    const e = extra(u)
    if (e) return e
    if (init?.body) {
      const b = JSON.parse(String(init.body)) as { method: string; params: unknown[] }
      try {
        const r = h(b.method, b.params, u)
        if (r instanceof Error) return j({ jsonrpc: '2.0', id: 1, error: { message: r.message } })
        return j({ jsonrpc: '2.0', id: 1, result: r })
      } catch (err) { return j({ jsonrpc: '2.0', id: 1, error: { message: String(err) } }) }
    }
    return j({}, 404)
  }) as never
}

function deps(env: Record<string, string>, over: Partial<TradeDeps> = {}, f?: TradeDeps['fetch']) {
  const store = memoryTradeStore()
  const d: TradeDeps = {
    env, userId: UID, store, evmWallet: { get: async () => null }, fetch: (f ?? (async () => j({}, 404))) as never,
    hmac: async (s) => `h_${s.length}`, verifyEd25519: async () => false, origin: 'https://vertal.dev', now: () => T0, random: () => 'r'.repeat(32), ...over,
  }
  return { d, store }
}

function proposal(id: string, over: Partial<ProposalRow> = {}): ProposalRow {
  return {
    id, user_id: UID, idempotency_key: `k_${id}`, chain: 'base-sepolia', venue: 'uniswap-v3:500', side: 'sell', asset: 'USDC', amount_in: '1', amount_in_base: '1000000',
    expected_out_base: '1', min_out_base: '1', slippage_bps: 50, trade_value_usd: 1, costs: {} as never, risk: {}, simulation: {}, unsigned_txs: [], fingerprint: '',
    source: 'manual', signal_id: null, state: 'confirmed', approval_nonce: null, tx_hash: TXH, owner: USER_EVM, expires_at: 't',
    created_at: '2026-12-09T10:00:00.000Z', updated_at: 't', ...over,
  }
}

// ───────────────────────────── flags ─────────────────────────────

describe('Fase 8 · flags (tudo desligado por padrão)', () => {
  it('nenhum recurso ligado sem flag', () => {
    expect(Object.values(phase8Flags({})).every((v) => v === false)).toBe(true)
    expect(Object.values(phase8Flags(ALL8)).every((v) => v === true)).toBe(true)
  })
  it('status leva os flags da Fase 8 (todos falsos por padrão)', async () => {
    const { d } = deps(BASE)
    const r = await handleTradeAi({ op: 'status' }, d)
    expect(r.status).toBe(200)
    expect(Object.values(r.body.phase8 as Record<string, boolean>).every((v) => v === false)).toBe(true)
  })
  it('cada op da Fase 8 responde 404 feature_disabled sem o seu flag', async () => {
    const { d } = deps(BASE, { evmWallet: { get: async () => ({ address: USER_EVM, chain_id: 84532, connected_at: 't' }) } })
    for (const op of PHASE8_OPS) {
      const r = await handleTradeAi({ op }, d)
      expect(r.status, op).toBe(404)
      expect(r.body.error).toBe('feature_disabled')
    }
  })
  it('a conta fora da lista continua sem acesso (404)', async () => {
    const { d } = deps(ALL8, { userId: '00000000-0000-4000-8000-000000000001' })
    expect((await handleTradeAi({ op: 'history_unified' }, d)).status).toBe(404)
  })
  it('semente/chave no corpo é recusada antes de qualquer op da Fase 8', async () => {
    const { d } = deps(ALL8)
    const r = await handleTradeAi({ op: 'allowances', note: 'abandon '.repeat(11) + 'about' }, d)
    expect(r.status).toBe(400)
    expect(r.body.error).toBe('secret_material_refused')
  })
})

// ───────────────────────────── histórico unificado ─────────────────────────────

describe('Fase 8 · histórico unificado', () => {
  const props = [
    proposal('p1', { chain: 'base-sepolia', created_at: '2026-12-09T10:00:00.000Z' }),
    proposal('p2', { chain: 'stellar-testnet', tx_hash: 'cd'.repeat(32), created_at: '2026-12-09T12:00:00.000Z', state: 'failed' }),
    proposal('p3', { chain: 'kaia-kairos', tx_hash: null, state: 'rejected', created_at: '2026-12-09T11:00:00.000Z' }),
  ]
  const events = [{ proposal_id: null, user_id: UID, step: 'devnet_swap_report', data: { signature: '5'.repeat(88), ok: true, feeCollected: true }, created_at: '2026-12-09T13:00:00.000Z' }]
  const fees = [{ proposal_id: 'p1', user_id: UID, chain: 'base-sepolia' as const, asset: 'USDC', traded_base: '1000000', fee_base: '1000', fee_bps: 10, fee_usd: 0.001, status: 'collected' as const }]
  const receipts = [{ proposal_id: 'p1', user_id: UID, chain: 'base-sepolia', asset: 'USDC', recipient: EVM_FEE, tx_hash: TXH, fee_base: '1000', decimals: 6, fee_usd: 0.001, status: 'verified', method: 'erc20_transfer_log', observed_base: '1000', reason: null, checked_at: 't', created_at: 't' }] as never[]

  it('junta propostas de todas as redes + trocas da devnet, mais novo primeiro, com taxa e recibo', () => {
    const rows = buildUnifiedHistory(props, events, fees, receipts)
    expect(rows.map((r) => r.id)).toEqual([`sol:${'5'.repeat(88)}`, 'p2', 'p3', 'p1'])
    const p1 = rows.find((r) => r.id === 'p1')!
    expect(p1.fee?.status).toBe('collected')
    expect(p1.receipt?.status).toBe('verified')
    expect(p1.explorerTx).toBe(`https://sepolia.basescan.org/tx/${TXH}`)
    expect(rows[0].explorerTx).toContain('cluster=devnet')
    expect(rows.find((r) => r.id === 'p3')!.explorerTx).toBeNull()
  })
  it('filtro por rede e resumo', () => {
    expect(buildUnifiedHistory(props, events, fees, receipts, 'stellar-testnet').map((r) => r.id)).toEqual(['p2'])
    const s = summarizeUnified(buildUnifiedHistory(props, events, fees, receipts))
    expect(s.byChain['solana-devnet']).toBe(1)
    expect(s.feeByReceipt.verified).toBe(1)
    expect(s.feeByReceipt.pending).toBe(1) // a troca da devnet ainda sem recibo
  })
  it('CSV: cabeçalho, uma linha por operação e proteção contra fórmula', () => {
    const csv = unifiedCsv(buildUnifiedHistory(props, events, fees, receipts))
    const lines = csv.trim().split('\r\n')
    expect(lines[0]).toBe('created_at,id,kind,chain,side,asset,amount,value_usd,state,tx_hash,fee_status,fee_usd,fee_asset,fee_receipt,receipt_method,explorer')
    expect(lines).toHaveLength(5)
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`)
    expect(csvCell('-12.5')).toBe('-12.5')
    expect(csvCell('@cmd')).toBe(`'@cmd`)
  })
  it('op history_unified e history_unified_csv (com recibos da Fase 7 quando houver)', async () => {
    const { d, store } = deps(ALL8, { phase7Store: memoryPhase7Store() })
    for (const p of props) await store.insertProposal(p)
    await store.addFee(fees[0])
    const r = await handleTradeAi({ op: 'history_unified' }, d)
    expect(r.status).toBe(200)
    expect((r.body.rows as unknown[]).length).toBe(3)
    expect(r.body.testnetOnly).toBe(true)
    const c = await handleTradeAi({ op: 'history_unified_csv', chain: 'base-sepolia' }, d)
    expect(c.body.count).toBe(1)
    expect(String(c.body.csv)).toContain('p1')
  })
  it('explorador só para redes conhecidas', () => {
    expect(explorerTx('stellar-testnet', 'aa')).toBe('https://stellar.expert/explorer/testnet/tx/aa')
    expect(explorerTx('ethereum', 'aa')).toBeNull()
    expect(explorerTx('kaia-kairos', TXH)).toBe(`https://kairos.kaiascan.io/tx/${TXH}`)
  })
})

describe('Fase 8 · integridade (registro × rede)', () => {
  it('veredito por estado salvo × resultado na rede', () => {
    expect(integrityVerdict('confirmed', 'success')).toBe('ok')
    expect(integrityVerdict('confirmed', 'reverted')).toBe('mismatch')
    expect(integrityVerdict('confirmed', 'not_found')).toBe('not_found')
    expect(integrityVerdict('failed', 'success')).toBe('mismatch')
    expect(integrityVerdict('failed', 'reverted')).toBe('ok')
    expect(integrityVerdict('submitted', 'success')).toBe('behind')
    expect(integrityVerdict('submitted', 'not_found')).toBe('pending')
    expect(integrityVerdict('confirmed', 'unverifiable')).toBe('unverifiable')
  })
  it('EVM: recibo 0x1 = success, 0x0 = reverted, null = not_found; nó de outra rede = unverifiable', async () => {
    let status: string | null = '0x1'
    let chain = hex(84532n)
    const f = rpcFetch((m) => (m === 'eth_chainId' ? chain : m === 'eth_getTransactionReceipt' ? (status === null ? null : { status }) : null))
    expect(await onchainStatus({}, f, 'base-sepolia', TXH)).toBe('success')
    status = '0x0'; expect(await onchainStatus({}, f, 'base-sepolia', TXH)).toBe('reverted')
    status = null; expect(await onchainStatus({}, f, 'base-sepolia', TXH)).toBe('not_found')
    chain = hex(8453n); status = '0x1'; expect(await onchainStatus({}, f, 'base-sepolia', TXH)).toBe('unverifiable')
  })
  it('Solana, Stellar e CKB', async () => {
    const sol = rpcFetch((m) => (m === 'getSignatureStatuses' ? { value: [{ err: null, confirmationStatus: 'finalized' }] } : null))
    expect(await onchainStatus({}, sol, 'solana-devnet', '5'.repeat(88))).toBe('success')
    const solErr = rpcFetch(() => ({ value: [{ err: { InstructionError: [0, 'x'] } }] }))
    expect(await onchainStatus({}, solErr, 'solana-devnet', '5'.repeat(88))).toBe('reverted')
    const xlm404 = (async () => new Response('{}', { status: 404 })) as never
    expect(await onchainStatus({}, xlm404, 'stellar-testnet', 'cd'.repeat(32))).toBe('not_found')
    const xlmOk = (async () => j({ successful: true })) as never
    expect(await onchainStatus({}, xlmOk, 'stellar-testnet', 'cd'.repeat(32))).toBe('success')
    const ckb = rpcFetch(() => ({ tx_status: { status: 'committed' } }))
    expect(await onchainStatus({}, ckb, 'nervos-testnet', TXH)).toBe('success')
    const down = (async () => { throw new Error('offline') }) as never
    expect(await onchainStatus({}, down, 'base-sepolia', TXH)).toBe('unverifiable')
    expect(await onchainStatus({}, down, 'ethereum-mainnet', TXH)).toBe('unverifiable')
  })
  it('op history_integrity confere no máximo o lote e aponta o que não bate', async () => {
    const f = rpcFetch((m) => (m === 'eth_chainId' ? hex(84532n) : m === 'eth_getTransactionReceipt' ? { status: '0x0' } : null))
    const { d, store } = deps(ALL8, {}, f)
    for (let i = 0; i < INTEGRITY_BATCH + 3; i++) await store.insertProposal(proposal(`q${i}`, { tx_hash: '0x' + (i + 10).toString(16).padStart(64, '0') }))
    const r = await handleTradeAi({ op: 'history_integrity' }, d)
    expect(r.status).toBe(200)
    expect(r.body.checked).toBe(INTEGRITY_BATCH)
    expect((r.body.counts as Record<string, number>).mismatch).toBe(INTEGRITY_BATCH)
  })
})

// ───────────────────────────── permissões de tokens ─────────────────────────────

describe('Fase 8 · permissões (allowance) e revogar', () => {
  const USDC = BASE_SEPOLIA_TOKENS.USDC.address
  const wallet = { get: async () => ({ address: USER_EVM, chain_id: 84532, connected_at: 't' }) }
  const MAX = (1n << 256n) - 1n
  const allowFetch = (values: Record<string, bigint>, chainId = 84532n) => rpcFetch((m, p) => {
    if (m === 'eth_chainId') return hex(chainId)
    if (m === 'eth_call') {
      const c = p[0] as { to: string; data: string }
      if (c.data.startsWith('0xdd62ed3e')) {
        const spender = '0x' + c.data.slice(-40)
        return '0x' + pad(hex(values[spender.toLowerCase()] ?? 0n))
      }
      if (c.data.startsWith('0x095ea7b3')) return '0x' + pad('0x1')
    }
    return null
  })

  it('codificação: allowance(owner, spender) e approve(spender, 0)', () => {
    expect(encodeAllowanceCall(USER_EVM, PERMIT2)).toBe('0xdd62ed3e' + pad(USER_EVM) + pad(PERMIT2))
    expect(encodeRevoke(PERMIT2)).toBe('0x095ea7b3' + pad(PERMIT2) + '0'.repeat(64))
  })
  it('alvos: só redes ligadas; gastadores extras validados e limitados', () => {
    const t = allowanceTargets(BASE, ['0x' + '1'.repeat(40), 'lixo', ...Array.from({ length: 9 }, (_, i) => '0x' + String(i).repeat(40))])
    expect(t.map((x) => x.chain)).toEqual(['base-sepolia'])
    expect(t[0].spenders.filter((s) => s.label === 'custom')).toHaveLength(5)
    const k = allowanceTargets({ ...BASE, VERTAL_TRADE_CHAIN_KAIA_KAIROS: 'true', VERTAL_TRADE_CHAIN_POLYGON_AMOY: 'true' })
    expect(k.map((x) => x.chain)).toEqual(['base-sepolia', 'kaia-kairos']) // Amoy sem token de teste conhecido
  })
  it('sem carteira EVM ligada: 400 wallet_not_connected (o endereço nunca vem do corpo)', async () => {
    const { d } = deps(ALL8)
    const r = await handleTradeAi({ op: 'allowances', owner: USER_EVM }, d)
    expect(r.status).toBe(400)
    expect(r.body.error).toBe('wallet_not_connected')
  })
  it('lista o que está autorizado, marca ilimitado e contrato de lista pública de golpe', async () => {
    _resetScamCache()
    const f = allowFetch({ [BASE_SEPOLIA_DEX.swapRouter02.toLowerCase()]: MAX, [SCAM]: 5n })
    const { d } = deps(ALL8, { evmWallet: wallet }, f)
    const r = await handleTradeAi({ op: 'allowances', spenders: [SCAM] }, { ...d, fetch: ((u: string, i?: RequestInit) => (u.includes('scam-database') ? Promise.resolve(j([SCAM])) : (f as never as (u: string, i?: RequestInit) => Promise<Response>)(u, i))) as never })
    expect(r.status).toBe(200)
    const items = r.body.items as Array<Record<string, unknown>>
    expect(items).toHaveLength(2)
    const router = items.find((x) => x.spenderLabel === 'uniswap_v3_router')!
    expect(router.unlimited).toBe(true)
    expect(router.risk).toBe('unlimited')
    const bad = items.find((x) => String(x.spender).toLowerCase() === SCAM)!
    expect(bad.suspicious).toBe(true)
    expect(bad.risk).toBe('listed_scam')
    expect(r.body.suspiciousList).toBe('loaded')
  })
  it('nó RPC de outra rede: não lê nada daquela rede (erro explícito)', async () => {
    const { d } = deps(ALL8, { evmWallet: wallet }, allowFetch({}, 8453n))
    const r = await handleTradeAi({ op: 'allowances' }, d)
    expect((r.body.items as unknown[]).length).toBe(0)
    expect(r.body.errors).toEqual([{ chain: 'base-sepolia', reason: 'wrong_chain' }])
  })
  it('revoke_propose: transação SEM assinatura approve(spender, 0) para a MetaMask assinar', async () => {
    const f = allowFetch({ [PERMIT2.toLowerCase()]: 7n })
    const { d, store } = deps(ALL8, { evmWallet: wallet }, f)
    const r = await handleTradeAi({ op: 'revoke_propose', chain: 'base-sepolia', token: USDC, spender: PERMIT2 }, d)
    expect(r.status).toBe(200)
    expect(r.body.signer).toBe('user_wallet')
    expect(r.body.custody).toBe('non_custodial')
    expect(r.body.unsignedTx).toEqual({ kind: 'evm_tx', chainId: 84532, from: USER_EVM, to: USDC, data: encodeRevoke(PERMIT2), value: '0x0' })
    expect(JSON.stringify(r.body)).not.toMatch(/signature|privateKey|rawTransaction/i)
    expect((store._.events as Array<{ step: string }>).some((e) => e.step === 'revoke_proposed')).toBe(true)
  })
  it('revoke_propose recusa mainnet, rede desligada, token desconhecido e permissão já zerada', async () => {
    const { d } = deps(ALL8, { evmWallet: wallet }, allowFetch({}))
    expect((await handleTradeAi({ op: 'revoke_propose', chain: 'base-mainnet', token: USDC, spender: PERMIT2 }, d)).status).toBe(400)
    expect((await handleTradeAi({ op: 'revoke_propose', chain: 'kaia-kairos', token: USDC, spender: PERMIT2 }, d)).body.error).toBe('chain_not_enabled')
    expect((await handleTradeAi({ op: 'revoke_propose', chain: 'base-sepolia', token: '0x' + '2'.repeat(40), spender: PERMIT2 }, d)).body.error).toBe('unknown_token')
    expect((await handleTradeAi({ op: 'revoke_propose', chain: 'base-sepolia', token: USDC, spender: PERMIT2 }, d)).body.error).toBe('nothing_to_revoke')
    const mainnetNode = deps(ALL8, { evmWallet: wallet }, allowFetch({ [PERMIT2.toLowerCase()]: 1n }, 8453n)).d
    expect((await handleTradeAi({ op: 'revoke_propose', chain: 'base-sepolia', token: USDC, spender: PERMIT2 }, mainnetNode)).body.error).toBe('mainnet_blocked')
  })
  it('contract_check: lista pública; indisponível = null (nunca "seguro")', async () => {
    _resetScamCache()
    const { d } = deps(ALL8, {}, (async () => j([SCAM])) as never)
    const r = await handleTradeAi({ op: 'contract_check', address: SCAM }, d)
    expect(r.body.listed).toBe(true)
    _resetScamCache()
    const down = deps(ALL8, {}, (async () => new Response('x', { status: 500 })) as never).d
    const r2 = await handleTradeAi({ op: 'contract_check', address: SCAM }, down)
    expect(r2.body.listed).toBeNull()
    expect(r2.body.listAvailable).toBe(false)
    expect((await handleTradeAi({ op: 'contract_check', address: 'xyz' }, down)).status).toBe(400)
    expect(await loadScamList((async () => j({ not: 'a list' })) as never, T0)).toBeNull()
  })
})

// ───────────────────────────── Mantle Sepolia: taxa na mesma transação ─────────────────────────────

describe('Fase 8 · Mantle Sepolia: perna da taxa no roteador v1 (sobre a saída)', () => {
  const cfg = EVM_TESTNETS['mantle-sepolia']
  const f = rpcFetch((m, p) => {
    if (m === 'eth_chainId') return '0x138b'
    if (m === 'eth_gasPrice') return '0x1'
    if (m === 'eth_call') {
      const c = p[0] as { data: string }
      if (c.data.startsWith('0xc6a5026a')) return '0x' + pad(hex(581_000_000_000n)) + pad('0x1') + pad('0x1') + pad(hex(80_000n))
      if (c.data.startsWith('0xdd62ed3e')) return '0x' + pad('0x0')
    }
    return '0x0'
  })
  const feeReq = { recipient: EVM_FEE, amountBase: 1_000_000_000_000n, bps: 10 }
  it('seletores conferidos: unwrapWETH9WithFee 0x9b2c0a37 e sweepTokenWithFee 0xe0e189a0', () => {
    expect(encodeUnwrapWithFeeV1(1n, USER_EVM, 10, EVM_FEE).slice(0, 10)).toBe('0x9b2c0a37')
    expect(encodeSweepWithFeeV1(cfg.asset.address, 1n, USER_EVM, 10, EVM_FEE).slice(0, 10)).toBe('0xe0e189a0')
    expect(validFeeBips(10)).toBe(true)
    expect(validFeeBips(0)).toBe(false)
    expect(validFeeBips(101)).toBe(false)
    expect(validFeeBips(12.5)).toBe(false)
  })
  it('compra com o flag: UMA transação (multicall: troca → roteador + sweepTokenWithFee → usuário e Vertal)', async () => {
    const a = evmTestnetAdapter(cfg, { rpc: 'x', fetch: f, now: () => T0, v1FeeLeg: true })
    const q = await a.quote({ side: 'buy', asset: 'WETH', amount: '0.001', slippageBps: 50, owner: USER_EVM })
    const txs = await a.buildUnsignedTxs(q, USER_EVM, 'tp_m8', feeReq)
    expect(txs).toHaveLength(1)
    const p = txs[0].payload as { data: string; value: string; to: string }
    expect(p.to.toLowerCase()).toBe(cfg.dex!.router.toLowerCase())
    expect(p.data.startsWith('0xac9650d8')).toBe(true)
    expect(p.data).toContain('414bf389' + pad(cfg.dex!.wnative) + pad(cfg.asset.address) + pad(hex(100n)) + pad(cfg.dex!.router))
    expect(p.data).toContain('e0e189a0' + pad(cfg.asset.address))
    expect(p.data).toContain(pad(USER_EVM) + pad(hex(10n)) + pad(EVM_FEE))
    expect(BigInt(p.value)).toBe(BigInt(q.inputBaseUnits)) // a taxa sai da saída, não aumenta o valor enviado
    expect(txs[0].feeLeg).toMatchObject({ recipient: EVM_FEE, asset: 'WETH', bps: 10, basis: 'output_bips', mode: 'same_transaction' })
    expect(BigInt(txs[0].feeLeg!.amountBase)).toBe((BigInt(q.outputBaseUnits) * 10n) / 10_000n)
    expect(txs[0].feeLegSkipped).toBeNull()
  })
  it('venda com o flag: approve + multicall(troca → roteador, unwrapWETH9WithFee → usuário e Vertal)', async () => {
    const a = evmTestnetAdapter(cfg, { rpc: 'x', fetch: f, now: () => T0, v1FeeLeg: true })
    const q = await a.quote({ side: 'sell', asset: 'WETH', amount: '0.001', slippageBps: 50, owner: USER_EVM })
    const txs = await a.buildUnsignedTxs(q, USER_EVM, 'tp_s8', feeReq)
    expect(txs.map((t) => t.description)).toEqual(['approve:WETH', 'swap:sell:WETH'])
    const dta = (txs[1].payload as { data: string }).data
    expect(dta).toContain('9b2c0a37')
    expect(dta).toContain(pad(USER_EVM) + pad(hex(10n)) + pad(EVM_FEE))
    expect(dta).not.toContain('49404b7c')
    expect(txs[0].feeLeg).toBeNull() // o approve não leva taxa
    expect(txs[1].feeLeg).toMatchObject({ asset: 'MNT', basis: 'output_bips' })
  })
  it('sem o flag: igual à Fase 7 (perna fora, com motivo); bps fracionário: perna fora com motivo', async () => {
    const off = evmTestnetAdapter(cfg, { rpc: 'x', fetch: f, now: () => T0 })
    const q = await off.quote({ side: 'buy', asset: 'WETH', amount: '0.001', slippageBps: 50, owner: USER_EVM })
    const t0 = await off.buildUnsignedTxs(q, USER_EVM, 'a', feeReq)
    expect(t0[0].feeLegSkipped).toBe('fee_leg_not_supported')
    expect((t0[0].payload as { data: string }).data.startsWith('0x414bf389')).toBe(true)
    const on = evmTestnetAdapter(cfg, { rpc: 'x', fetch: f, now: () => T0, v1FeeLeg: true })
    const t1 = await on.buildUnsignedTxs(q, USER_EVM, 'b', { ...feeReq, bps: 12.5 })
    expect(t1[0].feeLeg).toBeNull()
    expect(t1[0].feeLegSkipped).toBe('fee_bps_not_supported')
    const t2 = await on.buildUnsignedTxs(q, USER_EVM, 'c', { ...feeReq, recipient: 'nope' })
    expect(t2[0].feeLegSkipped).toBe('invalid_recipient')
  })
  it('registro: a perna v1 só existe com VERTAL_TRADE_MANTLE_FEE_LEG (e a rede ligada)', async () => {
    const env = { ...BASE, VERTAL_TRADE_CHAIN_MANTLE_SEPOLIA: 'true' }
    for (const [e, expectLeg] of [[env, false], [{ ...env, VERTAL_TRADE_MANTLE_FEE_LEG: 'true' }, true]] as const) {
      const reg = buildRegistry(e, f, () => T0)
      const a = reg['mantle-sepolia']
      const q = await a.quote({ side: 'buy', asset: 'WETH', amount: '0.001', slippageBps: 50, owner: USER_EVM })
      const t = await a.buildUnsignedTxs(q, USER_EVM, 'r', feeReq)
      expect(!!t[0].feeLeg).toBe(expectLeg)
    }
    await expect(buildRegistry({ ...BASE, VERTAL_TRADE_MANTLE_FEE_LEG: 'true' }, f)['mantle-sepolia'].quote({ side: 'buy', asset: 'WETH', amount: '1', slippageBps: 50, owner: USER_EVM })).rejects.toBeTruthy()
  })
})

// ───────────────────────────── front: motivo humano, guia, abas, textos ─────────────────────────────

describe('Fase 8 · motivo da recusa em palavras simples (pt/en/es)', () => {
  it('vetos conhecidos viram frase; código desconhecido vira frase genérica; o código cru nunca é o texto', () => {
    for (const lang of ['pt', 'en', 'es'] as const) {
      const r = humanRejection({ state: 'rejected', risk: { vetoes: ['spread_too_wide', 'weird_code_123'] } }, lang)!
      expect(r.reasons).toHaveLength(2)
      expect(r.reasons.join(' ')).not.toMatch(/spread_too_wide|weird_code_123|_/)
      expect(r.codes).toEqual(['spread_too_wide', 'weird_code_123'])
    }
  })
  it('simulação sem saldo para taxa → atalho para o guia com faucet', () => {
    const r = humanRejection({ state: 'rejected', simulation: { ok: false, error: 'InsufficientFundsForFee' } }, 'pt')!
    expect(r.title).toBe('Proposta recusada na simulação')
    expect(r.needsFaucet).toBe(true)
    expect(r.reasons[0]).toMatch(/^Falta saldo de teste/)
    expect(r.faucetHint).toContain('Carteira')
    expect(humanRejection({ state: 'rejected', simulation: { ok: false, error: 'execution reverted' } }, 'en')!.needsFaucet).toBe(false)
  })
  it('classificação dos erros crus de simulação', () => {
    expect(simulationKind('OutOfFunds')).toBe('fees')
    expect(simulationKind('insufficient funds for gas * price + value')).toBe('fees')
    expect(simulationKind('AccountNotFound')).toBe('noAccount')
    expect(simulationKind('transfer amount exceeds balance')).toBe('balance')
    expect(simulationKind('execution reverted: STF')).toBe('reverted')
    expect(simulationKind('???')).toBe('generic')
  })
  it('proposta aceita/confirmada não mostra recusa', () => {
    expect(humanRejection({ state: 'confirmed', risk: { vetoes: ['x'] } }, 'pt')).toBeNull()
    expect(humanRejection({ state: 'awaiting_approval', risk: { vetoes: [], allowed: true }, simulation: { ok: true } }, 'pt')).toBeNull()
    expect(humanRejection(null, 'pt')).toBeNull()
  })
})

describe('Fase 8 · guia das carteiras de teste', () => {
  it('sem carteira: tudo a fazer; com carteira e sem saldo: "falta saldo de teste para a taxa"', () => {
    const g0 = buildGuide({ chain: 'solana-devnet', installed: false, linkedAddress: null })
    expect(g0.steps.map((s) => s.state)).toEqual(['todo', 'todo', 'todo', 'todo'])
    expect(g0.ready).toBe(false)
    const g1 = buildGuide({ chain: 'solana-devnet', installed: true, linkedAddress: 'So1', balances: [{ symbol: 'SOL', baseUnits: '0', decimals: 9 }] })
    expect(g1.needsFunds).toBe(true)
    expect(g1.steps.find((s) => s.key === 'funds')!.state).toBe('todo')
    const g2 = buildGuide({ chain: 'base-sepolia', installed: true, linkedAddress: USER_EVM, balances: [{ symbol: 'ETH', baseUnits: MIN_FEE_BALANCE['base-sepolia'].minBase.toString(), decimals: 18 }] })
    expect(g2.ready).toBe(true)
    expect(g2.steps.every((s) => s.state === 'done')).toBe(true)
  })
  it('saldo desconhecido não vira "falta saldo"', () => {
    expect(hasFeeBalance('stellar-testnet', undefined)).toBeNull()
    expect(buildGuide({ chain: 'stellar-testnet', installed: null, linkedAddress: 'G'.padEnd(56, 'A') }).needsFunds).toBe(false)
    expect(hasFeeBalance('stellar-testnet', [{ symbol: 'USDC', baseUnits: '9', decimals: 7 }])).toBe(false)
  })
  it('faucets oficiais; Friendbot só com endereço G válido; nada de chave', () => {
    expect(faucetLinks('solana-devnet')[0].url).toBe('https://faucet.solana.com')
    expect(faucetLinks('base-sepolia').map((l) => l.url)).toContain('https://portal.cdp.coinbase.com/products/faucet')
    const G = 'GDTAEDMD2RAD3JZOL4QMZWU26M3I5GEFY2LVXNGBU7DLEPWANFOPJDAJ'
    expect(faucetLinks('stellar-testnet', G)[0].url).toBe(`https://friendbot.stellar.org/?addr=${G}`)
    expect(faucetLinks('stellar-testnet', 'G<script>').every((l) => !l.url.includes('friendbot'))).toBe(true)
    for (const lang of ['pt', 'en', 'es'] as const) {
      const text = JSON.stringify(GUIDE_UI[lang])
      expect(GUIDE_UI[lang].never).toMatch(/seed|semente|semilla/i)
      expect(text).not.toMatch(/cole a sua chave|paste your (private )?key|pega tu clave/i)
    }
  })
})

describe('Fase 8 · abas e textos', () => {
  it('abas só com o flag do servidor', () => {
    expect(TRADE_P8_TABS).toEqual(['unified', 'permissions'])
    expect(p8TabOn('unified', { phase8: { unifiedHistory: true } })).toBe(true)
    expect(p8TabOn('permissions', { phase8: { unifiedHistory: true } })).toBe(false)
    expect(p8TabOn('permissions', { phase8: { approvalsV2: true } })).toBe(true)
    expect(p8TabOn('unified', null)).toBe(false)
    expect(tabFromSearch('?tab=permissions')).toBe('permissions')
    expect(tabFromSearch('?tab=unified')).toBe('unified')
  })
  it('pt/en/es com as mesmas chaves', () => {
    const keys = (o: unknown, pre = ''): string[] => Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, `${pre}${k}.`) : [`${pre}${k}`])).sort()
    expect(keys(TRADE_P8_UI.en)).toEqual(keys(TRADE_P8_UI.pt))
    expect(keys(TRADE_P8_UI.es)).toEqual(keys(TRADE_P8_UI.pt))
    expect(keys(GUIDE_UI.en)).toEqual(keys(GUIDE_UI.pt))
    expect(keys(GUIDE_UI.es)).toEqual(keys(GUIDE_UI.pt))
  })
  it('docs públicas: Fase 8 disponível no beta privado, sem nome de flag; taxa de testnet descrita como cobrável no beta', () => {
    expect(TRADE_AI_DOCS).toHaveLength(3)
    const ids: Record<string, string> = { en: 'wallets-history-permissions', 'pt-BR': 'carteiras-historico-permissoes', es: 'billeteras-historial-permisos' }
    for (const c of TRADE_AI_DOCS) {
      const soon = (c.soon.items ?? []).join(' ')
      expect(soon).not.toMatch(/permiss|permis|Mantle|faucet/i)
      expect(soon).toMatch(/e-?mail|correo/i)
      expect(c.sections.map((s) => s.id)).toContain(ids[c.lang])
      const all = JSON.stringify(c)
      expect(all).not.toMatch(/VERTAL_TRADE_|APPROVALS_V2|UNIFIED_HISTORY/)
      const fees = (c.fees.items ?? []).join(' ')
      expect(fees).toMatch(/0[.,]10/)
      expect(fees).toMatch(/mainnet/i)
      expect(fees).not.toMatch(/but not charged|shown but not|mas não é cobrada|pero no se cobra|se muestra pero no/i)
      expect(JSON.stringify(c.faq)).not.toMatch(/but not charged|shown but not|mas não é cobrada|pero no se cobra|se muestra pero no/i)
    }
  })
})
