// Vertal Trade AI · Fase 8 · motivo de proposta recusada em palavras simples (pt/en/es) na página /trade.
// Mesma lógica da extensão (extension/src/lib/messages.ts): o código cru do servidor NUNCA é o texto principal; código
// desconhecido vira uma frase genérica clara (o código fica só no atributo data-code, para suporte).
// Só aparece com o flag do servidor VERTAL_TRADE_HUMAN_REASONS (status.phase8.humanReasons).
import type { TradeLang } from './i18n'

type Dict = Record<string, string>

const VETO: Record<TradeLang, Dict> = {
  pt: {
    invalid_amount: 'o valor é zero ou inválido',
    over_max_trade: 'o valor passa do máximo por operação',
    over_daily_limit: 'o valor passaria do seu limite diário',
    over_daily_count: 'você já fez o número máximo de operações hoje',
    slippage_too_high: 'o deslizamento pedido é alto demais',
    price_sources_diverge: 'as fontes de preço discordam demais entre si (risco de preço errado)',
    spread_too_wide: 'a diferença entre compra e venda (spread) está larga demais',
    order_book_too_thin: 'o livro de ofertas está raso demais (pouca liquidez)',
    size_vs_depth_too_large: 'o valor é grande demais para a liquidez disponível',
    exit_would_slip_too_much: 'sair dessa posição depois custaria caro demais (deslizamento na saída)',
    backtest_failed: 'a estratégia não passou no backtest',
    no_clear_regime: 'o mercado está sem tendência clara agora',
    over_position_size_cap: 'o valor passa do tamanho máximo de posição para a sua banca',
    mainnet_blocked_phase1: 'rede principal (dinheiro real) está recusada nesta fase',
    _other: 'uma regra de segurança do controle de risco bloqueou a operação',
  },
  en: {
    invalid_amount: 'the amount is zero or invalid',
    over_max_trade: 'the amount is above the per-trade maximum',
    over_daily_limit: 'the amount would exceed your daily limit',
    over_daily_count: 'you already made the maximum number of trades today',
    slippage_too_high: 'the requested slippage is too high',
    price_sources_diverge: 'price sources disagree too much (risk of a wrong price)',
    spread_too_wide: 'the buy/sell spread is too wide',
    order_book_too_thin: 'the order book is too thin (low liquidity)',
    size_vs_depth_too_large: 'the amount is too large for the available liquidity',
    exit_would_slip_too_much: 'exiting this position later would cost too much (exit slippage)',
    backtest_failed: 'the strategy failed its backtest',
    no_clear_regime: 'the market has no clear trend right now',
    over_position_size_cap: 'the amount is above the max position size for your bankroll',
    mainnet_blocked_phase1: 'mainnet (real money) is refused in this phase',
    _other: 'a risk-control safety rule blocked the trade',
  },
  es: {
    invalid_amount: 'el monto es cero o inválido',
    over_max_trade: 'el monto supera el máximo por operación',
    over_daily_limit: 'el monto superaría tu límite diario',
    over_daily_count: 'ya hiciste el número máximo de operaciones hoy',
    slippage_too_high: 'el deslizamiento pedido es demasiado alto',
    price_sources_diverge: 'las fuentes de precio discrepan demasiado (riesgo de precio erróneo)',
    spread_too_wide: 'la diferencia entre compra y venta (spread) es demasiado amplia',
    order_book_too_thin: 'el libro de órdenes es muy poco profundo (poca liquidez)',
    size_vs_depth_too_large: 'el monto es demasiado grande para la liquidez disponible',
    exit_would_slip_too_much: 'salir de esta posición después costaría demasiado (deslizamiento de salida)',
    backtest_failed: 'la estrategia no pasó el backtest',
    no_clear_regime: 'el mercado no tiene tendencia clara ahora',
    over_position_size_cap: 'el monto supera el tamaño máximo de posición para tu banca',
    mainnet_blocked_phase1: 'mainnet (dinero real) está rechazada en esta fase',
    _other: 'una regla de seguridad del control de riesgo bloqueó la operación',
  },
}

