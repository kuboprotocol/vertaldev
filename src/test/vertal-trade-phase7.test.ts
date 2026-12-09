// @vitest-environment node
// Vertal Trade AI · Fase 7 (tudo desligado por padrão; só testnet): conciliação da taxa na rede (Base Sepolia, Stellar
// testnet, Solana devnet, Kaia Kairos), painel de taxas só para admin (três portões) com CSV, e as testnets EVM novas
// (Kaia Kairos e Mantle Sepolia com DEX real; Polygon Amoy, Linea Sepolia, Celo Sepolia e Gnosis Chiado com preço de
// referência + transação de teste). Fetch falso — nenhuma rede real nos testes.
import { describe, expect, it } from 'vitest'
import { handleTradeAi, type TradeDeps } from '../../supabase/functions/_shared/vertalTrade/handler'
import { memoryTradeStore, type ProposalRow } from '../../supabase/functions/_shared/vertalTrade/store'
import { adminFeesAllowed, phase7Flags } from '../../supabase/functions/_shared/vertalTrade/config'
import { CHAINS, isChainUsable, PHASE7_CHAINS } from '../../supabase/functions/_shared/vertalTrade/chains'
import { buildRegistry } from '../../supabase/functions/_shared/vertalTrade/adapters/registry'
import {
  encodeExactInputSingleV1, encodeMulticallV1, EVM_TESTNETS, evmTestnetAdapter,
} from '../../supabase/functions/_shared/vertalTrade/adapters/evmTestnet'
import { encodeMulticallDeadlineMany } from '../../supabase/functions/_shared/vertalWallet/trade'
import { feePolicy, feeRecipientsSummary } from '../../supabase/functions/_shared/vertalTrade/feeRecipients'
import {
  aggregateFees, feesCsv, formatBase, stellarAmountToBase, verifyEvmFee, verifySolanaFee, verifySolanaSwapFee, verifyStellarFee, type ReceiptRow,
} from '../../supabase/functions/_shared/vertalTrade/feeReconcile'
import { memoryPhase7Store } from '../../supabase/functions/_shared/vertalTrade/phase7Store'
import { feeDecimals, PHASE7_OPS, RECONCILE_BATCH } from '../../supabase/functions/_shared/vertalTrade/phase7'
import { chatChains, intentMessages, parseIntentRules } from '../../supabase/functions/_shared/vertalTrade/tradeChat'
import { BASE_SEPOLIA_DEX, BASE_SEPOLIA_TOKENS } from '../../supabase/functions/_shared/vertalTrade/adapters/base'
import { STELLAR_TESTNET } from '../../supabase/functions/_shared/vertalTrade/adapters/stellar'
import { p7TabOn, tabFromSearch } from '../../src/lib/vertalTrade/config'
import { formatBaseUnits, TRADE_P7_UI } from '../../src/lib/vertalTrade/i18nPhase7'
import { CHAIN_ASSETS, CHAIN_NAMES, EVM_MAINNET_IDS, EVM_TESTNETS as FRONT_EVM, PHASE7_EVM_CHAINS } from '../../src/lib/vertalTrade/phase2'

const UID = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
const OTHER = '00000000-0000-4000-8000-000000000001'
const T0 = 1_796_800_000_000
const EVM_FEE = '0x9b3ac4Ac787Da2FeeB2Dc6D70378970659f6Bc5A'
const SOL_FEE = '6EBjK3UnNK3GPupQc3Wwh89gV2ss8FjGCgixDoUwPVer'
const XLM_FEE = 'GDTAEDMD2RAD3JZOL4QMZWU26M3I5GEFY2LVXNGBU7DLEPWANFOPJDAJ'
const USER_EVM = '0x05629f8826a5a8db48b7e28c4d047925b2ea9aff'
const SOL_USER = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM'
const TXH = '0x' + 'ab'.repeat(32)
const XLM_TX = 'cd'.repeat(32)
const SOL_SIG = '5'.repeat(88)
const j = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } })
const pad = (h: string) => h.replace(/^0x/, '').toLowerCase().padStart(64, '0')
const hex = (n: bigint) => '0x' + n.toString(16)
const BASE = { VERTAL_TRADE_ENABLED: 'true', VERTAL_TRADE_USER_IDS: UID }
const WALLETS = {
  VERTAL_TRADE_FEE_RECIPIENT_BASE: EVM_FEE, VERTAL_TRADE_FEE_RECIPIENT_SOLANA: SOL_FEE, VERTAL_TRADE_FEE_RECIPIENT_STELLAR: XLM_FEE,
  VERTAL_TRADE_FEE_RECIPIENT_POLYGON: EVM_FEE, VERTAL_TRADE_FEE_RECIPIENT_KAIA: EVM_FEE, VERTAL_TRADE_FEE_RECIPIENT_MANTLE: EVM_FEE,
  VERTAL_TRADE_FEE_RECIPIENT_LINEA: EVM_FEE, VERTAL_TRADE_FEE_RECIPIENT_CELO: EVM_FEE, VERTAL_TRADE_FEE_RECIPIENT_GNOSIS: EVM_FEE,
}
const COLLECT = { ...WALLETS, VERTAL_TRADE_FEE_COLLECT_TESTNET: 'true', VERTAL_TRADE_FEE_COLLECT_USER_IDS: UID }
const ALL7 = {
  ...BASE, ...COLLECT, VERTAL_TRADE_FEE_RECONCILE: 'true', VERTAL_TRADE_ADMIN_FEES: 'true', VERTAL_TRADE_ADMIN_FEES_USER_IDS: UID,
}

