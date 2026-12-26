// @vitest-environment node
// Vertal Trade AI · Fase 2: Stellar, Boba, Nervos e Shibarium (adaptadores independentes, cada um com o seu flag),
// analista com IA (reserva determinística) e sinais públicos. Tudo com fetch falso — nenhuma rede real nos testes.
import { describe, expect, it } from 'vitest'
import { handleTradeAi, type TradeDeps } from '../../supabase/functions/_shared/vertalTrade/handler'
import { memoryTradeStore } from '../../supabase/functions/_shared/vertalTrade/store'
import { type AdapterQuote, type ChainAdapter, CHAINS, isChainUsable, PHASE2_CHAINS } from '../../supabase/functions/_shared/vertalTrade/chains'
import { buildRegistry } from '../../supabase/functions/_shared/vertalTrade/adapters/registry'
import { BOBA_SEPOLIA, bobaSepoliaAdapter, bobaTestData } from '../../supabase/functions/_shared/vertalTrade/adapters/boba'
import { PUPPYNET, shibariumPuppynetAdapter } from '../../supabase/functions/_shared/vertalTrade/adapters/shibarium'
import { STELLAR_TESTNET, stellarMemo, stellarTestnetAdapter } from '../../supabase/functions/_shared/vertalTrade/adapters/stellar'
import { CKB_TESTNET, nervosTestnetAdapter } from '../../supabase/functions/_shared/vertalTrade/adapters/nervos'
import { referenceOut } from '../../supabase/functions/_shared/vertalTrade/adapters/refPrice'
import {
  decodeAccountId, encodeAccountId, fromStroops, toStroops, transactionHashHex, unsignedEnvelopeB64, type StellarTxParams,
} from '../../supabase/functions/_shared/vertalTrade/stellarXdr'
import { decodeCkbTestnetAddress, encodeCkbTestnetAddress } from '../../supabase/functions/_shared/vertalTrade/ckbAddress'
import { feeBaseUnits, feeForSettlement } from '../../supabase/functions/_shared/vertalTrade/fee'
import { analystMessages, sanitizeAnalyst, analystWithAi } from '../../supabase/functions/_shared/vertalTrade/analyst'
import { runAgents } from '../../supabase/functions/_shared/vertalTrade/agents'
import { fearGreed, publicSignals } from '../../supabase/functions/_shared/vertalTrade/signals'
import { EVM_MAINNET_IDS, EVM_TESTNETS, ensureEvmTestnet, isCkbTestnetAddress, CHAIN_ASSETS } from '../../src/lib/vertalTrade/phase2'
import { TRADE_UI } from '../../src/lib/vertalTrade/i18n'

const UID = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
const EVM = '0x05629f8826a5a8db48b7e28c4d047925b2ea9aff'
const G = 'GACISYR2A66PQHWXZ4JJFJ7ZX5WBQVP67JVLUFHZFZW6AOYK6KDESQ3Y'
const USDC_ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'
const CKT = encodeCkbTestnetAddress({ code_hash: '0x9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8', hash_type: 'type', args: '0xb39bbc0b3673c7d36450bc14cfcdad2d559c6c64' })
const j = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } })

/** RPC EVM falso: responde o chainId pedido e o que mais o teste precisar. */
function evmRpc(chainIdHex: string, extra: Record<string, unknown> = {}) {
  return (async (_url: string, init?: RequestInit) => {
    if (_url.includes('coingecko')) return j({ ethereum: { usd: 3000 }, 'boba-network': { usd: 0.1 }, 'bone-shibaswap': { usd: 0.5 }, 'shiba-inu': { usd: 0.00001 } })
    const body = JSON.parse(String(init?.body ?? '{}')) as { method: string }
    if (body.method === 'eth_chainId') return j({ jsonrpc: '2.0', id: 1, result: chainIdHex })
    if (body.method === 'eth_gasPrice') return j({ jsonrpc: '2.0', id: 1, result: '0x3b9aca00' })
    if (body.method in extra) return j({ jsonrpc: '2.0', id: 1, result: extra[body.method] })
    return j({ jsonrpc: '2.0', id: 1, result: '0x' })
  }) as unknown as typeof fetch
}

