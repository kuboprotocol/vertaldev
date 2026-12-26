// Vertal Chain Studio · deploy NÃO custodial: a carteira do usuário (MetaMask, EIP-1193) assina cada transação.
// O Vertal nunca vê nem guarda chave. Só redes de teste conhecidas ou a própria rede do usuário (chain ID da ficha,
// que nunca é de uma rede principal). Mainnet: impossível aqui — o chainId da carteira é conferido antes de cada envio.
import { CHAIN_ARTIFACTS } from '../../../supabase/functions/_shared/chainStudio/artifacts.generated'
import { CHAIN_TEMPLATE_SOURCE_SHA256 } from '../../../supabase/functions/_shared/chainStudio/templates.generated'
import { DEPLOY_TESTNET_CHAIN_IDS, RESERVED_CHAIN_IDS } from '../../../supabase/functions/_shared/chainStudio/spec'
import { callData, deployData, ROLE, SELECTOR } from './abi'

export interface Eip1193Like { request(args: { method: string; params?: unknown[] | Record<string, unknown> }): Promise<unknown> }

export interface ContractsConfig {
  token: { name: string; symbol: string; capWei: string; initialSupplyWei: string }
  nft: { enabled: boolean; name: string; symbol: string; baseURI: string; royaltyBps: number }
  collection: { enabled: boolean; uri: string }
  vault: { enabled: boolean; name: string; symbol: string }
  governor: { enabled: boolean; name: string; votingDelayBlocks: number; votingPeriodBlocks: number; quorumPercent: number; timelockDelaySeconds: number }
}

export interface DeployStep {
  id: string
  label: string
  /** Monta a transação com os endereços já implantados e a conta do usuário. */
  build: (ctx: { me: string; addr: Record<string, string> }) => { to?: string; data: `0x${string}` }
  /** Guarda o endereço do contrato criado com este nome. */
  saveAs?: string
}

const types = (name: string) => CHAIN_ARTIFACTS[name].constructorInputs.map((i) => i.type)
const bytecode = (name: string) => CHAIN_ARTIFACTS[name].bytecode

/** Pode fazer deploy nesta rede? Só testnets da lista ou a rede do próprio usuário (nunca uma rede conhecida). */
export function deployAllowed(walletChainId: number, ownChainId?: number | null): boolean {
  if (DEPLOY_TESTNET_CHAIN_IDS.includes(walletChainId)) return true
  return !!ownChainId && walletChainId === ownChainId && !RESERVED_CHAIN_IDS.has(ownChainId)
}

/** Passos de deploy, na ordem, a partir do contracts.config.json do projeto. */
export function planDeploy(cfg: ContractsConfig): DeployStep[] {
  const steps: DeployStep[] = [
    {
      id: 'token', label: `ERC-20 ${cfg.token.symbol}`, saveAs: 'ChainToken',
      build: ({ me }) => ({ data: deployData(bytecode('ChainToken'), types('ChainToken'), [cfg.token.name, cfg.token.symbol, cfg.token.capWei, cfg.token.initialSupplyWei, me]) }),
    },
  ]
  if (cfg.nft?.enabled) steps.push({
    id: 'nft', label: `ERC-721 ${cfg.nft.symbol}`, saveAs: 'ChainNFT',
    build: ({ me }) => ({ data: deployData(bytecode('ChainNFT'), types('ChainNFT'), [cfg.nft.name, cfg.nft.symbol, cfg.nft.baseURI, me, me, cfg.nft.royaltyBps]) }),
  })
  if (cfg.collection?.enabled) steps.push({
    id: 'collection', label: 'ERC-1155', saveAs: 'ChainCollection',
    build: ({ me }) => ({ data: deployData(bytecode('ChainCollection'), types('ChainCollection'), [cfg.collection.uri, me]) }),
  })
  if (cfg.vault?.enabled) steps.push({
    id: 'vault', label: `ERC-4626 ${cfg.vault.symbol}`, saveAs: 'ChainVault',
    build: ({ addr }) => ({ data: deployData(bytecode('ChainVault'), types('ChainVault'), [addr.ChainToken, cfg.vault.name, cfg.vault.symbol]) }),
  })
  if (cfg.governor?.enabled) {
    const g = cfg.governor
    steps.push(
      { id: 'timelock', label: 'Timelock', saveAs: 'ChainTimelock', build: ({ me }) => ({ data: deployData(bytecode('ChainTimelock'), types('ChainTimelock'), [g.timelockDelaySeconds, [], [], me]) }) },
      { id: 'governor', label: 'Governor', saveAs: 'ChainGovernor', build: ({ addr }) => ({ data: deployData(bytecode('ChainGovernor'), types('ChainGovernor'), [g.name, addr.ChainToken, addr.ChainTimelock, g.votingDelayBlocks, g.votingPeriodBlocks, g.quorumPercent]) }) },
      { id: 'role-proposer', label: 'Timelock: proposer = Governor', build: ({ addr }) => ({ to: addr.ChainTimelock, data: callData(SELECTOR.grantRole, ['bytes32', 'address'], [ROLE.PROPOSER, addr.ChainGovernor]) }) },
      { id: 'role-canceller', label: 'Timelock: canceller = Governor', build: ({ addr }) => ({ to: addr.ChainTimelock, data: callData(SELECTOR.grantRole, ['bytes32', 'address'], [ROLE.CANCELLER, addr.ChainGovernor]) }) },
      { id: 'role-executor', label: 'Timelock: executor = todos', build: ({ addr }) => ({ to: addr.ChainTimelock, data: callData(SELECTOR.grantRole, ['bytes32', 'address'], [ROLE.EXECUTOR, '0x0000000000000000000000000000000000000000']) }) },
      { id: 'role-renounce', label: 'Timelock: você abre mão do admin', build: ({ me, addr }) => ({ to: addr.ChainTimelock, data: callData(SELECTOR.renounceRole, ['bytes32', 'address'], [ROLE.DEFAULT_ADMIN, me]) }) },
    )
  }
  return steps
}

