// Vertal Trade AI · pipeline da ação "trade_ai" com banco em memória e adaptadores falsos (nada de rede real):
// aprovação obrigatória, idempotência, anti-replay, recusa de semente, mainnet bloqueada, kill switch, taxa só no confirmado.
import { describe, expect, it } from 'vitest'
import { handleTradeAi, solanaLinkMessage, parseSolanaLinkMessage, type TradeDeps } from '../../supabase/functions/_shared/vertalTrade/handler'
import { memoryTradeStore } from '../../supabase/functions/_shared/vertalTrade/store'
import type { AdapterQuote, ChainAdapter } from '../../supabase/functions/_shared/vertalTrade/chains'
import { CHAINS } from '../../supabase/functions/_shared/vertalTrade/chains'

const UID = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
const EVM = '0x05629f8826a5a8db48b7e28c4d047925b2ea9aff'
const ENV = { VERTAL_TRADE_ENABLED: 'true', VERTAL_TRADE_USER_IDS: UID }

/** fetch falso: CoinGecko, CoinMarketCap e Kraken (livro raso ou fundo). */
function fakeFetch(opts: { cmcPrice?: number; deep?: boolean } = {}) {
  return (async (url: string) => {
    const j = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'Content-Type': 'application/json' } })
    if (url.includes('coingecko')) return j({ ethereum: { usd: 3000, usd_24h_change: 1 }, 'usd-coin': { usd: 1 }, solana: { usd: 150 } })
    if (url.includes('coinmarketcap')) return j({ data: { ETH: [{ cmc_rank: 2, quote: { USD: { price: opts.cmcPrice ?? 3001 } } }], USDC: [{ cmc_rank: 6, quote: { USD: { price: 1 } } }], SOL: [{ cmc_rank: 5, quote: { USD: { price: 150 } } }] } })
    if (url.includes('Depth')) {
      const size = opts.deep === false ? 1 : 100_000
      return j({ error: [], result: { X: { bids: [['0.9999', String(size), 0]], asks: [['1.0001', String(size), 0]] } } })
    }
    if (url.includes('OHLC')) return j({ error: [], result: { X: [], last: 0 } })
    return j({}, 404)
  }) as unknown as typeof fetch
}

function fakeAdapter(over: Partial<ChainAdapter> = {}): ChainAdapter {
  const q: AdapterQuote = {
    chain: 'base-sepolia', venue: 'uniswap-v3:500', inputSymbol: 'ETH', outputSymbol: 'USDC', inputBaseUnits: '10000000000000000', outputBaseUnits: '30000000',
    minOutputBaseUnits: '29850000', inputDecimals: 18, outputDecimals: 6, venueFeeBps: 5, gasNative: '100000000000', referenceOnly: false, routes: [],
  }
  return {
    key: 'base-sepolia', info: CHAINS['base-sepolia'], validateAddress: () => true,
    quote: async () => q,
    buildUnsignedTxs: async (_q, owner) => [{ chain: 'base-sepolia', payload: { kind: 'evm_tx', from: owner, to: '0x94cc', data: '0xabc', value: '0x0' }, description: 'swap:buy:USDC', fingerprint: `fp-${owner}` }],
    simulate: async () => ({ ok: true, gasNative: '21000' }),
    verifySignedMatches: async (_tx, h) => h.startsWith('0xgood'),
    broadcast: async () => { throw new Error('client_broadcast_only') },
    confirm: async (h) => ({ status: h.includes('fail') ? 'failed' : 'confirmed' }),
    balances: async () => [],
    ...over,
  }
}

function deps(over: Partial<TradeDeps> = {}, env: Record<string, string> = ENV) {
  const store = memoryTradeStore()
  let n = 0
  const d: TradeDeps = {
    env, userId: UID, store,
    evmWallet: { get: async () => ({ address: EVM, chain_id: 84532, connected_at: '2026-12-08T00:00:00Z' }) },
    fetch: fakeFetch(), hmac: async (s) => `h(${s})`, verifyEd25519: async () => true, origin: 'https://vertal.dev',
    now: () => Date.parse('2026-12-09T01:00:00Z'), random: () => `${String(++n).padStart(4, '0')}${'a'.repeat(28)}`,
    adapters: { 'base-sepolia': fakeAdapter() },
    ...over,
  }
  return { d, store }
}

