// Textos da Fase 3 do Vertal Trade AI em pt-BR, en e es (mesmas chaves nos três; teste confere).
import type { TradeLang } from './i18n'

const pt = {
  tabs: { paper: 'Simulado', lab: 'Backtest Lab', portfolio: 'Portfólio', alerts: 'Alertas', monitor: 'Monitoramento' },
  simulated: 'Simulado',
  paper: {
    title: 'Carteira simulada', note: 'Dinheiro fictício, preços reais da mainnet. Cada execução paga a taxa Vertal de 0,10%, o gás estimado e o deslizamento da rota real. Nada sai da sua carteira.',
    equity: 'Patrimônio', cash: 'Caixa', pnl: 'Resultado', realized: 'Realizado', fees: 'Taxas pagas', gas: 'Gás pago',
    positions: 'Posições', noPositions: 'Sem posições.', qty: 'Quantidade', avg: 'Custo médio', mark: 'Preço agora', unrealized: 'Não realizado',
    order: 'Ordem simulada', buyUsd: 'Comprar (US$)', sellAll: 'Vender tudo', buy: 'Comprar', run: 'Rodar agentes agora', running: 'Agentes analisando…',
    runNote: 'Os agentes só operam esta conta, e só quando uma estratégia bate o buy-and-hold depois dos custos fora da amostra. Tamanho máximo: 2% do patrimônio.',
    fills: 'Execuções simuladas', noFills: 'Nenhuma execução ainda.', reset: 'Recomeçar com US$ 10.000', resetConfirm: 'Recomeçar a conta simulada? O histórico antigo fica guardado.',
    slip: 'Desliz.', fee: 'Taxa', model: { jupiter: 'rota Jupiter', orderbook: 'livro real', fallback: 'piso conservador' },
    decisions: 'Decisões desta rodada', agent: 'agente', manual: 'manual',
  },
  lab: {
    title: 'Backtest Lab', note: 'Velas históricas reais (Kraken; CoinGecko no diário). Parâmetros escolhidos só no trecho de treino; o que conta é o resultado fora da amostra, com taxa Vertal, taxa do pool e deslizamento nos dois lados.',
    asset: 'Ativo', interval: 'Intervalo', split: 'Treino', slippage: 'Deslizamento por lado (bps)', venueFee: 'Taxa do pool (bps)', run: 'Rodar backtest', running: 'Calculando…',
    strategy: 'Estratégia', ret: 'Retorno', dd: 'Drawdown máx.', win: 'Acerto', sharpe: 'Sharpe', trades: 'Operações', bh: 'Buy-and-hold', edge: 'Vantagem',
    passed: 'Passou', failed: 'Reprovada', gate: 'Só passa se, fora da amostra e depois dos custos, bater o buy-and-hold, render acima de zero, fizer 3+ operações e não cair mais de 35%.',
    none: 'Nenhuma estratégia bateu o buy-and-hold depois dos custos. Sem sinal — e essa é a resposta honesta.',
    source: 'Fonte', bars: 'velas', period: 'Período', oosCurve: 'Capital fora da amostra', costs: 'Custos por lado',
    reasons: { insufficient_history: 'histórico curto', too_few_trades_oos: 'poucas operações', does_not_beat_buy_and_hold_after_costs: 'não bate o buy-and-hold', negative_oos_return_after_costs: 'retorno negativo', drawdown_too_large: 'queda grande demais' },
    names: { sma_cross: 'Cruzamento de médias', breakout: 'Rompimento', rsi_revert: 'RSI (reversão)', zscore_revert: 'Z-score (reversão)' },
    intervals: { 60: '1 h', 240: '4 h', 1440: '1 dia' },
  },
  portfolio: {
    title: 'Portfólio', testnet: 'Testnets', testnetNote: 'Moedas de rede de teste não têm valor. O valor ao lado é só a referência da mainnet.',
    paper: 'Conta simulada', never: 'As duas contas nunca são somadas.', network: 'Rede', asset: 'Ativo', qty: 'Quantidade', ref: 'Referência',
    stats: 'Operações na testnet', confirmed: 'Confirmadas', failed: 'Falharam', cancelled: 'Canceladas', traded: 'Volume confirmado', feesRec: 'Taxas registradas (não cobradas)',
    history: 'Histórico de transações', exportCsv: 'Exportar CSV', empty: 'Sem transações ainda.', noWallets: 'Nenhuma carteira de testnet vinculada.',
  },
  alerts: {
    title: 'Alertas', note: 'Alertas só avisam. Nenhum alerta compra, vende ou assina nada — quem decide é você.',
    kind: 'Tipo', price: 'Preço', regime: 'Regime', risk: 'Risco', above: 'acima de', below: 'abaixo de', threshold: 'Valor',
    regimes: { trend: 'Tendência', mean_reversion: 'Reversão à média', random: 'Aleatório' },
    metrics: { source_divergence_bps: 'Divergência entre fontes (bps)', spread_bps: 'Spread do livro (bps)', fear_greed: 'Medo & Ganância' },
    add: 'Criar alerta', remove: 'Remover', check: 'Checar agora', checking: 'Checando…', empty: 'Nenhum alerta.', recent: 'Avisos recentes', noRecent: 'Nenhum aviso ainda.',
    chatTitle: 'Avisos do Trade AI', chatOpen: 'Abrir alertas',
  },
  monitor: {
    title: 'Monitoramento de segurança', kill: 'Botão de emergência', on: 'ATIVO', off: 'Desligado', limits: 'Limites', perTrade: 'Por operação', daily: 'Por dia', count: 'Operações/dia',
    usage: 'Uso hoje', events: 'Eventos de segurança', noEvents: 'Nenhum evento.', last24: 'Últimas 24 h', critical: 'críticos', audit: 'Auditoria dos agentes', noAudit: 'Sem registros.',
    mainnet: 'Prontidão para mainnet', mainnetNote: 'A mainnet continua bloqueada. Este checklist é o que o jurídico precisa aprovar antes de qualquer dinheiro real.',
    approved: 'aprovado', pending: 'pendente', execution: 'Execução em mainnet', blocked: 'Bloqueada nesta fase',
  },
  errors: {
    feature_disabled: 'Recurso desligado.', migration_pending: 'Banco da Fase 3 ainda não aplicado.', price_unavailable: 'Preço indisponível agora.', price_sources_diverge: 'As fontes de preço discordam — sem execução.',
    insufficient_virtual_cash: 'Caixa simulado insuficiente.', no_position: 'Sem posição.', tick_too_soon: 'Aguarde um minuto entre rodadas.', above_max_trade: 'Acima do limite por operação.',
    insufficient_history: 'Histórico insuficiente para um backtest honesto.', kill_switch_on: 'Botão de emergência ativo.', too_many_alerts: 'Limite de 20 alertas.', invalid_rule: 'Alerta inválido.', generic: 'Não deu certo. Tente de novo.',
  },
}