describe('Stellar sem SDK: XDR e hash conferidos com uma transação REAL da testnet', () => {
  it('strkey: ida e volta, CRC e versão', () => {
    const pk = decodeAccountId(G)!
    expect(pk).toHaveLength(32)
    expect(encodeAccountId(pk)).toBe(G)
    expect(decodeAccountId(G.slice(0, -1) + (G.endsWith('A') ? 'B' : 'A'))).toBeNull() // CRC errado
    expect(decodeAccountId('S' + G.slice(1))).toBeNull() // semente secreta nunca é aceita como conta
  })
  it('stroops (7 casas)', () => {
    expect(toStroops('5')).toBe(50_000_000n)
    expect(toStroops('12.0656673')).toBe(120_656_673n)
    expect(toStroops('1.12345678')).toBeNull()
    expect(fromStroops(119_450_106n)).toBe('11.9450106')
  })
  it('o hash calculado é o da transação 745ad049… aceita pelo Horizon testnet em 09/12/2026 (trustline USDC + path payment)', async () => {
    // Parâmetros lidos de https://horizon-testnet.stellar.org/transactions/745ad049f06ea4323525037bb379152561aecc306eed9e85b40cbfb7d47ee74d
    const USDC = { type: 'credit_alphanum4' as const, code: 'USDC', issuer: USDC_ISSUER }
    const t: StellarTxParams = {
      source: G, fee: 400, seq: 26425460598505473n, minTime: 0n, maxTime: 1796787546n, memoText: 'vt:smokehark20261209abcdef',
      ops: [
        { type: 'change_trust', asset: USDC },
        { type: 'path_payment_strict_send', sendAsset: { type: 'native' }, sendAmount: 50_000_000n, destination: G, destAsset: USDC, destMin: 119_450_106n, path: [] },
      ],
    }
    expect(await transactionHashHex(t)).toBe('745ad049f06ea4323525037bb379152561aecc306eed9e85b40cbfb7d47ee74d')
    const env = unsignedEnvelopeB64(t)
    expect(atob(env).charCodeAt(3)).toBe(2) // ENVELOPE_TYPE_TX
  })
  it('memo da proposta cabe em 28 bytes', () => {
    expect(stellarMemo('tp_' + 'a'.repeat(24)).length).toBeLessThanOrEqual(28)
  })
})

/** Horizon falso (testnet ou rede errada). */
function horizon(opts: { passphrase?: string; trustline?: boolean; xlm?: string; tx?: Record<string, unknown> | null } = {}) {
  return (async (url: string) => {
    if (url.endsWith('horizon-testnet.stellar.org/')) return j({ network_passphrase: opts.passphrase ?? 'Test SDF Network ; September 2015' })
    if (url.includes('/paths/strict-send')) return j({ _embedded: { records: [{ destination_amount: '2.4000000', path: [] }, { destination_amount: '2.3000000', path: [] }] } })
    if (url.includes('/accounts/')) {
      const balances = [{ asset_type: 'native', balance: opts.xlm ?? '100.0000000' }]
      if (opts.trustline) balances.push({ asset_type: 'credit_alphanum4', asset_code: 'USDC', asset_issuer: USDC_ISSUER, balance: '0.0000000' } as never)
      return j({ sequence: '100', subentry_count: 0, balances })
    }
    if (url.includes('/transactions/')) return opts.tx === null || opts.tx === undefined ? j({ status: 404 }, 404) : j(opts.tx)
    return j({}, 404)
  }) as unknown as typeof fetch
}

