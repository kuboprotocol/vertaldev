// Vertal Trade AI · Fee Engine. Taxa da plataforma = 0,10% (10 bps) do valor EFETIVAMENTE negociado.
// Nunca cobrada em operação cancelada, recusada, expirada ou que falhou. Inteiros em unidades-base (bigint):
// sem float em dinheiro. Na Fase 1 (testnet) a taxa é calculada, mostrada e registrada, mas NÃO é cobrada.
// Desde 09/12/2026: com VERTAL_TRADE_FEE_COLLECT_TESTNET + allowlist + carteira válida da rede (feeRecipients.ts), a taxa
// vira uma perna DENTRO da transação que o usuário assina (testnet apenas; mainnet nunca nesta fase).

export const DEFAULT_FEE_BPS = 10;

export type SettlementStatus = "confirmed" | "failed" | "cancelled" | "rejected" | "expired" | "pending";

/** Taxa em unidades-base, arredondada para BAIXO (nunca cobra a mais). */
export function feeBaseUnits(tradedBaseUnits: bigint, bps = DEFAULT_FEE_BPS): bigint {
  if (tradedBaseUnits <= 0n || bps <= 0) return 0n;
  if (!Number.isInteger(bps) || bps > 100) throw new Error("fee_bps_out_of_range");
  return (tradedBaseUnits * BigInt(bps)) / 10_000n;
}

/** Só operação confirmada na rede gera taxa. Tudo mais é zero. */
export function feeForSettlement(status: SettlementStatus, filledBaseUnits: bigint, bps = DEFAULT_FEE_BPS): bigint {
  return status === "confirmed" ? feeBaseUnits(filledBaseUnits, bps) : 0n;
}

/** Mesma conta em USD (só para mostrar; centavos inteiros, arredonda para baixo). */
export function feeUsdCents(tradeUsdCents: number, bps = DEFAULT_FEE_BPS): number {
  if (!(tradeUsdCents > 0) || bps <= 0) return 0;
  return Math.floor((Math.floor(tradeUsdCents) * bps) / 10_000);
}

export interface CostBreakdown {
  tradeValueUsd: number;
  vertalFeeUsd: number;
  vertalFeeBps: number;
  vertalFeeCollected: boolean; // true só quando a perna da taxa está DENTRO da transação a assinar (testnet)
  /** A perna (destinatário, valor em unidades-base, ativo) quando cobrada. */
  feeLeg?: import("./feeRecipients.ts").FeeLeg | null;
  /** Por que NÃO é cobrada nesta operação (flag, rede sem carteira, valor zero, destinatário sem conta…). */
  feeOffReason?: string | null;
  gasUsd: number;
  slippageBps: number;
  slippageUsd: number;
  externalCostsUsd: number; // taxa da DEX/pool, etc.
  estimatedReceived: string; // texto com unidade (ex.: "0.0123 SOL")
  estimatedReceivedUsd: number;
  totalCostUsd: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Quadro mostrado ANTES da aprovação: valor, taxa Vertal, gás, deslizamento, custos externos, estimativa a receber. */
export function costBreakdown(p: {
  tradeValueUsd: number;
  gasUsd: number;
  slippageBps: number;
  externalFeeBps: number;
  estimatedReceived: string;
  feeBps?: number;
  collect?: boolean;
}): CostBreakdown {
  const bps = p.feeBps ?? DEFAULT_FEE_BPS;
  const v = Math.max(0, p.tradeValueUsd);
  const fee = feeUsdCents(Math.round(v * 100), bps) / 100;
  const slip = (v * Math.max(0, p.slippageBps)) / 10_000;
  const ext = (v * Math.max(0, p.externalFeeBps)) / 10_000;
  const gas = Math.max(0, p.gasUsd);
  const total = fee + slip + ext + gas;
  return {
    tradeValueUsd: r2(v),
    vertalFeeUsd: r2(fee),
    vertalFeeBps: bps,
    vertalFeeCollected: p.collect === true,
    gasUsd: r2(gas),
    slippageBps: p.slippageBps,
    slippageUsd: r2(slip),
    externalCostsUsd: r2(ext),
    estimatedReceived: p.estimatedReceived,
    estimatedReceivedUsd: r2(Math.max(0, v - total)),
    totalCostUsd: r2(total),
  };
}