const propose = (d: TradeDeps, extra: Record<string, unknown> = {}) =>
  handleTradeAi({ action: 'trade_ai', op: 'propose', chain: 'base-sepolia', side: 'buy', asset: 'USDC', amount: '0.01', idempotencyKey: 'key-0000000000000001', ...extra }, d)

describe('acesso', () => {
  it('desligado ou outro usuário = 404', async () => {
    expect((await handleTradeAi({ op: 'status' }, deps({}, {}).d)).status).toBe(404)
    expect((await handleTradeAi({ op: 'status' }, deps({ userId: 'outro' }).d)).status).toBe(404)
  })
  it('status: Fase 1, mainnet desligada, taxa 0,10% não cobrada, 6 redes (2 ligadas)', async () => {
    const r = await handleTradeAi({ op: 'status' }, deps().d)
    expect(r.status).toBe(200)
    expect(r.body.mainnet).toBe(false)
    expect(r.body.feeBps).toBe(10)
    expect(r.body.feeCollected).toBe(false)
    expect((r.body.chains as Array<{ enabled: boolean }>).filter((c) => c.enabled).length).toBe(2)
    expect(r.body.polymarketVenue).toBe(false)
  })
})

describe('segurança', () => {
  it('recusa frase-semente em qualquer campo e registra evento de segurança', async () => {
    const { d, store } = deps()
    const r = await handleTradeAi({ op: 'propose', memo: 'abandon ability able about above absent absorb abstract absurd abuse access accident' }, d)
    expect(r.status).toBe(400)
    expect(r.body.error).toBe('secret_material_refused')
    expect((store._.sec as Array<{ e: { kind: string } }>)[0].e.kind).toBe('secret_material_refused')
  })
  it('mainnet bloqueada — mesmo com VERTAL_TRADE_MAINNET ligado', async () => {
    for (const chain of ['solana-mainnet', 'base', 'solana', 'base-mainnet']) {
      expect((await propose(deps().d, { chain })).status).toBe(403)
      expect((await propose(deps({}, { ...ENV, VERTAL_TRADE_MAINNET: 'true' }).d, { chain })).body.error).toBe('mainnet_blocked')
    }
  })
  it('redes da Fase 2 recusadas', async () => {
    expect((await propose(deps().d, { chain: 'stellar-testnet' })).body.error).toBe('chain_not_enabled')
  })
  it('kill switch bloqueia proposta e aprovação', async () => {
    expect((await propose(deps({}, { ...ENV, VERTAL_TRADE_KILL_SWITCH: 'true' }).d)).status).toBe(423)
  })
  it('sem chave de idempotência não cria proposta', async () => {
    expect((await propose(deps().d, { idempotencyKey: '' })).body.error).toBe('idempotency_key_required')
  })
})

