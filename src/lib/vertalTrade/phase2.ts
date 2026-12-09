// Vertal Trade AI · Fase 2 no front: redes, ativos e parâmetros de carteira por rede (todos de fontes oficiais; ver
// docs/VERTAL-TRADE-AI.md §4). Cada rede só aparece se o servidor disser que o flag dela está ligado (status.chains[].enabled).

export type TradeChainKey = 'solana-devnet' | 'base-sepolia' | 'stellar-testnet' | 'boba-sepolia' | 'nervos-testnet' | 'shibarium-puppynet'

export const CHAIN_NAMES: Record<TradeChainKey, string> = {
  'solana-devnet': 'Solana Devnet', 'base-sepolia': 'Base Sepolia', 'stellar-testnet': 'Stellar Testnet',
  'boba-sepolia': 'Boba Sepolia', 'nervos-testnet': 'Nervos CKB Testnet', 'shibarium-puppynet': 'Shibarium Puppynet',
}

/** Ativos negociáveis por rede e a moeda paga na compra. */
export const CHAIN_ASSETS: Record<TradeChainKey, { assets: string[]; payWith: string; sides: Array<'buy' | 'sell'> }> = {
  'solana-devnet': { assets: ['USDC', 'JUP', 'BONK'], payWith: 'SOL', sides: ['buy', 'sell'] },
  'base-sepolia': { assets: ['USDC'], payWith: 'ETH', sides: ['buy', 'sell'] },
  'stellar-testnet': { assets: ['USDC'], payWith: 'XLM', sides: ['buy', 'sell'] },
  'boba-sepolia': { assets: ['BOBA'], payWith: 'ETH', sides: ['buy', 'sell'] },
  'nervos-testnet': { assets: ['CKB'], payWith: 'CKB', sides: ['buy'] }, // transferência de teste para si mesmo
  'shibarium-puppynet': { assets: ['SHIB'], payWith: 'BONE', sides: ['buy', 'sell'] },
}

/** Parâmetros wallet_addEthereumChain (EIP-3085) das testnets EVM da Fase 2 — chainId, RPC e explorer oficiais. */
export const EVM_TESTNETS: Record<number, { chainId: string; chainName: string; nativeCurrency: { name: string; symbol: string; decimals: number }; rpcUrls: string[]; blockExplorerUrls: string[] }> = {
  84532: { chainId: '0x14a34', chainName: 'Base Sepolia', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: ['https://sepolia.base.org'], blockExplorerUrls: ['https://sepolia.basescan.org'] },
  28882: { chainId: '0x70d2', chainName: 'Boba Sepolia', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: ['https://sepolia.boba.network'], blockExplorerUrls: ['https://testnet.bobascan.com'] },
  157: { chainId: '0x9d', chainName: 'Puppynet Shibarium', nativeCurrency: { name: 'BONE', symbol: 'BONE', decimals: 18 }, rpcUrls: ['https://rpc.puppynet.shib.io'], blockExplorerUrls: ['https://puppyscan.shib.io'] },
}

/** MAINNETS EVM recusadas pelo front (o servidor também recusa): Ethereum, Base, Boba, Shibarium. */
export const EVM_MAINNET_IDS = new Set([1, 8453, 288, 109])

/** Troca a MetaMask para a testnet certa (adiciona se não existir). Nunca para mainnet. */
export async function ensureEvmTestnet(p: { request(a: { method: string; params?: unknown[] }): Promise<unknown> }, chainId: number): Promise<void> {
  if (EVM_MAINNET_IDS.has(chainId)) throw new Error('mainnet_blocked')
  const params = EVM_TESTNETS[chainId]
  if (!params) throw new Error('unknown_chain')
  const cur = String(await p.request({ method: 'eth_chainId' })).toLowerCase()
  if (cur === params.chainId) return
  try {
    await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: params.chainId }] })
  } catch (e) {
    if ((e as { code?: number })?.code !== 4902) throw e
    await p.request({ method: 'wallet_addEthereumChain', params: [params] })
  }
}

export const isCkbTestnetAddress = (a: string) => /^ckt1[02-9ac-hj-np-z]{40,200}$/.test(String(a ?? '').trim())
