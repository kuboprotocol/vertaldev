// @vitest-environment node
// Vertal Trade AI · taxa de 0,10% como perna DENTRO da transação que o usuário assina (só testnet, só allowlist).
// Conta da taxa, validação das carteiras de cada rede, perna presente/ausente na transação montada (Base compra/venda,
// Stellar, Solana devnet), nada de taxa em falha/cancelamento e mainnet nunca cobra. Sem rede real.
import { describe, expect, it } from 'vitest'
import {
  bech32Decode, blake2b, FEE_COLLECT_MAINNET, FEE_NETWORKS, feePolicy, feeRecipientProblems, feeRecipientsSummary, isValidCardanoAddress,
  isValidCosmosAddress, isValidEvmAddress, isValidSolanaAddress, isValidSs58Address, isValidStellarAccount, isValidSuiAddress, isValidTonAddress,
  isValidTronAddress, isValidWavesAddress, readFeeRecipients, sha256Sync, sha512_256, toChecksumAddress, validateAddress,
} from '../../supabase/functions/_shared/vertalTrade/feeRecipients'
import { feeBaseUnits, feeForSettlement } from '../../supabase/functions/_shared/vertalTrade/fee'
import { handleTradeAi, type TradeDeps } from '../../supabase/functions/_shared/vertalTrade/handler'
import { memoryTradeStore } from '../../supabase/functions/_shared/vertalTrade/store'
import { type AdapterQuote, type ChainAdapter, CHAINS, type FeeLegRequest } from '../../supabase/functions/_shared/vertalTrade/chains'
import { stellarTestnetAdapter } from '../../supabase/functions/_shared/vertalTrade/adapters/stellar'
import { decodeAccountId } from '../../supabase/functions/_shared/vertalTrade/stellarXdr'
import { buildSwapTx, decodeWhirlpool, WSOL_MINT } from '../../supabase/functions/_shared/vertalTrade/adapters/solanaDevnetSwap'
import { b58decode, b58encode, fromBase64 } from '../../supabase/functions/_shared/vertalTrade/b58'
import { feeLegText, TRADE_UI } from '../../src/lib/vertalTrade/i18n'

const UID = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
const OTHER = '00000000-0000-4000-8000-000000000001'
const EVM_FEE = '0x9b3ac4Ac787Da2FeeB2Dc6D70378970659f6Bc5A'
const SOL_FEE = '6EBjK3UnNK3GPupQc3Wwh89gV2ss8FjGCgixDoUwPVer'
const XLM_FEE = 'GDTAEDMD2RAD3JZOL4QMZWU26M3I5GEFY2LVXNGBU7DLEPWANFOPJDAJ'
const EVM_USER = '0x05629f8826a5a8db48b7e28c4d047925b2ea9aff'
const G_USER = 'GACISYR2A66PQHWXZ4JJFJ7ZX5WBQVP67JVLUFHZFZW6AOYK6KDESQ3Y'
const SOL_USER = '9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM'
const j = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } })

/** As carteiras públicas que o Laércio passou (09/12/2026). */
const WALLETS: Record<string, string> = {
  VERTAL_TRADE_FEE_RECIPIENT_BASE: EVM_FEE, VERTAL_TRADE_FEE_RECIPIENT_BOBA: EVM_FEE, VERTAL_TRADE_FEE_RECIPIENT_SHIBARIUM: EVM_FEE,
  VERTAL_TRADE_FEE_RECIPIENT_POLYGON: EVM_FEE, VERTAL_TRADE_FEE_RECIPIENT_SOLANA: SOL_FEE, VERTAL_TRADE_FEE_RECIPIENT_STELLAR: XLM_FEE,
  VERTAL_TRADE_FEE_RECIPIENT_CARDANO: 'addr1qykscua52m903pr7ygvhs8txj88yvt9fep3hefrmpqgqr8udt4ja4cx6zww86npjat36390mq5wyw3qznd96nmp9sgzseayl8s',
  VERTAL_TRADE_FEE_RECIPIENT_COSMOS: 'cosmos12hclzr0pf4sdjaqzl63s2t6ydu5nyw6hn23728',
  VERTAL_TRADE_FEE_RECIPIENT_CELO: EVM_FEE, VERTAL_TRADE_FEE_RECIPIENT_CRONOS: EVM_FEE, VERTAL_TRADE_FEE_RECIPIENT_KAIA: EVM_FEE,
  VERTAL_TRADE_FEE_RECIPIENT_KAVA_EVM: EVM_FEE, VERTAL_TRADE_FEE_RECIPIENT_KCC: EVM_FEE, VERTAL_TRADE_FEE_RECIPIENT_LINEA: EVM_FEE,
  VERTAL_TRADE_FEE_RECIPIENT_MANTA: EVM_FEE, VERTAL_TRADE_FEE_RECIPIENT_MANTLE: EVM_FEE, VERTAL_TRADE_FEE_RECIPIENT_MERLIN: EVM_FEE,
  VERTAL_TRADE_FEE_RECIPIENT_SONIC: EVM_FEE, VERTAL_TRADE_FEE_RECIPIENT_VICTION: EVM_FEE, VERTAL_TRADE_FEE_RECIPIENT_WANCHAIN: EVM_FEE,
  VERTAL_TRADE_FEE_RECIPIENT_GNOSIS: EVM_FEE, VERTAL_TRADE_FEE_RECIPIENT_ZETA: EVM_FEE, VERTAL_TRADE_FEE_RECIPIENT_ZKLINK_NOVA: EVM_FEE,
  VERTAL_TRADE_FEE_RECIPIENT_3ULL: EVM_FEE,
  VERTAL_TRADE_FEE_RECIPIENT_VECHAIN: '0x9DFCF336Eed6857770542b2Df6Cc0C9152456273',
  VERTAL_TRADE_FEE_RECIPIENT_SUI: '0xdb7a2aad7519742be612e6a0721b5d46d591ae0ec184fbb974411b1eb2155e97',
  VERTAL_TRADE_FEE_RECIPIENT_JUNO: 'juno12hclzr0pf4sdjaqzl63s2t6ydu5nyw6h9cj9dm',
  VERTAL_TRADE_FEE_RECIPIENT_KAVA: 'kava12hclzr0pf4sdjaqzl63s2t6ydu5nyw6h0l9ruq',
  VERTAL_TRADE_FEE_RECIPIENT_STRIDE: 'stride12hclzr0pf4sdjaqzl63s2t6ydu5nyw6hsp3z7t',
  VERTAL_TRADE_FEE_RECIPIENT_STARGAZE: 'stars12hclzr0pf4sdjaqzl63s2t6ydu5nyw6h8kxrpk',
  VERTAL_TRADE_FEE_RECIPIENT_ZILLIQA: 'zil1tlr0v0dum2g6suaam2z6p0j7rdy6uvc5k3nu65',
  VERTAL_TRADE_FEE_RECIPIENT_NEUTRON: 'neutron12hclzr0pf4sdjaqzl63s2t6ydu5nyw6hh4cusq',
  VERTAL_TRADE_FEE_RECIPIENT_INJECTIVE: 'inj177fhu33cskn3kwjt5a3p36zqtxsucdtvg7wtvf',
  VERTAL_TRADE_FEE_RECIPIENT_AXELAR: 'axelar12hclzr0pf4sdjaqzl63s2t6ydu5nyw6hhy8kpx',
  VERTAL_TRADE_FEE_RECIPIENT_AKASH: 'akash12hclzr0pf4sdjaqzl63s2t6ydu5nyw6h73uena',
  VERTAL_TRADE_FEE_RECIPIENT_ALGORAND: 'TUI6DM7NMJKBIBO2TQOTNOXQI5MOLLBBZ4A6QMAJDS6S5NMJ2VOPY3MRS4',
  VERTAL_TRADE_FEE_RECIPIENT_MULTIVERSX: 'erd19k6fdv92egvmhwepnvg9z5smva2yhnyrs3h00yvf0hfy9h34cpjq5pzwgq',
  VERTAL_TRADE_FEE_RECIPIENT_KUSAMA: 'CxgmNSM3bDtmpp7gseAs4QRxx4YfvKMfijCW9BbQBZqcWt7',
  VERTAL_TRADE_FEE_RECIPIENT_TON: 'UQDIE52aeCHvj6OQNMlF8Yhjm-YHqPFj0MLI838Md5ILrTSB',
  VERTAL_TRADE_FEE_RECIPIENT_TRON: 'TGu6yj3Nus9YVtJgddoeiAAdFF8cPGtaLW',
  VERTAL_TRADE_FEE_RECIPIENT_WAVES: '3P31dHJzJVFJZrbVKjhnJL6ZRCaL5TZMoze',
  VERTAL_TRADE_FEE_RECIPIENT_POLKADOT: '1CwH5k3RwmU5p1bwLHfb7ucdFdUDx9fnRGu9cfj9i1eJSqF',
  VERTAL_TRADE_FEE_RECIPIENT_RONIN: EVM_FEE,
  VERTAL_TRADE_FEE_RECIPIENT_SEI: 'sei12hclzr0pf4sdjaqzl63s2t6ydu5nyw6h7xqgvx',
  VERTAL_TRADE_FEE_RECIPIENT_TERRA: 'terra12hclzr0pf4sdjaqzl63s2t6ydu5nyw6h4wt7g8',
}
const COLLECT = { ...WALLETS, VERTAL_TRADE_FEE_COLLECT_TESTNET: 'true', VERTAL_TRADE_FEE_COLLECT_USER_IDS: UID }

describe('conta da taxa (0,10%, inteiro, arredonda para baixo)', () => {
  it('arredonda para baixo, nunca cobra a mais, e some abaixo do mínimo', () => {
    expect(feeBaseUnits(10_000_000_000_000_000n, 10)).toBe(10_000_000_000_000n) // 0,01 ETH → 0,00001 ETH
    expect(feeBaseUnits(1_999n, 10)).toBe(1n) // 1,999 → 1
    expect(feeBaseUnits(999n, 10)).toBe(0n) // abaixo de 1 unidade-base = zero (perna não entra)
    expect(feeBaseUnits(1_000n, 10)).toBe(1n)
    expect(feeBaseUnits(0n, 10)).toBe(0n)
    expect(feeBaseUnits(-5n, 10)).toBe(0n)
    expect(() => feeBaseUnits(1_000n, 101)).toThrow('fee_bps_out_of_range')
  })
  it('respeita as casas decimais de cada ativo (USDC 6, XLM 7, SOL 9, ETH 18)', () => {
    expect(feeBaseUnits(10_000_000n, 10)).toBe(10_000n) // 10 USDC → 0,01 USDC
    expect(feeBaseUnits(100_000_000n, 10)).toBe(100_000n) // 10 XLM → 0,01 XLM
    expect(feeBaseUnits(10_000_000n, 10)).toBe(10_000n) // 0,01 SOL → 10.000 lamports
  })
  it('só operação confirmada gera taxa', () => {
    for (const s of ['failed', 'cancelled', 'rejected', 'expired', 'pending'] as const) expect(feeForSettlement(s, 1_000_000n, 10)).toBe(0n)
    expect(feeForSettlement('confirmed', 1_000_000n, 10)).toBe(1_000n)
  })
})