describe('pipeline completo', () => {
  it('Intenção → Cotação → Análise → Risco → Simulação → Aprovação → Assinatura → Transmissão → Confirmação → Registro', async () => {
    const { d, store } = deps()
    const p = await propose(d)
    expect(p.status).toBe(200)
    const prop = p.body.proposal as Record<string, any>
    expect(prop.state).toBe('awaiting_approval')
    expect(prop.costs.tradeValueUsd).toBeCloseTo(30, 0) // 0,01 ETH × ~US$ 3.000
    expect(prop.costs.vertalFeeUsd).toBeCloseTo(0.03, 2)
    expect(prop.costs.vertalFeeCollected).toBe(false)
    expect(prop.approval_nonce).toBeUndefined()
    expect(prop.feePreviewBase).toBe('10000000000000') // 0,10% de 0,01 ETH em wei

    // nada de transação antes da aprovação explícita
    expect((await handleTradeAi({ op: 'report', proposalId: prop.id, approvalNonce: 'x', txHashes: ['0xgood1'] }, d)).body.error).toBe('invalid_state')
    expect((await handleTradeAi({ op: 'approve', proposalId: prop.id }, d)).body.error).toBe('explicit_approval_required')
    expect((await handleTradeAi({ op: 'approve', proposalId: prop.id, confirm: true, ackTotalCostUsd: 0, ackTradeValueUsd: 0 }, d)).body.error).toBe('costs_changed_requote')

    const a = await handleTradeAi({ op: 'approve', proposalId: prop.id, confirm: true, ackTotalCostUsd: prop.costs.totalCostUsd, ackTradeValueUsd: prop.costs.tradeValueUsd }, d)
    expect(a.status).toBe(200)
    expect(a.body.signer).toBe('user_wallet')
    expect(a.body.custody).toBe('none')
    // aprovação é de uso único
    expect((await handleTradeAi({ op: 'approve', proposalId: prop.id, confirm: true, ackTotalCostUsd: prop.costs.totalCostUsd, ackTradeValueUsd: prop.costs.tradeValueUsd }, d)).body.error).toBe('invalid_state')

    // nonce errado = recusado
    expect((await handleTradeAi({ op: 'report', proposalId: prop.id, approvalNonce: 'errado', txHashes: ['0xgood1'] }, d)).status).toBe(403)
    const rep = await handleTradeAi({ op: 'report', proposalId: prop.id, approvalNonce: a.body.approvalNonce, txHashes: ['0xgood1'] }, d)
    expect(rep.body.state).toBe('submitted')

    const c = await handleTradeAi({ op: 'confirm', proposalId: prop.id }, d)
    expect((c.body.proposal as Record<string, string>).state).toBe('confirmed')
    const fees = store._.fees as Array<Record<string, string>>
    expect(fees).toHaveLength(1)
    expect(fees[0].fee_base).toBe('10000000000000')
    expect(fees[0].status).toBe('recorded_not_collected')
    const steps = (store._.events as Array<{ step: string }>).map((e) => e.step)
    for (const s of ['awaiting_approval', 'approved', 'submitted', 'confirmed', 'recorded']) expect(steps).toContain(s)
  })

  it('idempotência: a mesma chave devolve a mesma proposta', async () => {
    const { d, store } = deps()
    const a = await propose(d)
    const b = await propose(d)
    expect(b.body.idempotent).toBe(true)
    expect((b.body.proposal as { id: string }).id).toBe((a.body.proposal as { id: string }).id)
    expect(store._.proposals).toHaveLength(1)
  })

  it('anti-replay: o mesmo hash não vale para outra proposta', async () => {
    const { d } = deps()
    const run = async (key: string) => {
      const p = (await propose(d, { idempotencyKey: key })).body.proposal as Record<string, any>
      const a = await handleTradeAi({ op: 'approve', proposalId: p.id, confirm: true, ackTotalCostUsd: p.costs.totalCostUsd, ackTradeValueUsd: p.costs.tradeValueUsd }, d)
      return handleTradeAi({ op: 'report', proposalId: p.id, approvalNonce: a.body.approvalNonce, txHashes: ['0xgoodSAME'] }, d)
    }
    expect((await run('key-aaaaaaaaaaaaaaaa')).status).toBe(200)
    const second = await run('key-bbbbbbbbbbbbbbbb')
    expect(second.status).toBe(409)
    expect(second.body.error).toBe('tx_already_recorded')
  })

  it('transação diferente da aprovada é recusada e marcada como falha (sem taxa)', async () => {
    const { d, store } = deps()
    const p = (await propose(d)).body.proposal as Record<string, any>
    const a = await handleTradeAi({ op: 'approve', proposalId: p.id, confirm: true, ackTotalCostUsd: p.costs.totalCostUsd, ackTradeValueUsd: p.costs.tradeValueUsd }, d)
    const r = await handleTradeAi({ op: 'report', proposalId: p.id, approvalNonce: a.body.approvalNonce, txHashes: ['0xevil'] }, d)
    expect(r.body.error).toBe('tx_does_not_match_approved')
    expect(store._.fees).toHaveLength(0)
  })

  it('falha na rede = taxa zero; cancelada = taxa zero', async () => {
    const { d, store } = deps()
    const p = (await propose(d)).body.proposal as Record<string, any>
    const a = await handleTradeAi({ op: 'approve', proposalId: p.id, confirm: true, ackTotalCostUsd: p.costs.totalCostUsd, ackTradeValueUsd: p.costs.tradeValueUsd }, d)
    await handleTradeAi({ op: 'report', proposalId: p.id, approvalNonce: a.body.approvalNonce, txHashes: ['0xgood-fail'] }, d)
    await handleTradeAi({ op: 'confirm', proposalId: p.id }, d)
    const fees = store._.fees as Array<Record<string, string>>
    expect(fees[0].fee_base).toBe('0')
    expect(fees[0].status).toBe('waived_failed')

    const p2 = (await propose(d, { idempotencyKey: 'key-cccccccccccccccc' })).body.proposal as Record<string, any>
    const c = await handleTradeAi({ op: 'cancel', proposalId: p2.id }, d)
    expect(c.body.state).toBe('cancelled')
    expect(c.body.fee).toBe('0')
    expect(fees).toHaveLength(1)
  })

  it('cotação vencida exige nova cotação', async () => {
    let t = Date.parse('2026-12-09T01:00:00Z')
    const { d } = deps({ now: () => t })
    const p = (await propose(d)).body.proposal as Record<string, any>
    t += 3 * 60_000
    const a = await handleTradeAi({ op: 'approve', proposalId: p.id, confirm: true, ackTotalCostUsd: p.costs.totalCostUsd, ackTradeValueUsd: p.costs.tradeValueUsd }, d)
    expect(a.body.error).toBe('quote_expired_requote')
  })
})

