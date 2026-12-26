// Vertal Trade AI · Fase 8 · guia de vínculo das carteiras de TESTE (flag VERTAL_TRADE_WALLET_GUIDE → status.phase8.walletGuide).
// Só lê o que o servidor já mostra (carteira ligada? saldo de teste?) e o que o navegador detecta (extensão instalada?).
// Nunca pede, lê ou guarda chave privada / frase-semente: o vínculo é sempre uma assinatura de mensagem na própria carteira.
import type { TradeLang } from './i18n'

export type GuideChain = 'solana-devnet' | 'base-sepolia' | 'stellar-testnet'
export type StepState = 'done' | 'todo' | 'unknown'

/** Saldo mínimo de teste para pagar a taxa da rede (unidades-base). Abaixo disso: "falta saldo de teste para taxa". */
export const MIN_FEE_BALANCE: Record<GuideChain, { symbol: string; decimals: number; minBase: bigint }> = {
  'solana-devnet': { symbol: 'SOL', decimals: 9, minBase: 10_000_000n }, // 0,01 SOL (assinatura + aluguel de conta)
  'base-sepolia': { symbol: 'ETH', decimals: 18, minBase: 500_000_000_000_000n }, // 0,0005 ETH
  'stellar-testnet': { symbol: 'XLM', decimals: 7, minBase: 20_000_000n }, // 2 XLM (reserva mínima + taxa)
}

/** Faucets oficiais (só testnet). Stellar: Friendbot com o endereço público já ligado (um clique). */
export function faucetLinks(chain: GuideChain, address?: string | null): Array<{ label: string; url: string }> {
  if (chain === 'solana-devnet') return [{ label: 'faucet.solana.com', url: 'https://faucet.solana.com' }]
  if (chain === 'base-sepolia') {
    return [
      { label: 'Coinbase CDP Faucet', url: 'https://portal.cdp.coinbase.com/products/faucet' },
      { label: 'docs.base.org · faucets', url: 'https://docs.base.org/base-chain/tools/network-faucets' },
    ]
  }
  const g = address && /^G[A-Z2-7]{55}$/.test(address) ? address : null
  return g
    ? [{ label: 'Friendbot', url: `https://friendbot.stellar.org/?addr=${g}` }, { label: 'Stellar Lab', url: 'https://lab.stellar.org/account/fund' }]
    : [{ label: 'Stellar Lab', url: 'https://lab.stellar.org/account/fund' }]
}

export const WALLET_SITES: Record<GuideChain, Array<{ label: string; url: string }>> = {
  'solana-devnet': [{ label: 'Phantom', url: 'https://phantom.com' }, { label: 'Solflare', url: 'https://solflare.com' }],
  'base-sepolia': [{ label: 'MetaMask', url: 'https://metamask.io' }],
  'stellar-testnet': [{ label: 'Freighter', url: 'https://www.freighter.app' }],
}

export interface GuideInput {
  chain: GuideChain
  /** A extensão da carteira foi detectada no navegador? null = não deu para saber. */
  installed: boolean | null
  /** Endereço público já ligado à conta (status.wallets.*). */
  linkedAddress: string | null
  /** Saldos de teste dessa rede (op "balances"). undefined = ainda carregando / indisponível. */
  balances?: Array<{ symbol: string; baseUnits: string; decimals: number }>
}

export interface GuideStep { key: 'install' | 'network' | 'link' | 'funds'; state: StepState }
export interface GuideResult { chain: GuideChain; steps: GuideStep[]; needsFunds: boolean; ready: boolean; faucets: Array<{ label: string; url: string }> }

/** Saldo nativo suficiente para a taxa da rede? null = não deu para saber. */
export function hasFeeBalance(chain: GuideChain, balances?: GuideInput['balances']): boolean | null {
  if (!balances) return null
  const m = MIN_FEE_BALANCE[chain]
  const b = balances.find((x) => x.symbol.toUpperCase() === m.symbol)
  if (!b) return false
  try { return BigInt(b.baseUnits) >= m.minBase } catch { return null }
}

export function buildGuide(i: GuideInput): GuideResult {
  const linked = !!i.linkedAddress
  const fee = linked ? hasFeeBalance(i.chain, i.balances) : null
  const steps: GuideStep[] = [
    { key: 'install', state: linked || i.installed === true ? 'done' : i.installed === false ? 'todo' : 'unknown' },
    // a rede de teste certa: MetaMask troca sozinha (o site pede); Phantom/Solflare/Freighter o usuário liga no app
    { key: 'network', state: linked ? (fee === true ? 'done' : 'unknown') : 'todo' },
    { key: 'link', state: linked ? 'done' : 'todo' },
    { key: 'funds', state: !linked ? 'todo' : fee === true ? 'done' : fee === false ? 'todo' : 'unknown' },
  ]
  return { chain: i.chain, steps, needsFunds: linked && fee === false, ready: linked && fee === true, faucets: faucetLinks(i.chain, i.linkedAddress) }
}