type RpcHandler = (method: string, params: unknown[]) => unknown
/** Fetch falso: JSON-RPC por método (+ URLs da CoinGecko/Horizon). */
function rpcFetch(h: RpcHandler, extra: (u: string) => Response | null = () => null) {
  return (async (u: string, init?: RequestInit) => {
    const e = extra(u)
    if (e) return e
    if (init?.body) {
      const b = JSON.parse(String(init.body)) as { method: string; params: unknown[] }
      try {
        const r = h(b.method, b.params)
        if (r instanceof Error) return j({ jsonrpc: '2.0', id: 1, error: { message: r.message } })
        return j({ jsonrpc: '2.0', id: 1, result: r })
      } catch (err) { return j({ jsonrpc: '2.0', id: 1, error: { message: String(err) } }) }
    }
    return j({}, 404)
  }) as never
}

// ───────────────────────────── flags e redes ─────────────────────────────

describe('Fase 7 · flags (tudo desligado por padrão)', () => {
  it('nenhum recurso nem rede da Fase 7 ligado sem flag', () => {
    const f = phase7Flags({})
    expect(f.feeReconcile).toBe(false)
    expect(f.adminFees).toBe(false)
    expect(Object.values(f.chains).every((v) => v === false)).toBe(true)
    for (const k of PHASE7_CHAINS) expect(isChainUsable(k, BASE)).toBe(false)
  })
  it('as 6 redes: testnet, fase 7, flag próprio, chainId de teste diferente do da mainnet', () => {
    expect(PHASE7_CHAINS).toHaveLength(6)
    const ids = new Set<number>()
    for (const k of PHASE7_CHAINS) {
      const c = CHAINS[k]
      expect(c.testnet).toBe(true)
      expect(c.phase).toBe(7)
      expect(c.enabled).toBe(false)
      expect(c.flag).toMatch(/^VERTAL_TRADE_CHAIN_[A-Z_]+$/)
      expect(c.evmChainId).not.toBe(c.mainnetChainId)
      ids.add(c.evmChainId!)
      expect(EVM_TESTNETS[k as keyof typeof EVM_TESTNETS].chainId).toBe(c.evmChainId)
    }
    expect(ids.size).toBe(6)
    // só Kaia e Mantle têm DEX real (conferida na rede); as outras são honestas: referência + tx de teste
    expect(PHASE7_CHAINS.filter((k) => CHAINS[k].execution === 'dex_swap').sort()).toEqual(['kaia-kairos', 'mantle-sepolia'])
  })
  it('registro: rede desligada = adaptador que recusa tudo; ligada = adaptador próprio', async () => {
    const off = buildRegistry(BASE, rpcFetch(() => '0x0'))
    await expect(off['kaia-kairos'].quote({ side: 'buy', asset: 'USDT', amount: '1', slippageBps: 50, owner: USER_EVM })).rejects.toThrow('chain_not_implemented')
    const on = buildRegistry({ ...BASE, VERTAL_TRADE_CHAIN_KAIA_KAIROS: 'true' }, rpcFetch(() => '0x0'))
    expect(on['kaia-kairos'].validateAddress(USER_EVM)).toBe(true)
    expect(on['polygon-amoy'].validateAddress(USER_EVM)).toBe(false) // a Amoy continua desligada
  })
  it('status mostra os flags da Fase 7 (todos falsos) e não mostra o painel admin', async () => {
    const r = await handleTradeAi({ op: 'status' }, deps(BASE).d)
    expect(r.body.phase7).toMatchObject({ feeReconcile: false, adminFees: false })
    expect(r.body.phase7Admin).toBeUndefined()
    const chains = r.body.chains as Array<{ key: string; enabled: boolean }>
    for (const k of PHASE7_CHAINS) expect(chains.find((c) => c.key === k)?.enabled).toBe(false)
  })
  it('cada op da Fase 7 responde 404 com o flag desligado', async () => {
    for (const op of PHASE7_OPS) {
      const r = await handleTradeAi({ op }, deps(BASE).d)
      expect(r.status, op).toBe(404)
      expect(r.body.error, op).toBe('feature_disabled')
    }
  })
})

// ───────────────────────────── taxa nas redes novas ─────────────────────────────

describe('Fase 7 · política da taxa nas redes novas', () => {
  it('rede da Fase 7 desligada = "fora do Trade AI" (nunca cobra), mesmo com cobrança ligada', () => {
    for (const k of PHASE7_CHAINS) expect(feePolicy(COLLECT, UID, k, true)).toMatchObject({ collect: false, reason: 'chain_not_in_trade_ai' })
    // resumo da Parte A continua igual com tudo desligado
    const s = feeRecipientsSummary(COLLECT, UID)
    expect(s.filter((r) => r.collect).map((r) => r.network).sort()).toEqual(['base', 'solana', 'stellar'])
    expect(s.find((r) => r.network === 'polygon')).toMatchObject({ collect: false, reason: 'chain_not_in_trade_ai', status: 'ok' })
  })
  it('Kaia ligada + cobrança ligada + allowlist: cobra; outra conta e mainnet nunca', () => {
    const env = { ...COLLECT, VERTAL_TRADE_CHAIN_KAIA_KAIROS: 'true' }
    expect(feePolicy(env, UID, 'kaia-kairos', true)).toMatchObject({ collect: true, recipient: EVM_FEE })
    expect(feePolicy(env, OTHER, 'kaia-kairos', true).reason).toBe('user_not_allowed')
    expect(feePolicy(env, UID, 'kaia-kairos', false).reason).toBe('mainnet_never')
  })
})

