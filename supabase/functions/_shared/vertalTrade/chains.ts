// Vertal Trade AI · Multi-chain Manager. Cada rede é um adaptador INDEPENDENTE: nenhuma suposição de
// compatibilidade entre elas (endereço, decimais, assinatura, taxa e confirmação são de cada adaptador).
// Fase 1: Solana devnet e Base Sepolia. Stellar, Boba, Nervos e Shibarium: só a interface + registro DESLIGADO.

export type ChainKey = "solana-devnet" | "base-sepolia" | "stellar-testnet" | "boba-sepolia" | "nervos-testnet" | "shibarium-puppynet";
export type ChainFamily = "solana" | "evm" | "stellar" | "ckb";
export type WalletKind = "phantom" | "solflare" | "metamask" | "freighter" | "joyid";

export interface ChainInfo {
  key: ChainKey;
  name: string;
  family: ChainFamily;
  /** Rede de teste? A Fase 1 só aceita testnet. */
  testnet: true;
  enabled: boolean;
  /** chainId EVM quando a rede é EVM. */
  evmChainId?: number;
  nativeSymbol: string;
  nativeDecimals: number;
  explorer: string;
  defaultRpc: string;
  wallets: WalletKind[];
  phase: 1 | 2;
  note?: string;
}

export const CHAINS: Record<ChainKey, ChainInfo> = {
  "solana-devnet": {
    key: "solana-devnet", name: "Solana Devnet", family: "solana", testnet: true, enabled: true,
    nativeSymbol: "SOL", nativeDecimals: 9, explorer: "https://explorer.solana.com/?cluster=devnet",
    defaultRpc: "https://api.devnet.solana.com", wallets: ["phantom", "solflare"], phase: 1,
  },
  "base-sepolia": {
    key: "base-sepolia", name: "Base Sepolia", family: "evm", testnet: true, enabled: true, evmChainId: 84532,
    nativeSymbol: "ETH", nativeDecimals: 18, explorer: "https://sepolia.basescan.org",
    defaultRpc: "https://sepolia.base.org", wallets: ["metamask"], phase: 1,
  },
  "stellar-testnet": {
    key: "stellar-testnet", name: "Stellar Testnet", family: "stellar", testnet: true, enabled: false,
    nativeSymbol: "XLM", nativeDecimals: 7, explorer: "https://stellar.expert/explorer/testnet",
    defaultRpc: "https://horizon-testnet.stellar.org", wallets: ["freighter"], phase: 2, note: "not_implemented",
  },
  "boba-sepolia": {
    key: "boba-sepolia", name: "Boba Sepolia", family: "evm", testnet: true, enabled: false, evmChainId: 28882,
    nativeSymbol: "ETH", nativeDecimals: 18, explorer: "https://testnet.bobascan.com",
    defaultRpc: "https://sepolia.boba.network", wallets: ["metamask"], phase: 2, note: "not_implemented",
  },
  "nervos-testnet": {
    key: "nervos-testnet", name: "Nervos CKB Testnet", family: "ckb", testnet: true, enabled: false,
    nativeSymbol: "CKB", nativeDecimals: 8, explorer: "https://pudge.explorer.nervos.org",
    defaultRpc: "https://testnet.ckb.dev", wallets: ["joyid"], phase: 2, note: "not_implemented",
  },
  "shibarium-puppynet": {
    key: "shibarium-puppynet", name: "Shibarium Puppynet", family: "evm", testnet: true, enabled: false, evmChainId: 157,
    nativeSymbol: "BONE", nativeDecimals: 18, explorer: "https://puppyscan.shib.io",
    defaultRpc: "https://puppynet.shibrpc.com", wallets: ["metamask"], phase: 2, note: "not_implemented",
  },
};

export const PHASE1_CHAINS: ChainKey[] = ["solana-devnet", "base-sepolia"];

export function chainInfo(key: unknown): ChainInfo | null {
  return typeof key === "string" && key in CHAINS ? CHAINS[key as ChainKey] : null;
}

export function isChainUsable(key: unknown): boolean {
  const c = chainInfo(key);
  return !!c && c.enabled && c.testnet;
}

export function rpcFor(env: Record<string, string | undefined>, key: ChainKey): string {
  const custom = (env[`VERTAL_TRADE_RPC_${key.replace(/-/g, "_").toUpperCase()}`] ?? "").trim();
  return /^https:\/\/\S+$/.test(custom) ? custom : CHAINS[key].defaultRpc;
}