describe('adaptador Stellar testnet (Freighter)', () => {
  const H = 'https://horizon-testnet.stellar.org'
  it('recusa Horizon que não é a testnet', async () => {
    const a = stellarTestnetAdapter({ horizon: H, fetch: horizon({ passphrase: 'Public Global Stellar Network ; September 2015' }) })
    await expect(a.quote({ side: 'buy', asset: 'USDC', amount: '10', slippageBps: 50, owner: G })).rejects.toThrow('wrong_network')
  })
  it('cota pela melhor rota, monta trustline quando falta e já sabe o hash', async () => {
    const a = stellarTestnetAdapter({ horizon: H, fetch: horizon(), now: () => 1_796_787_000_000 })
    const q = await a.quote({ side: 'buy', asset: 'USDC', amount: '10', slippageBps: 100, owner: G })
    expect(q.outputBaseUnits).toBe('24000000')
    expect(q.minOutputBaseUnits).toBe('23760000')
    expect(q.referenceOnly).toBe(false)
    const [tx] = await a.buildUnsignedTxs(q, G, 'tp_0001aaaaaaaaaaaaaaaaaaaa')
    expect(tx.payload.kind).toBe('stellar_tx')
    expect(tx.payload.changeTrust).toBe(true)
    expect(tx.payload.networkPassphrase).toBe(STELLAR_TESTNET.passphrase)
    expect(tx.fingerprint).toBe(`stellar-testnet|${tx.payload.hash}`)
    const sim = await a.simulate(tx, G)
    expect(sim.ok).toBe(true)
    // hash diferente do aprovado = recusado sem nem consultar a rede
    expect(await a.verifySignedMatches(tx, 'f'.repeat(64))).toBe(false)
  })
  it('sem saldo para reserva + valor = simulação falha', async () => {
    const a = stellarTestnetAdapter({ horizon: H, fetch: horizon({ xlm: '1.0000000', trustline: true }) })
    const q = await a.quote({ side: 'buy', asset: 'USDC', amount: '10', slippageBps: 100, owner: G })
    const [tx] = await a.buildUnsignedTxs(q, G, 'tp_0001aaaaaaaaaaaaaaaaaaaa')
    expect(tx.payload.changeTrust).toBe(false)
    expect((await a.simulate(tx, G)).ok).toBe(false)
  })
  it('confere na rede: conta de origem e memo têm de bater', async () => {
    const base = stellarTestnetAdapter({ horizon: H, fetch: horizon(), now: () => 1_796_787_000_000 })
    const q = await base.quote({ side: 'buy', asset: 'USDC', amount: '10', slippageBps: 100, owner: G })
    const [tx] = await base.buildUnsignedTxs(q, G, 'tp_0001aaaaaaaaaaaaaaaaaaaa')
    const h = String(tx.payload.hash)
    const okA = stellarTestnetAdapter({ horizon: H, fetch: horizon({ tx: { hash: h, source_account: G, memo: tx.payload.memo, successful: true } }) })
    expect(await okA.verifySignedMatches(tx, h)).toBe(true)
    expect((await okA.confirm(h)).status).toBe('confirmed')
    const bad = stellarTestnetAdapter({ horizon: H, fetch: horizon({ tx: { hash: h, source_account: USDC_ISSUER, memo: tx.payload.memo, successful: true } }) })
    expect(await bad.verifySignedMatches(tx, h)).toBe(false)
    const pend = stellarTestnetAdapter({ horizon: H, fetch: horizon({ tx: null }) })
    expect(await pend.verifySignedMatches(tx, h)).toBe('pending')
  })
})

describe('adaptadores EVM da Fase 2: Boba Sepolia e Shibarium Puppynet (independentes)', () => {
  it('chainIds oficiais; mainnets recusadas', () => {
    expect(BOBA_SEPOLIA.chainId).toBe(28882)
    expect(PUPPYNET.chainId).toBe(157)
    expect(CHAINS['boba-sepolia'].evmChainId).toBe(28882)
    expect(CHAINS['shibarium-puppynet'].evmChainId).toBe(157)
    expect(CHAINS['shibarium-puppynet'].defaultRpc).toBe('https://rpc.puppynet.shib.io')
    for (const id of [1, 8453, 288, 109]) expect(EVM_MAINNET_IDS.has(id)).toBe(true)
    expect(EVM_TESTNETS[28882].chainId).toBe('0x70d2')
    expect(EVM_TESTNETS[157].chainId).toBe('0x9d')
  })
  it('RPC que responde outra rede (ex.: Boba mainnet 288) = recusa', async () => {
    const a = bobaSepoliaAdapter({ rpc: 'https://sepolia.boba.network', fetch: evmRpc('0x120') })
    await expect(a.quote({ side: 'buy', asset: 'BOBA', amount: '0.01', slippageBps: 50, owner: EVM })).rejects.toThrow('wrong_chain')
    const s = shibariumPuppynetAdapter({ rpc: 'https://rpc.puppynet.shib.io', fetch: evmRpc('0x6d') })
    await expect(s.quote({ side: 'buy', asset: 'SHIB', amount: '1', slippageBps: 50, owner: EVM })).rejects.toThrow('wrong_chain')
  })
  it('Boba: preço de REFERÊNCIA e tx de teste de valor zero para a própria carteira', async () => {
    const a = bobaSepoliaAdapter({ rpc: 'x', fetch: evmRpc('0x70d2') })
    const q = await a.quote({ side: 'buy', asset: 'BOBA', amount: '0.01', slippageBps: 50, owner: EVM })
    expect(q.referenceOnly).toBe(true)
    expect(q.outputBaseUnits).toBe(referenceOut(10n ** 16n, 18, 18, 3000, 0.1).toString()) // 0,01 ETH × 3000 / 0,1 = 300 BOBA
    const [tx] = await a.buildUnsignedTxs(q, EVM, 'tp_0001aaaaaaaaaaaaaaaaaaaa')
    expect(tx.payload).toMatchObject({ kind: 'evm_tx', chainId: 28882, from: EVM, to: EVM, value: '0x0', data: bobaTestData('tp_0001aaaaaaaaaaaaaaaaaaaa') })
  })
  it('Boba: conferência na rede exige mesma origem/destino, valor zero, chainId e data', async () => {
    const data = bobaTestData('tp_0001aaaaaaaaaaaaaaaaaaaa')
    const ok = bobaSepoliaAdapter({ rpc: 'x', fetch: evmRpc('0x70d2', { eth_getTransactionByHash: { from: EVM, to: EVM, input: data, value: '0x0', chainId: '0x70d2' } }) })
    const [tx] = await ok.buildUnsignedTxs({} as AdapterQuote, EVM, 'tp_0001aaaaaaaaaaaaaaaaaaaa')
    expect(await ok.verifySignedMatches(tx, '0x' + 'a'.repeat(64))).toBe(true)
    const wrongChain = bobaSepoliaAdapter({ rpc: 'x', fetch: evmRpc('0x70d2', { eth_getTransactionByHash: { from: EVM, to: EVM, input: data, value: '0x0', chainId: '0x120' } }) })
    expect(await wrongChain.verifySignedMatches(tx, '0x' + 'a'.repeat(64))).toBe(false)
    const withValue = bobaSepoliaAdapter({ rpc: 'x', fetch: evmRpc('0x70d2', { eth_getTransactionByHash: { from: EVM, to: EVM, input: data, value: '0x1', chainId: '0x70d2' } }) })
    expect(await withValue.verifySignedMatches(tx, '0x' + 'a'.repeat(64))).toBe(false)
  })
  it('Shibarium: BONE ↔ SHIB por referência; saldo só da moeda nativa (sem endereço de SHIB inventado)', async () => {
    const a = shibariumPuppynetAdapter({ rpc: 'x', fetch: evmRpc('0x9d', { eth_getBalance: '0xde0b6b3a7640000' }) })
    const q = await a.quote({ side: 'buy', asset: 'SHIB', amount: '1', slippageBps: 50, owner: EVM })
    expect(q.inputSymbol).toBe('BONE')
    expect(q.referenceOnly).toBe(true)
    expect(await a.balances(EVM)).toEqual([{ symbol: 'BONE', baseUnits: '1000000000000000000', decimals: 18 }])
  })
  it('front troca a MetaMask só para testnet; mainnet é recusada antes de falar com a carteira', async () => {
    const calls: string[] = []
    const mm = { request: async (a: { method: string }) => { calls.push(a.method); return a.method === 'eth_chainId' ? '0x1' : null } }
    await expect(ensureEvmTestnet(mm, 288)).rejects.toThrow('mainnet_blocked')
    expect(calls).toEqual([])
    await ensureEvmTestnet(mm, 28882)
    expect(calls).toContain('wallet_switchEthereumChain')
  })
})