// ───────────────────────────── adaptadores EVM da Fase 7 ─────────────────────────────

function kaiaRpc(chainId = '0x3e9') {
  return rpcFetch((m, p) => {
    if (m === 'eth_chainId') return chainId
    if (m === 'eth_gasPrice') return '0x5d21dba00'
    if (m === 'eth_call') {
      const c = p[0] as { to: string; data: string }
      if (c.data.startsWith('0xc6a5026a')) return '0x' + pad(hex(14_840n)) + pad('0x1') + pad('0x1') + pad(hex(90_000n)) // QuoterV2
      if (c.data.startsWith('0xdd62ed3e')) return '0x' + pad('0x0') // allowance
      return '0x'
    }
    if (m === 'eth_estimateGas') return '0x30d40'
    return '0x0'
  })
}

describe('Fase 7 · Kaia Kairos (Uniswap v3 da Kaia, SwapRouter02)', () => {
  const cfg = EVM_TESTNETS['kaia-kairos']
  it('cota no QuoterV2 oficial da Kairos e monta a compra com a taxa NA MESMA transação (wrapETH + unwrapWETH9 → Vertal)', async () => {
    const a = evmTestnetAdapter(cfg, { rpc: 'https://kairos.test', fetch: kaiaRpc(), now: () => T0 })
    const q = await a.quote({ side: 'buy', asset: 'USDT', amount: '0.01', slippageBps: 50, owner: USER_EVM })
    expect(q).toMatchObject({ chain: 'kaia-kairos', inputSymbol: 'KAIA', outputSymbol: 'USDT', referenceOnly: false, outputDecimals: 6 })
    expect(q.venue).toMatch(/^uniswap-v3-kairos:(100|500)$/)
    const fee = 10_000_000_000_000n
    const txs = await a.buildUnsignedTxs(q, USER_EVM, 'tp_x', { recipient: EVM_FEE, amountBase: fee, bps: 10 })
    expect(txs).toHaveLength(1)
    const p = txs[0].payload as { to: string; data: string; value: string; chainId: number }
    expect(p.chainId).toBe(1001)
    expect(p.to.toLowerCase()).toBe(cfg.dex!.router.toLowerCase())
    expect(BigInt(p.value)).toBe(BigInt(q.inputBaseUnits) + fee)
    expect(p.data.startsWith('0x5ae401dc')).toBe(true) // multicall(deadline, bytes[])
    expect(p.data).toContain('1c58db4f') // wrapETH
    expect(p.data).toContain('49404b7c' + pad(hex(fee)) + pad(EVM_FEE)) // unwrapWETH9(fee, Vertal)
    expect(txs[0].feeLeg).toMatchObject({ recipient: EVM_FEE, asset: 'KAIA', amountBase: fee.toString(), mode: 'same_transaction' })
  })
  it('RPC que responde a mainnet (8217) ou outra rede é recusado', async () => {
    const a = evmTestnetAdapter(cfg, { rpc: 'x', fetch: kaiaRpc('0x2019') })
    await expect(a.quote({ side: 'buy', asset: 'USDT', amount: '1', slippageBps: 50, owner: USER_EVM })).rejects.toThrow('mainnet_refused')
    const b = evmTestnetAdapter(cfg, { rpc: 'x', fetch: kaiaRpc('0x1') })
    await expect(b.quote({ side: 'buy', asset: 'USDT', amount: '1', slippageBps: 50, owner: USER_EVM })).rejects.toThrow('wrong_chain')
  })
  it('ativo desconhecido e valor inválido são recusados', async () => {
    const a = evmTestnetAdapter(cfg, { rpc: 'x', fetch: kaiaRpc() })
    await expect(a.quote({ side: 'buy', asset: 'USDC', amount: '1', slippageBps: 50, owner: USER_EVM })).rejects.toThrow('unknown_asset')
    await expect(a.quote({ side: 'buy', asset: 'USDT', amount: '0', slippageBps: 50, owner: USER_EVM })).rejects.toThrow('invalid_amount')
  })
})

