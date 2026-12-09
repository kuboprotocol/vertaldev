/**
 * Documentação pública (SEO) do Vertal Trade AI: módulo de negociação não custodial dentro do Vertal Chat.
 * Inglês (x-default), português (Brasil) e espanhol. HTML estático com o texto inteiro, gerado no build por
 * vite-plugins/tradeAiDocs.ts (mesmo padrão de src/config/agentCommandsDocs.ts), e resumo na seção
 * "Vertal Trade AI" de src/pages/DocsPage.tsx.
 *
 * Honestidade: o módulo está em beta privado, só em testnet. O selo "Beta privado / em testes" é fixo
 * (não depende de flag de build: o botão do front pode estar ligado e o servidor ainda liberar só algumas contas).
 * Quando o módulo abrir para todas as contas, troque `status` aqui. Só documente como disponível o que está
 * ligado em produção; o resto fica em "Em breve". Nada de nomes de flags, chaves de configuração ou ids aqui.
 * Interruptor das páginas: VERTAL_TRADE_AI_SEO=false tira as páginas e as entradas do sitemap.
 */
export type TradeAiDocsLang = 'en' | 'pt-BR' | 'es'

export interface TradeAiDocsSection {
  id: string
  h2: string
  paragraphs?: string[]
  items?: string[]
}

export interface TradeAiDocsCopy {
  lang: TradeAiDocsLang
  ogLocale: string
  path: string
  title: string
  description: string
  h1: string
  lead: string
  status: string
  disclaimerShort: string
  intro: TradeAiDocsSection
  flow: { id: string; h2: string; intro: string; steps: Array<[string, string]> }
  security: TradeAiDocsSection
  networks: { id: string; h2: string; intro: string; head: [string, string, string]; rows: Array<[string, string, string]>; note: string }
  fees: TradeAiDocsSection
  costs: TradeAiDocsSection
  sections: TradeAiDocsSection[]
  soon: TradeAiDocsSection
  disclaimer: { id: string; h2: string; paragraphs: string[] }
  faqTitle: string
  faq: Array<{ q: string; a: string }>
  docsLink: string
  languages: string
  keywords: string[]
}

export const TRADE_AI_DOCS_PATHS: Record<TradeAiDocsLang, string> = {
  en: '/docs/trade-ai',
  'pt-BR': '/docs/trade-ai-cripto',
  es: '/es/docs/trade-ai-cripto',
}

const AGENTS_EN = [
  'Market: prices, order book, spread and liquidity.',
  'Sentiment: public market mood (Fear & Greed index).',
  'On-chain: public network data such as DEX volume and network fees.',
  'Strategy: reads the market regime (trending, mean-reverting or unclear) and writes the reasoning behind each signal.',
  'Backtest: tests every strategy on past data, with costs, before anything reaches you.',
  'Risk: sizes the trade, sets limits and can veto it.',
  'Execution: builds the transaction and finds the route. It never signs.',
  'Audit: records every step and keeps score of hits and misses, after costs.',
]
const AGENTS_PT = [
  'Mercado: preço, livro de ofertas, spread e liquidez.',
  'Sentimento: humor público do mercado (índice Medo & Ganância).',
  'On-chain: dados públicos da rede, como volume em DEX e custo de gás.',
  'Estratégia: lê o regime do mercado (tendência, reversão ou indefinido) e explica o motivo de cada sinal.',
  'Backtest: testa cada estratégia no passado, com custos, antes de qualquer coisa chegar até você.',
  'Risco: define o tamanho, aplica os limites e pode vetar a operação.',
  'Execução: monta a transação e escolhe a rota. Nunca assina.',
  'Auditoria: registra cada passo e mantém o placar de acertos e erros, já descontados os custos.',
]
const AGENTS_ES = [
  'Mercado: precio, libro de órdenes, spread y liquidez.',
  'Sentimiento: el ánimo público del mercado (índice Miedo y Codicia).',
  'On-chain: datos públicos de la red, como volumen en DEX y costo de gas.',
  'Estrategia: lee el régimen del mercado (tendencia, reversión o indefinido) y explica el motivo de cada señal.',
  'Backtest: prueba cada estrategia con datos pasados, con costos, antes de que algo llegue a ti.',
  'Riesgo: define el tamaño, aplica los límites y puede vetar la operación.',
  'Ejecución: arma la transacción y elige la ruta. Nunca firma.',
  'Auditoría: registra cada paso y lleva el marcador de aciertos y errores, ya descontados los costos.',
]

