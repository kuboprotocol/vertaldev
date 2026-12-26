// Textos do Vertal Trade AI em pt-BR, en e es (mesmas chaves nos três; teste confere).
export type TradeLang = 'pt' | 'en' | 'es'
export function tradeLang(l: string | null | undefined): TradeLang {
  const s = String(l ?? '').toLowerCase()
  return s.startsWith('es') ? 'es' : s.startsWith('en') ? 'en' : 'pt'
}

const pt = {
  title: 'Vertal Trade AI',
  subtitle: 'Carteira não custodial com agentes. Você aprova e assina cada operação.',
  testnet: 'Testnet',
  tabs: { wallet: 'Carteira', dashboard: 'Painel', chat: 'Chat Trader', agents: 'Agentes', approvals: 'Aprovações', history: 'Histórico', fees: 'Taxas', networks: 'Redes', security: 'Segurança' },
  wallet: {
    balances: 'Saldos', assets: 'Ativos', connect: 'Conectar wallet', connected: 'Conectada', disconnect: 'Desconectar',
    phantom: 'Phantom', solflare: 'Solflare', metamask: 'MetaMask', none: 'Nenhuma carteira conectada nesta rede.',
    noWallet: 'Nenhuma carteira Solana encontrada neste navegador. Instale a Phantom ou a Solflare.',
    noMetaMask: 'MetaMask não encontrada neste navegador.',
    custody: 'A Vertal nunca vê sua chave nem sua frase-semente. Conectar só prova que a carteira é sua.',
  },
  trade: { buy: 'Comprar', sell: 'Vender', amount: 'Quantidade', asset: 'Ativo', network: 'Rede', slippage: 'Deslizamento máx.', quote: 'Cotar', paying: 'Você paga', receiving: 'Você recebe (estimado)' },
  costs: { title: 'Antes de aprovar', value: 'Valor da operação', fee: 'Taxa Vertal (0,10%)', feeNotCollected: 'calculada, não cobrada na testnet', feeCharged: 'cobrada nesta transação', feeNotCharged: 'não cobrada', feeReasons: { collection_flag_off: 'cobrança desligada', user_not_allowed: 'cobrança não ligada para esta conta', mainnet_never: 'nunca cobrada na mainnet nesta fase', no_recipient: 'sem carteira de taxa nesta rede', invalid_recipient: 'carteira de taxa inválida nesta rede', chain_not_in_trade_ai: 'rede fora do Trade AI', fee_leg_not_implemented: 'taxa desta rede ainda não implementada', zero_value_test_tx: 'transação de teste sem valor', fee_rounds_to_zero: 'valor pequeno demais (taxa arredonda para zero)', recipient_not_activated: 'carteira de taxa ainda não ativada nesta rede', recipient_check_failed: 'não foi possível conferir a carteira de taxa', recipient_is_owner: 'a carteira de taxa é a sua própria', recipient_no_trustline: 'carteira de taxa sem linha de confiança para este ativo', fee_leg_not_supported: 'esta rede não leva a taxa na transação', default: 'calculada, não cobrada' }, gas: 'Gás estimado', slippage: 'Deslizamento', external: 'Custos externos (DEX)', received: 'Estimativa a receber', total: 'Custo total' },
  approve: { cta: 'Aprovar e assinar na carteira', cancel: 'Cancelar', confirmText: 'Confirmo que revisei os valores. Nada é enviado sem a minha assinatura.', signing: 'Aguardando a sua assinatura…', submitted: 'Enviada. Aguardando confirmação da rede…', confirmed: 'Confirmada', failed: 'Falhou (sem taxa)', rejected: 'Recusada pelo Risco', expired: 'Cotação vencida — cote de novo', pendingNone: 'Nenhuma aprovação pendente.' },
  dashboard: { chart: 'Gráfico', snapshot: 'Mercado agora', screener: 'Screener', book: 'Livro de ofertas', depth: 'Profundidade ±1%', spread: 'Spread', sentiment: 'Sentimento', liquidations: 'Mapa de liquidações', unavailable: 'Indisponível — sem fonte real configurada', divergence: 'Divergência CoinGecko × CoinMarketCap', sources: 'Fontes', estimate: 'Estimativa (não é previsão)', hitRate: 'acerto medido no histórico', regime: 'Regime', ladder: 'Escada de estratégias', tape: 'Registro dos agentes' },
  agents: { run: 'Rodar agentes', running: 'Analisando…', signals: 'Sinais aprovados no backtest', noSignal: 'Nenhuma estratégia bateu o buy-and-hold depois dos custos fora da amostra. Sem sinal — e isso é uma resposta honesta.', oos: 'Fora da amostra', bh: 'Buy-and-hold', dd: 'Drawdown máx.', win: 'Acerto', sharpe: 'Sharpe', trades: 'Operações', edge: 'Vantagem após custos', thesis: 'Tese', size: 'Tamanho sugerido (¼ Kelly, teto 2%)', propose: 'Levar para aprovação' },
  history: { empty: 'Sem operações ainda.', when: 'Quando', state: 'Estado', tx: 'Transação' },
  fees: { title: 'Taxas registradas', note: 'A taxa de 0,10% incide só sobre o valor efetivamente negociado e confirmado. Operações canceladas ou que falharam não pagam taxa. Na testnet, a taxa só é cobrada quando a cobrança está ligada para a sua conta — como uma parte da mesma transação que você assina.' },
  networks: { phase1: 'Fase 1', phase2: 'Fase 2 (cada rede com o próprio interruptor)', on: 'Ligada', off: 'Desligada' },
  security: { title: 'Configurações de segurança', limits: 'Limites por usuário', perTrade: 'Por operação', daily: 'Por dia', count: 'Operações por dia', kill: 'Botão de emergência', killOn: 'ATIVO — nenhuma operação nova', killOff: 'Desligado', mainnet: 'Mainnet', mainnetOff: 'Bloqueada (precisa de validação jurídica)', seed: 'Nunca cole frase-semente ou chave privada. O sistema recusa automaticamente.' },
  chat: { placeholder: 'Ex.: compre 0.1 SOL de USDC na devnet', send: 'Enviar', notUnderstood: 'Não entendi. Tente: "compre 0.1 SOL de USDC" ou "buy 0.01 ETH of USDC on base".', hint: 'A IA monta a proposta; você revisa os custos e assina. A IA nunca assina.' },
  p2: {
    freighter: 'Freighter', joyid: 'JoyID', noFreighter: 'Freighter não encontrada neste navegador (ou recusou o acesso).', wrongNetwork: 'Na Freighter, troque para a rede Testnet e tente de novo.',
    ckbAddress: 'Seu endereço CKB da testnet (ckt1...)', ckbLink: 'Vincular endereço', ckbOpenJoyid: 'Abrir JoyID testnet',
    ckbManualTitle: 'Transferência de teste na JoyID', ckbManualSteps: 'Na JoyID (testnet), envie exatamente {amount} CKB para o SEU próprio endereço abaixo. O CKB volta para você; só a taxa da rede é gasta. Depois cole aqui o hash da transação.',
    pasteHash: 'Hash da transação (0x...)', sendHash: 'Conferir na rede',
    testTxNote: 'Não há DEX oficial nesta testnet: o preço é só referência (CoinGecko) e a transação assinada é um teste de valor zero para a sua própria carteira — nenhuma troca acontece.',
    stellarNote: 'Troca real na SDEX da testnet Stellar (path payment). O hash da transação já foi calculado antes da assinatura: só vale se for idêntico.',
    ckbNote: 'Sem DEX na testnet CKB: preço de referência (CoinGecko) e transferência de teste para você mesmo, feita por você na JoyID.',
    execution: { dex_swap: 'troca real na testnet', reference_memo: 'memo de teste (devnet)', path_payment: 'troca real (SDEX testnet)', test_tx: 'tx de teste, sem DEX', manual_test_tx: 'transferência de teste manual' },
    analyst: 'Análise da IA', analystDet: 'texto automático (sem IA)', fearGreed: 'Medo & Ganância', dexVolume: 'Volume de DEX 24h',
  },
  disclaimer: 'Não é recomendação de investimento. Resultados passados, inclusive em backtest, não garantem resultados futuros.',
  errors: { chain_not_enabled: 'Rede desligada.', invalid_address: 'Endereço inválido para esta rede.', ckb_min_61: 'Mínimo de 61 CKB (capacidade mínima de uma célula).', insufficient_balance: 'Saldo insuficiente na testnet.', insufficient_reserve: 'Saldo abaixo da reserva mínima da Stellar.', account_not_found: 'Conta não existe na testnet (financie pelo Friendbot).', tx_does_not_match_approved: 'A transação na rede não é a aprovada.', wrong_network: 'Rede errada.', generic: 'Algo deu errado. Tente de novo.', migration_pending: 'Banco ainda não preparado (migração pendente).', wallet_not_connected: 'Conecte uma carteira nesta rede primeiro.', kill_switch_on: 'Operações pausadas pelo botão de emergência.', mainnet_blocked: 'Mainnet bloqueada nesta fase.', secret_material_refused: 'Recusado: parecia frase-semente ou chave privada.', price_unavailable: 'Preço indisponível agora.', no_liquidity: 'Sem liquidez para essa troca na testnet.', no_route: 'Sem rota de cotação agora.', quote_expired_requote: 'A cotação venceu. Cote de novo.', daily_limit_reached: 'Limite diário atingido.' } as Record<string, string>,
}

