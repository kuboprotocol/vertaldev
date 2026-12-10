// Vertal Chain Studio: ficha, blueprints, flag, kit do Vibe Code, rota do servidor, ABI e deploy não custodial.
import { describe, expect, it } from 'vitest'
import {
  CHAIN_STACKS, normalizeSpec, parseSpecText, RESERVED_CHAIN_IDS, specToText, validateSpec, wantsChainStudio,
} from '../../supabase/functions/_shared/chainStudio/spec'
import { addNetworkParams, buildChainProject, CHAIN_MARKER_PATH } from '../../supabase/functions/_shared/chainStudio/blueprints'
import {
  applyChainKit, CHAIN_KIT_OFF, chainKitForRequest, chainKitPromptBlock, chainStudioAllowed, chainStudioConfig, parseChainStudioAction,
} from '../../supabase/functions/_shared/chainStudio/kit'
import { chainStudioEdge } from '../../supabase/functions/_shared/chainStudio/edge'
import { CHAIN_ARTIFACTS } from '../../supabase/functions/_shared/chainStudio/artifacts.generated'
import { deployData, encodeParams } from '@/lib/chainStudio/abi'
import { deployAllowed, planDeploy, runDeploy, type ContractsConfig } from '@/lib/chainStudio/deploy'

const OWNER = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
const OTHER = '11111111-2222-3333-4444-555555555555'
const ON = { VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_CHAIN_STUDIO_ENABLED: 'true' }) }

describe('ficha (CHAIN SPEC)', () => {
  it('normaliza com padrões seguros e valida todas as stacks', () => {
    for (const stack of CHAIN_STACKS) {
      const s = normalizeSpec({ stack, name: 'Vertal Test Net', token: { symbol: 'vtl', supply: '1000' } })
      expect(validateSpec(s)).toEqual([])
      expect(s.token.symbol).toBe('VTL')
      expect(BigInt(s.token.cap)).toBeGreaterThanOrEqual(BigInt(s.token.supply))
      expect(s.contracts).toContain('erc20')
    }
  })

  it('recusa chain ID de rede conhecida (mainnet e testnet)', () => {
    for (const id of [1, 8453, 42161, 11155111, 84532]) {
      expect(RESERVED_CHAIN_IDS.has(id)).toBe(true)
      const s = normalizeSpec({ stack: 'op-stack', name: 'X Net', chainId: id })
      expect(validateSpec(s).some((p) => p.field === 'chainId')).toBe(true)
    }
  })

  it('só aceita liquidação em testnet da stack', () => {
    const s = normalizeSpec({ stack: 'op-stack', name: 'X Net', settlement: 'mainnet' })
    expect(s.settlement).toBe('sepolia')
    const orbit = normalizeSpec({ stack: 'arbitrum-orbit', name: 'X Net', settlement: 'arbitrum-sepolia' })
    expect(orbit.layer).toBe('L3')
    expect(normalizeSpec({ stack: 'arbitrum-orbit', name: 'X Net', settlement: 'sepolia' }).layer).toBe('L2')
  })

  it('texto da ficha vai e volta igual', () => {
    const s = normalizeSpec({ stack: 'avalanche-l1', name: 'Rede Ágil', token: { symbol: 'AGL', supply: '5000', cap: '9000' }, contracts: ['erc721', 'governor'], lang: 'es' })
    expect(parseSpecText(`pedido\n${specToText(s)}\nobrigado`)).toEqual(s)
  })

  it('entende pedidos de criar rede e não confunde com app de blockchain', () => {
    for (const t of ['crie uma blockchain compatível com o mercado', 'quero minha própria L2', 'create my own rollup', 'crear una appchain', 'monte uma parachain', 'crie com OP Stack'])
      expect(wantsChainStudio(t)).toBe(true)
    for (const t of ['crie um app de blockchain para votar', 'crie uma rede social', 'explique o que é uma L2', 'crie um dApp na Base'])
      expect(wantsChainStudio(t)).toBe(false)
  })
})