// ───────────────────────────── interface do adaptador ─────────────────────────────

export interface AdapterQuoteRequest {
  side: "buy" | "sell";
  /** Ativo negociado (símbolo conhecido do adaptador ou endereço/mint). */
  asset: string;
  /** Quantidade de entrada em texto decimal (na moeda que sai da carteira). */
  amount: string;
  slippageBps: number;
  owner: string;
}

export interface AdapterQuote {
  chain: ChainKey;
  venue: string;
  inputSymbol: string;
  outputSymbol: string;
  inputBaseUnits: string;
  outputBaseUnits: string;
  minOutputBaseUnits: string;
  inputDecimals: number;
  outputDecimals: number;
  /** Taxa da pool/DEX em bps (custo externo). */
  venueFeeBps: number;
  gasNative: string;
  /** Preço de referência é de outra rede (ex.: devnet sem liquidez → preço da mainnet só para mostrar). */
  referenceOnly: boolean;
  routes: Array<{ venue: string; outputBaseUnits: string }>;
}

/** Transação NÃO assinada. A carteira do usuário mostra e assina; o servidor nunca assina. */
export interface AdapterUnsignedTx {
  chain: ChainKey;
  /** EVM: {to,data,value}. Solana: transação serializada em base64 (sem assinatura) + resumo. */
  payload: Record<string, unknown>;
  description: string;
  /** Hash/fingerprint do conteúdo validado — a transmissão confere se a carteira assinou exatamente isto. */
  fingerprint: string;
}

export interface SimulationResult {
  ok: boolean;
  error?: string;
  /** Saída estimada pela simulação (unidades-base) quando a rede informa. */
  outputBaseUnits?: string;
  gasNative?: string;
  logs?: string[];
}

export interface ChainAdapter {
  readonly key: ChainKey;
  readonly info: ChainInfo;
  validateAddress(address: string): boolean;
  quote(req: AdapterQuoteRequest): Promise<AdapterQuote>;
  buildUnsignedTxs(quote: AdapterQuote, owner: string, proposalId: string): Promise<AdapterUnsignedTx[]>;
  simulate(tx: AdapterUnsignedTx, owner: string): Promise<SimulationResult>;
  /** Confere na rede se a transação enviada pela carteira corresponde à validada (anti-troca). "pending" = ainda não visível. */
  verifySignedMatches(tx: AdapterUnsignedTx, txHashOrSignature: string): Promise<boolean | "pending">;
  broadcast(signedPayload: string): Promise<{ txHash: string }>;
  confirm(txHash: string): Promise<{ status: "confirmed" | "failed" | "pending"; filledOutputBaseUnits?: string }>;
  balances(owner: string): Promise<Array<{ symbol: string; baseUnits: string; decimals: number }>>;
}

/** Adaptador das redes da Fase 2: existe para o registro, mas recusa tudo. */
export class DisabledAdapter implements ChainAdapter {
  readonly info: ChainInfo;
  constructor(readonly key: ChainKey) {
    this.info = CHAINS[key];
  }
  private no(): never {
    throw new Error(`chain_not_implemented:${this.key}`);
  }
  validateAddress(_address?: string): boolean {
    return false;
  }
  quote(_req?: AdapterQuoteRequest): Promise<AdapterQuote> {
    return Promise.reject(new Error(`chain_not_implemented:${this.key}`));
  }
  buildUnsignedTxs(): Promise<AdapterUnsignedTx[]> {
    return Promise.reject(new Error(`chain_not_implemented:${this.key}`));
  }
  simulate(): Promise<SimulationResult> {
    return Promise.reject(new Error(`chain_not_implemented:${this.key}`));
  }
  verifySignedMatches(): Promise<boolean | "pending"> {
    return Promise.resolve(false);
  }
  broadcast(): Promise<{ txHash: string }> {
    return Promise.reject(new Error(`chain_not_implemented:${this.key}`));
  }
  confirm(): Promise<{ status: "confirmed" | "failed" | "pending" }> {
    return Promise.reject(new Error(`chain_not_implemented:${this.key}`));
  }
  balances(): Promise<Array<{ symbol: string; baseUnits: string; decimals: number }>> {
    return this.no();
  }
}