describe('carteiras da taxa: validação por rede', () => {
  it('todas as carteiras dele são válidas; Nervos fica sem carteira', () => {
    const r = readFeeRecipients(WALLETS)
    for (const [net, e] of Object.entries(r)) expect(e.status, net).toBe(net === 'nervos' ? 'missing' : 'ok')
    expect(feeRecipientProblems(WALLETS)).toEqual([])
    expect(Object.keys(WALLETS).length).toBe(Object.keys(FEE_NETWORKS).length - 1)
  })
  it('EVM: checksum EIP-55 confere; checksum quebrado, zero e tamanho errado são recusados', () => {
    expect(toChecksumAddress(EVM_FEE.toLowerCase())).toBe(EVM_FEE)
    expect(isValidEvmAddress(EVM_FEE)).toBe(true)
    expect(isValidEvmAddress(EVM_FEE.toLowerCase())).toBe(true)
    expect(isValidEvmAddress(EVM_FEE.replace('9b3ac4Ac', '9b3ac4AC'))).toBe(false)
    expect(isValidEvmAddress('0x' + '0'.repeat(40))).toBe(false)
    expect(isValidEvmAddress(EVM_FEE.slice(0, 41))).toBe(false)
  })
  it('Solana, Stellar, Cardano, Cosmos e cia.: checksum/forma de cada rede', () => {
    expect(isValidSolanaAddress(SOL_FEE)).toBe(true)
    expect(isValidSolanaAddress(SOL_FEE.slice(0, -2))).toBe(false)
    expect(isValidStellarAccount(XLM_FEE)).toBe(true)
    expect(isValidStellarAccount(XLM_FEE.slice(0, -1) + 'A')).toBe(false)
    expect(isValidCardanoAddress(WALLETS.VERTAL_TRADE_FEE_RECIPIENT_CARDANO)).toBe(true)
    expect(isValidCardanoAddress(WALLETS.VERTAL_TRADE_FEE_RECIPIENT_CARDANO.slice(0, -1) + 'q')).toBe(false)
    expect(isValidCosmosAddress(WALLETS.VERTAL_TRADE_FEE_RECIPIENT_COSMOS)).toBe(true)
    expect(isValidCosmosAddress(WALLETS.VERTAL_TRADE_FEE_RECIPIENT_JUNO)).toBe(false) // prefixo errado
    expect(isValidCosmosAddress(WALLETS.VERTAL_TRADE_FEE_RECIPIENT_JUNO, 'juno')).toBe(true)
    expect(bech32Decode('cosmos12hclzr0pf4sdjaqzl63s2t6ydu5nyw6hn23729')).toBeNull()
    expect(isValidSuiAddress(WALLETS.VERTAL_TRADE_FEE_RECIPIENT_SUI)).toBe(true)
    expect(isValidSuiAddress('0x' + '0'.repeat(64))).toBe(false)
    expect(isValidSs58Address(WALLETS.VERTAL_TRADE_FEE_RECIPIENT_KUSAMA, 2)).toBe(true)
    expect(isValidSs58Address(WALLETS.VERTAL_TRADE_FEE_RECIPIENT_KUSAMA, 0)).toBe(false)
    expect(isValidTonAddress(WALLETS.VERTAL_TRADE_FEE_RECIPIENT_TON)).toBe(true)
    expect(isValidTonAddress(WALLETS.VERTAL_TRADE_FEE_RECIPIENT_TON.slice(0, -1) + 'C')).toBe(false)
    expect(isValidTronAddress(WALLETS.VERTAL_TRADE_FEE_RECIPIENT_TRON)).toBe(true)
    expect(isValidTronAddress(WALLETS.VERTAL_TRADE_FEE_RECIPIENT_TRON.slice(0, -1) + 'X')).toBe(false)
    expect(isValidWavesAddress(WALLETS.VERTAL_TRADE_FEE_RECIPIENT_WAVES)).toBe(true)
    expect(isValidWavesAddress(WALLETS.VERTAL_TRADE_FEE_RECIPIENT_WAVES.slice(0, -1) + 'f')).toBe(false)
    expect(validateAddress('algorand', WALLETS.VERTAL_TRADE_FEE_RECIPIENT_ALGORAND.slice(0, -1) + 'A')).toBe(false)
    expect(validateAddress('zilliqa', WALLETS.VERTAL_TRADE_FEE_RECIPIENT_ZILLIQA)).toBe(true)
    // endereço de uma rede na chave de outra = inválido (nunca manda para o lugar errado)
    expect(readFeeRecipients({ VERTAL_TRADE_FEE_RECIPIENT_SOLANA: EVM_FEE }).solana.status).toBe('invalid')
    expect(feeRecipientProblems({ VERTAL_TRADE_FEE_RECIPIENT_BASE: SOL_FEE })).toEqual(['VERTAL_TRADE_FEE_RECIPIENT_BASE:invalid'])
  })
  it('Polkadot (SS58 prefixo 0), Ronin (EVM), Sei e Terra (bech32): válidos, só guardados, nunca cobram', () => {
    const P = WALLETS.VERTAL_TRADE_FEE_RECIPIENT_POLKADOT
    expect(isValidSs58Address(P, 0)).toBe(true)
    expect(isValidSs58Address(P, 2)).toBe(false) // não é Kusama
    expect(validateAddress('ss58_polkadot', P.slice(0, -1) + 'G')).toBe(false)
    expect(validateAddress('ss58_polkadot', WALLETS.VERTAL_TRADE_FEE_RECIPIENT_KUSAMA)).toBe(false)
    expect(validateAddress('sei', WALLETS.VERTAL_TRADE_FEE_RECIPIENT_SEI)).toBe(true)
    expect(validateAddress('sei', WALLETS.VERTAL_TRADE_FEE_RECIPIENT_TERRA)).toBe(false)
    expect(validateAddress('terra', WALLETS.VERTAL_TRADE_FEE_RECIPIENT_TERRA)).toBe(true)
    expect(validateAddress('terra', 'terra12hclzr0pf4sdjaqzl63s2t6ydu5nyw6h4wt7g9')).toBe(false)
    // a mesma chave (20 bytes) do cosmos1 em Sei e Terra
    const raw = (a: string) => Buffer.from(bech32Decode(a)!.bytes).toString('hex')
    expect(raw(WALLETS.VERTAL_TRADE_FEE_RECIPIENT_SEI)).toBe(raw(WALLETS.VERTAL_TRADE_FEE_RECIPIENT_COSMOS))
    expect(raw(WALLETS.VERTAL_TRADE_FEE_RECIPIENT_TERRA)).toBe(raw(WALLETS.VERTAL_TRADE_FEE_RECIPIENT_COSMOS))
    // Ronin: só o formato 0x é aceito na config ("ronin:" é como a carteira Ronin mostra o mesmo endereço)
    expect(readFeeRecipients({ VERTAL_TRADE_FEE_RECIPIENT_RONIN: 'ronin:9b3ac4Ac787Da2FeeB2Dc6D70378970659f6Bc5A' }).ronin.status).toBe('invalid')
    const s = feeRecipientsSummary(COLLECT, UID)
    for (const n of ['polkadot', 'ronin', 'sei', 'terra']) expect(s.find((r) => r.network === n)).toMatchObject({ status: 'ok', collect: false, reason: 'chain_not_in_trade_ai' })
    // o endereço de chain desconhecida que chegou junto NÃO está em nenhuma chave
    expect(Object.values(WALLETS)).not.toContain('0x4339C313381a42D62a297978F62cE3B29c128F6B')
  })
  it('hashes de referência (vetores oficiais)', () => {
    const hex = (u: Uint8Array) => Buffer.from(u).toString('hex')
    expect(hex(sha256Sync(new TextEncoder().encode('abc')))).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad')
    expect(hex(sha512_256(new TextEncoder().encode('abc')))).toBe('53048e2681941ef99b2e29b76b4c7dabe4c2d0c634fc6d46e0e2f13107e7af23')
    expect(hex(blake2b(new TextEncoder().encode('abc'))).slice(0, 32)).toBe('ba80a53f981c4d0d6a2797b69f12f6e9')
  })
})

