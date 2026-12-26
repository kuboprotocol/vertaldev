// Vertal Trade AI · configuração (lógica pura: sem Deno, sem rede). Aditivo e DESLIGADO por padrão.
//
// O projeto Supabase está no limite de segredos (100), então tudo vem de chaves VERTAL_TRADE_* dentro do JSON que
// já existe (VERTAL_GPU_CONFIG). Um segredo avulso com o mesmo nome vence. Nada aqui assina ou guarda chave.
//
//   VERTAL_TRADE_ENABLED        "true" liga o módulo no servidor (padrão: desligado)
//   VERTAL_TRADE_USER_IDS       lista de ids (texto, separados por vírgula). Vazia = NINGUÉM. Nunca "*" nesta fase.
//   VERTAL_TRADE_KILL_SWITCH    "true" = pânico: nenhuma proposta nova, nenhuma aprovação, nenhuma transmissão
//   VERTAL_TRADE_MAINNET        fica DESLIGADO. Mesmo ligado, a Fase 1 recusa mainnet (precisa de validação jurídica)
//   VERTAL_TRADE_MAX_TRADE_USD  teto por operação (padrão 100)
//   VERTAL_TRADE_DAILY_USD      teto diário por usuário (padrão 300)
//   VERTAL_TRADE_DAILY_COUNT    máximo de operações por dia (padrão 20)
//   VERTAL_TRADE_MAX_SLIPPAGE_BPS  deslizamento máximo aceito (padrão 100 = 1%)
//   VERTAL_TRADE_FEE_BPS        taxa da plataforma em bps (padrão 10 = 0,10%) — só calculada e registrada na Fase 1
//   VERTAL_TRADE_COINGECKO_KEY  chave CoinGecko (se COINGECKO_API_KEY não existir como segredo)
//   VERTAL_TRADE_CMC_KEY        chave CoinMarketCap (se COINMARKETCAP_API_KEY / CMC_API_KEY não existirem)
//   VERTAL_TRADE_RPC_<chave>    RPC próprio por rede (ex.: VERTAL_TRADE_RPC_SOLANA_DEVNET)
//   Fase 2 (cada rede com o SEU flag, todos desligados por padrão; só testnet):
//   VERTAL_TRADE_CHAIN_STELLAR  Stellar testnet (Freighter, path payment real na SDEX de teste)
//   VERTAL_TRADE_CHAIN_BOBA     Boba Sepolia (MetaMask; sem DEX oficial na testnet → cotação de referência + tx de teste)
//   VERTAL_TRADE_CHAIN_NERVOS   Nervos CKB testnet (JoyID; sem DEX → referência + transferência de teste para si mesmo)
//   VERTAL_TRADE_CHAIN_SHIBARIUM Shibarium Puppynet (MetaMask; ShibaSwap não existe na Puppynet → referência + tx de teste)
//   VERTAL_TRADE_AI_ANALYST     texto do analista pela Vertal AI Gateway (reserva: texto determinístico)
//   VERTAL_TRADE_PUBLIC_SIGNALS fontes públicas grátis: Fear & Greed (alternative.me), volume de DEX (DefiLlama),
//                               métricas on-chain por RPC público (Solana TPS, gás da Base)
//   Fase 3 (tudo SIMULADO ou só leitura; nenhum dinheiro real; todos desligados por padrão):
//   VERTAL_TRADE_PAPER          paper trading: carteira virtual por usuário contra preços reais da mainnet
//   VERTAL_TRADE_BACKTEST_LAB   laboratório de backtest (OHLCV histórico público, fora da amostra, custos)
//   VERTAL_TRADE_PORTFOLIO      portfólio + PnL (6 testnets + conta simulada) e histórico unificado (CSV)
//   VERTAL_TRADE_ALERTS         alertas de preço/regime/risco no Vertal Chat — SÓ AVISO, nunca executa
//   VERTAL_TRADE_SECURITY_MONITOR tela de monitoramento (eventos de segurança, limites, kill switch, auditoria)
//   Fase 4 (todos desligados por padrão; nada mexe com dinheiro real):
//   VERTAL_TRADE_ROBUSTNESS_LAB   walk-forward, vários ativos/períodos, sensibilidade, Monte Carlo, Sharpe deflacionado
//   VERTAL_TRADE_LIQUIDATIONS     mapa de liquidações EXECUTADAS (OKX pública) + contexto Hyperliquid; senão "indisponível"
//   VERTAL_TRADE_SENTIMENT        sentimento de fontes públicas grátis (Reddit JSON, prévias públicas do Telegram); X fica indisponível
//   VERTAL_TRADE_ONCHAIN_FLOWS    grandes transferências (Base/Solana, RPC público) + profundidade de DEX (Jupiter, DexScreener)
//   VERTAL_TRADE_CHAT             Trade Chat por IA (Vertal AI Gateway) → intenção estruturada → mesmo pipeline (aprovação + assinatura)
//   VERTAL_TRADE_TRACK_RECORD     histórico verificável (cadeia de hashes) do paper e das testnets, exportável
//   VERTAL_TRADE_PRICE_FALLBACK   preço de reserva DefiLlama + Kraken quando a CoinGecko pública falha (sem chave)
//   Fase 5 (endurecimento e beta; cada recurso com o PRÓPRIO flag, todos desligados por padrão; nada de dinheiro real):
//   VERTAL_TRADE_RATE_LIMITS      limite por usuário e por op (janela de 60 s; tabela trade_rate_limits). Sem tabela = segue (log)
//   VERTAL_TRADE_METRICS          métricas (latência, erros, falhas de fonte, aprovações) → aba Monitoramento
//   VERTAL_TRADE_ADMIN_CONSOLE    console de beta só para admin (is_admin): lista de acesso e limites por usuário, com auditoria.
//                                 A lista do VERTAL_TRADE_USER_IDS continua sendo a raiz; o console só ACRESCENTA quem o admin liberar
//                                 (ninguém é liberado por padrão) e os limites por usuário só podem APERTAR os globais.
//   VERTAL_TRADE_ONBOARDING       tutorial (pt/en/es): não custódia, aprovação, testnet/paper, risco, faucets oficiais
//   VERTAL_TRADE_ALERT_NOTIFY     avisos dos alertas no app (central + notificação do navegador), opt-in, só aviso
//   VERTAL_TRADE_ALERT_EMAIL      sub-flag: avisos por e-mail (Resend já existente), opt-in, com limite diário e intervalo mínimo
//   VERTAL_TRADE_SCHEDULED_PAPER  agentes do paper em horário agendado (opt-in por usuário; só a conta SIMULADA; pg_cron →
//                                 ?app=trade_cron com o cabeçalho x-vertal-trade-cron = VERTAL_TRADE_CRON_KEY)
//   VERTAL_TRADE_MOBILE_UI        acabamento mobile (Android/PWA) das abas do /trade e da Carteira
//   Fase 6 (cada recurso com o PRÓPRIO flag, todos desligados por padrão; só testnet/paper, nada de dinheiro real):
//   VERTAL_TRADE_AI_ANALYST_V2    analista pela Vertal AI Gateway com fontes citadas [n]; se a IA falhar, texto automático ROTULADO
//   VERTAL_TRADE_LAB_V2           laboratório v2: reversão à média, tendência + filtro de volatilidade, DCA, multi-período,
//                                 BTC/ETH/SOL/XLM/CKB, walk-forward + teste final fora da amostra; porta honesta ou "sem sinal"
//   VERTAL_TRADE_RISK_ANALYTICS   risco do portfólio (paper + saldos on-chain só leitura): drawdown, volatilidade, VaR/CVaR,
//                                 correlação e avisos de concentração
//   VERTAL_TRADE_LEADERBOARD      ranking dos agentes no paper a partir do histórico verificável (cadeia de hashes), sem promessa
//   VERTAL_TRADE_SOLANA_DEVNET_SWAP troca REAL na devnet (pool Orca Whirlpool SOL/devUSDC): o servidor monta a transação SEM
//                                 assinatura; a carteira do usuário assina e envia. Nunca chave no servidor
//   VERTAL_TRADE_DATA_SOURCES_V2  velas/preço de Coinbase, Binance (espelho público de dados) e Kraken, com ordem de reserva e
//                                 saúde das fontes no Monitoramento
//   Fase 7 (cada recurso com o PRÓPRIO flag, todos desligados por padrão; só testnet; mainnet continua impossível):
//   VERTAL_TRADE_FEE_RECONCILE    confere NA REDE que a taxa (perna na transação) chegou à carteira da Vertal e guarda o recibo
//                                 (Base Sepolia, Stellar testnet, Solana devnet; Kaia Kairos quando ligada). Falha/cancelada = 0
//   VERTAL_TRADE_ADMIN_FEES       painel de taxas só para admin: por rede/ativo, verificada × pendente, exportação CSV
//   VERTAL_TRADE_ADMIN_FEES_USER_IDS quem pode abrir o painel (além de is_admin no banco; vazio = ninguém; "*" é ignorado)
//   VERTAL_TRADE_CHAIN_POLYGON_AMOY / _LINEA_SEPOLIA / _CELO_SEPOLIA / _GNOSIS_CHIADO  referência + tx de teste (sem DEX)
//   VERTAL_TRADE_CHAIN_MANTLE_SEPOLIA  troca real na FusionX v3 da testnet (sem perna de taxa: roteador v1)
//   VERTAL_TRADE_CHAIN_KAIA_KAIROS     troca real no Uniswap v3 da Kairos (taxa na mesma transação, como na Base)
//   Fase 8 (cada recurso com o PRÓPRIO flag, todos desligados por padrão; só testnet; mainnet continua impossível):
//   VERTAL_TRADE_HUMAN_REASONS    proposta recusada mostra o motivo em palavras simples (pt/en/es), nunca o código cru
//   VERTAL_TRADE_WALLET_GUIDE     guia de vínculo das carteiras de teste (Phantom/Solflare devnet, MetaMask Base Sepolia,
//                                 Freighter) com checklist "falta saldo de teste para a taxa" e links de faucet; nunca chave
//   VERTAL_TRADE_MANTLE_FEE_LEG   taxa na MESMA transação na Mantle Sepolia (FusionX v1: sweepTokenWithFee/unwrapWETH9WithFee,
//                                 sobre a SAÍDA da troca); sem o flag a Mantle segue sem perna de taxa
//   VERTAL_TRADE_UNIFIED_HISTORY  histórico único entre redes com status do recibo da taxa, CSV e conferência na rede
//   VERTAL_TRADE_APPROVALS_V2     permissões de tokens (allowance) da carteira EVM ligada + proposta de revogar (o usuário assina)
//   VERTAL_TRADE_SUSPICIOUS_CONTRACTS avisos de contrato suspeito a partir de lista pública (ScamSniffer) + lista local
//   VERTAL_TRADE_LEGAL_OK_<ITEM> marca um item do checklist jurídico da mainnet como aprovado (só leitura; a
//                               execução em mainnet continua impossível nesta fase — ver mainnetReadiness.ts)