describe('Fase 7 · Mantle Sepolia (FusionX v3, roteador v1)', () => {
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
  it('compra: exactInputSingle (v1, com deadline), valor = só a entrada; a taxa fica fora com motivo (nunca 2ª transação escondida)', async () => {
    const a = evmTestnetAdapter(cfg, { rpc: 'x', fetch: f, now: () => T0 })
    const q = await a.quote({ side: 'buy', asset: 'WETH', amount: '0.001', slippageBps: 50, owner: USER_EVM })
    const txs = await a.buildUnsignedTxs(q, USER_EVM, 'tp_m', { recipient: EVM_FEE, amountBase: 1_000_000_000_000n, bps: 10 })
    expect(txs).toHaveLength(1)
    const p = txs[0].payload as { data: string; value: string }
    expect(p.data.startsWith('0x414bf389')).toBe(true)
    expect(BigInt(p.value)).toBe(BigInt(q.inputBaseUnits))
    expect(p.data).not.toContain(pad(EVM_FEE))
    expect(txs[0].feeLeg).toBeNull()
    expect(txs[0].feeLegSkipped).toBe('fee_leg_not_supported')
  })
  it('venda: approve + multicall(exactInputSingle → roteador, unwrapWETH9 → usuário)', async () => {
    const a = evmTestnetAdapter(cfg, { rpc: 'x', fetch: f, now: () => T0 })
    const q = await a.quote({ side: 'sell', asset: 'WETH', amount: '0.001', slippageBps: 50, owner: USER_EVM })
    const txs = await a.buildUnsignedTxs(q, USER_EVM, 'tp_s', null)
    expect(txs.map((t) => t.description)).toEqual(['approve:WETH', 'swap:sell:WETH'])
    const d = (txs[1].payload as { data: string }).data
    expect(d.startsWith('0xac9650d8')).toBe(true)
    expect(d).toContain('414bf389')
    expect(d).toContain('49404b7c')
    expect(d).toContain(pad(USER_EVM))
  })
  it('codificação do multicall(bytes[]) bate com a do multicall(deadline, bytes[]) já testado', () => {
    const calls = [encodeExactInputSingleV1({ tokenIn: cfg.dex!.wnative, tokenOut: cfg.asset.address, fee: 100, recipient: USER_EVM, deadline: 1, amountIn: 5n, amountOutMinimum: 4n }), '0x49404b7c' + pad('0x4') + pad(USER_EVM)]
    const v1 = encodeMulticallV1(calls)
    const v2 = encodeMulticallDeadlineMany(1, calls)
    expect(v1.slice(10 + 64)).toBe(v2.slice(10 + 128))
    expect(encodeExactInputSingleV1({ tokenIn: USER_EVM, tokenOut: USER_EVM, fee: 3000, recipient: USER_EVM, deadline: 9, amountIn: 1n, amountOutMinimum: 1n }).length).toBe(10 + 64 * 8)
  })
})

describe('Fase 7 · redes sem DEX: preço de REFERÊNCIA + transação de teste de valor zero', () => {
  for (const k of ['polygon-amoy', 'linea-sepolia', 'celo-sepolia', 'gnosis-chiado'] as const) {
    it(`${k}: cotação rotulada como referência e tx de teste para a própria carteira (sem perna de taxa)`, async () => {
      const cfg = EVM_TESTNETS[k]
      const f = rpcFetch((m) => (m === 'eth_chainId' ? hex(BigInt(cfg.chainId)) : m === 'eth_gasPrice' ? '0x1' : '0x0'), (u) =>
        u.includes('coingecko') ? j(Object.fromEntries(Object.values(cfg.coingecko).map((id) => [id, { usd: id === 'usd-coin' ? 1 : 2 }]))) : null)
      const a = evmTestnetAdapter(cfg, { rpc: 'x', fetch: f })
      const q = await a.quote({ side: 'buy', asset: 'USDC', amount: '1', slippageBps: 50, owner: USER_EVM })
      expect(q.referenceOnly).toBe(true)
      expect(q.venue).toMatch(/^reference:coingecko/)
      expect(q.outputBaseUnits).toBe('2000000') // 1 nativo a US$2 → 2 USDC (6 casas)
      const txs = await a.buildUnsignedTxs(q, USER_EVM, 'tp_ref', { recipient: EVM_FEE, amountBase: 1n, bps: 10 })
      const p = txs[0].payload as { from: string; to: string; value: string; testOnly: boolean; chainId: number }
      expect(p).toMatchObject({ value: '0x0', testOnly: true, chainId: cfg.chainId })
      expect(p.to).toBe(p.from)
      expect(txs[0].feeLeg ?? null).toBeNull()
      expect(txs[0].feeLegSkipped).toBe('zero_value_test_tx')
    })
  }
  it('preço indisponível = erro (nunca inventa preço)', async () => {
    const cfg = EVM_TESTNETS['polygon-amoy']
    const a = evmTestnetAdapter(cfg, { rpc: 'x', fetch: rpcFetch((m) => (m === 'eth_chainId' ? '0x13882' : '0x0'), (u) => (u.includes('coingecko') ? j({}, 429) : null)) })
    await expect(a.quote({ side: 'buy', asset: 'USDC', amount: '1', slippageBps: 50, owner: USER_EVM })).rejects.toThrow('price_unavailable')
  })
})

// ───────────────────────────── conciliação na rede ─────────────────────────────

const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef'
const WITHDRAWAL = '0x7fcf532c15f0a6db0bd6d0e038bea71d30d808c7d98cb3bf7268a95bf5081b65'
const USDC = BASE_SEPOLIA_TOKENS.USDC.address
const baseCtx = (feeToken: string | null) => ({ rpc: 'x', router: BASE_SEPOLIA_DEX.swapRouter02, wnative: BASE_SEPOLIA_DEX.weth, feeToken })
const legOf = (o: Partial<{ recipient: string; amountBase: string; asset: string; decimals: number }>) =>
  ({ recipient: EVM_FEE, amountBase: '1000', asset: 'USDC', decimals: 6, bps: 10, basis: 'exact_input' as const, mode: 'same_transaction' as const, ...o })