describe('política: quem cobra, onde', () => {
  it('mainnet nunca, nem com tudo ligado', () => {
    expect(FEE_COLLECT_MAINNET).toBe(false)
    for (const chain of ['base-sepolia', 'solana-devnet', 'stellar-testnet'] as const) {
      expect(feePolicy(COLLECT, UID, chain, false)).toMatchObject({ collect: false, reason: 'mainnet_never' })
    }
  })
  it('testnet: só com o flag, só para a allowlist, só com carteira válida', () => {
    expect(feePolicy(COLLECT, UID, 'base-sepolia', true)).toMatchObject({ collect: true, recipient: EVM_FEE })
    expect(feePolicy(COLLECT, UID, 'stellar-testnet', true)).toMatchObject({ collect: true, recipient: XLM_FEE })
    expect(feePolicy(COLLECT, UID, 'solana-devnet', true)).toMatchObject({ collect: true, recipient: SOL_FEE })
    expect(feePolicy({ ...COLLECT, VERTAL_TRADE_FEE_COLLECT_TESTNET: 'false' }, UID, 'base-sepolia', true).reason).toBe('collection_flag_off')
    expect(feePolicy(COLLECT, OTHER, 'base-sepolia', true).reason).toBe('user_not_allowed')
    expect(feePolicy({ ...COLLECT, VERTAL_TRADE_FEE_COLLECT_USER_IDS: '*' }, OTHER, 'base-sepolia', true).reason).toBe('user_not_allowed')
    expect(feePolicy({ ...COLLECT, VERTAL_TRADE_FEE_RECIPIENT_BASE: 'nope' }, UID, 'base-sepolia', true).reason).toBe('invalid_recipient')
    expect(feePolicy(COLLECT, UID, 'nervos-testnet', true).reason).toBe('no_recipient')
    expect(feePolicy(COLLECT, null, 'base-sepolia', true).collect).toBe(false)
  })
  it('resumo: redes guardadas (Polygon, Celo, Cardano…) nunca cobram', () => {
    const s = feeRecipientsSummary(COLLECT, UID)
    expect(s.filter((r) => r.collect).map((r) => r.network).sort()).toEqual(['base', 'boba', 'shibarium', 'solana', 'stellar'])
    expect(s.find((r) => r.network === 'polygon')).toMatchObject({ collect: false, reason: 'chain_not_in_trade_ai', status: 'ok' })
  })
})