type Dict = typeof pt

const en: Dict = {
  title: 'Vertal Trade AI',
  subtitle: 'Non-custodial wallet with agents. You approve and sign every trade.',
  testnet: 'Testnet',
  tabs: { wallet: 'Wallet', dashboard: 'Dashboard', chat: 'Trade Chat', agents: 'Agents', approvals: 'Approvals', history: 'History', fees: 'Fees', networks: 'Networks', security: 'Security' },
  wallet: {
    balances: 'Balances', assets: 'Assets', connect: 'Connect wallet', connected: 'Connected', disconnect: 'Disconnect',
    phantom: 'Phantom', solflare: 'Solflare', metamask: 'MetaMask', none: 'No wallet connected on this network.',
    noWallet: 'No Solana wallet found in this browser. Install Phantom or Solflare.',
    noMetaMask: 'MetaMask not found in this browser.',
    custody: 'Vertal never sees your key or seed phrase. Connecting only proves the wallet is yours.',
  },
  trade: { buy: 'Buy', sell: 'Sell', amount: 'Amount', asset: 'Asset', network: 'Network', slippage: 'Max slippage', quote: 'Get quote', paying: 'You pay', receiving: 'You receive (estimated)' },
  costs: { title: 'Before you approve', value: 'Trade value', fee: 'Vertal fee (0.10%)', feeNotCollected: 'calculated, not charged on testnet', feeCharged: 'charged in this transaction', feeNotCharged: 'not charged', feeReasons: { collection_flag_off: 'collection is off', user_not_allowed: 'collection not enabled for this account', mainnet_never: 'never charged on mainnet in this phase', no_recipient: 'no fee wallet on this network', invalid_recipient: 'invalid fee wallet on this network', chain_not_in_trade_ai: 'network not in Trade AI', fee_leg_not_implemented: 'fee for this network not implemented yet', zero_value_test_tx: 'zero-value test transaction', fee_rounds_to_zero: 'amount too small (fee rounds to zero)', recipient_not_activated: 'fee wallet not activated on this network yet', recipient_check_failed: 'could not check the fee wallet', recipient_is_owner: 'the fee wallet is your own', recipient_no_trustline: 'fee wallet has no trustline for this asset', fee_leg_not_supported: 'this network does not carry the fee in the transaction', default: 'calculated, not charged' }, gas: 'Estimated gas', slippage: 'Slippage', external: 'External costs (DEX)', received: 'Estimated to receive', total: 'Total cost' },
  approve: { cta: 'Approve and sign in wallet', cancel: 'Cancel', confirmText: 'I reviewed the amounts. Nothing is sent without my signature.', signing: 'Waiting for your signature…', submitted: 'Sent. Waiting for network confirmation…', confirmed: 'Confirmed', failed: 'Failed (no fee)', rejected: 'Rejected by Risk', expired: 'Quote expired — get a new one', pendingNone: 'No pending approvals.' },
  dashboard: { chart: 'Chart', snapshot: 'Market now', screener: 'Screener', book: 'Order book', depth: 'Depth ±1%', spread: 'Spread', sentiment: 'Sentiment', liquidations: 'Liquidation heatmap', unavailable: 'Unavailable — no real source configured', divergence: 'CoinGecko × CoinMarketCap divergence', sources: 'Sources', estimate: 'Estimate (not a forecast)', hitRate: 'hit rate measured on history', regime: 'Regime', ladder: 'Strategy ladder', tape: 'Agent log' },
  agents: { run: 'Run agents', running: 'Analyzing…', signals: 'Signals that passed backtest', noSignal: 'No strategy beat buy-and-hold after costs out of sample. No signal — and that is an honest answer.', oos: 'Out of sample', bh: 'Buy-and-hold', dd: 'Max drawdown', win: 'Win rate', sharpe: 'Sharpe', trades: 'Trades', edge: 'Edge after costs', thesis: 'Thesis', size: 'Suggested size (¼ Kelly, 2% cap)', propose: 'Send to approval' },
  history: { empty: 'No trades yet.', when: 'When', state: 'State', tx: 'Transaction' },
  fees: { title: 'Recorded fees', note: 'The 0.10% fee applies only to the value actually traded and confirmed. Cancelled or failed trades pay no fee. On testnet, the fee is charged only when collection is on for your account — as part of the same transaction you sign.' },
  networks: { phase1: 'Phase 1', phase2: 'Phase 2 (each network has its own switch)', on: 'On', off: 'Off' },
  security: { title: 'Security settings', limits: 'Per-user limits', perTrade: 'Per trade', daily: 'Per day', count: 'Trades per day', kill: 'Emergency switch', killOn: 'ON — no new trades', killOff: 'Off', mainnet: 'Mainnet', mainnetOff: 'Blocked (needs legal validation)', seed: 'Never paste a seed phrase or private key. The system refuses it automatically.' },
  chat: { placeholder: 'e.g. buy 0.1 SOL of USDC on devnet', send: 'Send', notUnderstood: 'I did not get that. Try: "buy 0.1 SOL of USDC" or "buy 0.01 ETH of USDC on base".', hint: 'AI builds the proposal; you review the costs and sign. AI never signs.' },
  p2: {
    freighter: 'Freighter', joyid: 'JoyID', noFreighter: 'Freighter not found in this browser (or access was declined).', wrongNetwork: 'In Freighter, switch to Testnet and try again.',
    ckbAddress: 'Your CKB testnet address (ckt1...)', ckbLink: 'Link address', ckbOpenJoyid: 'Open JoyID testnet',
    ckbManualTitle: 'Test transfer in JoyID', ckbManualSteps: 'In JoyID (testnet), send exactly {amount} CKB to YOUR own address below. The CKB comes back to you; only the network fee is spent. Then paste the transaction hash here.',
    pasteHash: 'Transaction hash (0x...)', sendHash: 'Verify on chain',
    testTxNote: 'There is no official DEX on this testnet: the price is reference only (CoinGecko) and the signed transaction is a zero-value test to your own wallet — no swap happens.',
    stellarNote: 'Real swap on the Stellar testnet SDEX (path payment). The transaction hash was computed before signing: it only counts if it matches exactly.',
    ckbNote: 'No DEX on CKB testnet: reference price (CoinGecko) and a test transfer to yourself, made by you in JoyID.',
    execution: { dex_swap: 'real swap on testnet', reference_memo: 'test memo (devnet)', path_payment: 'real swap (SDEX testnet)', test_tx: 'test tx, no DEX', manual_test_tx: 'manual test transfer' },
    analyst: 'AI analysis', analystDet: 'automatic text (no AI)', fearGreed: 'Fear & Greed', dexVolume: 'DEX volume 24h',
  },
  disclaimer: 'Not investment advice. Past results, including backtests, do not guarantee future results.',
  errors: { chain_not_enabled: 'Network disabled.', invalid_address: 'Invalid address for this network.', ckb_min_61: 'Minimum 61 CKB (minimum cell capacity).', insufficient_balance: 'Insufficient testnet balance.', insufficient_reserve: 'Balance below the Stellar minimum reserve.', account_not_found: 'Account does not exist on testnet (fund it with Friendbot).', tx_does_not_match_approved: 'The on-chain transaction is not the approved one.', wrong_network: 'Wrong network.', generic: 'Something went wrong. Try again.', migration_pending: 'Database not ready yet (migration pending).', wallet_not_connected: 'Connect a wallet on this network first.', kill_switch_on: 'Trading paused by the emergency switch.', mainnet_blocked: 'Mainnet is blocked in this phase.', secret_material_refused: 'Refused: it looked like a seed phrase or private key.', price_unavailable: 'Price unavailable right now.', no_liquidity: 'No liquidity for this swap on testnet.', no_route: 'No quote route right now.', quote_expired_requote: 'The quote expired. Get a new one.', daily_limit_reached: 'Daily limit reached.' },
}

