// Textos da Fase 4 do Vertal Trade AI em pt-BR, en e es (mesmas chaves nos três; teste confere).
import type { TradeLang } from './i18n'

const pt = {
  tabs: { robust: 'Robustez', intel: 'Mercado ao vivo', record: 'Histórico verificável' },
  robust: {
    title: 'Laboratório de robustez',
    note: 'A estratégia só passa se bater o buy-and-hold depois dos custos em várias janelas walk-forward (treina no passado, testa no trecho seguinte), com Sharpe deflacionado pelo número de variações testadas, Monte Carlo das operações e estabilidade de parâmetros. Passado não garante futuro.',
    assets: 'Ativos', intervals: 'Períodos', windows: 'Janelas', run: 'Rodar validação', running: 'Validando…',
    strategy: 'Estratégia', wf: 'Walk-forward', bh: 'Buy-and-hold', share: 'Janelas vencidas', dsr: 'Sharpe deflacionado', mc: 'Monte Carlo (p5 / p95 queda)', stability: 'Estabilidade',
    passed: 'Passou', failed: 'Reprovada', robust: 'Robusta', notRobust: 'Não robusta', matrix: 'Resumo entre séries', passedIn: 'passou em',
    none: 'Nenhuma estratégia sobreviveu à validação. Sem sinal — e essa é a resposta honesta.', bars: 'velas', source: 'Fonte', windowsTable: 'Janelas',
    reasons: {
      too_few_trades_walk_forward: 'poucas operações', does_not_beat_buy_and_hold_in_enough_windows: 'perde em janelas demais', compounded_walk_forward_below_buy_and_hold: 'abaixo do buy-and-hold',
      negative_walk_forward_return_after_costs: 'retorno negativo', deflated_sharpe_not_significant: 'Sharpe não significativo', monte_carlo_drawdown_too_large: 'queda provável grande demais', parameter_sensitive: 'depende do parâmetro',
    },
  },
  intel: {
    asset: 'Ativo', refresh: 'Atualizar', loading: 'Buscando fontes públicas…', unavailable: 'Indisponível', source: 'Fonte', updated: 'Coletado',
    liq: {
      title: 'Liquidações executadas', note: 'Onde as liquidações JÁ aconteceram (perpétuos USDT da OKX, API pública), por faixa de preço. Não é previsão de níveis futuros.',
      longs: 'Longs liquidados', shorts: 'Shorts liquidados', events: 'eventos', window: 'Janela', largest: 'Maiores', perp: 'Perpétuo (Hyperliquid)', oi: 'Interesse em aberto', funding: 'Funding', mark: 'Marcação',
    },
    sent: {
      title: 'Sentimento', note: 'Medida grosseira por léxico (pt/en/es) só nas mensagens que citam o ativo. X e CryptoPanic ficam indisponíveis sem API paga/chave.',
      overall: 'Geral', mentions: 'menções', positive: 'positivas', negative: 'negativas', reasons: { http_403: 'a fonte recusou nosso servidor', unreachable: 'fora do ar', requires_paid_api: 'exige API paga', requires_api_key: 'exige chave' },
    },
    flows: {
      title: 'Fluxos on-chain', note: 'Leitura da mainnet por RPC público. Rótulos de corretora vêm de exploradores públicos e podem estar errados.',
      base: 'Grandes transferências na Base', solana: 'Carteiras de corretoras na Solana', into: 'entrou na corretora', out: 'saiu da corretora', net: 'Saldo líquido para corretoras',
      depth: 'Profundidade real', size: 'Tamanho', impact: 'Impacto (Jupiter)', pools: 'Maiores pools', liquidity: 'Liquidez', none: 'Nada acima do limite agora.', blocks: 'blocos',
    },
  },
  record: {
    title: 'Histórico verificável', note: 'Cada resultado simulado e de testnet entra numa cadeia de hashes (SHA-256). Mudar ou apagar qualquer linha quebra todas as seguintes. É registro do passado, não promessa de retorno.',
    sync: 'Registrar resultados novos', syncing: 'Registrando…', verify: 'Cadeia íntegra', broken: 'Cadeia quebrada na linha', entries: 'registros', head: 'Hash da ponta',
    exportJson: 'Exportar JSON', exportCsv: 'Exportar CSV', empty: 'Nada registrado ainda.', kind: { paper_fill: 'simulado', testnet_trade: 'testnet' },
    paper: 'Simulado', testnet: 'Testnet', fills: 'execuções', realized: 'Realizado', wins: 'vencedoras', fees: 'Taxas', confirmed: 'confirmadas', failed: 'falharam', appended: 'novos registros',
  },
  chat: {
    title: 'Trade Chat', hint: 'Escreva o que quer fazer, em português, inglês ou espanhol. A IA só monta um rascunho; você revisa, aprova e assina na sua carteira. Só redes de teste.',
    placeholder: 'Ex.: compra USDC com 0,1 SOL na devnet', understand: 'Entender', thinking: 'Entendendo…', confirm: 'Criar proposta', edit: 'Editar', via: { ai: 'entendido pela IA', rules: 'entendido pelas regras' },
  },
  errors: {
    feature_disabled: 'Recurso desligado.', migration_pending: 'Banco ainda sem a tabela desta fase.', unknown_asset: 'Ativo não suportado.', invalid_selection: 'Escolha ativos e períodos.', too_many_series: 'No máximo 6 séries por vez.',
    mainnet_blocked: 'Rede principal bloqueada: só redes de teste.', forbidden_request: 'Pedido não permitido (alavancagem, automático ou chave).', not_a_trade: 'Não entendi uma operação de teste. Diga ativo, quantidade e rede.', ambiguous_amount: 'Não ficou claro quanto você quer pagar. Ex.: "compra USDC com 0,001 ETH na Base Sepolia".',
    too_long: 'Texto longo demais.', empty_text: 'Escreva o pedido.', track_record_conflict: 'Outro registro aconteceu ao mesmo tempo. Tente de novo.', generic: 'Algo falhou. Tente de novo.',
  },
}