// ───────────────────────────── Base Sepolia (multicall do SwapRouter02) ─────────────────────────────

describe('Base Sepolia: perna da taxa dentro da mesma transação', async () => {
  const { baseSepoliaAdapter, BASE_SEPOLIA_DEX } = await import('../../supabase/functions/_shared/vertalTrade/adapters/base')
  const word = (n: bigint) => n.toString(16).padStart(64, '0')
  const f = (async (_u: string, init?: RequestInit) => {
    const { method } = JSON.parse(String(init?.body))
    const result = method === 'eth_call' ? `0x${word(0n)}` : method === 'eth_gasPrice' ? '0x1' : null
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result }))
  }) as unknown as typeof fetch
  const a = baseSepoliaAdapter({ rpc: 'https://rpc', fetch: f, now: () => 1_796_787_000_000 })
  const buyQ: AdapterQuote = { chain: 'base-sepolia', venue: 'uniswap-v3:3000', inputSymbol: 'ETH', outputSymbol: 'USDC', inputBaseUnits: '10000000000000000', outputBaseUnits: '30000000', minOutputBaseUnits: '29700000', inputDecimals: 18, outputDecimals: 6, venueFeeBps: 30, gasNative: '0', referenceOnly: false, routes: [] }
  const sellQ: AdapterQuote = { ...buyQ, inputSymbol: 'USDC', outputSymbol: 'WETH', inputBaseUnits: '10000000', outputBaseUnits: '3000000000000000', minOutputBaseUnits: '2970000000000000', inputDecimals: 6, outputDecimals: 18 }
  const req = (amt: bigint): FeeLegRequest => ({ recipient: EVM_FEE, amountBase: amt, bps: 10 })
  const rcpt = EVM_FEE.slice(2).toLowerCase()

  it('compra: valor = entrada + taxa; wrapETH + unwrapWETH9 para a carteira da Vertal', async () => {
    const fee = feeBaseUnits(10_000_000_000_000_000n, 10)
    const txs = await a.buildUnsignedTxs(buyQ, EVM_USER, 'tp_x', req(fee))
    expect(txs).toHaveLength(1)
    const p = txs[0].payload as { to: string; data: string; value: string; vertalFee: { recipient: string; amountBase: string; asset: string } }
    expect(p.to).toBe(BASE_SEPOLIA_DEX.swapRouter02)
    expect(BigInt(p.value)).toBe(10_000_000_000_000_000n + fee)
    expect(p.data).toContain('1c58db4f' + word(fee)) // wrapETH(fee)
    expect(p.data).toContain('49404b7c' + word(fee) + rcpt.padStart(64, '0')) // unwrapWETH9(fee, Vertal)
    expect(txs[0].feeLeg).toMatchObject({ recipient: EVM_FEE, amountBase: fee.toString(), asset: 'ETH', decimals: 18, mode: 'same_transaction' })
    expect(p.vertalFee.recipient).toBe(EVM_FEE)
  })
  it('venda: aprova entrada + taxa; pull + sweepToken do mesmo token para a Vertal', async () => {
    const fee = feeBaseUnits(10_000_000n, 10)
    const txs = await a.buildUnsignedTxs(sellQ, EVM_USER, 'tp_x', req(fee))
    expect(txs).toHaveLength(2)
    expect(txs[0].description).toBe('approve:USDC')
    expect((txs[0].payload as { data: string }).data).toContain(word(10_000_000n + fee))
    expect(txs[0].feeLeg).toBeNull()
    const swap = txs[1].payload as { data: string; value: string }
    expect(swap.value).toBe('0x0')
    expect(swap.data).toContain('f2d5d56b')
    expect(swap.data).toContain('df2ab5bb')
    expect(swap.data).toContain(rcpt)
    expect(txs[1].feeLeg).toMatchObject({ asset: 'USDC', decimals: 6, amountBase: '10000' })
  })
  it('sem pedido de taxa: transação igual à de antes (sem perna, sem destinatário)', async () => {
    const txs = await a.buildUnsignedTxs(buyQ, EVM_USER, 'tp_x', null)
    const p = txs[0].payload as { data: string; value: string; vertalFee?: unknown }
    expect(BigInt(p.value)).toBe(10_000_000_000_000_000n)
    expect(p.data).not.toContain(rcpt)
    expect(p.vertalFee).toBeUndefined()
    expect(txs[0].feeLeg ?? null).toBeNull()
  })
  it('taxa que arredonda a zero ou destinatário inválido: sem perna, com motivo', async () => {
    const z = await a.buildUnsignedTxs(buyQ, EVM_USER, 'tp_x', req(0n))
    expect(z[0].feeLeg).toBeNull()
    expect(z[0].feeLegSkipped).toBe('fee_rounds_to_zero')
    const bad = await a.buildUnsignedTxs(buyQ, EVM_USER, 'tp_x', { recipient: SOL_FEE, amountBase: 5n, bps: 10 })
    expect(bad[0].feeLeg).toBeNull()
    expect(bad[0].feeLegSkipped).toBe('invalid_recipient')
  })
})