describe('blueprints', () => {
  it('gera projeto determinístico e completo para cada stack', () => {
    for (const stack of CHAIN_STACKS) {
      const s = normalizeSpec({ stack, name: 'Vertal Test Net', contracts: ['erc721', 'erc1155', 'erc4626', 'governor'] })
      const a = buildChainProject(s)
      expect(buildChainProject(s)).toEqual(a)
      for (const f of ['README.md', 'Makefile', CHAIN_MARKER_PATH, 'docs/RUNBOOK.md', 'docs/SECURITY.md', 'docs/BRIDGE.md', 'src/chain.ts', 'src/App.tsx', 'package.json', 'index.html'])
        expect(a.files[f], `${stack}: ${f}`).toBeTruthy()
      const marker = JSON.parse(a.files[CHAIN_MARKER_PATH])
      expect(marker.spec).toEqual(s)
      if (s.stack !== 'cosmos-sdk' && s.stack !== 'polkadot-sdk') {
        expect(a.files['contracts/src/ChainToken.sol']).toContain('ERC20Votes')
        expect(a.files['contracts/script/Deploy.s.sol']).toContain('MainnetRefused')
        expect(a.files['wallet/add-network.json']).toBeTruthy()
        expect(a.files['.github/workflows/contracts.yml']).toContain('slither')
      }
    }
  })

  it('nunca embute chave privada nem RPC de mainnet', () => {
    for (const stack of CHAIN_STACKS) {
      const files = buildChainProject(normalizeSpec({ stack, name: 'Vertal Test Net' })).files
      for (const [p, c] of Object.entries(files)) {
        expect(c, p).not.toMatch(/PRIVATE_KEY=0x[0-9a-fA-F]{64}/)
        expect(c, p).not.toMatch(/mainnet\.infura|eth-mainnet|arb1\.arbitrum\.io|api\.avax\.network\/ext\/bc\/C/)
      }
    }
  })

  it('usa as versões oficiais fixadas (OP Stack com op-reth, não op-geth)', () => {
    const op = buildChainProject(normalizeSpec({ stack: 'op-stack', name: 'Vertal L2' })).files
    expect(op['chain/op-stack/docker-compose.yml']).toContain('op-reth:v2.12.0')
    expect(op['chain/op-stack/docker-compose.yml']).toContain('op-node:v1.22.0')
    expect(op['chain/op-stack/docker-compose.yml']).not.toContain('op-geth')
    expect(op['chain/op-stack/scripts/02-init.sh']).toContain('--l1-chain-id 11155111')
    const orbit = buildChainProject(normalizeSpec({ stack: 'arbitrum-orbit', name: 'Vertal L3' })).files
    expect(orbit['chain/orbit/package.json']).toContain('"@arbitrum/chain-sdk": "0.28.0"')
  })

  it('EIP-3085: chainId em hex e ETH como gás no OP Stack', () => {
    const s = normalizeSpec({ stack: 'op-stack', name: 'Vertal L2', chainId: 777001 })
    expect(addNetworkParams(s)).toMatchObject({ chainId: '0xbdb29', nativeCurrency: { symbol: 'ETH' } })
    expect(addNetworkParams(normalizeSpec({ stack: 'cosmos-sdk', name: 'X' }))).toBeNull()
  })
})