describe('Nervos CKB testnet (JoyID, transferência de teste manual)', () => {
  it('endereço: só testnet ckt1 formato full; mainnet e checksum errado recusados', () => {
    expect(decodeCkbTestnetAddress(CKT)?.hash_type).toBe('type')
    expect(decodeCkbTestnetAddress(CKT.replace(/^ckt/, 'ckb'))).toBeNull()
    expect(decodeCkbTestnetAddress(CKT.slice(0, -1) + (CKT.endsWith('q') ? 'p' : 'q'))).toBeNull()
    expect(isCkbTestnetAddress(CKT)).toBe(true)
  })
  function ckbRpc(opts: { chain?: string; inputsOwner?: 'me' | 'other'; capacity?: string; ts?: number }) {
    const lock = decodeCkbTestnetAddress(CKT)!
    const other = { ...lock, args: '0x' + '11'.repeat(20) }
    return (async (url: string, init?: RequestInit) => {
      if (url.includes('coingecko')) return j({ 'nervos-network': { usd: 0.002 } })
      const b = JSON.parse(String(init?.body ?? '{}')) as { method: string; params: unknown[] }
      const r = (result: unknown) => j({ jsonrpc: '2.0', id: 1, result })
      if (b.method === 'get_blockchain_info') return r({ chain: opts.chain ?? 'ckb_testnet' })
      if (b.method === 'get_cells_capacity') return r({ capacity: opts.capacity ?? '0x174876e800' }) // 1000 CKB
      if (b.method === 'get_header') return r({ timestamp: '0x' + (opts.ts ?? 2_000_000_000_000).toString(16) })
      if (b.method === 'get_transaction') {
        const h = String(b.params[0])
        if (h === '0x' + 'b'.repeat(64)) return r({ transaction: { inputs: [], outputs: [{ capacity: '0x0', lock: opts.inputsOwner === 'other' ? other : lock }] }, tx_status: { status: 'committed', block_hash: '0x1' } })
        return r({ transaction: { inputs: [{ previous_output: { tx_hash: '0x' + 'b'.repeat(64), index: '0x0' } }], outputs: [{ capacity: '0x' + (6_150_000_000n).toString(16), lock }] }, tx_status: { status: 'committed', block_hash: '0x' + 'c'.repeat(64) } })
      }
      return r(null)
    }) as unknown as typeof fetch
  }
  it('mínimo de 61 CKB e só nó ckb_testnet', async () => {
    const a = nervosTestnetAdapter({ rpc: 'x', fetch: ckbRpc({}) })
    await expect(a.quote({ side: 'buy', asset: 'CKB', amount: '10', slippageBps: 50, owner: CKT })).rejects.toThrow('ckb_min_61')
    const m = nervosTestnetAdapter({ rpc: 'x', fetch: ckbRpc({ chain: 'ckb' }) })
    await expect(m.quote({ side: 'buy', asset: 'CKB', amount: '61.5', slippageBps: 50, owner: CKT })).rejects.toThrow('wrong_chain')
  })
  it('confere na rede: entradas do próprio usuário, saída exata para ele, bloco depois da aprovação', async () => {
    const a = nervosTestnetAdapter({ rpc: 'x', fetch: ckbRpc({}), now: () => 1_900_000_000_000 })
    const q = await a.quote({ side: 'buy', asset: 'CKB', amount: '61.5', slippageBps: 50, owner: CKT })
    const [tx] = await a.buildUnsignedTxs(q, CKT, 'tp_0001aaaaaaaaaaaaaaaaaaaa')
    expect(tx.payload).toMatchObject({ kind: 'ckb_manual_transfer', amountShannons: '6150000000', amountCkb: '61.5', to: CKT })
    expect((await a.simulate(tx, CKT)).ok).toBe(true)
    expect(await a.verifySignedMatches(tx, '0x' + 'a'.repeat(64))).toBe(true)
    const stolen = nervosTestnetAdapter({ rpc: 'x', fetch: ckbRpc({ inputsOwner: 'other' }), now: () => 1_900_000_000_000 })
    expect(await stolen.verifySignedMatches(tx, '0x' + 'a'.repeat(64))).toBe(false)
    const old = nervosTestnetAdapter({ rpc: 'x', fetch: ckbRpc({ ts: 1_000 }), now: () => 1_900_000_000_000 })
    expect(await old.verifySignedMatches(tx, '0x' + 'a'.repeat(64))).toBe(false)
    expect(CKB_TESTNET.joyidApp).toBe('https://testnet.joyid.dev')
  })
})