// ───────────────────────────── Stellar testnet ─────────────────────────────

describe('Stellar testnet: pagamento da taxa na mesma transação', () => {
  const H = 'https://horizon-testnet.stellar.org'
  const horizon = (opts: { recipientExists?: boolean } = {}) => (async (url: string) => {
    if (url.endsWith('horizon-testnet.stellar.org/')) return j({ network_passphrase: 'Test SDF Network ; September 2015' })
    if (url.includes('/paths/strict-send')) return j({ _embedded: { records: [{ destination_amount: '2.4000000', path: [] }] } })
    if (url.includes(`/accounts/${XLM_FEE}`)) return opts.recipientExists === false ? j({ status: 404 }, 404) : j({ sequence: '1', subentry_count: 0, balances: [{ asset_type: 'native', balance: '10000.0000000' }] })
    if (url.includes('/accounts/')) return j({ sequence: '100', subentry_count: 0, balances: [{ asset_type: 'native', balance: '100.0000000' }] })
    return j({}, 404)
  }) as unknown as typeof fetch
  const hasBytes = (xdrB64: string, b: Uint8Array) => Buffer.from(xdrB64, 'base64').toString('hex').includes(Buffer.from(b).toString('hex'))

  it('com a cobrança: operação "payment" de XLM para a Vertal, na mesma transação, e simulação conta a taxa', async () => {
    const a = stellarTestnetAdapter({ horizon: H, fetch: horizon(), now: () => 1_796_787_000_000 })
    const q = await a.quote({ side: 'buy', asset: 'USDC', amount: '10', slippageBps: 100, owner: G_USER })
    const fee = feeBaseUnits(BigInt(q.inputBaseUnits), 10)
    const [tx] = await a.buildUnsignedTxs(q, G_USER, 'tp_0001aaaaaaaaaaaaaaaaaaaa', { recipient: XLM_FEE, amountBase: fee, bps: 10 })
    const p = tx.payload as { ops: string[]; xdr: string }
    expect(p.ops).toEqual(['change_trust', 'path_payment_strict_send', 'payment'])
    expect(tx.description).toBe('stellar_trustline_and_path_payment+vertal_fee')
    expect(tx.feeLeg).toMatchObject({ recipient: XLM_FEE, amountBase: '100000', asset: 'XLM', decimals: 7 })
    expect(hasBytes(p.xdr, decodeAccountId(XLM_FEE)!)).toBe(true)
    const sim = await a.simulate(tx, G_USER)
    expect(sim.ok).toBe(true)
    expect(sim.logs).toContain('preflight:vertal_fee=0.0100000')
  })
  it('sem a cobrança: nenhum pagamento à Vertal', async () => {
    const a = stellarTestnetAdapter({ horizon: H, fetch: horizon(), now: () => 1_796_787_000_000 })
    const q = await a.quote({ side: 'buy', asset: 'USDC', amount: '10', slippageBps: 100, owner: G_USER })
    const [tx] = await a.buildUnsignedTxs(q, G_USER, 'tp_0001aaaaaaaaaaaaaaaaaaaa', null)
    expect((tx.payload as { ops: string[] }).ops).not.toContain('payment')
    expect(hasBytes((tx.payload as { xdr: string }).xdr, decodeAccountId(XLM_FEE)!)).toBe(false)
    expect(tx.feeLeg).toBeNull()
  })
  it('carteira da Vertal ainda não ativada na testnet: perna fora, com motivo (nunca outro destino)', async () => {
    const a = stellarTestnetAdapter({ horizon: H, fetch: horizon({ recipientExists: false }), now: () => 1_796_787_000_000 })
    const q = await a.quote({ side: 'buy', asset: 'USDC', amount: '10', slippageBps: 100, owner: G_USER })
    const [tx] = await a.buildUnsignedTxs(q, G_USER, 'tp_0001aaaaaaaaaaaaaaaaaaaa', { recipient: XLM_FEE, amountBase: 100_000n, bps: 10 })
    expect(tx.feeLeg).toBeNull()
    expect(tx.feeLegSkipped).toBe('recipient_not_activated')
    expect((tx.payload as { ops: string[] }).ops).not.toContain('payment')
  })
})

// ───────────────────────────── Solana devnet (Orca) ─────────────────────────────