const es: Dict = {
  title: 'Vertal Trade AI',
  subtitle: 'Billetera no custodial con agentes. Tú apruebas y firmas cada operación.',
  testnet: 'Testnet',
  tabs: { wallet: 'Billetera', dashboard: 'Panel', chat: 'Chat Trader', agents: 'Agentes', approvals: 'Aprobaciones', history: 'Historial', fees: 'Comisiones', networks: 'Redes', security: 'Seguridad' },
  wallet: {
    balances: 'Saldos', assets: 'Activos', connect: 'Conectar billetera', connected: 'Conectada', disconnect: 'Desconectar',
    phantom: 'Phantom', solflare: 'Solflare', metamask: 'MetaMask', none: 'Ninguna billetera conectada en esta red.',
    noWallet: 'No se encontró billetera Solana en este navegador. Instala Phantom o Solflare.',
    noMetaMask: 'MetaMask no encontrada en este navegador.',
    custody: 'Vertal nunca ve tu clave ni tu frase semilla. Conectar solo prueba que la billetera es tuya.',
  },
  trade: { buy: 'Comprar', sell: 'Vender', amount: 'Cantidad', asset: 'Activo', network: 'Red', slippage: 'Deslizamiento máx.', quote: 'Cotizar', paying: 'Pagas', receiving: 'Recibes (estimado)' },
  costs: { title: 'Antes de aprobar', value: 'Valor de la operación', fee: 'Comisión Vertal (0,10%)', feeNotCollected: 'calculada, no cobrada en testnet', feeCharged: 'cobrada en esta transacción', feeNotCharged: 'no cobrada', feeReasons: { collection_flag_off: 'cobro desactivado', user_not_allowed: 'cobro no activado para esta cuenta', mainnet_never: 'nunca se cobra en mainnet en esta fase', no_recipient: 'sin billetera de comisión en esta red', invalid_recipient: 'billetera de comisión inválida en esta red', chain_not_in_trade_ai: 'red fuera de Trade AI', fee_leg_not_implemented: 'comisión de esta red aún no implementada', zero_value_test_tx: 'transacción de prueba sin valor', fee_rounds_to_zero: 'monto demasiado pequeño (la comisión redondea a cero)', recipient_not_activated: 'billetera de comisión aún no activada en esta red', recipient_check_failed: 'no se pudo verificar la billetera de comisión', recipient_is_owner: 'la billetera de comisión es la tuya', recipient_no_trustline: 'billetera de comisión sin línea de confianza para este activo', fee_leg_not_supported: 'esta red no lleva la comisión en la transacción', default: 'calculada, no cobrada' }, gas: 'Gas estimado', slippage: 'Deslizamiento', external: 'Costos externos (DEX)', received: 'Estimado a recibir', total: 'Costo total' },
  approve: { cta: 'Aprobar y firmar en la billetera', cancel: 'Cancelar', confirmText: 'Revisé los valores. Nada se envía sin mi firma.', signing: 'Esperando tu firma…', submitted: 'Enviada. Esperando confirmación de la red…', confirmed: 'Confirmada', failed: 'Falló (sin comisión)', rejected: 'Rechazada por Riesgo', expired: 'Cotización vencida — cotiza de nuevo', pendingNone: 'No hay aprobaciones pendientes.' },
  dashboard: { chart: 'Gráfico', snapshot: 'Mercado ahora', screener: 'Screener', book: 'Libro de órdenes', depth: 'Profundidad ±1%', spread: 'Spread', sentiment: 'Sentimiento', liquidations: 'Mapa de liquidaciones', unavailable: 'No disponible — sin fuente real configurada', divergence: 'Divergencia CoinGecko × CoinMarketCap', sources: 'Fuentes', estimate: 'Estimación (no es pronóstico)', hitRate: 'acierto medido en el historial', regime: 'Régimen', ladder: 'Escalera de estrategias', tape: 'Registro de agentes' },
  agents: { run: 'Ejecutar agentes', running: 'Analizando…', signals: 'Señales aprobadas en backtest', noSignal: 'Ninguna estrategia superó al buy-and-hold después de costos fuera de muestra. Sin señal — y es una respuesta honesta.', oos: 'Fuera de muestra', bh: 'Buy-and-hold', dd: 'Drawdown máx.', win: 'Acierto', sharpe: 'Sharpe', trades: 'Operaciones', edge: 'Ventaja tras costos', thesis: 'Tesis', size: 'Tamaño sugerido (¼ Kelly, tope 2%)', propose: 'Llevar a aprobación' },
  history: { empty: 'Aún sin operaciones.', when: 'Cuándo', state: 'Estado', tx: 'Transacción' },
  fees: { title: 'Comisiones registradas', note: 'La comisión de 0,10% se aplica solo al valor efectivamente negociado y confirmado. Las operaciones canceladas o fallidas no pagan comisión. En testnet, la comisión solo se cobra cuando el cobro está activado para tu cuenta — como parte de la misma transacción que firmas.' },
  networks: { phase1: 'Fase 1', phase2: 'Fase 2 (cada red con su propio interruptor)', on: 'Activa', off: 'Desactivada' },
  security: { title: 'Configuración de seguridad', limits: 'Límites por usuario', perTrade: 'Por operación', daily: 'Por día', count: 'Operaciones por día', kill: 'Botón de emergencia', killOn: 'ACTIVO — ninguna operación nueva', killOff: 'Apagado', mainnet: 'Mainnet', mainnetOff: 'Bloqueada (requiere validación jurídica)', seed: 'Nunca pegues una frase semilla o clave privada. El sistema la rechaza automáticamente.' },
  chat: { placeholder: 'Ej.: compra 0.1 SOL de USDC en devnet', send: 'Enviar', notUnderstood: 'No entendí. Prueba: "compra 0.1 SOL de USDC" o "buy 0.01 ETH of USDC on base".', hint: 'La IA arma la propuesta; tú revisas los costos y firmas. La IA nunca firma.' },
  p2: {
    freighter: 'Freighter', joyid: 'JoyID', noFreighter: 'Freighter no encontrada en este navegador (o rechazó el acceso).', wrongNetwork: 'En Freighter, cambia a la red Testnet e inténtalo de nuevo.',
    ckbAddress: 'Tu dirección CKB de testnet (ckt1...)', ckbLink: 'Vincular dirección', ckbOpenJoyid: 'Abrir JoyID testnet',
    ckbManualTitle: 'Transferencia de prueba en JoyID', ckbManualSteps: 'En JoyID (testnet), envía exactamente {amount} CKB a TU propia dirección de abajo. El CKB vuelve a ti; solo se gasta la comisión de la red. Luego pega aquí el hash de la transacción.',
    pasteHash: 'Hash de la transacción (0x...)', sendHash: 'Verificar en la red',
    testTxNote: 'No hay DEX oficial en esta testnet: el precio es solo referencia (CoinGecko) y la transacción firmada es una prueba de valor cero a tu propia billetera — no hay swap.',
    stellarNote: 'Swap real en la SDEX de la testnet de Stellar (path payment). El hash se calculó antes de firmar: solo vale si coincide exactamente.',
    ckbNote: 'Sin DEX en la testnet CKB: precio de referencia (CoinGecko) y transferencia de prueba a ti mismo, hecha por ti en JoyID.',
    execution: { dex_swap: 'swap real en testnet', reference_memo: 'memo de prueba (devnet)', path_payment: 'swap real (SDEX testnet)', test_tx: 'tx de prueba, sin DEX', manual_test_tx: 'transferencia de prueba manual' },
    analyst: 'Análisis de la IA', analystDet: 'texto automático (sin IA)', fearGreed: 'Miedo y Codicia', dexVolume: 'Volumen DEX 24h',
  },
  disclaimer: 'No es recomendación de inversión. Los resultados pasados, incluso en backtest, no garantizan resultados futuros.',
  errors: { chain_not_enabled: 'Red desactivada.', invalid_address: 'Dirección inválida para esta red.', ckb_min_61: 'Mínimo 61 CKB (capacidad mínima de una celda).', insufficient_balance: 'Saldo insuficiente en testnet.', insufficient_reserve: 'Saldo por debajo de la reserva mínima de Stellar.', account_not_found: 'La cuenta no existe en testnet (fondéala con Friendbot).', tx_does_not_match_approved: 'La transacción en la red no es la aprobada.', wrong_network: 'Red equivocada.', generic: 'Algo salió mal. Inténtalo de nuevo.', migration_pending: 'Base de datos aún no lista (migración pendiente).', wallet_not_connected: 'Conecta una billetera en esta red primero.', kill_switch_on: 'Operaciones pausadas por el botón de emergencia.', mainnet_blocked: 'Mainnet bloqueada en esta fase.', secret_material_refused: 'Rechazado: parecía frase semilla o clave privada.', price_unavailable: 'Precio no disponible ahora.', no_liquidity: 'Sin liquidez para este swap en testnet.', no_route: 'Sin ruta de cotización ahora.', quote_expired_requote: 'La cotización venció. Cotiza de nuevo.', daily_limit_reached: 'Límite diario alcanzado.' },
}

export const TRADE_UI: Record<TradeLang, Dict> = { pt, en, es }
export function tradeError(lang: TradeLang, code: string | undefined): string {
  return TRADE_UI[lang].errors[code ?? ''] ?? TRADE_UI[lang].errors.generic
}

/** Texto da linha da taxa: "cobrada nesta transação → 0x9b3a…6Bc5A" quando há perna; senão o motivo. */
export function feeLegText(lang: TradeLang, c: { vertalFeeCollected?: boolean; feeLeg?: { recipient?: string } | null; feeOffReason?: string | null } | null | undefined): string {
  const t = TRADE_UI[lang].costs
  if (c?.vertalFeeCollected && c.feeLeg?.recipient) return `${t.feeCharged} → ${shortAddr(c.feeLeg.recipient)}`
  const raw = String(c?.feeOffReason ?? '')
  const key = raw.split(':')[0] as keyof typeof t.feeReasons
  const reason = raw ? (t.feeReasons[key] ?? t.feeReasons.default) : t.feeReasons.default
  return raw ? `${t.feeNotCharged} · ${reason}` : reason
}

export function shortAddr(a: string): string {
  return a.length > 14 ? `${a.slice(0, 6)}…${a.slice(-5)}` : a
}