describe('Fase 7 · conciliação EVM (Base Sepolia / Kaia)', () => {
  it('venda: log Transfer do token roteador → carteira Vertal com valor ≥ taxa = conferida', async () => {
    const f = rpcFetch((m) => m === 'eth_getTransactionReceipt'
      ? { status: '0x1', blockNumber: '0x10', logs: [{ address: USDC, topics: [TRANSFER, '0x' + pad(BASE_SEPOLIA_DEX.swapRouter02), '0x' + pad(EVM_FEE)], data: '0x' + pad(hex(1000n)) }] }
      : null)
    const r = await verifyEvmFee(f, baseCtx(USDC), TXH, legOf({}))
    expect(r).toMatchObject({ status: 'verified', method: 'erc20_transfer_log', observedBase: '1000' })
  })
  it('venda: transferência para OUTRA carteira ou valor menor = não confere', async () => {
    const other = '0x' + '11'.repeat(20)
    const f = rpcFetch(() => ({ status: '0x1', blockNumber: '0x10', logs: [{ address: USDC, topics: [TRANSFER, '0x' + pad(BASE_SEPOLIA_DEX.swapRouter02), '0x' + pad(other)], data: '0x' + pad(hex(1000n)) }] }))
    expect((await verifyEvmFee(f, baseCtx(USDC), TXH, legOf({}))).status).toBe('mismatch')
    const g = rpcFetch(() => ({ status: '0x1', blockNumber: '0x10', logs: [{ address: USDC, topics: [TRANSFER, '0x' + pad(BASE_SEPOLIA_DEX.swapRouter02), '0x' + pad(EVM_FEE)], data: '0x' + pad(hex(999n)) }] }))
    expect((await verifyEvmFee(g, baseCtx(USDC), TXH, legOf({}))).status).toBe('mismatch')
  })
  it('compra: Withdrawal do WETH pelo roteador + saldo da Vertal subiu ≥ taxa no bloco = conferida; nó sem histórico = "não dá para provar"', async () => {
    const receipt = { status: '0x1', blockNumber: '0x64', logs: [{ address: BASE_SEPOLIA_DEX.weth, topics: [WITHDRAWAL, '0x' + pad(BASE_SEPOLIA_DEX.swapRouter02)], data: '0x' + pad(hex(5000n)) }] }
    const f = rpcFetch((m, p) => m === 'eth_getTransactionReceipt' ? receipt : m === 'eth_getBalance' ? (p[1] === '0x64' ? hex(10_000n) : hex(5_000n)) : null)
    expect(await verifyEvmFee(f, baseCtx(null), TXH, legOf({ asset: 'ETH', amountBase: '5000', decimals: 18 }))).toMatchObject({ status: 'verified', method: 'native_balance_delta', observedBase: '5000' })
    const g = rpcFetch((m) => m === 'eth_getTransactionReceipt' ? receipt : new Error('missing trie node'))
    expect((await verifyEvmFee(g, baseCtx(null), TXH, legOf({ asset: 'ETH', amountBase: '5000', decimals: 18 }))).status).toBe('unverifiable')
  })
  it('transação revertida = falhou (sem taxa); ainda não visível = pendente', async () => {
    expect((await verifyEvmFee(rpcFetch(() => ({ status: '0x0', logs: [] })), baseCtx(USDC), TXH, legOf({}))).status).toBe('failed_tx')
    expect((await verifyEvmFee(rpcFetch(() => null), baseCtx(USDC), TXH, legOf({}))).status).toBe('pending')
    expect((await verifyEvmFee(rpcFetch(() => null), baseCtx(USDC), '0x12', legOf({}))).status).toBe('mismatch')
  })
})

describe('Fase 7 · conciliação Stellar testnet', () => {
  const ops = (over: Record<string, unknown> = {}) => ({ _embedded: { records: [
    { type: 'path_payment_strict_send', transaction_successful: true },
    { type: 'payment', to: XLM_FEE, amount: '0.0100000', asset_type: 'native', transaction_successful: true, ...over },
  ] } })
  it('operação "payment" para a Vertal com o ativo e valor certos = conferida', async () => {
    const f = (async (u: string) => (u.includes(`/transactions/${XLM_TX}/operations`) ? j(ops()) : j({}, 404))) as never
    expect(await verifyStellarFee(f, 'https://horizon-testnet.stellar.org', XLM_TX, legOf({ recipient: XLM_FEE, asset: 'XLM', amountBase: '100000', decimals: 7 })))
      .toMatchObject({ status: 'verified', observedBase: '100000' })
  })
  it('USDC de outro emissor não conta; 404 = pendente; falha = sem taxa', async () => {
    const f = (async () => j(ops({ asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: 'GFAKE' }))) as never
    expect((await verifyStellarFee(f, 'h', XLM_TX, legOf({ recipient: XLM_FEE, asset: 'USDC', amountBase: '100000', decimals: 7 }), STELLAR_TESTNET.usdc.issuer)).status).toBe('mismatch')
    expect((await verifyStellarFee((async () => j({}, 404)) as never, 'h', XLM_TX, legOf({ recipient: XLM_FEE }))).status).toBe('pending')
    const bad = (async () => j({ _embedded: { records: [{ type: 'payment', transaction_successful: false }] } })) as never
    expect((await verifyStellarFee(bad, 'h', XLM_TX, legOf({ recipient: XLM_FEE }))).status).toBe('failed_tx')
  })
  it('valores da Stellar convertidos sem float', () => {
    expect(stellarAmountToBase('1.2345670')).toBe(12_345_670n)
    expect(stellarAmountToBase('0.0000001')).toBe(1n)
    expect(stellarAmountToBase('10')).toBe(100_000_000n)
    expect(stellarAmountToBase('1.23456789')).toBeNull()
  })
})