describe('flag e kit do Vibe Code', () => {
  it('desligada por padrão; ligada = só a conta do Laércio; "*" = todos', () => {
    expect(chainStudioConfig({}).enabled).toBe(false)
    expect(chainStudioAllowed(chainStudioConfig(ON), OWNER)).toBe(true)
    expect(chainStudioAllowed(chainStudioConfig(ON), OTHER)).toBe(false)
    const all = { VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_CHAIN_STUDIO_ENABLED: 'true', VERTAL_CHAIN_STUDIO_USER_IDS: '*' }) }
    expect(chainStudioAllowed(chainStudioConfig(all), OTHER)).toBe(true)
  })

  it('flag desligada não muda nada no Vibe Code', () => {
    const t = chainKitForRequest({ env: {}, userId: OWNER, prompt: 'crie uma blockchain', tree: [] })
    expect(t).toEqual(CHAIN_KIT_OFF)
    expect(chainKitPromptBlock(t)).toBe('')
    const m = new Map([['src/App.tsx', { content: 'x' }]])
    expect(applyChainKit(m, t)).toEqual({ added: [], dropped: [] })
    expect(m.size).toBe(1)
  })

  it('ficha no pedido → o Vertal grava o blueprint e tira o que o agente escreveu nos mesmos caminhos', () => {
    const spec = normalizeSpec({ stack: 'evm-devnet', name: 'Vertal Dev Net' })
    const t = chainKitForRequest({ env: ON, userId: OWNER, prompt: `faça\n${specToText(spec)}`, tree: [] })
    expect(t.spec).toEqual(spec)
    expect(chainKitPromptBlock(t)).toContain('docs/OVERVIEW.md')
    const m = new Map<string, { content: string; reason?: string }>([['src/App.tsx', { content: 'agente' }], ['docs/OVERVIEW.md', { content: 'resumo' }]])
    const r = applyChainKit(m, t)
    expect(r.dropped).toContain('src/App.tsx')
    expect(m.get('src/App.tsx')?.content).not.toBe('agente')
    expect(m.get('docs/OVERVIEW.md')?.content).toBe('resumo')
    expect(m.has(CHAIN_MARKER_PATH)).toBe(true)
  })

  it('outra conta não liga o kit nem com a ficha', () => {
    const spec = normalizeSpec({ stack: 'evm-devnet', name: 'Vertal Dev Net' })
    expect(chainKitForRequest({ env: ON, userId: OTHER, prompt: specToText(spec), tree: [] }).on).toBe(false)
  })

  it('ação do chat é validada', () => {
    expect(parseChainStudioAction({ op: 'open', stack: 'op-stack', symbol: 'vtl!' })).toEqual({ tool: 'chain_studio', op: 'open', stack: 'op-stack', symbol: 'VTL' })
    expect(parseChainStudioAction({ op: 'deploy' })).toBeNull()
  })
})

describe('rota chain_studio do creative-router', () => {
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
  const rateLimit = async () => ({ ok: true })
  const fakeFetch = (async () => new Response(JSON.stringify([{ chainId: 1, name: 'Ethereum Mainnet' }, { chainId: 999777, name: 'Outra' }]))) as unknown as typeof fetch

  it('fora da allowlist → 404', async () => {
    const r = await chainStudioEdge({ id: OTHER }, { op: 'status' }, { env: ON, json, rateLimit })
    expect(r.status).toBe(404)
  })

  it('plan valida, confere o chain ID ao vivo e lista os arquivos', async () => {
    const ok = await chainStudioEdge({ id: OWNER }, { op: 'plan', spec: { stack: 'op-stack', name: 'Vertal L2', chainId: 777001 } }, { env: ON, json, rateLimit, fetch: fakeFetch })
    const body = await ok.json()
    expect(body.ok).toBe(true)
    expect(body.chainIdCheck).toBe('free')
    expect(body.files).toContain('chain/op-stack/docker-compose.yml')
    const taken = await chainStudioEdge({ id: OWNER }, { op: 'plan', spec: { stack: 'op-stack', name: 'Vertal L2', chainId: 999777 } }, { env: ON, json, rateLimit, fetch: fakeFetch })
    const tb = await taken.json()
    expect(tb.ok).toBe(false)
    expect(tb.chainIdCheck).toBe('taken')
  })
})

