// Mensagens humanas para códigos do servidor (trade_ai / chat_extension / creative-router).
// Regra: o código cru NUNCA é o texto principal. Código desconhecido = frase genérica clara (o código fica só no
// atributo data-code do cartão, para suporte).
import type { Lang } from "../i18n";
import type { ProposalView } from "./trade";

export interface HumanError {
  text: string;
  /** Botão com destino no vertal.dev (caminho relativo ao SITE). */
  action?: { label: string; path: string };
  kind: "info" | "warn" | "error";
}

export const WALLET_PATH = "/trade?tab=wallet";
export const TOPUP_PATH = "/pricing";

type Dict = Record<string, string>;

const ERR: Record<Lang, Dict> = {
  pt: {
    wallet_not_connected: "Conecte a sua carteira desta rede no vertal.dev para montar a proposta. A extensão nunca guarda a sua chave.",
    mainnet_blocked: "Só testnet ou paper. Mainnet (dinheiro real) está desligada.",
    kill_switch_on: "As operações estão pausadas pelo botão de emergência.",
    chain_not_enabled: "Esta rede ainda não está ligada para a sua conta.",
    unknown_chain: "Não reconheci a rede. Diga devnet, Base Sepolia, Stellar testnet, etc.",
    invalid_side: "Diga se é compra ou venda.",
    invalid_amount: "O valor não é válido. Use um número (ex.: 0,1).",
    idempotency_key_required: "Algo falhou ao montar o pedido. Toque em Montar proposta de novo.",
    price_unavailable: "Não há preço confiável agora para este ativo. Tente em alguns minutos.",
    no_liquidity: "Não há liquidez para essa troca na testnet.",
    no_route: "Não achei rota de cotação agora. Tente outro valor ou ativo.",
    unknown_asset: "Esse ativo não existe nesta rede de teste.",
    insufficient_balance: "Saldo insuficiente na testnet para esse valor.",
    insufficient_reserve: "O saldo ficaria abaixo da reserva mínima da Stellar.",
    account_not_found: "Esta conta ainda não existe na testnet. Financie pelo Friendbot/faucet primeiro.",
    quote_expired_requote: "A cotação venceu. Monte a proposta de novo.",
    daily_limit_reached: "Você atingiu o limite diário de operações.",
    migration_pending: "O Trade está em manutenção agora. Tente mais tarde.",
    trade_disabled: "O Trade ainda não está liberado para a sua conta.",
    agent_disabled: "O modo Agir ainda não está liberado para a sua conta.",
    network_error: "Sem conexão com o vertal.dev. Confira a internet e tente de novo.",
    save_failed: "Não consegui salvar a proposta. Tente de novo.",
    quote_failed: "A cotação falhou agora. Tente de novo em instantes.",
    build_failed: "Não consegui montar a transação. Tente de novo.",
  },
  en: {
    wallet_not_connected: "Connect your wallet for this network on vertal.dev to build the proposal. The extension never holds your key.",
    mainnet_blocked: "Testnet or paper only. Mainnet (real money) is off.",
    kill_switch_on: "Trading is paused by the emergency switch.",
    chain_not_enabled: "This network is not enabled for your account yet.",
    unknown_chain: "I didn't recognize the network. Say devnet, Base Sepolia, Stellar testnet, etc.",
    invalid_side: "Say whether it's a buy or a sell.",
    invalid_amount: "That amount isn't valid. Use a number (e.g. 0.1).",
    idempotency_key_required: "Something failed while building the request. Tap Build proposal again.",
    price_unavailable: "No reliable price for this asset right now. Try again in a few minutes.",
    no_liquidity: "There's no liquidity for this swap on testnet.",
    no_route: "No quote route right now. Try another amount or asset.",
    unknown_asset: "That asset doesn't exist on this test network.",
    insufficient_balance: "Not enough testnet balance for that amount.",
    insufficient_reserve: "The balance would fall below the Stellar minimum reserve.",
    account_not_found: "This account doesn't exist on testnet yet. Fund it with Friendbot/faucet first.",
    quote_expired_requote: "The quote expired. Build the proposal again.",
    daily_limit_reached: "You reached the daily trading limit.",
    migration_pending: "Trade is under maintenance right now. Try later.",
    trade_disabled: "Trade is not enabled for your account yet.",
    agent_disabled: "Act mode is not enabled for your account yet.",
    network_error: "Can't reach vertal.dev. Check your connection and try again.",
    save_failed: "Couldn't save the proposal. Try again.",
    quote_failed: "The quote failed just now. Try again shortly.",
    build_failed: "Couldn't build the transaction. Try again.",
  },
  es: {
    wallet_not_connected: "Conecta tu billetera de esta red en vertal.dev para armar la propuesta. La extensión nunca guarda tu clave.",
    mainnet_blocked: "Solo testnet o paper. Mainnet (dinero real) está apagada.",
    kill_switch_on: "Las operaciones están pausadas por el botón de emergencia.",
    chain_not_enabled: "Esta red todavía no está habilitada para tu cuenta.",
    unknown_chain: "No reconocí la red. Di devnet, Base Sepolia, Stellar testnet, etc.",
    invalid_side: "Di si es compra o venta.",
    invalid_amount: "El monto no es válido. Usa un número (ej.: 0,1).",
    idempotency_key_required: "Algo falló al armar el pedido. Toca Armar propuesta de nuevo.",
    price_unavailable: "No hay un precio confiable ahora para este activo. Intenta en unos minutos.",
    no_liquidity: "No hay liquidez para este swap en testnet.",
    no_route: "No encontré ruta de cotización ahora. Prueba otro monto o activo.",
    unknown_asset: "Ese activo no existe en esta red de prueba.",
    insufficient_balance: "Saldo insuficiente en testnet para ese monto.",
    insufficient_reserve: "El saldo quedaría por debajo de la reserva mínima de Stellar.",
    account_not_found: "Esta cuenta todavía no existe en testnet. Fondéala con Friendbot/faucet primero.",
    quote_expired_requote: "La cotización venció. Arma la propuesta de nuevo.",
    daily_limit_reached: "Llegaste al límite diario de operaciones.",
    migration_pending: "Trade está en mantenimiento ahora. Intenta más tarde.",
    trade_disabled: "Trade todavía no está habilitado para tu cuenta.",
    agent_disabled: "El modo Actuar todavía no está habilitado para tu cuenta.",
    network_error: "No hay conexión con vertal.dev. Revisa internet e intenta de nuevo.",
    save_failed: "No pude guardar la propuesta. Intenta de nuevo.",
    quote_failed: "La cotización falló ahora. Intenta de nuevo en un momento.",
    build_failed: "No pude armar la transacción. Intenta de nuevo.",
  },
};