describe('taxa 0,10% por rede (decimais próprios) — calculada, nunca em falha', () => {
  it('XLM 7, CKB 8, BONE/ETH 18 casas', () => {
    expect(feeBaseUnits(toStroops('10')!, 10)).toBe(100_000n) // 0,01 XLM
    expect(feeBaseUnits(6_150_000_000n, 10)).toBe(6_150_000n) // 0,0615 CKB
    expect(feeBaseUnits(10n ** 18n, 10)).toBe(10n ** 15n)
    expect(feeForSettlement('failed', 10n ** 18n, 10)).toBe(0n)
  })
})

// ───────────────────────────── pipeline com flags ─────────────────────────────

function fakeFetch() {
  return (async (url: string) => {
    if (url.includes('coingecko')) return j({ stellar: { usd: 0.12 }, 'usd-coin': { usd: 1 }, ethereum: { usd: 3000 }, 'boba-network': { usd: 0.1 }, 'nervos-network': { usd: 0.002 }, 'bone-shibaswap': { usd: 0.5 }, 'shiba-inu': { usd: 0.00001 } })
    if (url.includes('Depth')) return j({ error: [], result: { X: { bids: [['0.9999', '1000000', 0]], asks: [['1.0001', '1000000', 0]] } } })
    return j({}, 404)
  }) as unknown as typeof fetch
}

function fakeStellar(over: Partial<ChainAdapter> = {}): ChainAdapter {
  const q: AdapterQuote = {
    chain: 'stellar-testnet', venue: 'stellar-sdex(path-payment)', inputSymbol: 'XLM', outputSymbol: 'USDC', inputBaseUnits: '100000000', outputBaseUnits: '12000000',
    minOutputBaseUnits: '11880000', inputDecimals: 7, outputDecimals: 7, venueFeeBps: 0, gasNative: '400', referenceOnly: false, routes: [],
  }
  return {
    key: 'stellar-testnet', info: CHAINS['stellar-testnet'], validateAddress: (a) => /^G[A-Z2-7]{55}$/.test(a),
    quote: async () => q,
    buildUnsignedTxs: async () => [{ chain: 'stellar-testnet', payload: { kind: 'stellar_tx', hash: 'a'.repeat(64), source: G }, description: 'stellar_path_payment', fingerprint: `stellar-testnet|${'a'.repeat(64)}` }],
    simulate: async () => ({ ok: true, gasNative: '400' }),
    verifySignedMatches: async (_t, h) => h === 'a'.repeat(64),
    broadcast: async () => { throw new Error('client_broadcast_only') },
    confirm: async () => ({ status: 'confirmed' }),
    balances: async () => [],
    ...over,
  }
}