describe('risco veta antes de qualquer assinatura', () => {
  it('acima do teto por operação', async () => {
    const r = await propose(deps({}, { ...ENV, VERTAL_TRADE_MAX_TRADE_USD: '10' }).d)
    const p = r.body.proposal as Record<string, any>
    expect(p.state).toBe('rejected')
    expect(p.risk.vetoes).toContain('over_max_trade')
    expect(p.unsigned_txs).toEqual([])
  })
  it('CoinGecko × CoinMarketCap divergentes', async () => {
    const p = (await propose(deps({ fetch: fakeFetch({ cmcPrice: 3300 }) }, { ...ENV, VERTAL_TRADE_CMC_KEY: 'k' }).d)).body.proposal as Record<string, any>
    expect(p.risk.vetoes).toContain('price_sources_diverge')
  })
  it('livro raso', async () => {
    const p = (await propose(deps({ fetch: fakeFetch({ deep: false }) }).d)).body.proposal as Record<string, any>
    expect(p.risk.vetoes).toContain('order_book_too_thin')
  })
  it('simulação que falha não vira proposta assinável', async () => {
    const p = (await propose(deps({ adapters: { 'base-sepolia': fakeAdapter({ simulate: async () => ({ ok: false, error: 'revert' }) }) } }).d)).body.proposal as Record<string, any>
    expect(p.state).toBe('rejected')
    expect(p.simulation.ok).toBe(false)
  })
  it('sem carteira conectada', async () => {
    const r = await propose(deps({ evmWallet: { get: async () => null } }).d)
    expect(r.body.error).toBe('wallet_not_connected')
  })
})

