// Vertal Chain Studio · textos da tela /chain-studio e da aba do Vibe Code (pt-BR, en, es).
export type CsLang = 'pt' | 'en' | 'es'

export function csLang(hint: string | null | undefined): CsLang {
  const s = (hint ?? '').toLowerCase()
  if (s.startsWith('es')) return 'es'
  if (s.startsWith('en')) return 'en'
  return 'pt'
}

/**
 * Idioma da aba e do painel da rede: Ajustes → Idioma (quando escolhido, não "auto") manda; senão o idioma do PEDIDO
 * (Language da ficha, que o Chat preenche com o idioma da conversa); senão o idioma do app (perfil → navegador → pt).
 */
export function chainUiLang(setting: string | null | undefined, specLang: string | null | undefined, appLang: string | null | undefined): CsLang {
  const set = String(setting ?? '').trim().toLowerCase()
  if (set && set !== 'auto') return csLang(set)
  if (specLang) return csLang(specLang)
  return csLang(appLang)
}

export const CS_SPEC_LANG: Record<CsLang, 'pt-BR' | 'en' | 'es'> = { pt: 'pt-BR', en: 'en', es: 'es' }

interface StackCopy { name: string; line: string }

export interface CsText {
  title: string
  lead: string
  back: string
  step: { stack: string; identity: string; token: string; contracts: string }
  stacks: Record<string, StackCopy>
  name: string
  namePh: string
  chainId: string
  chainIdHint: string
  chainIdTextHint: string
  paraIdHint: string
  checking: string
  free: string
  taken: string
  unverified: string
  layer: string
  settlement: string
  l2: string
  l3: string
  tokenSymbol: string
  tokenName: string
  supply: string
  cap: string
  capHint: string
  gasNote: string
  contractsLead: string
  required: string
  summary: string
  files: (n: number) => string
  create: string
  creating: string
  createNote: string
  rules: string[]
  fixFirst: string
  errors: { generic: string; project: string; session: string }
  // aba do Vibe Code
  tab: string
  tabLead: string
  status: string
  online: (block: string) => string
  offline: string
  check: string
  rpc: string
  explorer: string
  copy: string
  copied: string
  runLocal: string
  addMetaMask: string
  addedMetaMask: string
  noWallet: string
  nonEvm: string
  deployTitle: string
  deployLead: string
  deployBtn: string
  deploying: string
  deployed: string
  changed: (files: string) => string
  wrongNet: string
  stepSigning: string
  stepPending: string
  addresses: string
}

const STACKS_PT: Record<string, StackCopy> = {
  'op-stack': { name: 'OP Stack', line: 'L2 da Superchain, liquidada na Sepolia. op-reth + op-node oficiais.' },
  'arbitrum-orbit': { name: 'Arbitrum Orbit', line: 'L3 sobre Arbitrum Sepolia ou Base Sepolia, ou L2 na Sepolia.' },
  'avalanche-l1': { name: 'Avalanche L1', line: 'Subnet-EVM com moeda própria, validada na Fuji.' },
  'cosmos-sdk': { name: 'Cosmos SDK', line: 'Appchain soberana com IBC, montada com Ignite.' },
  'polkadot-sdk': { name: 'Polkadot SDK', line: 'Parachain no template oficial, testada na Paseo.' },
  'evm-devnet': { name: 'Devnet EVM', line: 'Rede local com Anvil. O jeito mais rápido de testar.' },
}

const STACKS_EN: Record<string, StackCopy> = {
  'op-stack': { name: 'OP Stack', line: 'Superchain L2 settling on Sepolia. Official op-reth + op-node.' },
  'arbitrum-orbit': { name: 'Arbitrum Orbit', line: 'L3 on Arbitrum Sepolia or Base Sepolia, or an L2 on Sepolia.' },
  'avalanche-l1': { name: 'Avalanche L1', line: 'Subnet-EVM with its own gas token, validated on Fuji.' },
  'cosmos-sdk': { name: 'Cosmos SDK', line: 'Sovereign appchain with IBC, scaffolded with Ignite.' },
  'polkadot-sdk': { name: 'Polkadot SDK', line: 'Parachain from the official template, tested on Paseo.' },
  'evm-devnet': { name: 'EVM devnet', line: 'Local chain on Anvil. The fastest way to try things.' },
}