describe('ABI + deploy não custodial', () => {
  it('codifica igual ao Foundry (cast abi-encode)', () => {
    expect(encodeParams(['string', 'string', 'uint256', 'uint256', 'address'], ['Demo', 'DMO', 1000, 100, '0x00000000000000000000000000000000000000aa'])).toBe(
      '00000000000000000000000000000000000000000000000000000000000000a000000000000000000000000000000000000000000000000000000000000000e000000000000000000000000000000000000000000000000000000000000003e8000000000000000000000000000000000000000000000000000000000000006400000000000000000000000000000000000000000000000000000000000000aa000000000000000000000000000000000000000000000000000000000000000444656d6f000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000003444d4f0000000000000000000000000000000000000000000000000000000000',
    )
    expect(encodeParams(['uint256', 'address[]', 'address[]', 'address'], [86400, [], ['0x00000000000000000000000000000000000000bb'], '0x00000000000000000000000000000000000000aa'])).toBe(
      '0000000000000000000000000000000000000000000000000000000000015180000000000000000000000000000000000000000000000000000000000000008000000000000000000000000000000000000000000000000000000000000000a000000000000000000000000000000000000000000000000000000000000000aa0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000100000000000000000000000000000000000000000000000000000000000000bb',
    )
    expect(deployData(CHAIN_ARTIFACTS.ChainCollection.bytecode, ['string', 'address'], ['u', '0x00000000000000000000000000000000000000aa'])).toMatch(/^0x60/)
  })

  it('mainnet é impossível; testnet e a própria rede passam', () => {
    for (const id of [1, 10, 56, 137, 8453, 42161, 43114]) expect(deployAllowed(id, id)).toBe(false)
    for (const id of [11155111, 84532, 421614, 11155420, 43113]) expect(deployAllowed(id)).toBe(true)
    expect(deployAllowed(777001, 777001)).toBe(true)
    expect(deployAllowed(777001)).toBe(false)
  })

  it('para antes de assinar se a carteira estiver numa mainnet', async () => {
    const sent: string[] = []
    const p = { request: async ({ method }: { method: string }) => { sent.push(method); return method === 'eth_requestAccounts' ? ['0x00000000000000000000000000000000000000aa'] : method === 'eth_chainId' ? '0x1' : null } }
    const cfg = JSON.parse(buildChainProject(normalizeSpec({ stack: 'op-stack', name: 'Vertal L2' })).files['contracts/contracts.config.json']) as ContractsConfig
    await expect(runDeploy(p, planDeploy(cfg))).rejects.toThrow(/Mainnet é bloqueada/)
    expect(sent).not.toContain('eth_sendTransaction')
  })

  // Teste ao vivo (opcional): CHAIN_STUDIO_ANVIL_URL=http://127.0.0.1:8545 com `anvil --chain-id <id>` (contas destravadas = papel da MetaMask).
  const anvil = process.env.CHAIN_STUDIO_ANVIL_URL
  it.runIf(!!anvil)('deploy completo numa devnet (Anvil) com a carteira assinando', async () => {
    let id = 1
    const p = { request: async ({ method, params }: { method: string; params?: unknown }) => {
      const m = method === 'eth_requestAccounts' ? 'eth_accounts' : method
      const r = await fetch(anvil!, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: id++, method: m, params: params ?? [] }) })
      const j = await r.json() as { result?: unknown; error?: { message: string } }
      if (j.error) throw new Error(j.error.message)
      return j.result
    } }
    const own = Number.parseInt(String(await p.request({ method: 'eth_chainId' })), 16)
    const cfg = JSON.parse(buildChainProject(normalizeSpec({ stack: 'evm-devnet', name: 'Vertal Dev Net', chainId: own, contracts: ['erc721', 'erc1155', 'erc4626', 'governor'] })).files['contracts/contracts.config.json']) as ContractsConfig
    const out = await runDeploy(p, planDeploy(cfg), { ownChainId: own, receiptTimeoutMs: 60_000 })
    expect(Object.keys(out.addresses).sort()).toEqual(['ChainCollection', 'ChainGovernor', 'ChainNFT', 'ChainTimelock', 'ChainToken', 'ChainVault'])
    expect(out.results).toHaveLength(10)
  }, 120_000)
})
