// Vertal Trade AI · Fase 6 · textos (pt/en/es). Sem promessa de retorno; tudo rotulado como pesquisa/simulado/testnet.
import type { TradeLang } from './i18n'

export const TRADE_P6_UI = {
  pt: {
    tabs: { research: 'Pesquisa', risk: 'Risco', leaders: 'Ranking', devswap: 'Troca devnet' },
    analyst: { title: 'Analista com fontes', run: 'Analisar', sources: 'Fontes', fallback: 'Texto automático', ai: 'IA' },
    lab: { title: 'Laboratório v2', run: 'Rodar', noSignal: 'Sem sinal: nenhuma estratégia ganhou do comprar e segurar depois das taxas, de forma consistente.', signal: 'Passou na porta de pesquisa. Isso não é recomendação.', noData: 'Sem dados suficientes.', strategy: 'Estratégia', wf: 'Walk-forward', holdout: 'Trecho final', bh: 'Comprar e segurar', why: 'Motivo', source: 'Fonte' },
    risk: { title: 'Risco da carteira', run: 'Calcular', vol: 'Volatilidade anual', var95: 'Perda em 1 dia (95%)', var99: 'Perda em 1 dia (99%)', cvar: 'Média das piores perdas (95%)', dd: 'Maior queda', weights: 'Pesos', corr: 'Correlação', warn: 'Avisos', past: 'Medidas do passado com os pesos de hoje. Não é previsão.', empty: 'Nada na carteira simulada nem nas testnets.' },
    leaders: { title: 'Ranking dos agentes (simulado)', run: 'Atualizar', verified: 'Histórico verificado', broken: 'Histórico NÃO confere — sem ranking', small: 'amostra pequena', manual: 'Suas operações manuais', past: 'Resultados passados do simulado. Não são promessa.', agent: 'Agente', closed: 'Fechadas', win: 'Acerto', net: 'Resultado líquido' },
    devswap: { title: 'Troca real na Solana devnet', note: 'Pool Orca SOL/devUSDC na devnet. Tokens de devnet não têm valor. Você assina na sua carteira.', amount: 'Quantidade (SOL de devnet)', quote: 'Cotar', build: 'Montar e assinar', minOut: 'Mínimo a receber', est: 'Estimado', sim: 'Simulação na devnet', ok: 'ok', fail: 'falhou', done: 'Troca confirmada na devnet', walletNeeded: 'Vincule uma carteira Solana na aba Carteira.' },
    errors: { generic: 'Não deu certo agora. Tente de novo.' },
  },
  en: {
    tabs: { research: 'Research', risk: 'Risk', leaders: 'Leaderboard', devswap: 'Devnet swap' },
    analyst: { title: 'Analyst with sources', run: 'Analyse', sources: 'Sources', fallback: 'Automatic text', ai: 'AI' },
    lab: { title: 'Lab v2', run: 'Run', noSignal: 'No signal: no strategy consistently beat buy-and-hold after fees.', signal: 'Passed the research gate. This is not a recommendation.', noData: 'Not enough data.', strategy: 'Strategy', wf: 'Walk-forward', holdout: 'Final hold-out', bh: 'Buy and hold', why: 'Reason', source: 'Source' },
    risk: { title: 'Portfolio risk', run: 'Calculate', vol: 'Annual volatility', var95: '1-day loss (95%)', var99: '1-day loss (99%)', cvar: 'Average of worst losses (95%)', dd: 'Max drawdown', weights: 'Weights', corr: 'Correlation', warn: 'Warnings', past: 'Past measurements with today’s weights. Not a forecast.', empty: 'Nothing in the paper account or testnets.' },
    leaders: { title: 'Agent leaderboard (paper)', run: 'Refresh', verified: 'History verified', broken: 'History does NOT verify — no ranking', small: 'small sample', manual: 'Your manual trades', past: 'Past paper results. Not a promise.', agent: 'Agent', closed: 'Closed', win: 'Win rate', net: 'Net result' },
    devswap: { title: 'Real swap on Solana devnet', note: 'Orca SOL/devUSDC pool on devnet. Devnet tokens have no value. You sign in your wallet.', amount: 'Amount (devnet SOL)', quote: 'Quote', build: 'Build and sign', minOut: 'Minimum received', est: 'Estimated', sim: 'Devnet simulation', ok: 'ok', fail: 'failed', done: 'Swap confirmed on devnet', walletNeeded: 'Link a Solana wallet in the Wallet tab.' },
    errors: { generic: 'That didn’t work right now. Try again.' },
  },
  es: {
    tabs: { research: 'Investigación', risk: 'Riesgo', leaders: 'Ranking', devswap: 'Swap devnet' },
    analyst: { title: 'Analista con fuentes', run: 'Analizar', sources: 'Fuentes', fallback: 'Texto automático', ai: 'IA' },
    lab: { title: 'Laboratorio v2', run: 'Ejecutar', noSignal: 'Sin señal: ninguna estrategia le ganó de forma consistente a comprar y mantener después de comisiones.', signal: 'Pasó la puerta de investigación. No es una recomendación.', noData: 'No hay datos suficientes.', strategy: 'Estrategia', wf: 'Walk-forward', holdout: 'Tramo final', bh: 'Comprar y mantener', why: 'Motivo', source: 'Fuente' },
    risk: { title: 'Riesgo de la cartera', run: 'Calcular', vol: 'Volatilidad anual', var95: 'Pérdida en 1 día (95%)', var99: 'Pérdida en 1 día (99%)', cvar: 'Promedio de las peores pérdidas (95%)', dd: 'Mayor caída', weights: 'Pesos', corr: 'Correlación', warn: 'Avisos', past: 'Medidas del pasado con los pesos de hoy. No es una previsión.', empty: 'Nada en la cuenta simulada ni en las testnets.' },
    leaders: { title: 'Ranking de agentes (simulado)', run: 'Actualizar', verified: 'Historial verificado', broken: 'El historial NO coincide — sin ranking', small: 'muestra pequeña', manual: 'Tus operaciones manuales', past: 'Resultados pasados del simulado. No son una promesa.', agent: 'Agente', closed: 'Cerradas', win: 'Acierto', net: 'Resultado neto' },
    devswap: { title: 'Swap real en Solana devnet', note: 'Pool Orca SOL/devUSDC en devnet. Los tokens de devnet no tienen valor. Firmas en tu billetera.', amount: 'Cantidad (SOL de devnet)', quote: 'Cotizar', build: 'Armar y firmar', minOut: 'Mínimo a recibir', est: 'Estimado', sim: 'Simulación en devnet', ok: 'ok', fail: 'falló', done: 'Swap confirmado en devnet', walletNeeded: 'Vincula una billetera Solana en la pestaña Billetera.' },
    errors: { generic: 'No funcionó ahora. Inténtalo de nuevo.' },
  },
} as const satisfies Record<TradeLang, unknown>

export type P6Ui = (typeof TRADE_P6_UI)['pt']