export type TradeEnv = Record<string, string | undefined>;

const TRADE_KEY = /^VERTAL_TRADE_[A-Z0-9_]+$/;
export const truthy = (v: string | undefined) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());

/** Expande só as chaves VERTAL_TRADE_* de dentro do VERTAL_GPU_CONFIG (o resto do ambiente fica igual). */
export function expandTradeEnv(env: TradeEnv): TradeEnv {
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return env;
  let cfg: unknown;
  try {
    cfg = JSON.parse(raw);
  } catch {
    return env;
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return env;
  const out: TradeEnv = { ...env };
  for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
    if (!TRADE_KEY.test(k) || (out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
  }
  return out;
}

const idList = (v: string | undefined) => (v ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter(Boolean);

/** Liberado para este usuário? Exige VERTAL_TRADE_ENABLED + id na lista. "*" é IGNORADO nesta fase (falha fechada). */
export function isTradeEnabled(env: TradeEnv, userId: string | null | undefined): boolean {
  if (!truthy(env.VERTAL_TRADE_ENABLED) || !userId) return false;
  const ids = idList(env.VERTAL_TRADE_USER_IDS).filter((x) => x !== "*");
  return ids.includes(userId.trim().toLowerCase());
}

export function isKillSwitchOn(env: TradeEnv): boolean {
  return truthy(env.VERTAL_TRADE_KILL_SWITCH);
}

/** Flag de mainnet (fica desligado). A Fase 1 recusa mainnet mesmo com o flag ligado. */
export function isMainnetFlagOn(env: TradeEnv): boolean {
  return truthy(env.VERTAL_TRADE_MAINNET);
}

const num = (v: string | undefined, dflt: number, min: number, max: number) => {
  const n = Number((v ?? "").trim());
  return Number.isFinite(n) && n >= min && n <= max && (v ?? "").trim() !== "" ? n : dflt;
};

export interface TradeLimits {
  maxTradeUsd: number;
  dailyUsd: number;
  dailyCount: number;
  maxSlippageBps: number;
  feeBps: number;
  /** Divergência máxima entre fontes de preço (bps) antes do veto. */
  maxSourceDivergenceBps: number;
  /** Spread máximo do livro (bps) antes do veto. */
  maxSpreadBps: number;
  /** Profundidade mínima (USD) a ±1% do meio do livro. */
  minDepthUsd: number;
  /** Teto por operação como fração da banca (Kelly fracionado nunca passa disto). */
  maxBankrollFraction: number;
}

export function tradeLimits(env: TradeEnv): TradeLimits {
  return {
    maxTradeUsd: num(env.VERTAL_TRADE_MAX_TRADE_USD, 100, 1, 1_000_000),
    dailyUsd: num(env.VERTAL_TRADE_DAILY_USD, 300, 1, 10_000_000),
    dailyCount: num(env.VERTAL_TRADE_DAILY_COUNT, 20, 1, 1000),
    maxSlippageBps: num(env.VERTAL_TRADE_MAX_SLIPPAGE_BPS, 100, 1, 500),
    feeBps: num(env.VERTAL_TRADE_FEE_BPS, 10, 0, 100),
    maxSourceDivergenceBps: num(env.VERTAL_TRADE_MAX_DIVERGENCE_BPS, 150, 1, 5000),
    maxSpreadBps: num(env.VERTAL_TRADE_MAX_SPREAD_BPS, 50, 1, 5000),
    minDepthUsd: num(env.VERTAL_TRADE_MIN_DEPTH_USD, 50_000, 0, 1e12),
    maxBankrollFraction: Math.min(num(env.VERTAL_TRADE_MAX_BANKROLL_FRACTION, 0.02, 0.0001, 0.02), 0.02),
  };
}

/** Chaves de dados de mercado: segredo avulso vence; senão VERTAL_TRADE_* do VERTAL_GPU_CONFIG. */
export function coingeckoKey(env: TradeEnv): string | null {
  const v = (env.COINGECKO_API_KEY ?? env.VERTAL_TRADE_COINGECKO_KEY ?? "").trim();
  return v ? v : null;
}
export function coinmarketcapKey(env: TradeEnv): string | null {
  const v = (env.COINMARKETCAP_API_KEY ?? env.CMC_API_KEY ?? env.VERTAL_TRADE_CMC_KEY ?? "").trim();
  return v ? v : null;
}

export const DISCLAIMER = "not_investment_advice";

/**
 * Polymarket: SÓ LEITURA de dados públicos de mercado (ex.: odds BTC/ETH sobe/desce) como sinal do Sentimento/
 * Estratégia. Flag próprio, desligado. NUNCA ordem: o Polymarket bloqueia o Brasil (close-only, inclusive via API)
 * e a Res. CMN 5.298/2026 proíbe. Nada aqui contorna bloqueio geográfico.
 */
export function isPolymarketDataEnabled(env: TradeEnv): boolean {
  return truthy(env.VERTAL_TRADE_POLYMARKET_DATA);
}

/** Texto do analista pela Vertal AI Gateway (desligado por padrão). */
export function isAiAnalystEnabled(env: TradeEnv): boolean {
  return truthy(env.VERTAL_TRADE_AI_ANALYST);
}

/** Fontes públicas grátis de sentimento/on-chain (desligado por padrão). */
export function isPublicSignalsEnabled(env: TradeEnv): boolean {
  return truthy(env.VERTAL_TRADE_PUBLIC_SIGNALS);
}

/** Fase 3: cada recurso com o próprio interruptor (todos desligados por padrão). Nada aqui mexe com dinheiro real. */
export interface Phase3Flags { paper: boolean; backtestLab: boolean; portfolio: boolean; alerts: boolean; securityMonitor: boolean }
export function phase3Flags(env: TradeEnv): Phase3Flags {
  return {
    paper: truthy(env.VERTAL_TRADE_PAPER),
    backtestLab: truthy(env.VERTAL_TRADE_BACKTEST_LAB),
    portfolio: truthy(env.VERTAL_TRADE_PORTFOLIO),
    alerts: truthy(env.VERTAL_TRADE_ALERTS),
    securityMonitor: truthy(env.VERTAL_TRADE_SECURITY_MONITOR),
  };
}

/** Fase 4: cada recurso com o próprio interruptor (todos desligados por padrão). Nada aqui mexe com dinheiro real. */
export interface Phase4Flags {
  robustnessLab: boolean; liquidations: boolean; sentiment: boolean; onchainFlows: boolean; tradeChat: boolean; trackRecord: boolean; priceFallback: boolean;
}
export function phase4Flags(env: TradeEnv): Phase4Flags {
  return {
    robustnessLab: truthy(env.VERTAL_TRADE_ROBUSTNESS_LAB),
    liquidations: truthy(env.VERTAL_TRADE_LIQUIDATIONS),
    sentiment: truthy(env.VERTAL_TRADE_SENTIMENT),
    onchainFlows: truthy(env.VERTAL_TRADE_ONCHAIN_FLOWS),
    tradeChat: truthy(env.VERTAL_TRADE_CHAT),
    trackRecord: truthy(env.VERTAL_TRADE_TRACK_RECORD),
    priceFallback: truthy(env.VERTAL_TRADE_PRICE_FALLBACK),
  };
}

/** Fase 5: cada recurso com o próprio interruptor (todos desligados por padrão). Nada aqui mexe com dinheiro real. */
export interface Phase5Flags {
  rateLimits: boolean; metrics: boolean; adminConsole: boolean; onboarding: boolean;
  alertNotify: boolean; alertEmail: boolean; scheduledPaper: boolean; mobileUi: boolean;
}
export function phase5Flags(env: TradeEnv): Phase5Flags {
  const notify = truthy(env.VERTAL_TRADE_ALERT_NOTIFY);
  return {
    rateLimits: truthy(env.VERTAL_TRADE_RATE_LIMITS),
    metrics: truthy(env.VERTAL_TRADE_METRICS),
    adminConsole: truthy(env.VERTAL_TRADE_ADMIN_CONSOLE),
    onboarding: truthy(env.VERTAL_TRADE_ONBOARDING),
    alertNotify: notify,
    // e-mail é sub-flag: sem os avisos ligados, não existe e-mail
    alertEmail: notify && truthy(env.VERTAL_TRADE_ALERT_EMAIL),
    scheduledPaper: truthy(env.VERTAL_TRADE_SCHEDULED_PAPER),
    mobileUi: truthy(env.VERTAL_TRADE_MOBILE_UI),
  };
}

/** Chave do pg_cron para ?app=trade_cron (dentro do VERTAL_GPU_CONFIG; nenhum segredo novo). Curta demais = desligado. */
export function tradeCronKey(env: TradeEnv): string | null {
  const v = (env.VERTAL_TRADE_CRON_KEY ?? "").trim();
  return v.length >= 32 ? v : null;
}

/** Fase 6: cada recurso com o próprio interruptor (todos desligados por padrão). Só testnet/paper. */
export interface Phase6Flags {
  aiAnalystV2: boolean; labV2: boolean; riskAnalytics: boolean; leaderboard: boolean; solanaDevnetSwap: boolean; dataSourcesV2: boolean;
}
export function phase6Flags(env: TradeEnv): Phase6Flags {
  return {
    aiAnalystV2: truthy(env.VERTAL_TRADE_AI_ANALYST_V2),
    labV2: truthy(env.VERTAL_TRADE_LAB_V2),
    riskAnalytics: truthy(env.VERTAL_TRADE_RISK_ANALYTICS),
    leaderboard: truthy(env.VERTAL_TRADE_LEADERBOARD),
    solanaDevnetSwap: truthy(env.VERTAL_TRADE_SOLANA_DEVNET_SWAP),
    dataSourcesV2: truthy(env.VERTAL_TRADE_DATA_SOURCES_V2),
  };
}

/** Fase 7: cada recurso com o próprio interruptor (todos desligados por padrão). Só testnet; mainnet continua impossível. */
export interface Phase7Flags {
  feeReconcile: boolean; adminFees: boolean;
  chains: { polygonAmoy: boolean; lineaSepolia: boolean; celoSepolia: boolean; mantleSepolia: boolean; gnosisChiado: boolean; kaiaKairos: boolean };
}
export function phase7Flags(env: TradeEnv): Phase7Flags {
  return {
    feeReconcile: truthy(env.VERTAL_TRADE_FEE_RECONCILE),
    adminFees: truthy(env.VERTAL_TRADE_ADMIN_FEES),
    chains: {
      polygonAmoy: truthy(env.VERTAL_TRADE_CHAIN_POLYGON_AMOY),
      lineaSepolia: truthy(env.VERTAL_TRADE_CHAIN_LINEA_SEPOLIA),
      celoSepolia: truthy(env.VERTAL_TRADE_CHAIN_CELO_SEPOLIA),
      mantleSepolia: truthy(env.VERTAL_TRADE_CHAIN_MANTLE_SEPOLIA),
      gnosisChiado: truthy(env.VERTAL_TRADE_CHAIN_GNOSIS_CHIADO),
      kaiaKairos: truthy(env.VERTAL_TRADE_CHAIN_KAIA_KAIROS),
    },
  };
}

/** Painel de taxas: precisa do flag, de is_admin no banco E do id na lista própria (falha fechada). */
export function adminFeesAllowed(env: TradeEnv, userId: string | null | undefined, isAdminDb: boolean): boolean {
  if (!truthy(env.VERTAL_TRADE_ADMIN_FEES) || !isAdminDb || !userId) return false;
  const ids = (env.VERTAL_TRADE_ADMIN_FEES_USER_IDS ?? "").split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter((x) => x && x !== "*");
  return ids.includes(userId.trim().toLowerCase());
}

/** Fase 8: cada recurso com o próprio interruptor (todos desligados por padrão). Só testnet; mainnet continua impossível. */
export interface Phase8Flags {
  humanReasons: boolean; walletGuide: boolean; mantleFeeLeg: boolean; unifiedHistory: boolean; approvalsV2: boolean; suspiciousContracts: boolean;
}
export function phase8Flags(env: TradeEnv): Phase8Flags {
  return {
    humanReasons: truthy(env.VERTAL_TRADE_HUMAN_REASONS),
    walletGuide: truthy(env.VERTAL_TRADE_WALLET_GUIDE),
    mantleFeeLeg: truthy(env.VERTAL_TRADE_MANTLE_FEE_LEG),
    unifiedHistory: truthy(env.VERTAL_TRADE_UNIFIED_HISTORY),
    approvalsV2: truthy(env.VERTAL_TRADE_APPROVALS_V2),
    suspiciousContracts: truthy(env.VERTAL_TRADE_SUSPICIOUS_CONTRACTS),
  };
}