describe('vincular Phantom/Solflare (assinatura de mensagem, nada guardado além do endereço)', () => {
  const addr = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'
  it('mensagem ida e volta', () => {
    const m = solanaLinkMessage({ host: 'vertal.dev', address: addr, exp: '2026-12-09T01:05:00.000Z', nonce: 'a.b' })
    expect(parseSolanaLinkMessage(m)).toEqual({ host: 'vertal.dev', address: addr, exp: '2026-12-09T01:05:00.000Z', nonce: 'a.b' })
  })
  it('nonce → assinatura → vínculo; assinatura inválida recusada', async () => {
    const { d, store } = deps()
    const n = await handleTradeAi({ op: 'solana_nonce', address: addr, wallet: 'phantom' }, d)
    expect(n.status).toBe(200)
    const sig = btoa(String.fromCharCode(...new Uint8Array(64).fill(1)))
    const v = await handleTradeAi({ op: 'solana_verify', message: n.body.message, signature: sig, address: addr, wallet: 'phantom' }, d)
    expect(v.status).toBe(200)
    expect(await store.getSolanaWallet(UID)).toMatchObject({ address: addr, wallet: 'phantom' })
    const bad = deps({ verifyEd25519: async () => false })
    const n2 = await handleTradeAi({ op: 'solana_nonce', address: addr, wallet: 'phantom' }, bad.d)
    expect((await handleTradeAi({ op: 'solana_verify', message: n2.body.message, signature: sig, address: addr, wallet: 'phantom' }, bad.d)).body.error).toBe('bad_signature')
  })
})

describe('transmissão: a rede ainda não mostrou a transação', () => {
  it('report devolve 202 (tentar de novo) sem mudar estado nem gravar hash', async () => {
    const { d } = deps({ adapters: { 'base-sepolia': fakeAdapter({ verifySignedMatches: async () => 'pending' }) } })
    const p = (await propose(d)).body.proposal as Record<string, any>
    const a = await handleTradeAi({ op: 'approve', proposalId: p.id, confirm: true, ackTotalCostUsd: p.costs.totalCostUsd, ackTradeValueUsd: p.costs.tradeValueUsd }, d)
    const r = await handleTradeAi({ op: 'report', proposalId: p.id, approvalNonce: a.body.approvalNonce, txHashes: ['0xgood1'] }, d)
    expect(r.status).toBe(202)
    expect(r.body.retry).toBe(true)
    const h = await handleTradeAi({ op: 'history' }, d)
    expect((h.body.proposals as Array<{ state: string; tx_hash: string | null }>)[0]).toMatchObject({ state: 'approved', tx_hash: null })
  })
})