describe('Fase 7 · conciliação Solana devnet', () => {
  const tx = (err: unknown = null, lamports = 10_000) => ({ meta: { err }, transaction: { message: { instructions: [
    { program: 'system', parsed: { type: 'transfer', info: { source: SOL_USER, destination: 'WsoLAta1111111111111111111111111111111111111', lamports: 10_000_000 } } },
    { program: 'system', parsed: { type: 'transfer', info: { source: SOL_USER, destination: SOL_FEE, lamports } } },
  ] } } })
  it('SystemProgram transfer para a Vertal ≥ taxa = conferida', async () => {
    const f = rpcFetch((m) => (m === 'getTransaction' ? tx() : null))
    expect(await verifySolanaFee(f, 'x', SOL_SIG, legOf({ recipient: SOL_FEE, asset: 'SOL', amountBase: '10000', decimals: 9 }))).toMatchObject({ status: 'verified', observedBase: '10000' })
  })
  it('troca da devnet: taxa esperada = 0,10% da entrada (lida na própria transação)', async () => {
    const f = rpcFetch((m) => (m === 'getTransaction' ? tx() : null))
    const r = await verifySolanaSwapFee(f, 'x', SOL_SIG, SOL_USER, SOL_FEE, 10)
    expect(r).toMatchObject({ status: 'verified', expectedBase: '10000', observedBase: '10000' })
    const g = rpcFetch((m) => (m === 'getTransaction' ? tx(null, 9_999) : null))
    expect((await verifySolanaSwapFee(g, 'x', SOL_SIG, SOL_USER, SOL_FEE, 10)).status).toBe('mismatch')
    const h = rpcFetch((m) => (m === 'getTransaction' ? tx({ InstructionError: [0, 'x'] }) : null))
    expect((await verifySolanaSwapFee(h, 'x', SOL_SIG, SOL_USER, SOL_FEE, 10)).status).toBe('failed_tx')
  })
})

// ───────────────────────────── painel e CSV ─────────────────────────────

const receipt = (o: Partial<ReceiptRow>): ReceiptRow => ({
  proposal_id: 'tp_1', user_id: UID, chain: 'base-sepolia', asset: 'USDC', recipient: EVM_FEE, tx_hash: TXH, fee_base: '1000', decimals: 6, fee_usd: 0.01,
  status: 'verified', method: 'erc20_transfer_log', observed_base: '1000', reason: null, checked_at: 't', created_at: 't', ...o,
})