const LABELS: Record<Lang, { connectWallet: string; topUp: string; generic: string; session: string; credits: string; rate: string }> = {
  pt: { connectWallet: "Conectar carteira no vertal.dev", topUp: "Recarregar no vertal.dev", generic: "Não foi possível agora. Tente de novo em instantes.", session: "Sua sessão expirou. Entre de novo.", credits: "Seus créditos acabaram. Recarregue no vertal.dev.", rate: "Muitas mensagens em pouco tempo. Aguarde um minuto." },
  en: { connectWallet: "Connect wallet on vertal.dev", topUp: "Top up on vertal.dev", generic: "Couldn't do it right now. Try again in a moment.", session: "Your session expired. Sign in again.", credits: "You're out of credits. Top up on vertal.dev.", rate: "Too many messages too fast. Wait a minute." },
  es: { connectWallet: "Conectar billetera en vertal.dev", topUp: "Recargar en vertal.dev", generic: "No se pudo ahora. Inténtalo de nuevo en un momento.", session: "Tu sesión expiró. Entra de nuevo.", credits: "Te quedaste sin créditos. Recarga en vertal.dev.", rate: "Demasiados mensajes seguidos. Espera un minuto." },
};

export function errorKind(code: string | undefined): "session" | "credits" | "rate" | "generic" {
  if (!code) return "generic";
  if (code === "invalid_token" || code === "missing_authorization" || code === "Unauthorized" || code === "not_signed_in") return "session";
  if (code === "deduction_failed" || code === "insufficient_credits") return "credits";
  if (code.startsWith("rate_limit") || code === "too_many_requests") return "rate";
  return "generic";
}

