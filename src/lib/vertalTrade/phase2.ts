// Vertal Trade AI · Fase 2 no front: redes, ativos e parâmetros de carteira por rede (todos de fontes oficiais; ver
// docs/VERTAL-TRADE-AI.md §4). Cada rede só aparece se o servidor disser que o flag dela está ligado (status.chains[].enabled).

export type TradeChainKey = 'solana-devnet' | 'base-sepolia' | 'stellar-testnet' | 'boba-sepolia' | 'nervos-testnet' | 'shibarium-puppynet'
  // Fase 7 (cada uma só aparece com o flag do servidor ligado)
  | 'polygon-amoy' | 'linea-sepolia' | 'celo-sepolia' | 'mantle-sepolia' | 'gnosis-chiado' | 'kaia-kairos'

export const CHAIN_NAMES: Record<TradeChainKey, string> = {
  'solana-devnet': 'Solana Devnet', 'base-sepolia': 'Base Sepolia', 'stellar-testnet': 'Stellar Testnet',
  'boba-sepolia': 'Boba Sepolia', 'nervos-testnet': 'Nervos CKB Testnet', 'shibarium-puppynet': 'Shibarium Puppynet',
  'polygon-amoy': 'Polygon Amoy', 'linea-sepolia': 'Linea Sepolia', 'celo-sepolia': 'Celo Sepolia',
  'mantle-sepolia': 'Mantle Sepolia', 'gnosis-chiado': 'Gnosis Chiado', 'kaia-kairos': 'Kaia Kairos',
}

/** Ativos negociáveis por rede e a moeda paga na compra. */
export const CHAIN_ASSETS: Record<TradeChainKey, { assets: string[]; payWith: string; sides: Array<'buy' | 'sell'> }> = {
  'solana-devnet': { assets: ['USDC', 'JUP', 'BONK'], payWith: 'SOL', sides: ['buy', 'sell'] },
  'base-sepolia': { assets: ['USDC'], payWith: 'ETH', sides: ['buy', 'sell'] },
  'stellar-testnet': { assets: ['USDC'], payWith: 'XLM', sides: ['buy', 'sell'] },
  'boba-sepolia': { assets: ['BOBA'], payWith: 'ETH', sides: ['buy', 'sell'] },
  'nervos-testnet': { assets: ['CKB'], payWith: 'CKB', sides: ['buy'] }, // transferência de teste para si mesmo
  'shibarium-puppynet': { assets: ['SHIB'], payWith: 'BONE', sides: ['buy', 'sell'] },
  // Fase 7: Kaia e Mantle com DEX real de testnet; as outras, preço de referência + transação de teste
  'polygon-amoy': { assets: ['USDC'], payWith: 'POL', sides: ['buy', 'sell'] },
  'linea-sepolia': { assets: ['USDC'], payWith: 'ETH', sides: ['buy', 'sell'] },
  'celo-sepolia': { assets: ['USDC'], payWith: 'CELO', sides: ['buy', 'sell'] },
  'mantle-sepolia': { assets: ['WETH'], payWith: 'MNT', sides: ['buy', 'sell'] },
  'gnosis-chiado': { assets: ['USDC'], payWith: 'XDAI', sides: ['buy', 'sell'] },
  'kaia-kairos': { assets: ['USDT'], payWith: 'KAIA', sides: ['buy', 'sell'] },
}

/** Fase 7: redes EVM de teste que usam a MetaMask (lista para a aba Carteira). */
export const PHASE7_EVM_CHAINS: TradeChainKey[] = ['polygon-amoy', 'linea-sepolia', 'celo-sepolia', 'mantle-sepolia', 'gnosis-chiado', 'kaia-kairos']

/** Parâmetros wallet_addEthereumChain (EIP-3085) das testnets EVM da Fase 2 — chainId, RPC e explorer oficiais. */
export const EVM_TESTNETS: Record<number, { chainId: string; chainName: string; nativeCurrency: { name: string; symbol: string; decimals: number }; rpcUrls: string[]; blockExplorerUrls: string[] }> = {
  84532: { chainId: '0x14a34', chainName: 'Base Sepolia', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: ['https://sepolia.base.org'], blockExplorerUrls: ['https://sepolia.basescan.org'] },
  28882: { chainId: '0x70d2', chainName: 'Boba Sepolia', nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: ['https://sepolia.boba.network'], blockExplorerUrls: ['https://testnet.bobascan.com'] },
  157: { chainId: '0x9d', chainName: 'Puppynet Shibarium', nativeCurrency: { name: 'BONE', symbol: 'BONE', decimals: 18 }, rpcUrls: ['https://rpc.puppynet.shib.io'], blockExplorerUrls: ['https://puppyscan.shib.io'] },
  // Fase 7
  80002: { chainId: '0x13882', chainName: 'Polygon Amoy', nativeCurrency: { name: 'POL', symbol: 'POL', decimals: 18 }, rpcUrls: ['https://polygon-amoy-bor-rpc.publicnode.com'], blockExplorerUrls: ['https://amoy.polygonscan.com'] },
  59141: { chainId: '0xe705', chainName: 'Linea Sepolia', nativeCurrency: { name: 'Linea Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: ['https://rpc.sepolia.linea.build'], blockExplorerUrls: ['https://sepolia.lineascan.build'] },
  11142220: { chainId: '0xaa044c', chainName: 'Celo Sepolia', nativeCurrency: { name: 'CELO', symbol: 'CELO', decimals: 18 }, rpcUrls: ['https://forno.celo-sepolia.celo-testnet.org'], blockExplorerUrls: ['https://celo-sepolia.blockscout.com'] },
  5003: { chainId: '0x138b', chainName: 'Mantle Sepolia', nativeCurrency: { name: 'MNT', symbol: 'MNT', decimals: 18 }, rpcUrls: ['https://rpc.sepolia.mantle.xyz'], blockExplorerUrls: ['https://sepolia.mantlescan.xyz'] },
  10200: { chainId: '0x27d8', chainName: 'Gnosis Chiado', nativeCurrency: { name: 'xDAI', symbol: 'XDAI', decimals: 18 }, rpcUrls: ['https://rpc.chiadochain.net'], blockExplorerUrls: ['https://gnosis-chiado.blockscout.com'] },
  1001: { chainId: '0x3e9', chainName: 'Kaia Kairos', nativeCurrency: { name: 'KAIA', symbol: 'KAIA', decimals: 18 }, rpcUrls: ['https://public-en-kairos.node.kaia.io'], blockExplorerUrls: ['https://kairos.kaiascan.io'] },
}

/** MAINNETS EVM recusadas pelo front (o servidor também recusa): Ethereum, Base, Boba, Shibarium e as mainnets da Fase 7. */
export const EVM_MAINNET_IDS = new Set([1, 8453, 288, 109, 137, 59144, 42220, 5000, 100, 8217])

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