type Dict = typeof pt

const en: Dict = {
  tabs: { robust: 'Robustness', intel: 'Live market', record: 'Verifiable record' },
  robust: {
    title: 'Robustness lab',
    note: 'A strategy only passes if it beats buy-and-hold after costs across several walk-forward windows (train on the past, test on the next stretch), with a Sharpe deflated by how many variations were tried, a Monte Carlo of its trades and stable parameters. Past results do not guarantee the future.',
    assets: 'Assets', intervals: 'Periods', windows: 'Windows', run: 'Run validation', running: 'Validating…',
    strategy: 'Strategy', wf: 'Walk-forward', bh: 'Buy-and-hold', share: 'Windows won', dsr: 'Deflated Sharpe', mc: 'Monte Carlo (p5 / p95 drawdown)', stability: 'Stability',
    passed: 'Passed', failed: 'Rejected', robust: 'Robust', notRobust: 'Not robust', matrix: 'Summary across series', passedIn: 'passed in',
    none: 'No strategy survived validation. No signal — and that is the honest answer.', bars: 'bars', source: 'Source', windowsTable: 'Windows',
    reasons: {
      too_few_trades_walk_forward: 'too few trades', does_not_beat_buy_and_hold_in_enough_windows: 'loses in too many windows', compounded_walk_forward_below_buy_and_hold: 'below buy-and-hold',
      negative_walk_forward_return_after_costs: 'negative return', deflated_sharpe_not_significant: 'Sharpe not significant', monte_carlo_drawdown_too_large: 'likely drawdown too large', parameter_sensitive: 'parameter-dependent',
    },
  },
  intel: {
    asset: 'Asset', refresh: 'Refresh', loading: 'Fetching public sources…', unavailable: 'Unavailable', source: 'Source', updated: 'Fetched',
    liq: {
      title: 'Executed liquidations', note: 'Where liquidations ALREADY happened (OKX USDT perpetuals, public API), by price band. Not a forecast of future levels.',
      longs: 'Longs liquidated', shorts: 'Shorts liquidated', events: 'events', window: 'Window', largest: 'Largest', perp: 'Perpetual (Hyperliquid)', oi: 'Open interest', funding: 'Funding', mark: 'Mark',
    },
    sent: {
      title: 'Sentiment', note: 'Rough lexicon score (pt/en/es) only on messages that mention the asset. X and CryptoPanic stay unavailable without a paid API/key.',
      overall: 'Overall', mentions: 'mentions', positive: 'positive', negative: 'negative', reasons: { http_403: 'the source refused our server', unreachable: 'down', requires_paid_api: 'needs a paid API', requires_api_key: 'needs a key' },
    },
    flows: {
      title: 'On-chain flows', note: 'Mainnet read through public RPC. Exchange labels come from public explorers and may be wrong.',
      base: 'Large transfers on Base', solana: 'Exchange wallets on Solana', into: 'into exchange', out: 'out of exchange', net: 'Net into exchanges',
      depth: 'Real depth', size: 'Size', impact: 'Impact (Jupiter)', pools: 'Largest pools', liquidity: 'Liquidity', none: 'Nothing above the threshold right now.', blocks: 'blocks',
    },
  },
  record: {
    title: 'Verifiable record', note: 'Every simulated and testnet result goes into a hash chain (SHA-256). Changing or deleting any line breaks every line after it. It is a record of the past, not a promise of returns.',
    sync: 'Record new results', syncing: 'Recording…', verify: 'Chain intact', broken: 'Chain broken at line', entries: 'records', head: 'Head hash',
    exportJson: 'Export JSON', exportCsv: 'Export CSV', empty: 'Nothing recorded yet.', kind: { paper_fill: 'simulated', testnet_trade: 'testnet' },
    paper: 'Simulated', testnet: 'Testnet', fills: 'fills', realized: 'Realized', wins: 'winners', fees: 'Fees', confirmed: 'confirmed', failed: 'failed', appended: 'new records',
  },
  chat: {
    title: 'Trade Chat', hint: 'Write what you want to do, in Portuguese, English or Spanish. The AI only builds a draft; you review, approve and sign in your wallet. Testnets only.',
    placeholder: 'E.g. buy USDC with 0.1 SOL on devnet', understand: 'Understand', thinking: 'Understanding…', confirm: 'Create proposal', edit: 'Edit', via: { ai: 'understood by AI', rules: 'understood by rules' },
  },
  errors: {
    feature_disabled: 'Feature off.', migration_pending: 'Database table for this phase is missing.', unknown_asset: 'Asset not supported.', invalid_selection: 'Pick assets and periods.', too_many_series: 'At most 6 series at a time.',
    mainnet_blocked: 'Mainnet blocked: testnets only.', forbidden_request: 'Request not allowed (leverage, automation or keys).', not_a_trade: 'I did not get a testnet trade. Say asset, amount and network.', ambiguous_amount: 'It is not clear how much you want to pay. E.g. "buy USDC with 0.001 ETH on Base Sepolia".',
    too_long: 'Text too long.', empty_text: 'Write your request.', track_record_conflict: 'Another record happened at the same time. Try again.', generic: 'Something failed. Try again.',
  },
}