export const TRADE_AI_DOCS: TradeAiDocsCopy[] = [
  {
    lang: 'en',
    ogLocale: 'en_US',
    path: TRADE_AI_DOCS_PATHS.en,
    title: 'Vertal Trade AI: non-custodial crypto trading',
    description:
      'Vertal Trade AI: eight AI agents analyse, you approve every trade and sign it in your own wallet. Testnet only, private beta. Not investment advice.',
    h1: 'Vertal Trade AI',
    lead:
      'A trading module inside Vertal Chat. Eight specialised agents study the market and prepare a trade. You see every cost, approve it, and sign it in your own wallet. Vertal never holds your keys and the AI never signs.',
    status: 'Private beta, in testing. Not yet available to all accounts.',
    disclaimerShort:
      'Not investment advice. No returns are promised. Past and simulated results do not guarantee future results. Crypto assets are volatile and you can lose all the money you put in.',
    intro: {
      id: 'what-it-is',
      h2: 'What it is',
      paragraphs: [
        'Vertal Trade AI is non-custodial. Your funds stay in your wallet. Vertal never asks for, sees or stores your private key or seed phrase.',
        'It is semi-automatic. The agents do the analysis and build the transaction. You decide, you approve, and your wallet signs. An orchestrator coordinates eight agents, each with one job:',
      ],
      items: AGENTS_EN,
    },
    flow: {
      id: 'how-a-trade-works',
      h2: 'How a trade works',
      intro: 'Every trade goes through the same ten steps, on every network. Nothing skips a step.',
      steps: [
        ['Intent', 'You say what you want to do: asset, amount and network. A signal from the agents can also start a proposal, but it is only a proposal.'],
        ['Quote', 'The network adapter gets a real quote from the exchange or pool on that network.'],
        ['Analysis', 'The agents check the price against more than one source, the order book and the market regime.'],
        ['Risk', 'The Risk agent checks limits, slippage, spread, depth and source disagreement. It can stop the trade here.'],
        ['Simulation', 'The transaction is simulated before you can sign it. If the simulation fails, there is nothing to sign.'],
        ['Approval', 'You review every cost and confirm. A quote is valid for two minutes; if the price or the cost changes, you get a new quote.'],
        ['Signature in your wallet', 'Your wallet (MetaMask, Phantom, Solflare, Freighter or JoyID) shows the transaction and you sign it there.'],
        ['Broadcast', 'Your wallet or your browser sends the transaction to the network. Vertal servers never send it.'],
        ['Confirmation', 'Vertal reads the transaction from the network and checks it matches what you approved. If it does not match, it is marked as failed.'],
        ['Record', 'The result, the costs and every agent decision go into your history and the audit log.'],
      ],
    },
    security: {
      id: 'security',
      h2: 'Security',
      items: [
        'No seed phrases or private keys on our servers. Any message that looks like one is refused and logged.',
        'The AI never signs and never sends a transaction. Only you can, in your wallet.',
        'Your approval is required for every single trade. There is no auto-trading with real funds.',
        'Every transaction is simulated before you sign it.',
        'Anti-replay: each approval works once, and each transaction hash is accepted once.',
        'Limits per trade, per day and on the number of trades, plus a cap on slippage. Limits are checked again at approval.',
        'An emergency stop can pause all trading at once.',
        'An audit log keeps every step, every agent decision and every security event.',
        'Each account can only read its own data.',
      ],
    },
    networks: {
      id: 'wallets-and-networks',
      h2: 'Wallets and networks',
      intro: 'Each network has its own adapter. Today every network runs on testnet only. Mainnet is not available.',
      head: ['Network', 'Wallet', 'What happens today'],
      rows: [
        ['Solana Devnet', 'Phantom, Solflare', 'Jupiter only routes on mainnet, so it gives the reference price. In the private beta you can also make a real swap of test SOL for test USDC in an Orca devnet pool, signed in your wallet.'],
        ['Base Sepolia', 'MetaMask', 'Real swap of test tokens on Uniswap v3.'],
        ['Stellar Testnet', 'Freighter', 'Real swap on the Stellar testnet exchange.'],
        ['Boba Sepolia', 'MetaMask', 'No official exchange on this testnet. Reference price and a zero-value test transaction.'],
        ['Shibarium Puppynet', 'MetaMask', 'No official exchange on this testnet. Reference price and a zero-value test transaction.'],
        ['Nervos CKB Testnet', 'JoyID', 'Reference price and a test transfer to yourself. You send it from JoyID and paste the transaction hash.'],
      ],
      note: 'Testnet tokens have no real value. Mainnet and real money are not available, and will only open after legal review.',
    },
    fees: {
      id: 'fees',
      h2: 'Fees',
      items: [
        'Vertal fee: 0.10% of the value actually traded.',
        'No fee on trades that are cancelled, refused, expired or failed.',
        'On testnet, for private beta accounts, the 0.10% fee may be collected inside the same transaction you sign, in test tokens, which have no real value. You always see it before you approve.',
        'On mainnet the Vertal fee is off: no fee is collected there.',
        'Network fees (gas) and exchange or pool fees are separate. They go to the network and the exchange, not to Vertal.',
      ],
    },
    costs: {
      id: 'costs-before-approval',
      h2: 'What you see before you approve',
      items: [
        'Trade value',
        'Vertal fee',
        'Network fee (gas)',
        'Maximum slippage',
        'Exchange or pool fees',
        'Estimated amount you receive',
      ],
      paragraphs: ['If any of these change before you sign, you get a new quote and approve again.'],
    },
    sections: [
      {
        id: 'paper-trading',
        h2: 'Paper trading',
        paragraphs: [
          'Practise with a virtual balance of US$10,000, at real market prices. Every simulated trade pays the 0.10% fee, an estimated network fee and real slippage, so the numbers are not flattered. Everything is labelled as simulated.',
          'If the price sources disagree too much, or there is no source, the order does not run. The agents trade the virtual account only when you tap to run them, only on signals that passed the backtest gate, and they never touch a position you opened yourself.',
        ],
      },
      {
        id: 'backtest-lab',
        h2: 'Backtest Lab',
        paragraphs: [
          'Test strategies on real historical candles (1 hour, 4 hours or 1 day). Parameters are chosen on the first part of the data, and the result that counts is measured on the part the strategy never saw.',
          'Costs are charged on both sides of every trade. You see return, maximum drawdown, win rate, Sharpe ratio, number of trades and the equity curve, next to buy-and-hold, which also pays costs. You can make costs stricter, never cheaper.',
        ],
      },
      {
        id: 'robustness-gate',
        h2: 'The robustness gate',
        paragraphs: [
          'A strategy reaches you only if, on data it never saw and after fees and slippage, it beats simply buying and holding. It must also make money, trade enough times and stay within a drawdown limit. If no strategy passes, the screen says so: no signal.',
          'Price forecasts are shown only as labelled estimates, with their measured hit rate.',
        ],
      },
      {
        id: 'portfolio',
        h2: 'Portfolio and history',
        paragraphs: [
          'See your testnet balances, clearly marked as having no real value, and your simulated account with realised and unrealised profit and loss. The two are never added together. One history shows both, newest first, and you can export it to CSV.',
        ],
      },
      {
        id: 'alerts',
        h2: 'Alerts',
        paragraphs: [
          'Set alerts on price, market regime or risk (source disagreement, spread, Fear & Greed). Alerts only notify you. They never create, approve, sign or send a trade. New alerts show as a badge on the Trade AI button in Vertal Chat.',
        ],
      },
      {
        id: 'data-sources',
        h2: 'Where the data comes from',
        items: [
          'Prices: CoinGecko, checked against CoinMarketCap when available. If neither answers, DefiLlama and Kraken are used as a labelled backup. With one source only, Risk shows a warning.',
          'Candles, order book, spread and depth: Kraken.',
          'Quotes: Jupiter (Solana), Orca (Solana devnet swap), Uniswap v3 (Base), Stellar Horizon (Stellar).',
          'Reference prices and DEX volume: DefiLlama.',
          'Market mood: the Fear & Greed index from alternative.me.',
          'Network data: public network nodes (Solana throughput, Base gas price).',
          'Executed liquidations: OKX public data, with Hyperliquid for open interest and funding.',
          'Public sentiment: public Reddit pages and public previews of Telegram channels.',
          'On-chain flows: public Base and Solana nodes, Jupiter quotes and DexScreener.',
        ],
        paragraphs: [
          'When there is no real source for something, the screen says “unavailable”. Today that includes posts on X and news feeds that need paid keys, and any public source that refuses our servers at that moment. We do not fill gaps with made-up data.',
          'The AI analyst only puts numbers that were already measured into words. Text that promises returns or tells you to buy is discarded. Every analysis ends with “Not investment advice.”',
        ],
      },
      {
        id: 'new-in-beta',
        h2: 'New in the private beta',
        paragraphs: [
          'These tools are now available to private beta accounts. Like everything else here, they only analyse, simulate or prepare. None of them can approve, sign or send a trade.',
        ],
      },
      {
        id: 'verifiable-track-record',
        h2: 'Verifiable track record',
        paragraphs: [
          'Every simulated trade, and every testnet trade that was confirmed or failed, is added to a hash-chained history. Each entry carries the SHA-256 fingerprint of the one before it, so changing or deleting a past entry breaks the chain.',
          'You can export the history as JSON or CSV, and anyone can check it. These are records of the past, not a promise of future results.',
        ],
      },
      {
        id: 'robustness-lab',
        h2: 'Robustness Lab',
        paragraphs: [
          'It goes further than the Backtest Lab: walk-forward tests over several windows, across several assets and timeframes, parameter sensitivity, a Monte Carlo of the trades and a deflated Sharpe ratio that accounts for how many strategies were tried.',
          'The bar can only get stricter. Often the honest answer is that no strategy passes: no signal.',
        ],
      },
      {
        id: 'market-signals',
        h2: 'Liquidations, sentiment and on-chain flows',
        paragraphs: [
          'Executed liquidations: liquidations that already happened, grouped by price level, longs against shorts, with open interest and funding. They show the past, not a forecast.',
          'Public sentiment: a simple word-based score of public posts, with the source, time and link of each one. It is a rough measure and is labelled as such.',
          'On-chain flows: large stablecoin and ETH transfers on Base, movements of known exchange wallets on Solana, and real liquidity depth. Exchange wallet labels come from third parties and may be wrong.',
        ],
      },
      {
        id: 'trade-chat',
        h2: 'Trade Chat',
        paragraphs: [
          'Describe a trade in plain words, in Portuguese, English or Spanish, and get a draft. A draft is not a trade: nothing happens until you tap Create proposal. Then the trade goes through the usual risk check, simulation, your approval and your signature in your wallet.',
          'Requests for real money, leverage, short selling or automatic trading are refused.',
        ],
      },
      {
        id: 'guided-start',
        h2: 'Guided start, usage limits and phone layout',
        paragraphs: [
          'The first time you open Vertal Trade AI, a short guided introduction explains non-custody, approval, testnet and paper trading, risk, and where to get free test tokens from the official faucets of each network. You can skip it and open it again later.',
          'Each account has per-minute usage limits on every action, so a stuck page or a script cannot flood the service. If you hit one, wait a few seconds and try again. The Monitoring tab shows your own request counts, response times and errors, and which public data sources failed.',
          'On phones, the tabs stay at the top and scroll sideways, and buttons and fields are sized for touch.',
        ],
      },
      {
        id: 'analysis-and-risk',
        h2: 'Cited analysis, Lab v2, portfolio risk and agent ranking',
        paragraphs: [
          'AI analyst with sources: every number in the analysis is followed by the number of its source, like [1], and the list of sources with their public addresses is shown below the text. If the AI does not answer, you get an automatic text that is clearly labelled as automatic, never dressed up as AI.',
          'Lab v2: each strategy is tested window by window (walk-forward) and then on a final stretch of history it never saw, after fees and slippage, against simply holding the asset. It also has to clear a statistical bar. Most of the time the honest result is “no signal”.',
          'Portfolio risk: volatility, value at risk (VaR and CVaR), maximum drawdown, correlation between assets and concentration, measured on past prices for your simulated account and your testnet balances. It describes the past, not a forecast.',
          'Agent ranking: the simulated agents are ranked from the verifiable track record. An agent only gets a rank after enough closed trades; until then it is marked as a small sample.',
        ],
      },
      {
        id: 'solana-devnet-swap',
        h2: 'Real swap on Solana devnet and price sources with health',
        paragraphs: [
          'Solana devnet: a real swap of test SOL for test USDC in a public Orca pool on devnet. Vertal builds the transaction without any signature and shows the quote and a simulation; you sign it in your own wallet (Phantom or Solflare on devnet). Test tokens have no value.',
          'Price sources: price history comes from the public data of Binance, Kraken and Coinbase, with automatic fallback when one of them fails. The Monitoring tab shows whether each source is answering and how fast.',
        ],
      },
      {
        id: 'fee-receipts-and-networks',
        h2: 'Fee receipts and more test networks',
        paragraphs: [
          'Fee receipts: after a test trade, Vertal checks on the network itself that the 0.10% fee reached the Vertal wallet in that same transaction, and shows each receipt as verified, pending or with a problem. Only “verified” counts as received. A failed or cancelled trade pays no fee.',
          'More test networks: Polygon Amoy, Linea Sepolia, Celo Sepolia, Mantle Sepolia, Gnosis Chiado and Kaia Kairos, with MetaMask. On Kaia Kairos and Mantle Sepolia the swap is real, on a test DEX. On the other four there is no test DEX with liquidity, so you see a reference price and sign a zero-value test transaction to your own wallet. Testnet only; test tokens have no real value.',
          'For the Vertal team, a fee report per network and asset, with CSV export.',
        ],
      },
      {
        id: 'wallets-history-permissions',
        h2: 'Clear reasons, wallet guide, one history and token permissions',
        paragraphs: [
          'Clear reasons: when a proposal is refused, the Trade page says why in plain words, for example that your test wallet has no test tokens left to pay the network fee.',
          'Wallet guide: a step-by-step guide to link test wallets (Phantom or Solflare on devnet, MetaMask on Base Sepolia, Freighter), showing when you still need free test tokens for network fees, with links to the official faucets. Vertal never asks for your private key or seed phrase.',
          'Mantle Sepolia: the 0.10% fee now goes inside the same signed transaction there too, taken from what the swap returns.',
          'One history across every network, with the fee receipt status, CSV export and a check against the network itself.',
          'Token permissions: see which contracts your wallet allowed to spend your test tokens and withdraw that permission with a transaction you sign, with warnings for addresses on public scam lists.',
        ],
      },
      {
        id: 'polymarket',
        h2: 'Polymarket',
        paragraphs: [
          'Polymarket is not available in Vertal Trade AI. It is blocked in Brazil, the United States and other restricted countries, and Vertal will never suggest a way around that.',
        ],
      },
    ],
    soon: {
      id: 'coming-soon',
      h2: 'Coming soon',
      paragraphs: ['These are being built and tested. They are not available yet.'],
      items: [
        'Optional alert notifications by email, besides the badge in the app.',
        'Simulated agents that run on a schedule, on the virtual account only.',
      ],
    },
    disclaimer: {
      id: 'risk-disclaimer',
      h2: 'Important',
      paragraphs: [
        'Vertal Trade AI is a tool. It is not investment advice and it is not a recommendation to buy or sell anything.',
        'No returns are promised. Past, backtested and simulated results do not guarantee future results.',
        'Crypto assets are volatile and risky. You can lose all the money you put in. Only use money you can afford to lose, and make your own decisions.',
      ],
    },
    faqTitle: 'Questions',
    faq: [
      { q: 'Does Vertal hold my crypto or my keys?', a: 'No. Vertal Trade AI is non-custodial. Your funds stay in your wallet, and Vertal never asks for, sees or stores your private key or seed phrase.' },
      { q: 'Can the AI trade on its own?', a: 'No. The agents analyse and prepare the trade. Every trade needs your approval and your signature in your own wallet. The AI never signs.' },
      { q: 'How much does it cost?', a: 'A Vertal fee of 0.10% of the value actually traded, never on cancelled or failed trades. On testnet, private beta accounts may pay it in test tokens, which have no real value; on mainnet the fee is off.' },
      { q: 'Can I trade with real money?', a: 'Not yet. Today it runs only on testnets, where tokens have no real value. Mainnet will only open after legal review.' },
      { q: 'Who can use it?', a: 'It is in private beta, being tested, and not yet available to all accounts.' },
      { q: 'Does it promise returns?', a: 'No. It shows measured numbers, after costs, and only shows a strategy if it beat buy-and-hold on data it never saw. Past and simulated results do not guarantee future results.' },
      { q: 'Is Polymarket available?', a: 'No. Polymarket is blocked in Brazil, the United States and other restricted countries, and Vertal does not offer ways around that.' },
    ],
    docsLink: 'All docs',
    languages: 'Languages',
    keywords: ['Vertal Trade AI', 'non-custodial crypto trading', 'AI trading agents', 'crypto backtest', 'paper trading', 'testnet trading'],
  },
  {
    lang: 'pt-BR',
    ogLocale: 'pt_BR',
    path: TRADE_AI_DOCS_PATHS['pt-BR'],
    title: 'Vertal Trade AI: negociação cripto não custodial',
    description:
      'Vertal Trade AI: oito agentes de IA analisam, você aprova cada operação e assina na sua carteira. Só testnet, beta privado. Não é recomendação.',
    h1: 'Vertal Trade AI',
    lead:
      'Um módulo de negociação dentro do Vertal Chat. Oito agentes especializados estudam o mercado e preparam a operação. Você vê todos os custos, aprova e assina na sua própria carteira. A Vertal nunca guarda as suas chaves e a IA nunca assina.',
    status: 'Beta privado / em testes — ainda não disponível para todas as contas.',
    disclaimerShort:
      'Não é recomendação de investimento. Nenhum retorno é prometido. Resultados passados ou simulados não garantem resultados futuros. Criptoativos oscilam muito e você pode perder todo o valor aplicado.',
    intro: {
      id: 'o-que-e',
      h2: 'O que é',
      paragraphs: [
        'O Vertal Trade AI é não custodial. O seu dinheiro fica na sua carteira. A Vertal nunca pede, vê ou guarda a sua chave privada ou frase-semente.',
        'Ele é semiautomático. Os agentes fazem a análise e montam a transação. Você decide, aprova, e a sua carteira assina. Um orquestrador coordena oito agentes, cada um com uma função:',
      ],
      items: AGENTS_PT,
    },
    flow: {
      id: 'como-funciona-uma-operacao',
      h2: 'Como funciona uma operação',
      intro: 'Toda operação passa pelas mesmas dez etapas, em qualquer rede. Nenhuma etapa é pulada.',
      steps: [
        ['Intenção', 'Você diz o que quer fazer: ativo, valor e rede. Um sinal dos agentes também pode abrir uma proposta, mas é só uma proposta.'],
        ['Cotação', 'O adaptador da rede busca uma cotação real na corretora descentralizada ou no pool daquela rede.'],
        ['Análise', 'Os agentes conferem o preço em mais de uma fonte, o livro de ofertas e o regime do mercado.'],
        ['Risco', 'O agente de Risco confere limites, deslizamento, spread, profundidade e divergência entre fontes. Ele pode barrar a operação aqui.'],
        ['Simulação', 'A transação é simulada antes de você poder assinar. Se a simulação falha, não há nada para assinar.'],
        ['Aprovação', 'Você revisa todos os custos e confirma. A cotação vale dois minutos; se o preço ou o custo mudar, sai uma cotação nova.'],
        ['Assinatura na sua carteira', 'A sua carteira (MetaMask, Phantom, Solflare, Freighter ou JoyID) mostra a transação e você assina lá.'],
        ['Transmissão', 'A sua carteira ou o seu navegador envia a transação para a rede. Os servidores da Vertal nunca enviam.'],
        ['Confirmação', 'A Vertal lê a transação na rede e confere se ela é igual à que você aprovou. Se não for, ela é marcada como falha.'],
        ['Registro', 'O resultado, os custos e cada decisão dos agentes vão para o seu histórico e para o registro de auditoria.'],
      ],
    },
    security: {
      id: 'seguranca',
      h2: 'Segurança',
      items: [
        'Nenhuma frase-semente ou chave privada nos nossos servidores. Qualquer mensagem que pareça uma é recusada e registrada.',
        'A IA nunca assina e nunca envia transação. Só você pode, na sua carteira.',
        'A sua aprovação é exigida em toda operação, uma por uma. Não existe negociação automática com dinheiro.',
        'Toda transação é simulada antes de você assinar.',
        'Anti-replay: cada aprovação vale uma vez, e cada hash de transação é aceito uma vez.',
        'Limites por operação, por dia e de quantidade de operações, além de um teto de deslizamento. Os limites são conferidos de novo na aprovação.',
        'Um botão de emergência pode pausar toda a negociação de uma vez.',
        'O registro de auditoria guarda cada etapa, cada decisão dos agentes e cada evento de segurança.',
        'Cada conta só lê os próprios dados.',
      ],
    },
    networks: {
      id: 'carteiras-e-redes',
      h2: 'Carteiras e redes',
      intro: 'Cada rede tem um adaptador próprio. Hoje todas funcionam só em testnet. A mainnet não está disponível.',
      head: ['Rede', 'Carteira', 'O que acontece hoje'],
      rows: [
        ['Solana Devnet', 'Phantom, Solflare', 'A Jupiter só roteia na mainnet, então dá o preço de referência. No beta privado você também pode fazer uma troca real de SOL de teste por USDC de teste num pool da Orca na devnet, assinada na sua carteira.'],
        ['Base Sepolia', 'MetaMask', 'Troca real de tokens de teste na Uniswap v3.'],
        ['Stellar Testnet', 'Freighter', 'Troca real na corretora da testnet Stellar.'],
        ['Boba Sepolia', 'MetaMask', 'Sem corretora oficial nessa testnet. Preço de referência e transação de teste de valor zero.'],
        ['Shibarium Puppynet', 'MetaMask', 'Sem corretora oficial nessa testnet. Preço de referência e transação de teste de valor zero.'],
        ['Nervos CKB Testnet', 'JoyID', 'Preço de referência e transferência de teste para você mesmo. Você envia pela JoyID e cola o hash da transação.'],
      ],
      note: 'Tokens de testnet não têm valor real. Mainnet e dinheiro real não estão disponíveis e só serão abertos depois de revisão jurídica.',
    },
    fees: {
      id: 'taxas',
      h2: 'Taxas',
      items: [
        'Taxa da Vertal: 0,10% do valor efetivamente negociado.',
        'Sem taxa em operação cancelada, recusada, expirada ou que falhou.',
        'Na testnet, para contas do beta privado, a taxa de 0,10% pode ser cobrada dentro da mesma transação que você assina, em tokens de teste, que não têm valor real. Você sempre vê a taxa antes de aprovar.',
        'Na mainnet a taxa da Vertal está desligada: nada é cobrado lá.',
        'A taxa da rede (gás) e as taxas da corretora ou do pool são à parte. Vão para a rede e para a corretora, não para a Vertal.',
      ],
    },
    costs: {
      id: 'custos-antes-da-aprovacao',
      h2: 'O que você vê antes de aprovar',
      items: [
        'Valor da operação',
        'Taxa da Vertal',
        'Taxa da rede (gás)',
        'Deslizamento máximo',
        'Taxas da corretora ou do pool',
        'Estimativa do valor que você recebe',
      ],
      paragraphs: ['Se algum desses valores mudar antes da assinatura, sai uma cotação nova e você aprova de novo.'],
    },
    sections: [
      {
        id: 'paper-trading',
        h2: 'Paper trading (simulado)',
        paragraphs: [
          'Treine com um saldo virtual de US$ 10.000, com preços reais de mercado. Toda operação simulada paga a taxa de 0,10%, uma estimativa do gás e o deslizamento real, para os números não ficarem bonitos demais. Tudo aparece marcado como simulado.',
          'Se as fontes de preço discordarem demais, ou se não houver fonte, a ordem não roda. Os agentes só operam a conta virtual quando você toca para rodá-los, só com sinais que passaram na porta do backtest, e nunca mexem numa posição que você abriu.',
        ],
      },
      {
        id: 'backtest-lab',
        h2: 'Backtest Lab',
        paragraphs: [
          'Teste estratégias em velas históricas reais (1 hora, 4 horas ou 1 dia). Os parâmetros são escolhidos na primeira parte dos dados, e o resultado que vale é medido na parte que a estratégia nunca viu.',
          'Os custos entram nos dois lados de cada operação. Você vê retorno, queda máxima, taxa de acerto, índice de Sharpe, número de operações e a curva de capital, ao lado do comprar e segurar, que também paga custos. Dá para deixar os custos mais rígidos, nunca mais baratos.',
        ],
      },
      {
        id: 'porta-de-robustez',
        h2: 'A porta de robustez',
        paragraphs: [
          'Uma estratégia só chega até você se, em dados que ela nunca viu e depois de taxas e deslizamento, ganhar de simplesmente comprar e segurar. Ela também precisa dar lucro, operar o bastante e ficar dentro de um limite de queda. Se nenhuma passar, a tela diz isso: sem sinal.',
          'Previsão de preço só aparece como estimativa, com rótulo e com a taxa de acerto medida.',
        ],
      },
      {
        id: 'portfolio',
        h2: 'Portfólio e histórico',
        paragraphs: [
          'Veja os saldos de testnet, marcados como sem valor real, e a conta simulada com lucro e prejuízo realizados e não realizados. As duas nunca são somadas. Um histórico só mostra as duas, da mais recente para a mais antiga, e você pode exportar em CSV.',
        ],
      },
      {
        id: 'alertas',
        h2: 'Alertas',
        paragraphs: [
          'Crie alertas de preço, de regime do mercado ou de risco (divergência entre fontes, spread, Medo & Ganância). Alertas só avisam. Nunca criam, aprovam, assinam ou enviam uma operação. Os avisos novos aparecem como um número no botão Trade AI do Vertal Chat.',
        ],
      },
      {
        id: 'fontes-de-dados',
        h2: 'De onde vêm os dados',
        items: [
          'Preços: CoinGecko, conferida com a CoinMarketCap quando disponível. Se nenhuma responder, DefiLlama e Kraken entram como reserva, com rótulo. Com uma fonte só, o Risco mostra um aviso.',
          'Velas, livro de ofertas, spread e profundidade: Kraken.',
          'Cotações: Jupiter (Solana), Orca (troca na Solana devnet), Uniswap v3 (Base), Horizon (Stellar).',
          'Preços de referência e volume em DEX: DefiLlama.',
          'Humor do mercado: índice Medo & Ganância da alternative.me.',
          'Dados de rede: nós públicos das redes (vazão da Solana, preço do gás na Base).',
          'Liquidações executadas: dados públicos da OKX, com a Hyperliquid para contratos em aberto e financiamento.',
          'Sentimento público: páginas públicas do Reddit e prévias públicas de canais do Telegram.',
          'Fluxos on-chain: nós públicos da Base e da Solana, cotações da Jupiter e DexScreener.',
        ],
        paragraphs: [
          'Quando não existe fonte real para alguma coisa, a tela mostra “indisponível”. Hoje isso vale para publicações do X e feeds de notícias que exigem chave paga, e para qualquer fonte pública que recuse nossos servidores naquele momento. Não inventamos dado para tapar buraco.',
          'O analista de IA só coloca em palavras números que já foram medidos. Texto que promete retorno ou manda comprar é descartado. Toda análise termina com “Não é recomendação de investimento.”',
        ],
      },
      {
        id: 'novo-no-beta',
        h2: 'Novo no beta privado',
        paragraphs: [
          'Estas ferramentas já estão disponíveis para as contas do beta privado. Como todo o resto aqui, elas só analisam, simulam ou preparam. Nenhuma pode aprovar, assinar ou enviar uma operação.',
        ],
      },
      {
        id: 'historico-verificavel',
        h2: 'Histórico verificável',
        paragraphs: [
          'Cada operação simulada, e cada operação de testnet confirmada ou que falhou, entra em um histórico encadeado por hash. Cada registro leva a impressão digital SHA-256 do anterior, então alterar ou apagar um registro antigo quebra a corrente.',
          'Você pode exportar o histórico em JSON ou CSV, e qualquer pessoa pode conferir. São registros do passado, não promessa de resultado futuro.',
        ],
      },
      {
        id: 'laboratorio-de-robustez',
        h2: 'Laboratório de robustez',
        paragraphs: [
          'Vai além do Backtest Lab: testes walk-forward em várias janelas, em vários ativos e tempos gráficos, sensibilidade de parâmetros, Monte Carlo das operações e Sharpe deflacionado, que leva em conta quantas estratégias foram testadas.',
          'A régua só pode ficar mais rígida. Muitas vezes a resposta honesta é que nenhuma estratégia passa: sem sinal.',
        ],
      },
      {
        id: 'sinais-de-mercado',
        h2: 'Liquidações, sentimento e fluxos on-chain',
        paragraphs: [
          'Liquidações executadas: liquidações que já aconteceram, agrupadas por faixa de preço, compradas contra vendidas, com contratos em aberto e taxa de financiamento. Mostram o passado, não uma previsão.',
          'Sentimento público: uma nota simples, por palavras, de publicações públicas, com fonte, horário e link de cada uma. É uma medida grosseira e aparece rotulada assim.',
          'Fluxos on-chain: grandes transferências de stablecoin e ETH na Base, movimentos de carteiras conhecidas de corretoras na Solana e a profundidade real de liquidez. Os rótulos de carteira de corretora vêm de terceiros e podem estar errados.',
        ],
      },
      {
        id: 'trade-chat',
        h2: 'Trade Chat',
        paragraphs: [
          'Descreva uma operação em palavras simples, em português, inglês ou espanhol, e receba um rascunho. Rascunho não é operação: nada acontece até você tocar em Criar proposta. Aí a operação passa pela checagem de risco de sempre, pela simulação, pela sua aprovação e pela sua assinatura na carteira.',
          'Pedidos com dinheiro real, alavancagem, venda a descoberto ou operação automática são recusados.',
        ],
      },
      {
        id: 'primeiros-passos',
        h2: 'Primeiros passos, limites de uso e celular',
        paragraphs: [
          'Na primeira vez que você abre o Vertal Trade AI, uma introdução guiada e curta explica a não custódia, a aprovação, a testnet e a conta simulada, o risco e onde pegar tokens de teste grátis nos faucets oficiais de cada rede. Você pode pular e abrir de novo depois.',
          'Cada conta tem limites de uso por minuto em cada ação, para que uma página travada ou um script não sobrecarregue o serviço. Se chegar ao limite, espere alguns segundos e tente de novo. A aba Monitoramento mostra as suas próprias chamadas, tempos de resposta e erros, e quais fontes públicas de dados falharam.',
          'No celular, as abas ficam no topo e rolam para o lado, e botões e campos têm tamanho para o toque.',
        ],
      },
      {
        id: 'analise-e-risco',
        h2: 'Análise com fontes, Laboratório v2, risco da carteira e ranking dos agentes',
        paragraphs: [
          'Analista com fontes: cada número da análise vem com o número da fonte, como [1], e a lista de fontes com o endereço público aparece abaixo do texto. Se a IA não responder, aparece um texto automático com aviso claro de que é automático, nunca disfarçado de IA.',
          'Laboratório v2: cada estratégia é testada janela por janela (walk-forward) e depois num trecho final do histórico que ela nunca viu, já com taxas e slippage, contra simplesmente segurar o ativo. Ela ainda precisa passar numa régua estatística. Na maioria das vezes o resultado honesto é “sem sinal”.',
          'Risco da carteira: volatilidade, valor em risco (VaR e CVaR), queda máxima, correlação entre ativos e concentração, medidos com preços passados na sua conta simulada e nos seus saldos de testnet. Mostra o passado, não é previsão.',
          'Ranking dos agentes: os agentes simulados são ordenados pelo histórico verificável. Um agente só ganha posição depois de operações fechadas suficientes; antes disso aparece como amostra pequena.',
        ],
      },
      {
        id: 'troca-solana-devnet',
        h2: 'Troca real na Solana devnet e fontes de preço com saúde',
        paragraphs: [
          'Solana devnet: uma troca real de SOL de teste por USDC de teste num pool público da Orca na devnet. A Vertal monta a transação sem nenhuma assinatura e mostra a cotação e uma simulação; você assina na sua própria carteira (Phantom ou Solflare na devnet). Tokens de teste não valem nada.',
          'Fontes de preço: o histórico de preços vem dos dados públicos da Binance, da Kraken e da Coinbase, com troca automática quando uma delas falha. A aba Monitoramento mostra se cada fonte está respondendo e com que rapidez.',
        ],
      },
      {
        id: 'recibos-e-redes',
        h2: 'Recibos da taxa e mais redes de teste',
        paragraphs: [
          'Recibos da taxa: depois de uma operação de teste, a Vertal confere na própria rede que a taxa de 0,10% chegou à carteira da Vertal na mesma transação, e mostra cada recibo como verificado, pendente ou com problema. Só “verificado” conta como recebido. Operação que falhou ou foi cancelada não paga taxa.',
          'Mais redes de teste: Polygon Amoy, Linea Sepolia, Celo Sepolia, Mantle Sepolia, Gnosis Chiado e Kaia Kairos, com a MetaMask. Na Kaia Kairos e na Mantle Sepolia a troca é real, numa DEX de teste. Nas outras quatro não há DEX de teste com liquidez, então você vê um preço de referência e assina uma transação de teste de valor zero para a sua própria carteira. Só testnet; tokens de teste não têm valor real.',
          'Para a equipe da Vertal, um relatório de taxas por rede e ativo, com exportação em CSV.',
        ],
      },
      {
        id: 'carteiras-historico-permissoes',
        h2: 'Motivos claros, guia de carteiras, histórico único e permissões de tokens',
        paragraphs: [
          'Motivos claros: quando uma proposta é recusada, a página do Trade diz o porquê em palavras simples, por exemplo que a sua carteira de teste ficou sem token de teste para pagar a taxa da rede.',
          'Guia de carteiras: passo a passo para vincular as carteiras de teste (Phantom ou Solflare na devnet, MetaMask na Base Sepolia, Freighter), mostrando quando ainda falta token de teste grátis para a taxa da rede, com links para os faucets oficiais. A Vertal nunca pede a sua chave privada nem a frase de recuperação.',
          'Mantle Sepolia: a taxa de 0,10% agora também vai dentro da mesma transação assinada, tirada do que a troca devolve.',
          'Um histórico só para todas as redes, com o status do recibo da taxa, exportação em CSV e conferência na própria rede.',
          'Permissões de tokens: veja quais contratos a sua carteira autorizou a gastar os seus tokens de teste e tire essa permissão com uma transação que você assina, com aviso para endereços em listas públicas de golpe.',
        ],
      },
      {
        id: 'polymarket',
        h2: 'Polymarket',
        paragraphs: [
          'O Polymarket não está disponível no Vertal Trade AI. Ele é bloqueado no Brasil, nos Estados Unidos e em outros países com restrição, e a Vertal nunca vai sugerir um jeito de contornar isso.',
        ],
      },
    ],
    soon: {
      id: 'em-breve',
      h2: 'Em breve',
      paragraphs: ['Estes recursos estão em construção e em teste. Ainda não estão disponíveis.'],
      items: [
        'Avisos de alerta por e-mail, opcionais, além do número no app.',
        'Agentes simulados que rodam em horário agendado, só na conta virtual.',
      ],
    },
    disclaimer: {
      id: 'aviso-de-risco',
      h2: 'Importante',
      paragraphs: [
        'O Vertal Trade AI é uma ferramenta. Não é recomendação de investimento e não é indicação para comprar ou vender nada.',
        'Nenhum retorno é prometido. Resultados passados, de backtest ou simulados não garantem resultados futuros.',
        'Criptoativos são voláteis e arriscados. Você pode perder todo o valor aplicado. Use só dinheiro que pode perder e tome as suas próprias decisões.',
      ],
    },
    faqTitle: 'Perguntas',
    faq: [
      { q: 'A Vertal guarda as minhas criptos ou as minhas chaves?', a: 'Não. O Vertal Trade AI é não custodial. O seu dinheiro fica na sua carteira, e a Vertal nunca pede, vê ou guarda a sua chave privada ou frase-semente.' },
      { q: 'A IA negocia sozinha?', a: 'Não. Os agentes analisam e preparam a operação. Toda operação precisa da sua aprovação e da sua assinatura na sua própria carteira. A IA nunca assina.' },
      { q: 'Quanto custa?', a: 'Uma taxa da Vertal de 0,10% do valor efetivamente negociado, nunca em operação cancelada ou que falhou. Na testnet, contas do beta privado podem pagá-la em tokens de teste, que não têm valor real; na mainnet a taxa está desligada.' },
      { q: 'Dá para negociar com dinheiro real?', a: 'Ainda não. Hoje funciona só em testnets, onde os tokens não têm valor real. A mainnet só abre depois de revisão jurídica.' },
      { q: 'Quem pode usar?', a: 'Está em beta privado, em testes, e ainda não está disponível para todas as contas.' },
      { q: 'Promete retorno?', a: 'Não. Mostra números medidos, depois dos custos, e só mostra uma estratégia se ela ganhou do comprar e segurar em dados que nunca viu. Resultados passados ou simulados não garantem resultados futuros.' },
      { q: 'O Polymarket está disponível?', a: 'Não. O Polymarket é bloqueado no Brasil, nos Estados Unidos e em outros países com restrição, e a Vertal não oferece jeito de contornar isso.' },
    ],
    docsLink: 'Toda a documentação',
    languages: 'Idiomas',
    keywords: ['Vertal Trade AI', 'negociação cripto não custodial', 'agentes de IA para cripto', 'backtest cripto', 'paper trading', 'testnet'],
  },
  {
    lang: 'es',
    ogLocale: 'es_ES',
    path: TRADE_AI_DOCS_PATHS.es,
    title: 'Vertal Trade AI: trading cripto no custodial',
    description:
      'Vertal Trade AI: ocho agentes de IA analizan, tú apruebas cada operación y la firmas en tu billetera. Solo testnet, beta privada. No es asesoría.',
    h1: 'Vertal Trade AI',
    lead:
      'Un módulo de trading dentro de Vertal Chat. Ocho agentes especializados estudian el mercado y preparan la operación. Ves todos los costos, la apruebas y la firmas en tu propia billetera. Vertal nunca guarda tus claves y la IA nunca firma.',
    status: 'Beta privada / en pruebas — todavía no disponible para todas las cuentas.',
    disclaimerShort:
      'No es asesoría de inversión. No se promete ningún rendimiento. Los resultados pasados o simulados no garantizan resultados futuros. Los criptoactivos son volátiles y puedes perder todo lo que inviertas.',
    intro: {
      id: 'que-es',
      h2: 'Qué es',
      paragraphs: [
        'Vertal Trade AI es no custodial. Tus fondos se quedan en tu billetera. Vertal nunca pide, ve ni guarda tu clave privada o frase semilla.',
        'Es semiautomático. Los agentes hacen el análisis y arman la transacción. Tú decides, apruebas y tu billetera firma. Un orquestador coordina ocho agentes, cada uno con una función:',
      ],
      items: AGENTS_ES,
    },
    flow: {
      id: 'como-funciona-una-operacion',
      h2: 'Cómo funciona una operación',
      intro: 'Toda operación pasa por las mismas diez etapas, en cualquier red. Ninguna etapa se salta.',
      steps: [
        ['Intención', 'Dices qué quieres hacer: activo, monto y red. Una señal de los agentes también puede abrir una propuesta, pero es solo una propuesta.'],
        ['Cotización', 'El adaptador de la red obtiene una cotización real del exchange descentralizado o del pool de esa red.'],
        ['Análisis', 'Los agentes comparan el precio en más de una fuente, el libro de órdenes y el régimen del mercado.'],
        ['Riesgo', 'El agente de Riesgo revisa límites, deslizamiento, spread, profundidad y diferencias entre fuentes. Puede detener la operación aquí.'],
        ['Simulación', 'La transacción se simula antes de que puedas firmarla. Si la simulación falla, no hay nada que firmar.'],
        ['Aprobación', 'Revisas todos los costos y confirmas. La cotización vale dos minutos; si el precio o el costo cambian, recibes una nueva.'],
        ['Firma en tu billetera', 'Tu billetera (MetaMask, Phantom, Solflare, Freighter o JoyID) muestra la transacción y la firmas allí.'],
        ['Transmisión', 'Tu billetera o tu navegador envían la transacción a la red. Los servidores de Vertal nunca la envían.'],
        ['Confirmación', 'Vertal lee la transacción en la red y comprueba que coincide con lo que aprobaste. Si no coincide, se marca como fallida.'],
        ['Registro', 'El resultado, los costos y cada decisión de los agentes quedan en tu historial y en el registro de auditoría.'],
      ],
    },
    security: {
      id: 'seguridad',
      h2: 'Seguridad',
      items: [
        'Ninguna frase semilla ni clave privada en nuestros servidores. Cualquier mensaje que parezca una se rechaza y se registra.',
        'La IA nunca firma ni envía transacciones. Solo tú puedes, en tu billetera.',
        'Tu aprobación es obligatoria en cada operación, una por una. No hay trading automático con dinero.',
        'Toda transacción se simula antes de que la firmes.',
        'Anti-replay: cada aprobación sirve una sola vez y cada hash de transacción se acepta una sola vez.',
        'Límites por operación, por día y de cantidad de operaciones, además de un tope de deslizamiento. Los límites se vuelven a revisar al aprobar.',
        'Un botón de emergencia puede pausar todo el trading de una vez.',
        'El registro de auditoría guarda cada etapa, cada decisión de los agentes y cada evento de seguridad.',
        'Cada cuenta solo puede leer sus propios datos.',
      ],
    },
    networks: {
      id: 'billeteras-y-redes',
      h2: 'Billeteras y redes',
      intro: 'Cada red tiene su propio adaptador. Hoy todas funcionan solo en testnet. La mainnet no está disponible.',
      head: ['Red', 'Billetera', 'Qué pasa hoy'],
      rows: [
        ['Solana Devnet', 'Phantom, Solflare', 'Jupiter solo enruta en mainnet, así que da el precio de referencia. En la beta privada también puedes hacer un swap real de SOL de prueba por USDC de prueba en un pool de Orca en devnet, firmado en tu billetera.'],
        ['Base Sepolia', 'MetaMask', 'Intercambio real de tokens de prueba en Uniswap v3.'],
        ['Stellar Testnet', 'Freighter', 'Intercambio real en el exchange de la testnet de Stellar.'],
        ['Boba Sepolia', 'MetaMask', 'Sin exchange oficial en esta testnet. Precio de referencia y transacción de prueba de valor cero.'],
        ['Shibarium Puppynet', 'MetaMask', 'Sin exchange oficial en esta testnet. Precio de referencia y transacción de prueba de valor cero.'],
        ['Nervos CKB Testnet', 'JoyID', 'Precio de referencia y transferencia de prueba a ti mismo. La envías desde JoyID y pegas el hash de la transacción.'],
      ],
      note: 'Los tokens de testnet no tienen valor real. La mainnet y el dinero real no están disponibles y solo se abrirán tras una revisión legal.',
    },
    fees: {
      id: 'comisiones',
      h2: 'Comisiones',
      items: [
        'Comisión de Vertal: 0,10 % del valor efectivamente negociado.',
        'Sin comisión en operaciones canceladas, rechazadas, vencidas o fallidas.',
        'En testnet, para las cuentas de la beta privada, la comisión de 0,10 % puede cobrarse dentro de la misma transacción que firmas, en tokens de prueba, que no tienen valor real. Siempre la ves antes de aprobar.',
        'En mainnet la comisión de Vertal está desactivada: allí no se cobra nada.',
        'La comisión de red (gas) y las comisiones del exchange o del pool son aparte. Van a la red y al exchange, no a Vertal.',
      ],
    },
    costs: {
      id: 'costos-antes-de-aprobar',
      h2: 'Lo que ves antes de aprobar',
      items: [
        'Valor de la operación',
        'Comisión de Vertal',
        'Comisión de red (gas)',
        'Deslizamiento máximo',
        'Comisiones del exchange o del pool',
        'Monto estimado que recibes',
      ],
      paragraphs: ['Si alguno de estos valores cambia antes de firmar, recibes una nueva cotización y apruebas otra vez.'],
    },
    sections: [
      {
        id: 'paper-trading',
        h2: 'Paper trading (simulado)',
        paragraphs: [
          'Practica con un saldo virtual de US$10.000, a precios reales de mercado. Cada operación simulada paga la comisión de 0,10 %, una estimación del gas y el deslizamiento real, para que los números no se vean mejores de lo que son. Todo aparece marcado como simulado.',
          'Si las fuentes de precio difieren demasiado, o no hay fuente, la orden no se ejecuta. Los agentes operan la cuenta virtual solo cuando tú los activas, solo con señales que pasaron el filtro del backtest, y nunca tocan una posición que abriste tú.',
        ],
      },
      {
        id: 'backtest-lab',
        h2: 'Backtest Lab',
        paragraphs: [
          'Prueba estrategias con velas históricas reales (1 hora, 4 horas o 1 día). Los parámetros se eligen con la primera parte de los datos, y el resultado que cuenta se mide en la parte que la estrategia nunca vio.',
          'Los costos se cobran en ambos lados de cada operación. Ves rendimiento, caída máxima, tasa de acierto, ratio de Sharpe, número de operaciones y la curva de capital, junto a comprar y mantener, que también paga costos. Puedes endurecer los costos, nunca abaratarlos.',
        ],
      },
      {
        id: 'filtro-de-robustez',
        h2: 'El filtro de robustez',
        paragraphs: [
          'Una estrategia solo llega a ti si, con datos que nunca vio y después de comisiones y deslizamiento, le gana a simplemente comprar y mantener. También debe ganar dinero, operar lo suficiente y quedarse dentro de un límite de caída. Si ninguna pasa, la pantalla lo dice: sin señal.',
          'Las previsiones de precio solo aparecen como estimaciones, con etiqueta y con su tasa de acierto medida.',
        ],
      },
      {
        id: 'portafolio',
        h2: 'Portafolio e historial',
        paragraphs: [
          'Ve tus saldos de testnet, marcados como sin valor real, y tu cuenta simulada con ganancias y pérdidas realizadas y no realizadas. Las dos nunca se suman. Un solo historial muestra ambas, de la más reciente a la más antigua, y puedes exportarlo a CSV.',
        ],
      },
      {
        id: 'alertas',
        h2: 'Alertas',
        paragraphs: [
          'Crea alertas de precio, de régimen del mercado o de riesgo (diferencias entre fuentes, spread, Miedo y Codicia). Las alertas solo avisan. Nunca crean, aprueban, firman ni envían una operación. Los avisos nuevos aparecen como un número en el botón Trade AI de Vertal Chat.',
        ],
      },
      {
        id: 'fuentes-de-datos',
        h2: 'De dónde vienen los datos',
        items: [
          'Precios: CoinGecko, comparado con CoinMarketCap cuando está disponible. Si ninguno responde, DefiLlama y Kraken se usan como respaldo, con etiqueta. Con una sola fuente, Riesgo muestra un aviso.',
          'Velas, libro de órdenes, spread y profundidad: Kraken.',
          'Cotizaciones: Jupiter (Solana), Orca (swap en Solana devnet), Uniswap v3 (Base), Horizon (Stellar).',
          'Precios de referencia y volumen en DEX: DefiLlama.',
          'Ánimo del mercado: índice Miedo y Codicia de alternative.me.',
          'Datos de red: nodos públicos de las redes (rendimiento de Solana, precio del gas en Base).',
          'Liquidaciones ejecutadas: datos públicos de OKX, con Hyperliquid para interés abierto y financiación.',
          'Sentimiento público: páginas públicas de Reddit y vistas previas públicas de canales de Telegram.',
          'Flujos on-chain: nodos públicos de Base y Solana, cotizaciones de Jupiter y DexScreener.',
        ],
        paragraphs: [
          'Cuando no hay una fuente real para algo, la pantalla muestra “no disponible”. Hoy eso incluye las publicaciones de X y los feeds de noticias que requieren claves de pago, y cualquier fuente pública que rechace nuestros servidores en ese momento. No inventamos datos para llenar huecos.',
          'El analista de IA solo pone en palabras números que ya se midieron. Un texto que promete rendimientos o te dice que compres se descarta. Cada análisis termina con “No es asesoría de inversión.”',
        ],
      },
      {
        id: 'nuevo-en-la-beta',
        h2: 'Nuevo en la beta privada',
        paragraphs: [
          'Estas herramientas ya están disponibles para las cuentas de la beta privada. Como todo lo demás aquí, solo analizan, simulan o preparan. Ninguna puede aprobar, firmar ni enviar una operación.',
        ],
      },
      {
        id: 'historial-verificable',
        h2: 'Historial verificable',
        paragraphs: [
          'Cada operación simulada, y cada operación de testnet confirmada o fallida, entra en un historial encadenado por hash. Cada registro lleva la huella SHA-256 del anterior, así que cambiar o borrar un registro pasado rompe la cadena.',
          'Puedes exportar el historial en JSON o CSV, y cualquiera puede comprobarlo. Son registros del pasado, no una promesa de resultados futuros.',
        ],
      },
      {
        id: 'laboratorio-de-robustez',
        h2: 'Laboratorio de robustez',
        paragraphs: [
          'Va más allá del Backtest Lab: pruebas walk-forward en varias ventanas, en varios activos y temporalidades, sensibilidad de parámetros, Monte Carlo de las operaciones y Sharpe deflactado, que tiene en cuenta cuántas estrategias se probaron.',
          'El listón solo puede subir. Muchas veces la respuesta honesta es que ninguna estrategia pasa: sin señal.',
        ],
      },
      {
        id: 'senales-de-mercado',
        h2: 'Liquidaciones, sentimiento y flujos on-chain',
        paragraphs: [
          'Liquidaciones ejecutadas: liquidaciones que ya ocurrieron, agrupadas por nivel de precio, largos contra cortos, con interés abierto y financiación. Muestran el pasado, no un pronóstico.',
          'Sentimiento público: una puntuación simple, por palabras, de publicaciones públicas, con la fuente, la hora y el enlace de cada una. Es una medida aproximada y aparece etiquetada así.',
          'Flujos on-chain: grandes transferencias de stablecoins y ETH en Base, movimientos de billeteras conocidas de exchanges en Solana y la profundidad real de liquidez. Las etiquetas de billeteras de exchanges vienen de terceros y pueden estar mal.',
        ],
      },
      {
        id: 'trade-chat',
        h2: 'Trade Chat',
        paragraphs: [
          'Describe una operación con palabras sencillas, en portugués, inglés o español, y recibe un borrador. Un borrador no es una operación: no pasa nada hasta que tocas Crear propuesta. Entonces la operación pasa por la revisión de riesgo de siempre, la simulación, tu aprobación y tu firma en la billetera.',
          'Se rechazan las solicitudes con dinero real, apalancamiento, ventas en corto u operaciones automáticas.',
        ],
      },
      {
        id: 'primeros-pasos',
        h2: 'Primeros pasos, límites de uso y móvil',
        paragraphs: [
          'La primera vez que abres Vertal Trade AI, una introducción guiada y breve explica la no custodia, la aprobación, la testnet y la cuenta simulada, el riesgo y dónde conseguir tokens de prueba gratis en los faucets oficiales de cada red. Puedes saltarla y abrirla de nuevo más tarde.',
          'Cada cuenta tiene límites de uso por minuto en cada acción, para que una página trabada o un script no sobrecargue el servicio. Si llegas al límite, espera unos segundos y vuelve a intentarlo. La pestaña Monitoreo muestra tus propias llamadas, tiempos de respuesta y errores, y qué fuentes públicas de datos fallaron.',
          'En el móvil, las pestañas quedan arriba y se desplazan hacia el lado, y los botones y campos tienen tamaño para el toque.',
        ],
      },
      {
        id: 'analisis-y-riesgo',
        h2: 'Análisis con fuentes, Laboratorio v2, riesgo de la cartera y ranking de los agentes',
        paragraphs: [
          'Analista con fuentes: cada número del análisis lleva el número de su fuente, como [1], y la lista de fuentes con su dirección pública aparece debajo del texto. Si la IA no responde, aparece un texto automático con un aviso claro de que es automático, nunca disfrazado de IA.',
          'Laboratorio v2: cada estrategia se prueba ventana por ventana (walk-forward) y después en un tramo final del historial que nunca vio, ya con comisiones y slippage, contra simplemente mantener el activo. Además tiene que pasar una vara estadística. Casi siempre el resultado honesto es “sin señal”.',
          'Riesgo de la cartera: volatilidad, valor en riesgo (VaR y CVaR), caída máxima, correlación entre activos y concentración, medidos con precios pasados en tu cuenta simulada y en tus saldos de testnet. Muestra el pasado, no es un pronóstico.',
          'Ranking de los agentes: los agentes simulados se ordenan según el historial verificable. Un agente solo obtiene posición después de suficientes operaciones cerradas; antes aparece como muestra pequeña.',
        ],
      },
      {
        id: 'swap-solana-devnet',
        h2: 'Swap real en Solana devnet y fuentes de precio con salud',
        paragraphs: [
          'Solana devnet: un swap real de SOL de prueba por USDC de prueba en un pool público de Orca en devnet. Vertal arma la transacción sin ninguna firma y muestra la cotización y una simulación; tú la firmas en tu propia billetera (Phantom o Solflare en devnet). Los tokens de prueba no valen nada.',
          'Fuentes de precio: el historial de precios viene de los datos públicos de Binance, Kraken y Coinbase, con cambio automático cuando una falla. La pestaña Monitoreo muestra si cada fuente responde y con qué rapidez.',
        ],
      },
      {
        id: 'recibos-y-redes',
        h2: 'Recibos de la comisión y más redes de prueba',
        paragraphs: [
          'Recibos de la comisión: después de una operación de prueba, Vertal comprueba en la propia red que la comisión de 0,10 % llegó a la billetera de Vertal en la misma transacción, y muestra cada recibo como verificado, pendiente o con problema. Solo “verificado” cuenta como recibido. Una operación que falló o se canceló no paga comisión.',
          'Más redes de prueba: Polygon Amoy, Linea Sepolia, Celo Sepolia, Mantle Sepolia, Gnosis Chiado y Kaia Kairos, con MetaMask. En Kaia Kairos y Mantle Sepolia el swap es real, en un DEX de prueba. En las otras cuatro no hay DEX de prueba con liquidez, así que ves un precio de referencia y firmas una transacción de prueba de valor cero a tu propia billetera. Solo testnet; los tokens de prueba no tienen valor real.',
          'Para el equipo de Vertal, un informe de comisiones por red y activo, con exportación a CSV.',
        ],
      },
      {
        id: 'billeteras-historial-permisos',
        h2: 'Motivos claros, guía de billeteras, historial único y permisos de tokens',
        paragraphs: [
          'Motivos claros: cuando una propuesta es rechazada, la página de Trade dice por qué en palabras simples, por ejemplo que tu billetera de prueba se quedó sin tokens de prueba para pagar la comisión de la red.',
          'Guía de billeteras: paso a paso para vincular las billeteras de prueba (Phantom o Solflare en devnet, MetaMask en Base Sepolia, Freighter), que muestra cuándo todavía faltan tokens de prueba gratis para la comisión de la red, con enlaces a los faucets oficiales. Vertal nunca pide tu clave privada ni tu frase de recuperación.',
          'Mantle Sepolia: la comisión de 0,10 % ahora también va dentro de la misma transacción firmada, tomada de lo que devuelve el swap.',
          'Un solo historial para todas las redes, con el estado del recibo de la comisión, exportación a CSV y verificación en la propia red.',
          'Permisos de tokens: mira qué contratos autorizó tu billetera a gastar tus tokens de prueba y quita ese permiso con una transacción que tú firmas, con avisos para direcciones en listas públicas de estafas.',
        ],
      },
      {
        id: 'polymarket',
        h2: 'Polymarket',
        paragraphs: [
          'Polymarket no está disponible en Vertal Trade AI. Está bloqueado en Brasil, Estados Unidos y otros países con restricciones, y Vertal nunca sugerirá una forma de evitarlo.',
        ],
      },
    ],
    soon: {
      id: 'proximamente',
      h2: 'Próximamente',
      paragraphs: ['Estas funciones están en desarrollo y en pruebas. Todavía no están disponibles.'],
      items: [
        'Avisos de alertas por correo electrónico, opcionales, además del número en la app.',
        'Agentes simulados que funcionan en un horario programado, solo en la cuenta virtual.',
      ],
    },
    disclaimer: {
      id: 'aviso-de-riesgo',
      h2: 'Importante',
      paragraphs: [
        'Vertal Trade AI es una herramienta. No es asesoría de inversión ni una recomendación para comprar o vender nada.',
        'No se promete ningún rendimiento. Los resultados pasados, de backtest o simulados no garantizan resultados futuros.',
        'Los criptoactivos son volátiles y riesgosos. Puedes perder todo lo que inviertas. Usa solo dinero que puedas perder y toma tus propias decisiones.',
      ],
    },
    faqTitle: 'Preguntas',
    faq: [
      { q: '¿Vertal guarda mis criptos o mis claves?', a: 'No. Vertal Trade AI es no custodial. Tus fondos se quedan en tu billetera y Vertal nunca pide, ve ni guarda tu clave privada o frase semilla.' },
      { q: '¿La IA opera sola?', a: 'No. Los agentes analizan y preparan la operación. Cada operación necesita tu aprobación y tu firma en tu propia billetera. La IA nunca firma.' },
      { q: '¿Cuánto cuesta?', a: 'Una comisión de Vertal de 0,10 % del valor efectivamente negociado, nunca en operaciones canceladas o fallidas. En testnet, las cuentas de la beta privada pueden pagarla en tokens de prueba, que no tienen valor real; en mainnet la comisión está desactivada.' },
      { q: '¿Puedo operar con dinero real?', a: 'Todavía no. Hoy funciona solo en testnets, donde los tokens no tienen valor real. La mainnet solo se abrirá tras una revisión legal.' },
      { q: '¿Quién puede usarlo?', a: 'Está en beta privada, en pruebas, y todavía no está disponible para todas las cuentas.' },
      { q: '¿Promete rendimientos?', a: 'No. Muestra números medidos, después de costos, y solo muestra una estrategia si le ganó a comprar y mantener con datos que nunca vio. Los resultados pasados o simulados no garantizan resultados futuros.' },
      { q: '¿Polymarket está disponible?', a: 'No. Polymarket está bloqueado en Brasil, Estados Unidos y otros países con restricciones, y Vertal no ofrece formas de evitarlo.' },
    ],
    docsLink: 'Toda la documentación',
    languages: 'Idiomas',
    keywords: ['Vertal Trade AI', 'trading cripto no custodial', 'agentes de IA para cripto', 'backtest cripto', 'paper trading', 'testnet'],
  },
]

/** Páginas publicadas no build? (padrão sim). VERTAL_TRADE_AI_SEO=false tira páginas e sitemap. */
export function isTradeAiSeoEnabled(env: Record<string, string | undefined> = typeof process !== 'undefined' ? process.env : {}): boolean {
  return String(env.VERTAL_TRADE_AI_SEO ?? '').trim().toLowerCase() !== 'false'
}