export const GUIDE_UI: Record<TradeLang, {
  title: string; lead: string; never: string; open: string; ready: string; needsFunds: string; refresh: string;
  chains: Record<GuideChain, { title: string; install: string; network: string; link: string; funds: string }>
  state: Record<StepState, string>
}> = {
  pt: {
    title: 'Guia das carteiras de teste',
    lead: 'Siga os passos para cada rede de teste. Tokens de teste não têm valor de mercado.',
    never: 'A Vertal nunca pede a sua chave privada nem a frase-semente. Vincular é só assinar uma mensagem na sua carteira.',
    open: 'Abrir', ready: 'Pronta para testar', needsFunds: 'Falta SOL/ETH de teste para a taxa da rede', refresh: 'Conferir de novo',
    chains: {
      'solana-devnet': { title: 'Solana Devnet · Phantom ou Solflare', install: 'Instale a Phantom ou a Solflare no navegador', network: 'Ligue a rede Devnet (Phantom: Configurações → Configurações de desenvolvedor → Modo testnet; Solflare: Configurações → Rede → Devnet)', link: 'Toque em Conectar e assine a mensagem de vínculo', funds: 'Tenha pelo menos 0,01 SOL de teste para a taxa' },
      'base-sepolia': { title: 'Base Sepolia · MetaMask', install: 'Instale a MetaMask no navegador', network: 'Ao conectar, o site pede para trocar para a Base Sepolia (aceite)', link: 'Toque em Conectar e assine a mensagem (SIWE)', funds: 'Tenha pelo menos 0,0005 ETH de teste na Base Sepolia para a taxa' },
      'stellar-testnet': { title: 'Stellar Testnet · Freighter', install: 'Instale a Freighter no navegador', network: 'Na Freighter: Configurações → Rede → Testnet', link: 'Toque em Conectar · Freighter', funds: 'Tenha pelo menos 2 XLM de teste (o Friendbot dá 10.000)' },
    },
    state: { done: 'feito', todo: 'falta', unknown: 'conferir' },
  },
  en: {
    title: 'Test wallet guide',
    lead: 'Follow the steps for each test network. Test tokens have no market value.',
    never: 'Vertal never asks for your private key or seed phrase. Linking is just signing a message in your wallet.',
    open: 'Open', ready: 'Ready to test', needsFunds: 'Missing test SOL/ETH for the network fee', refresh: 'Check again',
    chains: {
      'solana-devnet': { title: 'Solana Devnet · Phantom or Solflare', install: 'Install Phantom or Solflare in your browser', network: 'Turn on Devnet (Phantom: Settings → Developer settings → Testnet mode; Solflare: Settings → Network → Devnet)', link: 'Tap Connect and sign the link message', funds: 'Hold at least 0.01 test SOL for the fee' },
      'base-sepolia': { title: 'Base Sepolia · MetaMask', install: 'Install MetaMask in your browser', network: 'When connecting, the site asks to switch to Base Sepolia (accept)', link: 'Tap Connect and sign the message (SIWE)', funds: 'Hold at least 0.0005 test ETH on Base Sepolia for the fee' },
      'stellar-testnet': { title: 'Stellar Testnet · Freighter', install: 'Install Freighter in your browser', network: 'In Freighter: Settings → Network → Testnet', link: 'Tap Connect · Freighter', funds: 'Hold at least 2 test XLM (Friendbot gives 10,000)' },
    },
    state: { done: 'done', todo: 'to do', unknown: 'check' },
  },
  es: {
    title: 'Guía de billeteras de prueba',
    lead: 'Sigue los pasos para cada red de prueba. Los tokens de prueba no tienen valor de mercado.',
    never: 'Vertal nunca pide tu clave privada ni la frase semilla. Vincular es solo firmar un mensaje en tu billetera.',
    open: 'Abrir', ready: 'Lista para probar', needsFunds: 'Falta SOL/ETH de prueba para la comisión de la red', refresh: 'Revisar de nuevo',
    chains: {
      'solana-devnet': { title: 'Solana Devnet · Phantom o Solflare', install: 'Instala Phantom o Solflare en el navegador', network: 'Activa Devnet (Phantom: Ajustes → Ajustes de desarrollador → Modo testnet; Solflare: Ajustes → Red → Devnet)', link: 'Toca Conectar y firma el mensaje de vínculo', funds: 'Ten al menos 0,01 SOL de prueba para la comisión' },
      'base-sepolia': { title: 'Base Sepolia · MetaMask', install: 'Instala MetaMask en el navegador', network: 'Al conectar, el sitio pide cambiar a Base Sepolia (acepta)', link: 'Toca Conectar y firma el mensaje (SIWE)', funds: 'Ten al menos 0,0005 ETH de prueba en Base Sepolia para la comisión' },
      'stellar-testnet': { title: 'Stellar Testnet · Freighter', install: 'Instala Freighter en el navegador', network: 'En Freighter: Ajustes → Red → Testnet', link: 'Toca Conectar · Freighter', funds: 'Ten al menos 2 XLM de prueba (Friendbot da 10.000)' },
    },
    state: { done: 'hecho', todo: 'falta', unknown: 'revisar' },
  },
}