const SIM: Record<TradeLang, { fees: string; noAccount: string; balance: string; reverted: string; generic: string; title: string; titleSim: string; faucetHint: string }> = {
  pt: {
    fees: 'falta saldo de teste na carteira para pagar a taxa da rede (pegue SOL/ETH de teste num faucet)',
    noAccount: 'a sua carteira ainda não existe nesta testnet (precisa receber saldo de teste primeiro, num faucet)',
    balance: 'saldo insuficiente na carteira para esse valor',
    reverted: 'a simulação da troca falhou na rede (a transação seria revertida)',
    generic: 'a simulação da transação falhou',
    title: 'Proposta recusada pelo controle de risco',
    titleSim: 'Proposta recusada na simulação',
    faucetHint: 'Veja o guia da carteira na aba Carteira para pegar saldo de teste.',
  },
  en: {
    fees: 'your wallet lacks test balance to pay the network fee (get test SOL/ETH from a faucet)',
    noAccount: "your wallet doesn't exist on this testnet yet (it needs test funds from a faucet first)",
    balance: 'not enough balance in the wallet for that amount',
    reverted: 'the swap simulation failed on-chain (the transaction would revert)',
    generic: 'the transaction simulation failed',
    title: 'Proposal refused by risk control',
    titleSim: 'Proposal refused in simulation',
    faucetHint: 'See the wallet guide in the Wallet tab to get test funds.',
  },
  es: {
    fees: 'falta saldo de prueba en la billetera para pagar la comisión de la red (consigue SOL/ETH de prueba en un faucet)',
    noAccount: 'tu billetera todavía no existe en esta testnet (necesita saldo de prueba de un faucet primero)',
    balance: 'saldo insuficiente en la billetera para ese monto',
    reverted: 'la simulación del swap falló en la red (la transacción se revertiría)',
    generic: 'la simulación de la transacción falló',
    title: 'Propuesta rechazada por el control de riesgo',
    titleSim: 'Propuesta rechazada en la simulación',
    faucetHint: 'Mira la guía de billetera en la pestaña Billetera para conseguir saldo de prueba.',
  },
}

export type SimKind = 'fees' | 'noAccount' | 'balance' | 'reverted' | 'generic'

/** Classifica o erro cru de simulação (RPC Solana/EVM/Stellar/CKB). */
export function simulationKind(raw: string | null | undefined): SimKind {
  const e = String(raw ?? '')
  if (/InsufficientFundsForFee|InvalidAccountForFee|OutOfFunds|insufficient funds for (gas|intrinsic)|gas required exceeds|insufficient funds for transfer|insufficient_fee/i.test(e)) return 'fees'
  if (/AccountNotFound|account_not_found|account not found|could not find account/i.test(e)) return 'noAccount'
  if (/insufficient_balance|InsufficientFunds|insufficient (lamports|funds|balance)|transfer amount exceeds balance|"Custom":1\b/i.test(e)) return 'balance'
  if (/revert|InstructionError|execution reverted|slippage/i.test(e)) return 'reverted'
  return 'generic'
}

export interface HumanRejection {
  title: string
  reasons: string[]
  /** Falta saldo de teste / conta inexistente: a tela mostra o atalho para o guia de carteira com faucet. */
  needsFaucet: boolean
  faucetHint: string | null
  /** Códigos crus, só para o atributo data-code (suporte). Nunca o texto principal. */
  codes: string[]
}

interface ProposalLike { state?: string; risk?: { vetoes?: string[]; allowed?: boolean } | null; simulation?: { ok?: boolean; error?: string | null } | null }

const cap = (s: string) => s.replace(/^./, (c) => c.toUpperCase())

/** Razões em palavras simples para uma proposta recusada (vetos de risco e/ou simulação). null = não foi recusada. */
export function humanRejection(p: ProposalLike | null | undefined, lang: TradeLang): HumanRejection | null {
  if (!p) return null
  if (p.state === 'approved' || p.state === 'submitted' || p.state === 'confirmed') return null
  const vetoes = Array.isArray(p.risk?.vetoes) ? p.risk!.vetoes!.map(String) : []
  const simFailed = p.simulation?.ok === false
  const rejected = p.state === 'rejected' || p.risk?.allowed === false || vetoes.length > 0 || simFailed
  if (!rejected) return null
  const v = VETO[lang] ?? VETO.pt
  const s = SIM[lang] ?? SIM.pt
  const reasons = vetoes.map((c) => v[c] ?? v._other)
  let needsFaucet = false
  if (simFailed) {
    const k = simulationKind(p.simulation?.error)
    needsFaucet = k === 'fees' || k === 'noAccount'
    reasons.push(s[k])
  }
  if (!reasons.length) reasons.push(s.generic)
  const codes = [...vetoes, ...(simFailed && p.simulation?.error ? [String(p.simulation.error).slice(0, 80)] : [])]
  return {
    title: simFailed && !vetoes.length ? s.titleSim : s.title,
    reasons: [...new Set(reasons)].map(cap),
    needsFaucet,
    faucetHint: needsFaucet ? s.faucetHint : null,
    codes,
  }
}