async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

/** Contratos do projeto que mudaram em relação ao padrão (o bytecode pronto só vale para o código padrão). */
export async function changedContracts(files: Array<{ path: string; content: string }>): Promise<string[]> {
  const changed: string[] = []
  for (const [tplPath, sha] of Object.entries(CHAIN_TEMPLATE_SOURCE_SHA256)) {
    const f = files.find((x) => x.path.replace(/^\.?\//, '') === tplPath)
    if (f && (await sha256Hex(f.content)) !== sha) changed.push(tplPath)
  }
  return changed
}

export interface DeployResult { id: string; label: string; hash: string; address?: string }

async function waitReceipt(p: Eip1193Like, hash: string, timeoutMs: number): Promise<{ status: string; contractAddress?: string | null }> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    const r = (await p.request({ method: 'eth_getTransactionReceipt', params: [hash] })) as { status: string; contractAddress?: string | null } | null
    if (r) return r
    await new Promise((res) => setTimeout(res, 2000))
  }
  throw new Error('A transação não confirmou a tempo. Veja no explorador e tente de novo.')
}

/** Executa os passos em ordem com a carteira do usuário. Para no primeiro erro (nada é refeito sozinho). */
export async function runDeploy(
  p: Eip1193Like,
  steps: DeployStep[],
  opts: { ownChainId?: number | null; onStep?: (r: DeployResult | { id: string; label: string; status: 'signing' | 'pending' }) => void; receiptTimeoutMs?: number } = {},
): Promise<{ results: DeployResult[]; addresses: Record<string, string>; chainId: number }> {
  const accounts = (await p.request({ method: 'eth_requestAccounts' })) as string[]
  const me = accounts?.[0]
  if (!me) throw new Error('Nenhuma conta liberada na carteira.')
  const addr: Record<string, string> = {}
  const results: DeployResult[] = []
  let chainId = 0
  for (const s of steps) {
    // Confere a rede ANTES de cada assinatura (o usuário pode trocar de rede no meio).
    chainId = Number.parseInt(String(await p.request({ method: 'eth_chainId' })), 16)
    if (!deployAllowed(chainId, opts.ownChainId)) throw new Error(`Rede ${chainId} não permitida: só redes de teste ou a sua própria rede. Mainnet é bloqueada.`)
    const tx = s.build({ me, addr })
    opts.onStep?.({ id: s.id, label: s.label, status: 'signing' })
    const hash = (await p.request({ method: 'eth_sendTransaction', params: [{ from: me, ...(tx.to ? { to: tx.to } : {}), data: tx.data }] })) as string
    opts.onStep?.({ id: s.id, label: s.label, status: 'pending' })
    const rec = await waitReceipt(p, hash, opts.receiptTimeoutMs ?? 180_000)
    if (rec.status !== '0x1') throw new Error(`${s.label}: a transação falhou na rede (${hash}).`)
    const r: DeployResult = { id: s.id, label: s.label, hash, ...(rec.contractAddress ? { address: rec.contractAddress } : {}) }
    if (s.saveAs && rec.contractAddress) addr[s.saveAs] = rec.contractAddress
    results.push(r)
    opts.onStep?.(r)
  }
  return { results, addresses: addr, chainId }
}