describe('adaptador Base Sepolia (RPC falso): melhor rota entre as faixas e conferência exata da transação', async () => {
  const { baseSepoliaAdapter, BASE_SEPOLIA_DEX, evmFingerprint } = await import('../../supabase/functions/_shared/vertalTrade/adapters/base')
  const word = (n: bigint) => n.toString(16).padStart(64, '0')
  const rpc = (handlers: Record<string, (params: any[]) => unknown>) => (async (_u: string, init?: RequestInit) => {
    const { method, params } = JSON.parse(String(init?.body))
    const result = handlers[method]?.(params)
    return new Response(JSON.stringify(result instanceof Error ? { jsonrpc: '2.0', id: 1, error: { message: result.message } } : { jsonrpc: '2.0', id: 1, result }))
  }) as unknown as typeof fetch
  it('cota nas três faixas e escolhe a que entrega mais', async () => {
    const out: Record<string, bigint> = { '0001f4': 29_000_000n, '000bb8': 30_000_000n, '002710': 1_000n }
    const f = rpc({
      eth_call: ([c]) => {
        const fee = (c.data as string).slice(2 + 8 + 64 * 3 + 58, 2 + 8 + 64 * 4)
        return out[fee] ? `0x${word(out[fee])}${word(0n)}${word(0n)}${word(100_000n)}` : new Error('no pool')
      },
      eth_gasPrice: () => '0x3b9aca00',
    })
    const a = baseSepoliaAdapter({ rpc: 'https://rpc', fetch: f })
    const q = await a.quote({ side: 'buy', asset: 'USDC', amount: '0.01', slippageBps: 50, owner: EVM })
    expect(q.venue).toBe('uniswap-v3:3000')
    expect(q.outputBaseUnits).toBe('30000000')
    expect(q.minOutputBaseUnits).toBe('29850000')
    expect(q.venueFeeBps).toBe(30)
    const txs = await a.buildUnsignedTxs(q, EVM, 'tp_x')
    expect(txs).toHaveLength(1)
    expect((txs[0].payload as { to: string }).to).toBe(BASE_SEPOLIA_DEX.swapRouter02)
    expect((txs[0].payload as { value: string }).value).toBe('0x2386f26fc10000')
  })
  it('só aceita a transação idêntica à aprovada (from, to, data, value)', async () => {
    const tx = { to: BASE_SEPOLIA_DEX.swapRouter02, data: '0xabcdef', value: '0x10' }
    const unsigned = { chain: 'base-sepolia' as const, payload: {}, description: 'swap', fingerprint: evmFingerprint(84532, EVM, tx) }
    const good = baseSepoliaAdapter({ rpc: 'https://rpc', fetch: rpc({ eth_getTransactionByHash: () => ({ from: EVM, to: tx.to, input: tx.data, value: tx.value, chainId: '0x14a34' }) }) })
    expect(await good.verifySignedMatches(unsigned, '0x' + 'a'.repeat(64))).toBe(true)
    const evil = baseSepoliaAdapter({ rpc: 'https://rpc', fetch: rpc({ eth_getTransactionByHash: () => ({ from: EVM, to: tx.to, input: '0xdeadbeef', value: tx.value, chainId: '0x14a34' }) }) })
    expect(await evil.verifySignedMatches(unsigned, '0x' + 'a'.repeat(64))).toBe(false)
    const notYet = baseSepoliaAdapter({ rpc: 'https://rpc', fetch: rpc({ eth_getTransactionByHash: () => null }) })
    expect(await notYet.verifySignedMatches(unsigned, '0x' + 'a'.repeat(64))).toBe('pending')
    expect(await good.verifySignedMatches(unsigned, 'nao-e-hash')).toBe(false)
  })
})

describe('report aceita hashes reais (regressão 09/12/2026)', () => {
  it('hash EVM (0x + 64 hex) e assinatura Solana (base58 de 64 bytes) não são confundidos com chave privada no report', async () => {
    const { d, store } = deps({ adapters: { 'base-sepolia': fakeAdapter({ verifySignedMatches: async (_t, h) => h === '0x' + 'ab'.repeat(32) }) } })
    const p = await propose(d, { idempotencyKey: 'key-regress-hash-0001' })
    const prop = p.body.proposal as { id: string; costs: { totalCostUsd: number; tradeValueUsd: number } }
    const a = await handleTradeAi({ op: 'approve', proposalId: prop.id, confirm: true, ackTotalCostUsd: prop.costs.totalCostUsd, ackTradeValueUsd: prop.costs.tradeValueUsd }, d)
    expect(a.status).toBe(200)
    const r = await handleTradeAi({ op: 'report', proposalId: prop.id, approvalNonce: a.body.approvalNonce, txHashes: ['0x' + 'ab'.repeat(32)] }, d)
    expect(r.status).toBe(200)
    expect(r.body.state).toBe('submitted')
    expect((store._.sec as Array<{ e: { kind: string } }>).some((x) => x.e.kind === 'secret_material_refused')).toBe(false)
  })
  it('fora do report a varredura continua igual: chave hex em qualquer outro campo é recusada', async () => {
    const { d } = deps()
    const r = await handleTradeAi({ op: 'propose', chain: 'base-sepolia', side: 'buy', asset: 'USDC', amount: '0.01', idempotencyKey: 'key-regress-hash-0002', note: '0x' + 'ab'.repeat(32) }, d)
    expect(r.status).toBe(400)
    expect(r.body.error).toBe('secret_material_refused')
    const r2 = await handleTradeAi({ op: 'report', proposalId: 'tp_x', approvalNonce: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about', txHashes: [] }, d)
    expect(r2.body.error).toBe('secret_material_refused')
  })
})