type Dict = typeof pt

const en: Dict = {
  tabs: { paper: 'Paper', lab: 'Backtest Lab', portfolio: 'Portfolio', alerts: 'Alerts', monitor: 'Monitoring' },
  simulated: 'Simulated',
  paper: {
    title: 'Paper account', note: 'Play money, real mainnet prices. Every fill pays the 0.10% Vertal fee, estimated gas and the slippage of the real route. Nothing leaves your wallet.',
    equity: 'Equity', cash: 'Cash', pnl: 'P&L', realized: 'Realized', fees: 'Fees paid', gas: 'Gas paid',
    positions: 'Positions', noPositions: 'No positions.', qty: 'Quantity', avg: 'Avg cost', mark: 'Price now', unrealized: 'Unrealized',
    order: 'Paper order', buyUsd: 'Buy (US$)', sellAll: 'Sell all', buy: 'Buy', run: 'Run agents now', running: 'Agents analyzing…',
    runNote: 'Agents only trade this account, and only when a strategy beats buy-and-hold after costs out of sample. Max size: 2% of equity.',
    fills: 'Simulated fills', noFills: 'No fills yet.', reset: 'Restart with US$ 10,000', resetConfirm: 'Restart the paper account? Old history is kept.',
    slip: 'Slip.', fee: 'Fee', model: { jupiter: 'Jupiter route', orderbook: 'real order book', fallback: 'conservative floor' },
    decisions: 'Decisions this round', agent: 'agent', manual: 'manual',
  },
  lab: {
    title: 'Backtest Lab', note: 'Real historical candles (Kraken; CoinGecko for daily). Parameters picked on the training slice only; what counts is the out-of-sample result, with Vertal fee, pool fee and slippage on both sides.',
    asset: 'Asset', interval: 'Interval', split: 'Training', slippage: 'Slippage per side (bps)', venueFee: 'Pool fee (bps)', run: 'Run backtest', running: 'Computing…',
    strategy: 'Strategy', ret: 'Return', dd: 'Max drawdown', win: 'Win rate', sharpe: 'Sharpe', trades: 'Trades', bh: 'Buy-and-hold', edge: 'Edge',
    passed: 'Passed', failed: 'Rejected', gate: 'Passes only if, out of sample and after costs, it beats buy-and-hold, returns above zero, makes 3+ trades and never drops more than 35%.',
    none: 'No strategy beat buy-and-hold after costs. No signal — and that is the honest answer.',
    source: 'Source', bars: 'candles', period: 'Period', oosCurve: 'Out-of-sample equity', costs: 'Costs per side',
    reasons: { insufficient_history: 'short history', too_few_trades_oos: 'too few trades', does_not_beat_buy_and_hold_after_costs: 'does not beat buy-and-hold', negative_oos_return_after_costs: 'negative return', drawdown_too_large: 'drawdown too large' },
    names: { sma_cross: 'Moving-average cross', breakout: 'Breakout', rsi_revert: 'RSI (reversion)', zscore_revert: 'Z-score (reversion)' },
    intervals: { 60: '1 h', 240: '4 h', 1440: '1 day' },
  },
  portfolio: {
    title: 'Portfolio', testnet: 'Testnets', testnetNote: 'Testnet coins have no value. The figure next to them is only the mainnet reference.',
    paper: 'Paper account', never: 'The two accounts are never added together.', network: 'Network', asset: 'Asset', qty: 'Quantity', ref: 'Reference',
    stats: 'Testnet trades', confirmed: 'Confirmed', failed: 'Failed', cancelled: 'Cancelled', traded: 'Confirmed volume', feesRec: 'Fees recorded (not charged)',
    history: 'Transaction history', exportCsv: 'Export CSV', empty: 'No transactions yet.', noWallets: 'No testnet wallet linked.',
  },
  alerts: {
    title: 'Alerts', note: 'Alerts only notify. No alert buys, sells or signs anything — you decide.',
    kind: 'Type', price: 'Price', regime: 'Regime', risk: 'Risk', above: 'above', below: 'below', threshold: 'Value',
    regimes: { trend: 'Trend', mean_reversion: 'Mean reversion', random: 'Random' },
    metrics: { source_divergence_bps: 'Source divergence (bps)', spread_bps: 'Order-book spread (bps)', fear_greed: 'Fear & Greed' },
    add: 'Create alert', remove: 'Remove', check: 'Check now', checking: 'Checking…', empty: 'No alerts.', recent: 'Recent notices', noRecent: 'No notices yet.',
    chatTitle: 'Trade AI notices', chatOpen: 'Open alerts',
  },
  monitor: {
    title: 'Security monitoring', kill: 'Emergency switch', on: 'ON', off: 'Off', limits: 'Limits', perTrade: 'Per trade', daily: 'Per day', count: 'Trades/day',
    usage: 'Usage today', events: 'Security events', noEvents: 'No events.', last24: 'Last 24 h', critical: 'critical', audit: 'Agent audit log', noAudit: 'No records.',
    mainnet: 'Mainnet readiness', mainnetNote: 'Mainnet stays blocked. This checklist is what legal must approve before any real money.',
    approved: 'approved', pending: 'pending', execution: 'Mainnet execution', blocked: 'Blocked in this phase',
  },
  errors: {
    feature_disabled: 'Feature is off.', migration_pending: 'Phase 3 database not applied yet.', price_unavailable: 'Price unavailable right now.', price_sources_diverge: 'Price sources disagree — no fill.',
    insufficient_virtual_cash: 'Not enough paper cash.', no_position: 'No position.', tick_too_soon: 'Wait a minute between rounds.', above_max_trade: 'Above the per-trade limit.',
    insufficient_history: 'Not enough history for an honest backtest.', kill_switch_on: 'Emergency switch is on.', too_many_alerts: 'Limit of 20 alerts.', invalid_rule: 'Invalid alert.', generic: 'Something went wrong. Try again.',
  },
}