const FLAGS = { VERTAL_TRADE_ENABLED: 'true', VERTAL_TRADE_USER_IDS: UID, VERTAL_TRADE_CHAIN_STELLAR: 'true' }
function deps(env: Record<string, string> = FLAGS, over: Partial<TradeDeps> = {}) {
  const store = memoryTradeStore()
  let n = 0
  const d: TradeDeps = {
    env, userId: UID, store, evmWallet: { get: async () => ({ address: EVM, chain_id: 84532, connected_at: 'x' }) },
    fetch: fakeFetch(), hmac: async (s) => `h(${s})`, verifyEd25519: async () => true, origin: 'https://vertal.dev',
    now: () => Date.parse('Wed 2026-12-09 1:00 AM (UTC-03:00)'), random: () => `${String(++n).padStart(4, '0')}${'b'.repeat(28)}`,
    adapters: { 'stellar-testnet': fakeStellar() }, ...over,
  }
  return { d, store }
}

describe('pipeline da Fase 2 (mesmas regras: aprovação, cliente assina, servidor confere, taxa não cobrada)', () => {
  it('cada rede da Fase 2 fica desligada sem o seu flag; o registro usa DisabledAdapter', async () => {
    const env = { VERTAL_TRADE_ENABLED: 'true', VERTAL_TRADE_USER_IDS: UID }
    const reg = buildRegistry(env, fakeFetch())
    for (const k of PHASE2_CHAINS) {
      expect(isChainUsable(k, env)).toBe(false)
      expect(reg[k].validateAddress(G)).toBe(false)
    }
    const { d } = deps(env, { adapters: {} })
    const r = await handleTradeAi({ op: 'propose', chain: 'boba-sepolia', side: 'buy', asset: 'BOBA', amount: '0.01', idempotencyKey: 'key-phase2-000000001' }, d)
    expect(r.status).toBe(400)
    expect(r.body.error).toBe('chain_not_enabled')
    const st = await handleTradeAi({ op: 'status' }, d)
    expect((st.body.chains as Array<{ key: string; enabled: boolean }>).filter((c) => c.enabled).map((c) => c.key)).toEqual(['solana-devnet', 'base-sepolia'])
  })
  it('um flag liga só a sua rede', () => {
    const env = { VERTAL_TRADE_CHAIN_BOBA: 'true' }
    expect(isChainUsable('boba-sepolia', env)).toBe(true)
    expect(isChainUsable('shibarium-puppynet', env)).toBe(false)
    expect(isChainUsable('stellar-testnet', env)).toBe(false)
    expect(isChainUsable('nervos-testnet', env)).toBe(false)
  })
  it('mainnets das novas redes são bloqueadas (403) e registradas', async () => {
    const { d, store } = deps()
    for (const chain of ['stellar-mainnet', 'stellar-pubnet', 'boba-mainnet', 'shibarium-mainnet', 'nervos-mainnet', 'stellar', 'boba', 'shibarium']) {
      const r = await handleTradeAi({ op: 'propose', chain, side: 'buy', asset: 'USDC', amount: '1', idempotencyKey: `key-mainnet-${chain}-0000` }, d)
      expect(r.status).toBe(403)
    }
    expect((store._.sec as Array<{ e: { kind: string } }>).every((x) => x.e.kind === 'mainnet_block')).toBe(true)
  })
  it('Stellar: vincular Freighter, propor, aprovação explícita, conferir hash, confirmar, taxa registrada e não cobrada', async () => {
    const { d, store } = deps()
    expect((await handleTradeAi({ op: 'wallet_link', family: 'stellar', address: 'nope', wallet: 'freighter' }, d)).body.error).toBe('invalid_address')
    expect((await handleTradeAi({ op: 'wallet_link', family: 'stellar', address: G, wallet: 'metamask' }, d)).body.error).toBe('wallet_not_supported')
    expect((await handleTradeAi({ op: 'wallet_link', family: 'stellar', address: G, wallet: 'freighter' }, d)).status).toBe(200)
    const p = await handleTradeAi({ op: 'propose', chain: 'stellar-testnet', side: 'buy', asset: 'USDC', amount: '10', idempotencyKey: 'key-stellar-00000001' }, d)
    expect(p.status).toBe(200)
    const prop = p.body.proposal as { id: string; state: string; costs: { totalCostUsd: number; tradeValueUsd: number; vertalFeeCollected: boolean }; owner: string }
    expect(prop.state).toBe('awaiting_approval')
    expect(prop.owner).toBe(G)
    expect(prop.costs.vertalFeeCollected).toBe(false)
    // sem confirm:true → recusado
    expect((await handleTradeAi({ op: 'approve', proposalId: prop.id }, d)).body.error).toBe('explicit_approval_required')
    // relatório sem aprovação → recusado
    expect((await handleTradeAi({ op: 'report', proposalId: prop.id, approvalNonce: 'x', txHashes: ['a'.repeat(64)] }, d)).status).toBe(409)
    const a = await handleTradeAi({ op: 'approve', proposalId: prop.id, confirm: true, ackTotalCostUsd: prop.costs.totalCostUsd, ackTradeValueUsd: prop.costs.tradeValueUsd }, d)
    expect(a.status).toBe(200)
    expect(a.body.signer).toBe('user_wallet')
    expect(a.body.custody).toBe('none')
    const rep = await handleTradeAi({ op: 'report', proposalId: prop.id, approvalNonce: a.body.approvalNonce, txHashes: ['a'.repeat(64)] }, d)
    expect(rep.body.state).toBe('submitted')
    const c = await handleTradeAi({ op: 'confirm', proposalId: prop.id }, d)
    expect((c.body.proposal as { state: string }).state).toBe('confirmed')
    const fee = (store._.fees as Array<{ fee_base: string; status: string; asset: string; chain: string }>)[0]
    expect(fee).toMatchObject({ chain: 'stellar-testnet', asset: 'XLM', status: 'recorded_not_collected', fee_base: String(feeBaseUnits(100_000_000n, 10)) })
  })
  it('Stellar: transação diferente da aprovada = falha, sem taxa', async () => {
    const { d, store } = deps()
    await handleTradeAi({ op: 'wallet_link', family: 'stellar', address: G, wallet: 'freighter' }, d)
    const p = await handleTradeAi({ op: 'propose', chain: 'stellar-testnet', side: 'buy', asset: 'USDC', amount: '10', idempotencyKey: 'key-stellar-00000002' }, d)
    const prop = p.body.proposal as { id: string; costs: { totalCostUsd: number; tradeValueUsd: number } }
    const a = await handleTradeAi({ op: 'approve', proposalId: prop.id, confirm: true, ackTotalCostUsd: prop.costs.totalCostUsd, ackTradeValueUsd: prop.costs.tradeValueUsd }, d)
    const rep = await handleTradeAi({ op: 'report', proposalId: prop.id, approvalNonce: a.body.approvalNonce, txHashes: ['c'.repeat(64)] }, d)
    expect(rep.status).toBe(422)
    expect(rep.body.error).toBe('tx_does_not_match_approved')
    expect((store._.fees as unknown[]).length).toBe(0)
  })
  it('CKB: endereço mainnet recusado no vínculo; testnet aceito', async () => {
    const { d } = deps({ ...FLAGS, VERTAL_TRADE_CHAIN_NERVOS: 'true' })
    expect((await handleTradeAi({ op: 'wallet_link', family: 'ckb', address: CKT.replace(/^ckt/, 'ckb'), wallet: 'joyid' }, d)).body.error).toBe('invalid_address')
    expect((await handleTradeAi({ op: 'wallet_link', family: 'ckb', address: CKT, wallet: 'joyid' }, d)).status).toBe(200)
    const st = await handleTradeAi({ op: 'status' }, d)
    expect((st.body.wallets as { ckb: { address: string } }).ckb.address).toBe(CKT)
  })
  it('kill switch também vale para as redes da Fase 2', async () => {
    const { d } = deps({ ...FLAGS, VERTAL_TRADE_KILL_SWITCH: 'true' })
    const r = await handleTradeAi({ op: 'propose', chain: 'stellar-testnet', side: 'buy', asset: 'USDC', amount: '10', idempotencyKey: 'key-stellar-00000003' }, d)
    expect(r.status).toBe(423)
  })
})

