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
  costs: { title: 'Antes de aprovar', value: 'Valor da operação', fee: 'Taxa Vertal (0,10%)', feeNotCollected: 'calculada, não cobrada na testnet', gas: 'Gás estimado', slippage: 'Deslizamento', external: 'Custos externos (DEX)', received: 'Estimativa a receber', total: 'Custo total' },
  approve: { cta: 'Aprovar e assinar na carteira', cancel: 'Cancelar', confirmText: 'Confirmo que revisei os valores. Nada é enviado sem a minha assinatura.', signing: 'Aguardando a sua assinatura…', submitted: 'Enviada. Aguardando confirmação da rede…', confirmed: 'Confirmada', failed: 'Falhou (sem taxa)', rejected: 'Recusada pelo Risco', expired: 'Cotação vencida — cote de novo', pendingNone: 'Nenhuma aprovação pendente.' },
  dashboard: { chart: 'Gráfico', snapshot: 'Mercado agora', screener: 'Screener', book: 'Livro de ofertas', depth: 'Profundidade ±1%', spread: 'Spread', sentiment: 'Sentimento', liquidations: 'Mapa de liquidações', unavailable: 'Indisponível — sem fonte real configurada', divergence: 'Divergência CoinGecko × CoinMarketCap', sources: 'Fontes', estimate: 'Estimativa (não é previsão)', hitRate: 'acerto medido no histórico', regime: 'Regime', ladder: 'Escada de estratégias', tape: 'Registro dos agentes' },
  agents: { run: 'Rodar agentes', running: 'Analisando…', signals: 'Sinais aprovados no backtest', noSignal: 'Nenhuma estratégia bateu o buy-and-hold depois dos custos fora da amostra. Sem sinal — e isso é uma resposta honesta.', oos: 'Fora da amostra', bh: 'Buy-and-hold', dd: 'Drawdown máx.', win: 'Acerto', sharpe: 'Sharpe', trades: 'Operações', edge: 'Vantagem após custos', thesis: 'Tese', size: 'Tamanho sugerido (¼ Kelly, teto 2%)', propose: 'Levar para aprovação' },
  history: { empty: 'Sem operações ainda.', when: 'Quando', state: 'Estado', tx: 'Transação' },
  fees: { title: 'Taxas registradas', note: 'A taxa de 0,10% incide só sobre o valor efetivamente negociado e confirmado. Operações canceladas ou que falharam não pagam taxa. Na testnet nada é cobrado.' },
  networks: { phase1: 'Fase 1', phase2: 'Próximas (desligadas)', on: 'Ligada', off: 'Desligada' },
  security: { title: 'Configurações de segurança', limits: 'Limites por usuário', perTrade: 'Por operação', daily: 'Por dia', count: 'Operações por dia', kill: 'Botão de emergência', killOn: 'ATIVO — nenhuma operação nova', killOff: 'Desligado', mainnet: 'Mainnet', mainnetOff: 'Bloqueada (precisa de validação jurídica)', seed: 'Nunca cole frase-semente ou chave privada. O sistema recusa automaticamente.' },
  chat: { placeholder: 'Ex.: compre 0.1 SOL de USDC na devnet', send: 'Enviar', notUnderstood: 'Não entendi. Tente: "compre 0.1 SOL de USDC" ou "buy 0.01 ETH of USDC on base".', hint: 'A IA monta a proposta; você revisa os custos e assina. A IA nunca assina.' },
  disclaimer: 'Não é recomendação de investimento. Resultados passados, inclusive em backtest, não garantem resultados futuros.',
  errors: { generic: 'Algo deu errado. Tente de novo.', migration_pending: 'Banco ainda não preparado (migração pendente).', wallet_not_connected: 'Conecte uma carteira nesta rede primeiro.', kill_switch_on: 'Operações pausadas pelo botão de emergência.', mainnet_blocked: 'Mainnet bloqueada nesta fase.', secret_material_refused: 'Recusado: parecia frase-semente ou chave privada.', price_unavailable: 'Preço indisponível agora.', no_liquidity: 'Sem liquidez para essa troca na testnet.', no_route: 'Sem rota de cotação agora.', quote_expired_requote: 'A cotação venceu. Cote de novo.', daily_limit_reached: 'Limite diário atingido.' } as Record<string, string>,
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
  costs: { title: 'Before you approve', value: 'Trade value', fee: 'Vertal fee (0.10%)', feeNotCollected: 'calculated, not charged on testnet', gas: 'Estimated gas', slippage: 'Slippage', external: 'External costs (DEX)', received: 'Estimated to receive', total: 'Total cost' },
  approve: { cta: 'Approve and sign in wallet', cancel: 'Cancel', confirmText: 'I reviewed the amounts. Nothing is sent without my signature.', signing: 'Waiting for your signature…', submitted: 'Sent. Waiting for network confirmation…', confirmed: 'Confirmed', failed: 'Failed (no fee)', rejected: 'Rejected by Risk', expired: 'Quote expired — get a new one', pendingNone: 'No pending approvals.' },
  dashboard: { chart: 'Chart', snapshot: 'Market now', screener: 'Screener', book: 'Order book', depth: 'Depth ±1%', spread: 'Spread', sentiment: 'Sentiment', liquidations: 'Liquidation heatmap', unavailable: 'Unavailable — no real source configured', divergence: 'CoinGecko × CoinMarketCap divergence', sources: 'Sources', estimate: 'Estimate (not a forecast)', hitRate: 'hit rate measured on history', regime: 'Regime', ladder: 'Strategy ladder', tape: 'Agent log' },
  agents: { run: 'Run agents', running: 'Analyzing…', signals: 'Signals that passed backtest', noSignal: 'No strategy beat buy-and-hold after costs out of sample. No signal — and that is an honest answer.', oos: 'Out of sample', bh: 'Buy-and-hold', dd: 'Max drawdown', win: 'Win rate', sharpe: 'Sharpe', trades: 'Trades', edge: 'Edge after costs', thesis: 'Thesis', size: 'Suggested size (¼ Kelly, 2% cap)', propose: 'Send to approval' },
  history: { empty: 'No trades yet.', when: 'When', state: 'State', tx: 'Transaction' },
  fees: { title: 'Recorded fees', note: 'The 0.10% fee applies only to the value actually traded and confirmed. Cancelled or failed trades pay no fee. Nothing is charged on testnet.' },
  networks: { phase1: 'Phase 1', phase2: 'Next (disabled)', on: 'On', off: 'Off' },
  security: { title: 'Security settings', limits: 'Per-user limits', perTrade: 'Per trade', daily: 'Per day', count: 'Trades per day', kill: 'Emergency switch', killOn: 'ON — no new trades', killOff: 'Off', mainnet: 'Mainnet', mainnetOff: 'Blocked (needs legal validation)', seed: 'Never paste a seed phrase or private key. The system refuses it automatically.' },
  chat: { placeholder: 'e.g. buy 0.1 SOL of USDC on devnet', send: 'Send', notUnderstood: 'I did not get that. Try: "buy 0.1 SOL of USDC" or "buy 0.01 ETH of USDC on base".', hint: 'AI builds the proposal; you review the costs and sign. AI never signs.' },
  disclaimer: 'Not investment advice. Past results, including backtests, do not guarantee future results.',
  errors: { generic: 'Something went wrong. Try again.', migration_pending: 'Database not ready yet (migration pending).', wallet_not_connected: 'Connect a wallet on this network first.', kill_switch_on: 'Trading paused by the emergency switch.', mainnet_blocked: 'Mainnet is blocked in this phase.', secret_material_refused: 'Refused: it looked like a seed phrase or private key.', price_unavailable: 'Price unavailable right now.', no_liquidity: 'No liquidity for this swap on testnet.', no_route: 'No quote route right now.', quote_expired_requote: 'The quote expired. Get a new one.', daily_limit_reached: 'Daily limit reached.' },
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
  costs: { title: 'Antes de aprobar', value: 'Valor de la operación', fee: 'Comisión Vertal (0,10%)', feeNotCollected: 'calculada, no cobrada en testnet', gas: 'Gas estimado', slippage: 'Deslizamiento', external: 'Costos externos (DEX)', received: 'Estimado a recibir', total: 'Costo total' },
  approve: { cta: 'Aprobar y firmar en la billetera', cancel: 'Cancelar', confirmText: 'Revisé los valores. Nada se envía sin mi firma.', signing: 'Esperando tu firma…', submitted: 'Enviada. Esperando confirmación de la red…', confirmed: 'Confirmada', failed: 'Falló (sin comisión)', rejected: 'Rechazada por Riesgo', expired: 'Cotización vencida — cotiza de nuevo', pendingNone: 'No hay aprobaciones pendientes.' },
  dashboard: { chart: 'Gráfico', snapshot: 'Mercado ahora', screener: 'Screener', book: 'Libro de órdenes', depth: 'Profundidad ±1%', spread: 'Spread', sentiment: 'Sentimiento', liquidations: 'Mapa de liquidaciones', unavailable: 'No disponible — sin fuente real configurada', divergence: 'Divergencia CoinGecko × CoinMarketCap', sources: 'Fuentes', estimate: 'Estimación (no es pronóstico)', hitRate: 'acierto medido en el historial', regime: 'Régimen', ladder: 'Escalera de estrategias', tape: 'Registro de agentes' },
  agents: { run: 'Ejecutar agentes', running: 'Analizando…', signals: 'Señales aprobadas en backtest', noSignal: 'Ninguna estrategia superó al buy-and-hold después de costos fuera de muestra. Sin señal — y es una respuesta honesta.', oos: 'Fuera de muestra', bh: 'Buy-and-hold', dd: 'Drawdown máx.', win: 'Acierto', sharpe: 'Sharpe', trades: 'Operaciones', edge: 'Ventaja tras costos', thesis: 'Tesis', size: 'Tamaño sugerido (¼ Kelly, tope 2%)', propose: 'Llevar a aprobación' },
  history: { empty: 'Aún sin operaciones.', when: 'Cuándo', state: 'Estado', tx: 'Transacción' },
  fees: { title: 'Comisiones registradas', note: 'La comisión de 0,10% se aplica solo al valor efectivamente negociado y confirmado. Las operaciones canceladas o fallidas no pagan comisión. En testnet no se cobra nada.' },
  networks: { phase1: 'Fase 1', phase2: 'Próximas (desactivadas)', on: 'Activa', off: 'Desactivada' },
  security: { title: 'Configuración de seguridad', limits: 'Límites por usuario', perTrade: 'Por operación', daily: 'Por día', count: 'Operaciones por día', kill: 'Botón de emergencia', killOn: 'ACTIVO — ninguna operación nueva', killOff: 'Apagado', mainnet: 'Mainnet', mainnetOff: 'Bloqueada (requiere validación jurídica)', seed: 'Nunca pegues una frase semilla o clave privada. El sistema la rechaza automáticamente.' },
  chat: { placeholder: 'Ej.: compra 0.1 SOL de USDC en devnet', send: 'Enviar', notUnderstood: 'No entendí. Prueba: "compra 0.1 SOL de USDC" o "buy 0.01 ETH of USDC on base".', hint: 'La IA arma la propuesta; tú revisas los costos y firmas. La IA nunca firma.' },
  disclaimer: 'No es recomendación de inversión. Los resultados pasados, incluso en backtest, no garantizan resultados futuros.',
  errors: { generic: 'Algo salió mal. Inténtalo de nuevo.', migration_pending: 'Base de datos aún no lista (migración pendiente).', wallet_not_connected: 'Conecta una billetera en esta red primero.', kill_switch_on: 'Operaciones pausadas por el botón de emergencia.', mainnet_blocked: 'Mainnet bloqueada en esta fase.', secret_material_refused: 'Rechazado: parecía frase semilla o clave privada.', price_unavailable: 'Precio no disponible ahora.', no_liquidity: 'Sin liquidez para este swap en testnet.', no_route: 'Sin ruta de cotización ahora.', quote_expired_requote: 'La cotización venció. Cotiza de nuevo.', daily_limit_reached: 'Límite diario alcanzado.' },
}

export const TRADE_UI: Record<TradeLang, Dict> = { pt, en, es }
export function tradeError(lang: TradeLang, code: string | undefined): string {
  return TRADE_UI[lang].errors[code ?? ''] ?? TRADE_UI[lang].errors.generic
}