/** Código do servidor → frase clara (+ botão quando há o que fazer). Nunca devolve o código cru como texto. */
export function humanError(code: string | undefined, lang: Lang): HumanError {
  const L = LABELS[lang] ?? LABELS.pt;
  const c = String(code ?? "");
  if (c === "wallet_not_connected") return { text: ERR[lang].wallet_not_connected, action: { label: L.connectWallet, path: WALLET_PATH }, kind: "warn" };
  const k = errorKind(c);
  if (k === "session") return { text: L.session, kind: "error" };
  if (k === "credits") return { text: L.credits, action: { label: L.topUp, path: TOPUP_PATH }, kind: "warn" };
  if (k === "rate") return { text: L.rate, kind: "warn" };
  const t = ERR[lang]?.[c];
  if (t) return { text: t, kind: c === "mainnet_blocked" || c === "kill_switch_on" ? "warn" : "error" };
  return { text: L.generic, kind: "error" };
}

// ─── Proposta recusada: o porquê em palavras simples ─────────────────────────────────────────────────────────────

const VETO: Record<Lang, Dict> = {
  pt: {
    invalid_amount: "o valor é zero ou inválido",
    over_max_trade: "o valor passa do máximo por operação",
    over_daily_limit: "o valor passaria do seu limite diário",
    over_daily_count: "você já fez o número máximo de operações hoje",
    slippage_too_high: "o deslizamento pedido é alto demais",
    price_sources_diverge: "as fontes de preço discordam demais entre si (risco de preço errado)",
    spread_too_wide: "a diferença entre compra e venda (spread) está larga demais",
    order_book_too_thin: "o livro de ofertas está raso demais (pouca liquidez)",
    size_vs_depth_too_large: "o valor é grande demais para a liquidez disponível",
    exit_would_slip_too_much: "sair dessa posição depois custaria caro demais (deslizamento na saída)",
    backtest_failed: "a estratégia não passou no backtest",
    no_clear_regime: "o mercado está sem tendência clara agora",
    over_position_size_cap: "o valor passa do tamanho máximo de posição para a sua banca",
    mainnet_blocked_phase1: "rede principal (dinheiro real) está recusada nesta fase",
    _other: "uma regra de segurança do controle de risco bloqueou a operação",
  },
  en: {
    invalid_amount: "the amount is zero or invalid",
    over_max_trade: "the amount is above the per-trade maximum",
    over_daily_limit: "the amount would exceed your daily limit",
    over_daily_count: "you already made the maximum number of trades today",
    slippage_too_high: "the requested slippage is too high",
    price_sources_diverge: "price sources disagree too much (risk of a wrong price)",
    spread_too_wide: "the buy/sell spread is too wide",
    order_book_too_thin: "the order book is too thin (low liquidity)",
    size_vs_depth_too_large: "the amount is too large for the available liquidity",
    exit_would_slip_too_much: "exiting this position later would cost too much (exit slippage)",
    backtest_failed: "the strategy failed its backtest",
    no_clear_regime: "the market has no clear trend right now",
    over_position_size_cap: "the amount is above the max position size for your bankroll",
    mainnet_blocked_phase1: "mainnet (real money) is refused in this phase",
    _other: "a risk-control safety rule blocked the trade",
  },
  es: {
    invalid_amount: "el monto es cero o inválido",
    over_max_trade: "el monto supera el máximo por operación",
    over_daily_limit: "el monto superaría tu límite diario",
    over_daily_count: "ya hiciste el número máximo de operaciones hoy",
    slippage_too_high: "el deslizamiento pedido es demasiado alto",
    price_sources_diverge: "las fuentes de precio discrepan demasiado (riesgo de precio erróneo)",
    spread_too_wide: "la diferencia entre compra y venta (spread) es demasiado amplia",
    order_book_too_thin: "el libro de órdenes es muy poco profundo (poca liquidez)",
    size_vs_depth_too_large: "el monto es demasiado grande para la liquidez disponible",
    exit_would_slip_too_much: "salir de esta posición después costaría demasiado (deslizamiento de salida)",
    backtest_failed: "la estrategia no pasó el backtest",
    no_clear_regime: "el mercado no tiene tendencia clara ahora",
    over_position_size_cap: "el monto supera el tamaño máximo de posición para tu banca",
    mainnet_blocked_phase1: "mainnet (dinero real) está rechazada en esta fase",
    _other: "una regla de seguridad del control de riesgo bloqueó la operación",
  },
};