const es: Dict = {
  tabs: { paper: 'Simulado', lab: 'Backtest Lab', portfolio: 'Portafolio', alerts: 'Alertas', monitor: 'Monitoreo' },
  simulated: 'Simulado',
  paper: {
    title: 'Cuenta simulada', note: 'Dinero ficticio, precios reales de mainnet. Cada ejecución paga la comisión Vertal de 0,10%, el gas estimado y el deslizamiento de la ruta real. Nada sale de tu billetera.',
    equity: 'Patrimonio', cash: 'Efectivo', pnl: 'Resultado', realized: 'Realizado', fees: 'Comisiones pagadas', gas: 'Gas pagado',
    positions: 'Posiciones', noPositions: 'Sin posiciones.', qty: 'Cantidad', avg: 'Costo medio', mark: 'Precio ahora', unrealized: 'No realizado',
    order: 'Orden simulada', buyUsd: 'Comprar (US$)', sellAll: 'Vender todo', buy: 'Comprar', run: 'Ejecutar agentes ahora', running: 'Agentes analizando…',
    runNote: 'Los agentes solo operan esta cuenta, y solo cuando una estrategia supera al buy-and-hold después de costos fuera de la muestra. Tamaño máximo: 2% del patrimonio.',
    fills: 'Ejecuciones simuladas', noFills: 'Aún no hay ejecuciones.', reset: 'Reiniciar con US$ 10.000', resetConfirm: '¿Reiniciar la cuenta simulada? El historial anterior se conserva.',
    slip: 'Desliz.', fee: 'Comisión', model: { jupiter: 'ruta Jupiter', orderbook: 'libro real', fallback: 'piso conservador' },
    decisions: 'Decisiones de esta ronda', agent: 'agente', manual: 'manual',
  },
  lab: {
    title: 'Backtest Lab', note: 'Velas históricas reales (Kraken; CoinGecko en diario). Parámetros elegidos solo en el tramo de entrenamiento; lo que cuenta es el resultado fuera de la muestra, con comisión Vertal, comisión del pool y deslizamiento en ambos lados.',
    asset: 'Activo', interval: 'Intervalo', split: 'Entrenamiento', slippage: 'Deslizamiento por lado (bps)', venueFee: 'Comisión del pool (bps)', run: 'Ejecutar backtest', running: 'Calculando…',
    strategy: 'Estrategia', ret: 'Retorno', dd: 'Drawdown máx.', win: 'Acierto', sharpe: 'Sharpe', trades: 'Operaciones', bh: 'Buy-and-hold', edge: 'Ventaja',
    passed: 'Aprobada', failed: 'Rechazada', gate: 'Solo pasa si, fuera de la muestra y después de costos, supera al buy-and-hold, rinde más de cero, hace 3+ operaciones y no cae más de 35%.',
    none: 'Ninguna estrategia superó al buy-and-hold después de costos. Sin señal — y esa es la respuesta honesta.',
    source: 'Fuente', bars: 'velas', period: 'Período', oosCurve: 'Capital fuera de la muestra', costs: 'Costos por lado',
    reasons: { insufficient_history: 'historial corto', too_few_trades_oos: 'pocas operaciones', does_not_beat_buy_and_hold_after_costs: 'no supera al buy-and-hold', negative_oos_return_after_costs: 'retorno negativo', drawdown_too_large: 'caída demasiado grande' },
    names: { sma_cross: 'Cruce de medias', breakout: 'Ruptura', rsi_revert: 'RSI (reversión)', zscore_revert: 'Z-score (reversión)' },
    intervals: { 60: '1 h', 240: '4 h', 1440: '1 día' },
  },
  portfolio: {
    title: 'Portafolio', testnet: 'Testnets', testnetNote: 'Las monedas de red de prueba no tienen valor. La cifra al lado es solo la referencia de mainnet.',
    paper: 'Cuenta simulada', never: 'Las dos cuentas nunca se suman.', network: 'Red', asset: 'Activo', qty: 'Cantidad', ref: 'Referencia',
    stats: 'Operaciones en testnet', confirmed: 'Confirmadas', failed: 'Fallidas', cancelled: 'Canceladas', traded: 'Volumen confirmado', feesRec: 'Comisiones registradas (no cobradas)',
    history: 'Historial de transacciones', exportCsv: 'Exportar CSV', empty: 'Aún no hay transacciones.', noWallets: 'Ninguna billetera de testnet vinculada.',
  },
  alerts: {
    title: 'Alertas', note: 'Las alertas solo avisan. Ninguna alerta compra, vende ni firma nada — tú decides.',
    kind: 'Tipo', price: 'Precio', regime: 'Régimen', risk: 'Riesgo', above: 'por encima de', below: 'por debajo de', threshold: 'Valor',
    regimes: { trend: 'Tendencia', mean_reversion: 'Reversión a la media', random: 'Aleatorio' },
    metrics: { source_divergence_bps: 'Divergencia entre fuentes (bps)', spread_bps: 'Spread del libro (bps)', fear_greed: 'Miedo y Codicia' },
    add: 'Crear alerta', remove: 'Eliminar', check: 'Revisar ahora', checking: 'Revisando…', empty: 'Sin alertas.', recent: 'Avisos recientes', noRecent: 'Aún no hay avisos.',
    chatTitle: 'Avisos de Trade AI', chatOpen: 'Abrir alertas',
  },
  monitor: {
    title: 'Monitoreo de seguridad', kill: 'Botón de emergencia', on: 'ACTIVO', off: 'Apagado', limits: 'Límites', perTrade: 'Por operación', daily: 'Por día', count: 'Operaciones/día',
    usage: 'Uso hoy', events: 'Eventos de seguridad', noEvents: 'Sin eventos.', last24: 'Últimas 24 h', critical: 'críticos', audit: 'Auditoría de los agentes', noAudit: 'Sin registros.',
    mainnet: 'Preparación para mainnet', mainnetNote: 'La mainnet sigue bloqueada. Esta lista es lo que el área legal debe aprobar antes de cualquier dinero real.',
    approved: 'aprobado', pending: 'pendiente', execution: 'Ejecución en mainnet', blocked: 'Bloqueada en esta fase',
  },
  errors: {
    feature_disabled: 'Función desactivada.', migration_pending: 'Base de datos de la Fase 3 aún no aplicada.', price_unavailable: 'Precio no disponible ahora.', price_sources_diverge: 'Las fuentes de precio no coinciden — sin ejecución.',
    insufficient_virtual_cash: 'Efectivo simulado insuficiente.', no_position: 'Sin posición.', tick_too_soon: 'Espera un minuto entre rondas.', above_max_trade: 'Por encima del límite por operación.',
    insufficient_history: 'Historial insuficiente para un backtest honesto.', kill_switch_on: 'Botón de emergencia activo.', too_many_alerts: 'Límite de 20 alertas.', invalid_rule: 'Alerta inválida.', generic: 'Algo salió mal. Inténtalo de nuevo.',
  },
}

export const TRADE_P3_UI: Record<TradeLang, Dict> = { pt, en, es }
export function p3Error(lang: TradeLang, code: string | undefined): string {
  const e = TRADE_P3_UI[lang].errors as Record<string, string>
  return (code && e[code]) || e.generic
}