const STACKS_ES: Record<string, StackCopy> = {
  'op-stack': { name: 'OP Stack', line: 'L2 de la Superchain, liquidada en Sepolia. op-reth + op-node oficiales.' },
  'arbitrum-orbit': { name: 'Arbitrum Orbit', line: 'L3 sobre Arbitrum Sepolia o Base Sepolia, o L2 en Sepolia.' },
  'avalanche-l1': { name: 'Avalanche L1', line: 'Subnet-EVM con moneda propia, validada en Fuji.' },
  'cosmos-sdk': { name: 'Cosmos SDK', line: 'Appchain soberana con IBC, armada con Ignite.' },
  'polkadot-sdk': { name: 'Polkadot SDK', line: 'Parachain con la plantilla oficial, probada en Paseo.' },
  'evm-devnet': { name: 'Devnet EVM', line: 'Red local con Anvil. La forma más rápida de probar.' },
}

export const CS_UI: Record<CsLang, CsText> = {
  pt: {
    title: 'Chain Studio',
    lead: 'Monte a ficha da sua rede. O Vibe Code gera o projeto inteiro: configs oficiais, contratos testados, explorer, faucet e console.',
    back: 'Vertal Chat',
    step: { stack: 'Tecnologia', identity: 'Nome e chain ID', token: 'Token', contracts: 'Contratos' },
    stacks: STACKS_PT,
    name: 'Nome da rede',
    namePh: 'Ex.: Vertal Testnet',
    chainId: 'Chain ID',
    chainIdHint: 'Número único da rede. Conferimos ao vivo na lista pública de redes.',
    chainIdTextHint: 'No Cosmos o chain-id é texto, no formato nome-1.',
    paraIdHint: 'ParaId da parachain, a partir de 2000.',
    checking: 'Conferindo…',
    free: 'Livre',
    taken: 'Já em uso',
    unverified: 'Não deu para conferir agora',
    layer: 'Camada',
    settlement: 'Liquida em',
    l2: 'L2',
    l3: 'L3',
    tokenSymbol: 'Símbolo',
    tokenName: 'Nome do token',
    supply: 'Oferta inicial',
    cap: 'Teto máximo',
    capHint: 'Vazio = 10× a oferta inicial.',
    gasNote: 'O gás desta rede é ETH; o token é um contrato ERC-20 à parte.',
    contractsLead: 'Contratos OpenZeppelin, com testes Foundry e análise do Slither.',
    required: 'sempre',
    summary: 'Ficha',
    files: (n) => `${n} arquivos no projeto`,
    create: 'Criar no Vibe Code',
    creating: 'Criando o projeto…',
    createNote: 'Abre um projeto novo e usa os créditos normais do Vibe Code.',
    rules: ['Só redes de teste. Mainnet é bloqueada no código.', 'Quem assina é a sua carteira. O Vertal não guarda chave.', 'Rodar a rede pública pede servidores seus e gás de teste.'],
    fixFirst: 'Corrija o que está marcado para continuar.',
    errors: { generic: 'Não consegui falar com o Chain Studio agora.', project: 'Não consegui criar o projeto novo.', session: 'Sua sessão expirou. Entre de novo.' },
    tab: 'Rede',
    tabLead: 'Sua rede, a carteira e o deploy dos contratos, com a sua própria carteira.',
    status: 'Status',
    online: (b) => `No ar · bloco ${b}`,
    offline: 'Fora do ar. Rode a rede no seu computador.',
    check: 'Conferir',
    rpc: 'RPC',
    explorer: 'Explorer',
    copy: 'Copiar',
    copied: 'Copiado',
    runLocal: 'Para subir',
    addMetaMask: 'Adicionar à MetaMask',
    addedMetaMask: 'Rede adicionada à MetaMask.',
    noWallet: 'Nenhuma carteira encontrada neste navegador.',
    nonEvm: 'Esta stack não usa MetaMask. Veja o README do projeto para a carteira certa.',
    deployTitle: 'Deploy dos contratos',
    deployLead: 'Cada transação é assinada na sua carteira. Só na sua rede ou em testnets.',
    deployBtn: 'Fazer deploy',
    deploying: 'Fazendo deploy…',
    deployed: 'Contratos no ar.',
    changed: (f) => `Você mudou ${f}. Compile e faça o deploy pelo Foundry (make deploy); o bytecode pronto vale só para o código padrão.`,
    wrongNet: 'Troque a carteira para a sua rede ou para uma testnet.',
    stepSigning: 'assine na carteira',
    stepPending: 'confirmando',
    addresses: 'Endereços',
  },
  en: {
    title: 'Chain Studio',
    lead: 'Set up your network. Vibe Code generates the whole project: official configs, tested contracts, explorer, faucet and console.',
    back: 'Vertal Chat',
    step: { stack: 'Technology', identity: 'Name and chain ID', token: 'Token', contracts: 'Contracts' },
    stacks: STACKS_EN,
    name: 'Network name',
    namePh: 'e.g. Vertal Testnet',
    chainId: 'Chain ID',
    chainIdHint: 'Unique network number. Checked live against the public chain list.',
    chainIdTextHint: 'On Cosmos the chain-id is text, like name-1.',
    paraIdHint: 'Parachain ParaId, 2000 or higher.',
    checking: 'Checking…',
    free: 'Available',
    taken: 'Already in use',
    unverified: "Couldn't check right now",
    layer: 'Layer',
    settlement: 'Settles on',
    l2: 'L2',
    l3: 'L3',
    tokenSymbol: 'Symbol',
    tokenName: 'Token name',
    supply: 'Initial supply',
    cap: 'Max supply',
    capHint: 'Empty = 10× the initial supply.',
    gasNote: 'Gas on this chain is ETH; the token is a separate ERC-20 contract.',
    contractsLead: 'OpenZeppelin contracts with Foundry tests and Slither analysis.',
    required: 'always',
    summary: 'Spec',
    files: (n) => `${n} files in the project`,
    create: 'Create in Vibe Code',
    creating: 'Creating the project…',
    createNote: 'Opens a new project and uses regular Vibe Code credits.',
    rules: ['Testnets only. Mainnet is blocked in code.', 'Your wallet signs. Vertal never stores keys.', 'Running a public network needs your own servers and test gas.'],
    fixFirst: 'Fix the highlighted fields to continue.',
    errors: { generic: "Couldn't reach Chain Studio right now.", project: "Couldn't create the new project.", session: 'Your session expired. Sign in again.' },
    tab: 'Chain',
    tabLead: 'Your network, wallet and contract deploys, signed by your own wallet.',
    status: 'Status',
    online: (b) => `Live · block ${b}`,
    offline: 'Offline. Start the network on your computer.',
    check: 'Check',
    rpc: 'RPC',
    explorer: 'Explorer',
    copy: 'Copy',
    copied: 'Copied',
    runLocal: 'To start',
    addMetaMask: 'Add to MetaMask',
    addedMetaMask: 'Network added to MetaMask.',
    noWallet: 'No wallet found in this browser.',
    nonEvm: "This stack doesn't use MetaMask. See the project README for the right wallet.",
    deployTitle: 'Contract deploy',
    deployLead: 'Every transaction is signed in your wallet. Only on your network or testnets.',
    deployBtn: 'Deploy',
    deploying: 'Deploying…',
    deployed: 'Contracts are live.',
    changed: (f) => `You changed ${f}. Build and deploy with Foundry (make deploy); the prebuilt bytecode only matches the default code.`,
    wrongNet: 'Switch your wallet to your network or a testnet.',
    stepSigning: 'sign in your wallet',
    stepPending: 'confirming',
    addresses: 'Addresses',
  },
  es: {
    title: 'Chain Studio',
    lead: 'Arma la ficha de tu red. Vibe Code genera el proyecto completo: configs oficiales, contratos probados, explorer, faucet y consola.',
    back: 'Vertal Chat',
    step: { stack: 'Tecnología', identity: 'Nombre y chain ID', token: 'Token', contracts: 'Contratos' },
    stacks: STACKS_ES,
    name: 'Nombre de la red',
    namePh: 'Ej.: Vertal Testnet',
    chainId: 'Chain ID',
    chainIdHint: 'Número único de la red. Lo comprobamos en vivo en la lista pública de redes.',
    chainIdTextHint: 'En Cosmos el chain-id es texto, con formato nombre-1.',
    paraIdHint: 'ParaId de la parachain, desde 2000.',
    checking: 'Comprobando…',
    free: 'Libre',
    taken: 'Ya en uso',
    unverified: 'No se pudo comprobar ahora',
    layer: 'Capa',
    settlement: 'Liquida en',
    l2: 'L2',
    l3: 'L3',
    tokenSymbol: 'Símbolo',
    tokenName: 'Nombre del token',
    supply: 'Oferta inicial',
    cap: 'Tope máximo',
    capHint: 'Vacío = 10× la oferta inicial.',
    gasNote: 'El gas de esta red es ETH; el token es un contrato ERC-20 aparte.',
    contractsLead: 'Contratos OpenZeppelin con pruebas Foundry y análisis de Slither.',
    required: 'siempre',
    summary: 'Ficha',
    files: (n) => `${n} archivos en el proyecto`,
    create: 'Crear en Vibe Code',
    creating: 'Creando el proyecto…',
    createNote: 'Abre un proyecto nuevo y usa los créditos normales de Vibe Code.',
    rules: ['Solo redes de prueba. Mainnet está bloqueada en el código.', 'Firma tu billetera. Vertal no guarda claves.', 'Correr la red pública requiere tus servidores y gas de prueba.'],
    fixFirst: 'Corrige lo marcado para seguir.',
    errors: { generic: 'No pude hablar con Chain Studio ahora.', project: 'No pude crear el proyecto nuevo.', session: 'Tu sesión expiró. Entra de nuevo.' },
    tab: 'Red',
    tabLead: 'Tu red, la billetera y el deploy de contratos, firmado por tu billetera.',
    status: 'Estado',
    online: (b) => `En línea · bloque ${b}`,
    offline: 'Fuera de línea. Levanta la red en tu computadora.',
    check: 'Comprobar',
    rpc: 'RPC',
    explorer: 'Explorer',
    copy: 'Copiar',
    copied: 'Copiado',
    runLocal: 'Para levantar',
    addMetaMask: 'Agregar a MetaMask',
    addedMetaMask: 'Red agregada a MetaMask.',
    noWallet: 'No hay billetera en este navegador.',
    nonEvm: 'Esta stack no usa MetaMask. Mira el README del proyecto para la billetera correcta.',
    deployTitle: 'Deploy de contratos',
    deployLead: 'Cada transacción se firma en tu billetera. Solo en tu red o en testnets.',
    deployBtn: 'Hacer deploy',
    deploying: 'Haciendo deploy…',
    deployed: 'Contratos en línea.',
    changed: (f) => `Cambiaste ${f}. Compila y haz el deploy con Foundry (make deploy); el bytecode listo solo vale para el código estándar.`,
    wrongNet: 'Cambia la billetera a tu red o a una testnet.',
    stepSigning: 'firma en la billetera',
    stepPending: 'confirmando',
    addresses: 'Direcciones',
  },
}