const SIM: Record<Lang, { fees: string; noAccount: string; balance: string; reverted: string; generic: string; title: string; titleSim: string }> = {
  pt: {
    fees: "falta saldo de teste na carteira para pagar a taxa da rede (pegue SOL/ETH de teste num faucet)",
    noAccount: "a sua carteira ainda não existe nesta testnet (precisa receber saldo de teste primeiro, num faucet)",
    balance: "saldo insuficiente na carteira para esse valor",
    reverted: "a simulação da troca falhou na rede (a transação seria revertida)",
    generic: "a simulação da transação falhou",
    title: "Proposta recusada pelo controle de risco",
    titleSim: "Proposta recusada na simulação",
  },
  en: {
    fees: "your wallet lacks test balance to pay the network fee (get test SOL/ETH from a faucet)",
    noAccount: "your wallet doesn't exist on this testnet yet (it needs test funds from a faucet first)",
    balance: "not enough balance in the wallet for that amount",
    reverted: "the swap simulation failed on-chain (the transaction would revert)",
    generic: "the transaction simulation failed",
    title: "Proposal refused by risk control",
    titleSim: "Proposal refused in simulation",
  },
  es: {
    fees: "falta saldo de prueba en la billetera para pagar la comisión de la red (consigue SOL/ETH de prueba en un faucet)",
    noAccount: "tu billetera todavía no existe en esta testnet (necesita saldo de prueba de un faucet primero)",
    balance: "saldo insuficiente en la billetera para ese monto",
    reverted: "la simulación del swap falló en la red (la transacción se revertiría)",
    generic: "la simulación de la transacción falló",
    title: "Propuesta rechazada por el control de riesgo",
    titleSim: "Propuesta rechazada en la simulación",
  },
};

/** Classifica o erro cru de simulação (RPC Solana/EVM/Stellar/CKB) numa razão simples. */
export function simulationReason(raw: string | null | undefined, lang: Lang): string {
  const s = SIM[lang] ?? SIM.pt;
  const e = String(raw ?? "");
  if (/InsufficientFundsForFee|InvalidAccountForFee|OutOfFunds|insufficient funds for (gas|intrinsic)|gas required exceeds|insufficient funds for transfer|insufficient_fee/i.test(e)) return s.fees;
  if (/AccountNotFound|account_not_found|account not found|could not find account/i.test(e)) return s.noAccount;
  if (/insufficient_balance|InsufficientFunds|insufficient (lamports|funds|balance)|transfer amount exceeds balance|"Custom":1\b/i.test(e)) return s.balance;
  if (/revert|InstructionError|execution reverted|slippage/i.test(e)) return s.reverted;
  const known = ERR[lang]?.[e];
  return known ? known.replace(/\.$/, "").replace(/^./, (c) => c.toLowerCase()) : s.generic;
}

export interface Rejection { title: string; reasons: string[] }

/** Razões em palavras simples para uma proposta recusada (vetos de risco e/ou simulação). null = não foi recusada. */
export function rejectionReasons(p: ProposalView | null, lang: Lang): Rejection | null {
  if (!p || p.state === "awaiting_approval" || p.state === "approved" || p.state === "submitted" || p.state === "confirmed") return null;
  const rejected = p.state === "rejected" || p.riskAllowed === false || p.vetoes.length > 0 || p.simulationOk === false;
  if (!rejected) return null;
  const v = VETO[lang] ?? VETO.pt;
  const s = SIM[lang] ?? SIM.pt;
  const reasons = p.vetoes.map((c) => v[c] ?? v._other);
  const fromSim = p.simulationOk === false;
  if (fromSim) reasons.push(simulationReason(p.simulationError, lang));
  if (!reasons.length) reasons.push(s.generic);
  return { title: fromSim && !p.vetoes.length ? s.titleSim : s.title, reasons: [...new Set(reasons)].map((r) => r.replace(/^./, (c) => c.toUpperCase())) };
}