// ───────────────────────────── analista e sinais ─────────────────────────────

function sampleResult() {
  const candles = Array.from({ length: 200 }, (_, i) => ({ t: i, o: 100 + i, h: 101 + i, l: 99 + i, c: 100 + i + Math.sin(i) * 2, v: 1 }))
  return runAgents({ asset: 'SOL', quote: null, candles, book: null, sentimentSources: { x: false, reddit: false, telegram: false }, polymarket: null, onchain: { whaleFlows: null, dexPools: null }, periodsPerYear: 365, now: 1, publicSignals: { fearGreed: { value: 5, classification: 'Extreme Fear', ts: 1, source: 'alternative.me' }, dexVolume: { chain: 'solana', total24hUsd: 1e9, change1dPct: -15, source: 'defillama' }, onchain: [{ name: 'solana_tps', value: 1200, source: 'solana-rpc' }] } })
}

describe('analista com IA (Vertal AI Gateway) — nunca promete retorno; reserva determinística', () => {
  it('sinais públicos entram no Sentimento e no On-chain', () => {
    const r = sampleResult()
    expect(r.sentiment.sources).toContain('fear_greed')
    expect(r.sentiment.fearGreed?.value).toBe(5)
    expect(r.onchain.status).toBe('ok')
  })
  it('o prompt manda só os fatos medidos, no idioma pedido', () => {
    for (const lang of ['pt', 'en', 'es'] as const) {
      const m = analystMessages(sampleResult(), lang)
      expect(m[0].content).toMatch(/garantido|Nunca prometa/)
      expect(JSON.parse(m[1].content).liquidationHeatmap).toBe('unavailable')
    }
  })
  it('texto com promessa ou ordem direta é descartado; disclaimer garantido', () => {
    expect(sanitizeAnalyst('Retorno garantido de 20% ao mês, pode confiar nesta estratégia sem medo algum.', 'pt')).toBeNull()
    expect(sanitizeAnalyst('You should buy now, the regime is a trend and the backtest is great overall.', 'en')).toBeNull()
    const ok = sanitizeAnalyst('O regime está em tendência (Hurst 0,6). A melhor estratégia fora da amostra ficou 1,2 p.p. acima do buy-and-hold.', 'pt')
    expect(ok).toMatch(/Não é recomendação de investimento\.$/)
  })
  it('falha do modelo = null (o handler usa o texto determinístico)', async () => {
    expect(await analystWithAi(sampleResult(), 'pt', async () => { throw new Error('down') })).toBeNull()
    const r = await analystWithAi(sampleResult(), 'es', async () => ({ content: 'El régimen es de tendencia y el mejor resultado fuera de muestra superó al buy-and-hold después de costos.', label: 'Vertal Livre' }))
    expect(r?.text).toMatch(/No es recomendación de inversión\./)
    expect(r?.model).toBe('Vertal Livre')
  })
  it('op "analyst" sem o flag responde com o texto determinístico', async () => {
    const { d } = deps(FLAGS, { callModel: async () => ({ content: 'x'.repeat(100) }) })
    const r = await handleTradeAi({ op: 'analyst', asset: 'SOL', lang: 'en' }, d)
    expect(r.status).toBe(200)
    expect(r.body.source).toBe('deterministic')
    expect(String(r.body.text)).toMatch(/Not investment advice/)
  })
  it('Fear & Greed: lê a fonte real; fonte fora do ar = indisponível (null)', async () => {
    const f = (async () => j({ data: [{ value: '42', value_classification: 'Fear', timestamp: '1796774400' }] })) as unknown as typeof fetch
    expect(await fearGreed(f)).toMatchObject({ value: 42, classification: 'Fear' })
    const down = (async () => j({}, 500)) as unknown as typeof fetch
    expect(await fearGreed(down)).toBeNull()
    const ps = await publicSignals('DOGE', down)
    expect(ps).toEqual({ fearGreed: null, dexVolume: null, onchain: [] })
  })
})

describe('front da Fase 2: textos pt/en/es e ativos por rede', () => {
  it('mesmas chaves p2 nos três idiomas', () => {
    const keys = (o: object) => Object.keys(o).sort()
    expect(keys(TRADE_UI.en.p2)).toEqual(keys(TRADE_UI.pt.p2))
    expect(keys(TRADE_UI.es.p2)).toEqual(keys(TRADE_UI.pt.p2))
    expect(keys(TRADE_UI.es.p2.execution)).toEqual(keys(TRADE_UI.pt.p2.execution))
  })
  it('cada rede tem os ativos do seu adaptador', () => {
    expect(CHAIN_ASSETS['stellar-testnet'].assets).toEqual(['USDC'])
    expect(CHAIN_ASSETS['boba-sepolia'].payWith).toBe('ETH')
    expect(CHAIN_ASSETS['shibarium-puppynet'].payWith).toBe('BONE')
    expect(CHAIN_ASSETS['nervos-testnet'].sides).toEqual(['buy'])
  })
})