const es: Dict = {
  tabs: { robust: 'Robustez', intel: 'Mercado en vivo', record: 'Historial verificable' },
  robust: {
    title: 'Laboratorio de robustez',
    note: 'La estrategia solo pasa si supera al buy-and-hold después de costos en varias ventanas walk-forward (entrena en el pasado, prueba en el tramo siguiente), con Sharpe deflactado por las variaciones probadas, Monte Carlo de las operaciones y parámetros estables. El pasado no garantiza el futuro.',
    assets: 'Activos', intervals: 'Períodos', windows: 'Ventanas', run: 'Ejecutar validación', running: 'Validando…',
    strategy: 'Estrategia', wf: 'Walk-forward', bh: 'Buy-and-hold', share: 'Ventanas ganadas', dsr: 'Sharpe deflactado', mc: 'Monte Carlo (p5 / caída p95)', stability: 'Estabilidad',
    passed: 'Pasó', failed: 'Rechazada', robust: 'Robusta', notRobust: 'No robusta', matrix: 'Resumen entre series', passedIn: 'pasó en',
    none: 'Ninguna estrategia sobrevivió a la validación. Sin señal — y esa es la respuesta honesta.', bars: 'velas', source: 'Fuente', windowsTable: 'Ventanas',
    reasons: {
      too_few_trades_walk_forward: 'pocas operaciones', does_not_beat_buy_and_hold_in_enough_windows: 'pierde en demasiadas ventanas', compounded_walk_forward_below_buy_and_hold: 'debajo del buy-and-hold',
      negative_walk_forward_return_after_costs: 'retorno negativo', deflated_sharpe_not_significant: 'Sharpe no significativo', monte_carlo_drawdown_too_large: 'caída probable demasiado grande', parameter_sensitive: 'depende del parámetro',
    },
  },
  intel: {
    asset: 'Activo', refresh: 'Actualizar', loading: 'Buscando fuentes públicas…', unavailable: 'No disponible', source: 'Fuente', updated: 'Recolectado',
    liq: {
      title: 'Liquidaciones ejecutadas', note: 'Dónde YA ocurrieron las liquidaciones (perpetuos USDT de OKX, API pública), por franja de precio. No es previsión de niveles futuros.',
      longs: 'Largos liquidados', shorts: 'Cortos liquidados', events: 'eventos', window: 'Ventana', largest: 'Mayores', perp: 'Perpetuo (Hyperliquid)', oi: 'Interés abierto', funding: 'Funding', mark: 'Marca',
    },
    sent: {
      title: 'Sentimiento', note: 'Medida aproximada por léxico (pt/en/es) solo en mensajes que citan el activo. X y CryptoPanic no están disponibles sin API de pago/clave.',
      overall: 'General', mentions: 'menciones', positive: 'positivas', negative: 'negativas', reasons: { http_403: 'la fuente rechazó nuestro servidor', unreachable: 'caída', requires_paid_api: 'requiere API de pago', requires_api_key: 'requiere clave' },
    },
    flows: {
      title: 'Flujos on-chain', note: 'Lectura de mainnet por RPC público. Las etiquetas de exchange vienen de exploradores públicos y pueden estar equivocadas.',
      base: 'Grandes transferencias en Base', solana: 'Billeteras de exchanges en Solana', into: 'entró al exchange', out: 'salió del exchange', net: 'Saldo neto hacia exchanges',
      depth: 'Profundidad real', size: 'Tamaño', impact: 'Impacto (Jupiter)', pools: 'Pools más grandes', liquidity: 'Liquidez', none: 'Nada por encima del límite ahora.', blocks: 'bloques',
    },
  },
  record: {
    title: 'Historial verificable', note: 'Cada resultado simulado y de testnet entra en una cadena de hashes (SHA-256). Cambiar o borrar cualquier línea rompe todas las siguientes. Es registro del pasado, no promesa de retorno.',
    sync: 'Registrar resultados nuevos', syncing: 'Registrando…', verify: 'Cadena íntegra', broken: 'Cadena rota en la línea', entries: 'registros', head: 'Hash de la punta',
    exportJson: 'Exportar JSON', exportCsv: 'Exportar CSV', empty: 'Nada registrado aún.', kind: { paper_fill: 'simulado', testnet_trade: 'testnet' },
    paper: 'Simulado', testnet: 'Testnet', fills: 'ejecuciones', realized: 'Realizado', wins: 'ganadoras', fees: 'Comisiones', confirmed: 'confirmadas', failed: 'fallaron', appended: 'registros nuevos',
  },
  chat: {
    title: 'Trade Chat', hint: 'Escribe lo que quieres hacer, en portugués, inglés o español. La IA solo arma un borrador; tú revisas, apruebas y firmas en tu billetera. Solo redes de prueba.',
    placeholder: 'Ej.: compra USDC con 0,1 SOL en devnet', understand: 'Entender', thinking: 'Entendiendo…', confirm: 'Crear propuesta', edit: 'Editar', via: { ai: 'entendido por la IA', rules: 'entendido por reglas' },
  },
  errors: {
    feature_disabled: 'Función apagada.', migration_pending: 'Falta la tabla de esta fase en la base.', unknown_asset: 'Activo no soportado.', invalid_selection: 'Elige activos y períodos.', too_many_series: 'Máximo 6 series a la vez.',
    mainnet_blocked: 'Red principal bloqueada: solo redes de prueba.', forbidden_request: 'Pedido no permitido (apalancamiento, automático o claves).', not_a_trade: 'No entendí una operación de prueba. Di activo, cantidad y red.', ambiguous_amount: 'No queda claro cuánto quieres pagar. Ej.: "compra USDC con 0,001 ETH en Base Sepolia".',
    too_long: 'Texto demasiado largo.', empty_text: 'Escribe el pedido.', track_record_conflict: 'Otro registro ocurrió al mismo tiempo. Intenta de nuevo.', generic: 'Algo falló. Intenta de nuevo.',
  },
}

export const TRADE_P4_UI: Record<TradeLang, Dict> = { pt, en, es }

export function p4Error(lang: TradeLang, code: string | undefined): string {
  const e = TRADE_P4_UI[lang].errors as Record<string, string>
  return (code && e[code]) || e.generic
}