describe('Solana devnet: transferência de SOL para a Vertal na mesma transação da troca', () => {
  const poolBytes = () => {
    const b = new Uint8Array(653)
    const dv = new DataView(b.buffer)
    dv.setUint16(41, 64, true); dv.setUint16(45, 2000, true)
    const w128 = (o: number, v: bigint) => { for (let i = 0; i < 16; i++) b[o + i] = Number((v >> BigInt(8 * i)) & 0xffn) }
    w128(49, 856038417426n); w128(65, 2764000000000000000n); dv.setInt32(81, -37966, true)
    b.set(b58decode(WSOL_MINT)!, 101); b.set(b58decode('C9zLV5zWF66j3rZj3uuhDqvfuA8esJyWnruGzDW9qEj2')!, 133)
    b.set(b58decode('BRjpCHtyQLNCo8gqRUr8jtdAj5AjPYQaoqbvcZiHok1k')!, 181); b.set(b58decode('7DM3RMz2yzUB8yPRQM3FMZgdFrwZGMsabsfsKopWktoX')!, 213)
    return b
  }
  const pool = decodeWhirlpool('3KBZiL2g8C7tiJ32hTv5v3KM7aK9htpqTw4cTXz1HvPt', poolBytes())
  const bh = b58encode(new Uint8Array(32).fill(7))
  const transferData = (lamports: bigint) => {
    const d = new Uint8Array(12); d[0] = 2
    new DataView(d.buffer).setBigUint64(4, lamports, true)
    return Buffer.from(d).toString('hex')
  }
  it('com a taxa: destinatário e SystemProgram::Transfer(10.000 lamports) na mensagem', async () => {
    const fee = feeBaseUnits(10_000_000n, 10)
    const built = await buildSwapTx(SOL_USER, pool, 10_000_000n, 100, bh, { recipient: SOL_FEE, lamports: fee })
    const hex = Buffer.from(fromBase64(built.messageBase64)).toString('hex')
    expect(hex).toContain(Buffer.from(b58decode(SOL_FEE)!).toString('hex'))
    expect(hex).toContain(transferData(10_000n))
  })
  it('sem a taxa: nem o destinatário aparece', async () => {
    const built = await buildSwapTx(SOL_USER, pool, 10_000_000n, 100, bh, null)
    const hex = Buffer.from(fromBase64(built.messageBase64)).toString('hex')
    expect(hex).not.toContain(Buffer.from(b58decode(SOL_FEE)!).toString('hex'))
  })
  it('destinatário = dono é recusado', async () => {
    await expect(buildSwapTx(SOL_USER, pool, 10_000_000n, 100, bh, { recipient: SOL_USER, lamports: 1n })).rejects.toThrow('invalid_fee_recipient')
  })
})

// ───────────────────────────── handler: propor → aprovar → confirmar ─────────────────────────────

function fakeStellar(confirmStatus: 'confirmed' | 'failed', seen: Array<FeeLegRequest | null>): ChainAdapter {
  const q: AdapterQuote = {
    chain: 'stellar-testnet', venue: 'stellar-sdex(path-payment)', inputSymbol: 'XLM', outputSymbol: 'USDC', inputBaseUnits: '100000000', outputBaseUnits: '12000000',
    minOutputBaseUnits: '11880000', inputDecimals: 7, outputDecimals: 7, venueFeeBps: 0, gasNative: '400', referenceOnly: false, routes: [],
  }
  return {
    key: 'stellar-testnet', info: CHAINS['stellar-testnet'], validateAddress: (a) => /^G[A-Z2-7]{55}$/.test(a),
    quote: async () => q,
    buildUnsignedTxs: async (_q, _o, _id, feeReq) => {
      seen.push(feeReq ?? null)
      const leg = feeReq ? { recipient: feeReq.recipient, amountBase: feeReq.amountBase.toString(), asset: 'XLM', decimals: 7, bps: feeReq.bps, basis: 'exact_input' as const, mode: 'same_transaction' as const } : null
      return [{ chain: 'stellar-testnet', payload: { kind: 'stellar_tx', hash: 'a'.repeat(64), source: G_USER }, description: 'stellar_path_payment', fingerprint: `stellar-testnet|${'a'.repeat(64)}`, feeLeg: leg }]
    },
    simulate: async () => ({ ok: true, gasNative: '400' }),
    verifySignedMatches: async (_t, h) => h === 'a'.repeat(64),
    broadcast: async () => { throw new Error('client_broadcast_only') },
    confirm: async () => ({ status: confirmStatus }),
    balances: async () => [],
  }
}
const fakeFetch = (async (url: string) => {
  if (url.includes('coingecko')) return j({ stellar: { usd: 0.12 }, 'usd-coin': { usd: 1 } })
  if (url.includes('Depth')) return j({ error: [], result: { X: { bids: [['0.9999', '1000000', 0]], asks: [['1.0001', '1000000', 0]] } } })
  return j({}, 404)
}) as unknown as typeof fetch

function deps(env: Record<string, string>, userId = UID, confirm: 'confirmed' | 'failed' = 'confirmed') {
  const store = memoryTradeStore()
  const seen: Array<FeeLegRequest | null> = []
  let n = 0
  const d: TradeDeps = {
    env: { VERTAL_TRADE_ENABLED: 'true', VERTAL_TRADE_USER_IDS: `${UID},${OTHER}`, VERTAL_TRADE_CHAIN_STELLAR: 'true', ...env }, userId, store,
    evmWallet: { get: async () => null }, fetch: fakeFetch, hmac: async (s) => `h(${s})`, verifyEd25519: async () => true, origin: 'https://vertal.dev',
    now: () => Date.parse('2026-12-09T04:00:00Z'), random: () => `${String(++n).padStart(4, '0')}${'b'.repeat(28)}`,
    adapters: { 'stellar-testnet': fakeStellar(confirm, seen) },
  }
  return { d, store, seen }
}
async function runFlow(d: TradeDeps, key: string) {
  await handleTradeAi({ op: 'wallet_link', family: 'stellar', address: G_USER, wallet: 'freighter' }, d)
  const p = await handleTradeAi({ op: 'propose', chain: 'stellar-testnet', side: 'buy', asset: 'USDC', amount: '10', idempotencyKey: key }, d)
  const prop = p.body.proposal as { id: string; costs: { totalCostUsd: number; tradeValueUsd: number; vertalFeeCollected: boolean; feeLeg: { recipient: string; amountBase: string } | null; feeOffReason: string | null } }
  return prop
}
async function approveAndConfirm(d: TradeDeps, prop: { id: string; costs: { totalCostUsd: number; tradeValueUsd: number } }) {
  const a = await handleTradeAi({ op: 'approve', proposalId: prop.id, confirm: true, ackTotalCostUsd: prop.costs.totalCostUsd, ackTradeValueUsd: prop.costs.tradeValueUsd }, d)
  await handleTradeAi({ op: 'report', proposalId: prop.id, approvalNonce: a.body.approvalNonce, txHashes: ['a'.repeat(64)] }, d)
  return handleTradeAi({ op: 'confirm', proposalId: prop.id }, d)
}