describe('Fase 7 · somas por rede e CSV', () => {
  const fees = [
    { proposal_id: 'tp_1', user_id: UID, chain: 'base-sepolia', asset: 'USDC', fee_base: '1000', fee_usd: 0.01, status: 'collected', created_at: '2026-12-09' },
    { proposal_id: 'tp_2', user_id: UID, chain: 'base-sepolia', asset: 'USDC', fee_base: '2000', fee_usd: 0.02, status: 'collected' },
    { proposal_id: 'tp_3', user_id: UID, chain: 'base-sepolia', asset: 'USDC', fee_base: '0', fee_usd: 0, status: 'waived_failed' },
    { proposal_id: 'tp_4', user_id: UID, chain: 'stellar-testnet', asset: 'XLM', fee_base: '100000', fee_usd: 0, status: 'collected' },
  ]
  it('verificada × pendente × não confere; falha/cancelada nunca entra', () => {
    const agg = aggregateFees(fees, [receipt({}), receipt({ proposal_id: 'tp_4', chain: 'stellar-testnet', asset: 'XLM', status: 'mismatch' })], feeDecimals)
    const base = agg.find((a) => a.chain === 'base-sepolia')!
    expect(base.verified).toMatchObject({ count: 1, base: '1000' })
    expect(base.pending).toMatchObject({ count: 1, base: '2000' })
    expect(agg.find((a) => a.chain === 'stellar-testnet')!.problems).toMatchObject({ count: 1, base: '100000' })
    expect(agg.reduce((n, a) => n + a.verified.count + a.pending.count + a.problems.count, 0)).toBe(3)
  })
  it('CSV: uma linha por taxa cobrada, valor decimal exato, sem injeção de fórmula', () => {
    const csv = feesCsv([...fees, { ...fees[0], proposal_id: '=HYPERLINK("x")' }], [receipt({})], feeDecimals)
    const lines = csv.trim().split('\n')
    expect(lines[0]).toBe('created_at,proposal_id,user_id,chain,asset,fee,fee_base,fee_usd,recipient,tx_hash,onchain_status,method,observed,checked_at')
    expect(lines).toHaveLength(1 + 4)
    expect(lines[1]).toContain(',0.001,1000,')
    expect(lines[1]).toContain(',verified,')
    expect(lines[2]).toContain(',pending,')
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`)
    expect(formatBase('1000', 6)).toBe('0.001')
    expect(formatBase('100000000', 7)).toBe('10')
    expect(formatBase('5', 0)).toBe('5')
  })
})

// ───────────────────────────── handler (ops) ─────────────────────────────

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
    expected_out_base: '1', min_out_base: '1', slippage_bps: 50, trade_value_usd: 1,
    costs: { vertalFeeCollected: true, feeLeg: legOf({}) } as never, risk: {}, simulation: {}, unsigned_txs: [], fingerprint: '', source: 'manual', signal_id: null,
    state: 'confirmed', approval_nonce: null, tx_hash: TXH, owner: USER_EVM, expires_at: 't', created_at: 't', updated_at: 't', ...over,
  }
}

describe('Fase 7 · ops fee_reconcile / fee_receipts / history', () => {
  const okReceipt = rpcFetch((m) => m === 'eth_getTransactionReceipt'
    ? { status: '0x1', blockNumber: '0x10', logs: [{ address: USDC, topics: [TRANSFER, '0x' + pad(BASE_SEPOLIA_DEX.swapRouter02), '0x' + pad(EVM_FEE)], data: '0x' + pad(hex(1000n)) }] }
    : null)
  it('confere na rede as taxas cobradas e guarda o recibo; recibo verificado não é conferido de novo', async () => {
    const p7 = memoryPhase7Store({
      fees: [{ proposal_id: 'tp_1', user_id: UID, chain: 'base-sepolia', asset: 'USDC', traded_base: '1000000', fee_base: '1000', fee_bps: 10, fee_usd: 0.01, status: 'collected' },
        { proposal_id: 'tp_9', user_id: OTHER, chain: 'base-sepolia', asset: 'USDC', traded_base: '1', fee_base: '1', fee_bps: 10, fee_usd: 0, status: 'collected' }],
      proposals: [proposal('tp_1'), proposal('tp_9', { user_id: OTHER })],
    })
    const { d } = deps(ALL7, { phase7Store: p7 }, okReceipt)
    const r = await handleTradeAi({ op: 'fee_reconcile' }, d)
    expect(r.status).toBe(200)
    expect(r.body.checked).toBe(1) // só a conta dele
    expect(p7.receipts).toHaveLength(1)
    expect(p7.receipts[0]).toMatchObject({ proposal_id: 'tp_1', status: 'verified', recipient: EVM_FEE, tx_hash: TXH })
    const again = await handleTradeAi({ op: 'fee_reconcile' }, d)
    expect(again.body.checked).toBe(0)
    const list = await handleTradeAi({ op: 'fee_receipts' }, d)
    expect((list.body.receipts as unknown[]).length).toBe(1)
    const hist = await handleTradeAi({ op: 'history' }, d)
    expect((hist.body.feeReceipts as unknown[]).length).toBe(1)
  })
  it('lote limitado e troca da devnet (Fase 6) conciliada pela própria transação', async () => {
    expect(RECONCILE_BATCH).toBe(10)
    const solTx = { meta: { err: null }, transaction: { message: { instructions: [
      { program: 'system', parsed: { type: 'transfer', info: { source: SOL_USER, destination: 'WsoLAta1111111111111111111111111111111111111', lamports: 1_000_000 } } },
      { program: 'system', parsed: { type: 'transfer', info: { source: SOL_USER, destination: SOL_FEE, lamports: 1_000 } } },
    ] } } }
    const p7 = memoryPhase7Store({ events: [{ proposal_id: null, user_id: UID, step: 'devnet_swap_report', data: { signature: SOL_SIG, feeCollected: true, feeRecipient: SOL_FEE, owner: SOL_USER }, created_at: 't' }] })
    const { d } = deps(ALL7, { phase7Store: p7 }, rpcFetch((m) => (m === 'getTransaction' ? solTx : null)))
    const r = await handleTradeAi({ op: 'fee_reconcile' }, d)
    expect(r.status).toBe(200)
    expect(p7.receipts[0]).toMatchObject({ proposal_id: `sol:${SOL_SIG}`, chain: 'solana-devnet', asset: 'SOL', status: 'verified', fee_base: '1000' })
  })
  it('sem a tabela de recibos = migration_pending (nada quebra)', async () => {
    const { d } = deps(ALL7)
    expect((await handleTradeAi({ op: 'fee_reconcile' }, d)).body.error).toBe('migration_pending')
  })
  it('chave/semente no corpo é recusada também nas ops da Fase 7', async () => {
    const { d } = deps(ALL7, { phase7Store: memoryPhase7Store() })
    const r = await handleTradeAi({ op: 'fee_reconcile', note: 'abandon '.repeat(11) + 'about' }, d)
    expect(r.body.error).toBe('secret_material_refused')
  })
})

describe('Fase 7 · painel de taxas só para admin (três portões)', () => {
  const seed = () => memoryPhase7Store({
    fees: [{ proposal_id: 'tp_1', user_id: UID, chain: 'base-sepolia', asset: 'USDC', traded_base: '1000000', fee_base: '1000', fee_bps: 10, fee_usd: 0.01, status: 'collected', created_at: '2026-12-09' },
      { proposal_id: 'tp_2', user_id: OTHER, chain: 'stellar-testnet', asset: 'XLM', traded_base: '1', fee_base: '100000', fee_bps: 10, fee_usd: 0, status: 'collected', created_at: '2026-12-09' }],
  })
  it('adminFeesAllowed: flag + is_admin + id na lista própria; "*" não vale', () => {
    expect(adminFeesAllowed(ALL7, UID, true)).toBe(true)
    expect(adminFeesAllowed(ALL7, UID, false)).toBe(false)
    expect(adminFeesAllowed(ALL7, OTHER, true)).toBe(false)
    expect(adminFeesAllowed({ ...ALL7, VERTAL_TRADE_ADMIN_FEES: 'false' }, UID, true)).toBe(false)
    expect(adminFeesAllowed({ ...ALL7, VERTAL_TRADE_ADMIN_FEES_USER_IDS: '*' }, OTHER, true)).toBe(false)
  })
  it('sem is_admin ou fora da lista = 404 (igual a desligado)', async () => {
    for (const over of [{ isAdmin: async () => false }, { isAdmin: async () => true, userId: OTHER }]) {
      const { d } = deps({ ...ALL7, VERTAL_TRADE_USER_IDS: `${UID},${OTHER}` }, { phase7Store: seed(), ...over })
      const r = await handleTradeAi({ op: 'admin_fees' }, d)
      expect(r.status).toBe(404)
    }
  })
  it('admin: soma por rede/ativo de TODAS as contas e CSV', async () => {
    const { d } = deps(ALL7, { phase7Store: seed(), isAdmin: async () => true })
    const st = await handleTradeAi({ op: 'status' }, d)
    expect(st.body.phase7Admin).toBe(true)
    const r = await handleTradeAi({ op: 'admin_fees' }, d)
    expect(r.status).toBe(200)
    const by = r.body.byChain as Array<{ chain: string; pending: { count: number } }>
    expect(by.map((x) => x.chain)).toEqual(['base-sepolia', 'stellar-testnet'])
    expect(by.every((x) => x.pending.count === 1)).toBe(true)
    const c = await handleTradeAi({ op: 'admin_fees_csv' }, d)
    expect(String(c.body.filename)).toMatch(/^vertal-trade-fees-\d{4}-\d{2}-\d{2}\.csv$/)
    expect(String(c.body.csv).trim().split('\n')).toHaveLength(3)
  })
})

// ───────────────────────────── Trade Chat ─────────────────────────────

describe('Fase 7 · Trade Chat só conhece as redes novas quando ligadas', () => {
  it('desligadas: fora do prompt da IA e das regras', () => {
    expect(chatChains(BASE).some((c) => CHAINS[c].phase === 7)).toBe(false)
    expect(intentMessages('x', BASE)[0].content).not.toContain('kaia-kairos')
    expect(parseIntentRules('compra USDT com 1 KAIA na kairos', BASE)).toBeNull()
    // comportamento antigo intacto
    expect(parseIntentRules('compra USDC com 0,1 ETH na base sepolia', BASE)).toMatchObject({ chain: 'base-sepolia' })
  })
  it('ligadas: nome da rede escolhe a rede (o "sepolia" de "linea sepolia" não vira Base)', () => {
    const env = { ...BASE, VERTAL_TRADE_CHAIN_KAIA_KAIROS: 'true', VERTAL_TRADE_CHAIN_LINEA_SEPOLIA: 'true' }
    expect(parseIntentRules('compra USDT com 1 KAIA na kairos', env)).toMatchObject({ chain: 'kaia-kairos', asset: 'USDT', side: 'buy', amount: '1' })
    expect(parseIntentRules('buy USDC with 0.01 ETH on linea sepolia', env)).toMatchObject({ chain: 'linea-sepolia' })
    expect(intentMessages('x', env)[0].content).toContain('kaia-kairos')
    expect(intentMessages('x', env)[0].content).not.toContain('mantle-sepolia')
  })
})

// ───────────────────────────── front ─────────────────────────────

describe('Fase 7 · front', () => {
  it('abas: recibos com o flag; painel só com o flag E o portão admin do servidor', () => {
    expect(p7TabOn('receipts', { phase7: { feeReconcile: true } })).toBe(true)
    expect(p7TabOn('receipts', { phase7: { feeReconcile: false } })).toBe(false)
    expect(p7TabOn('feeadmin', { phase7: { adminFees: true } })).toBe(false)
    expect(p7TabOn('feeadmin', { phase7: { adminFees: true }, phase7Admin: true })).toBe(true)
    expect(p7TabOn('feeadmin', null)).toBe(false)
    expect(tabFromSearch('?tab=feeadmin')).toBe('feeadmin')
  })
  it('redes no front: nome, ativo e parâmetros da MetaMask; mainnets recusadas', () => {
    for (const k of PHASE7_EVM_CHAINS) {
      expect(CHAIN_NAMES[k]).toBeTruthy()
      expect(CHAIN_ASSETS[k].assets.length).toBe(1)
      const id = CHAINS[k].evmChainId!
      expect(FRONT_EVM[id].chainId).toBe('0x' + id.toString(16))
      expect(EVM_MAINNET_IDS.has(CHAINS[k].mainnetChainId!)).toBe(true)
      expect(EVM_MAINNET_IDS.has(id)).toBe(false)
    }
  })
  it('textos pt/en/es com as mesmas chaves e valor exato sem float', () => {
    const keys = (o: object): string[] => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v).map((x) => `${k}.${x}`) : [k])).sort()
    expect(keys(TRADE_P7_UI.en)).toEqual(keys(TRADE_P7_UI.pt))
    expect(keys(TRADE_P7_UI.es)).toEqual(keys(TRADE_P7_UI.pt))
    expect(formatBaseUnits('1000', 6, 'pt')).toBe('0,001')
    expect(formatBaseUnits('1000', 6, 'en')).toBe('0.001')
    expect(formatBaseUnits('x', 6, 'en')).toBe('—')
  })
})