describe('handler: a taxa só vira "cobrada" com a perna na transação e a operação confirmada', () => {
  it('conta na allowlist: perna pedida, mostrada antes de aprovar e registrada como "collected" após confirmar', async () => {
    const { d, store, seen } = deps(COLLECT)
    const prop = await runFlow(d, 'key-fee-collect-0000001')
    expect(seen[0]).toMatchObject({ recipient: XLM_FEE, amountBase: 100_000n, bps: 10 })
    expect(prop.costs.vertalFeeCollected).toBe(true)
    expect(prop.costs.feeLeg).toMatchObject({ recipient: XLM_FEE, amountBase: '100000' })
    expect(prop.costs.feeOffReason).toBeNull()
    // antes de confirmar, nada registrado
    expect((store._.fees as unknown[]).length).toBe(0)
    const c = await approveAndConfirm(d, prop)
    expect((c.body.proposal as { state: string }).state).toBe('confirmed')
    expect((store._.fees as Array<{ status: string; fee_base: string }>)[0]).toMatchObject({ status: 'collected', fee_base: '100000' })
    const st = await handleTradeAi({ op: 'status' }, d)
    expect(st.body.feeCollected).toBe(true)
  })
  it('operação que falha na rede: taxa zero ("waived_failed")', async () => {
    const { d, store } = deps(COLLECT, UID, 'failed')
    const prop = await runFlow(d, 'key-fee-collect-0000002')
    const c = await approveAndConfirm(d, prop)
    expect((c.body.proposal as { state: string }).state).toBe('failed')
    expect((store._.fees as Array<{ status: string; fee_base: string }>)[0]).toMatchObject({ status: 'waived_failed', fee_base: '0' })
  })
  it('cancelada: taxa zero e nenhum registro', async () => {
    const { d, store } = deps(COLLECT)
    const prop = await runFlow(d, 'key-fee-collect-0000003')
    const r = await handleTradeAi({ op: 'cancel', proposalId: prop.id }, d)
    expect(r.body).toMatchObject({ state: 'cancelled', fee: '0' })
    expect((store._.fees as unknown[]).length).toBe(0)
  })
  it('outra conta (fora da allowlist de cobrança): nenhuma perna, motivo na tela', async () => {
    const { d, seen } = deps(COLLECT, OTHER)
    const prop = await runFlow(d, 'key-fee-collect-0000004')
    expect(seen[0]).toBeNull()
    expect(prop.costs.vertalFeeCollected).toBe(false)
    expect(prop.costs.feeOffReason).toBe('user_not_allowed')
  })
  it('cobrança desligada: como antes (registrada e não cobrada)', async () => {
    const { d, store, seen } = deps(WALLETS)
    const prop = await runFlow(d, 'key-fee-collect-0000005')
    expect(seen[0]).toBeNull()
    expect(prop.costs.feeOffReason).toBe('collection_flag_off')
    await approveAndConfirm(d, prop)
    expect((store._.fees as Array<{ status: string }>)[0].status).toBe('recorded_not_collected')
  })
})

describe('tela: texto da linha da taxa (pt/en/es)', () => {
  it('mostra "cobrada nesta transação → endereço curto" ou o motivo', () => {
    const leg = { vertalFeeCollected: true, feeLeg: { recipient: EVM_FEE } }
    expect(feeLegText('pt', leg)).toBe('cobrada nesta transação → 0x9b3a…6Bc5A')
    expect(feeLegText('en', leg)).toContain('charged in this transaction')
    expect(feeLegText('es', leg)).toContain('cobrada en esta transacción')
    expect(feeLegText('pt', { vertalFeeCollected: false, feeOffReason: 'recipient_not_activated' })).toBe('não cobrada · carteira de taxa ainda não ativada nesta rede')
    expect(feeLegText('pt', { vertalFeeCollected: false, feeOffReason: 'recipient_no_trustline:USDC' })).toContain('linha de confiança')
    expect(feeLegText('en', { feeOffReason: 'something_new' })).toBe('not charged · calculated, not charged')
    expect(feeLegText('pt', null)).toBe('calculada, não cobrada')
    expect(Object.keys(TRADE_UI.en.costs.feeReasons).sort()).toEqual(Object.keys(TRADE_UI.pt.costs.feeReasons).sort())
    expect(Object.keys(TRADE_UI.es.costs.feeReasons).sort()).toEqual(Object.keys(TRADE_UI.pt.costs.feeReasons).sort())
  })
})
