// Registro de adaptadores. Fase 1 = Solana devnet + Base Sepolia. Fase 2 = Stellar, Boba, Nervos e Shibarium, cada um
// independente e só instanciado com o SEU flag ligado (VERTAL_TRADE_CHAIN_*); desligado = DisabledAdapter (recusa tudo).
import { type ChainAdapter, type ChainKey, CHAINS, DisabledAdapter, isChainUsable, rpcFor } from "../chains.ts";
import { baseSepoliaAdapter } from "./base.ts";
import { bobaSepoliaAdapter } from "./boba.ts";
import { nervosTestnetAdapter } from "./nervos.ts";
import { shibariumPuppynetAdapter } from "./shibarium.ts";
import { solanaAdapter } from "./solana.ts";
import { stellarTestnetAdapter } from "./stellar.ts";
import { EVM_TESTNETS, evmTestnetAdapter, type Phase7EvmChain } from "./evmTestnet.ts";
import { phase8Flags } from "../config.ts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function buildRegistry(env: Record<string, string | undefined>, f: FetchLike, now?: () => number, coingeckoKey?: string | null): Record<ChainKey, ChainAdapter> {
  const reg = {} as Record<ChainKey, ChainAdapter>;
  for (const key of Object.keys(CHAINS) as ChainKey[]) reg[key] = new DisabledAdapter(key);
  reg["solana-devnet"] = solanaAdapter({ rpc: rpcFor(env, "solana-devnet"), fetch: f });
  reg["base-sepolia"] = baseSepoliaAdapter({ rpc: rpcFor(env, "base-sepolia"), fetch: f, now });
  if (isChainUsable("stellar-testnet", env)) reg["stellar-testnet"] = stellarTestnetAdapter({ horizon: rpcFor(env, "stellar-testnet"), fetch: f, now });
  if (isChainUsable("boba-sepolia", env)) reg["boba-sepolia"] = bobaSepoliaAdapter({ rpc: rpcFor(env, "boba-sepolia"), fetch: f, coingeckoKey });
  if (isChainUsable("nervos-testnet", env)) reg["nervos-testnet"] = nervosTestnetAdapter({ rpc: rpcFor(env, "nervos-testnet"), fetch: f, coingeckoKey, now });
  if (isChainUsable("shibarium-puppynet", env)) reg["shibarium-puppynet"] = shibariumPuppynetAdapter({ rpc: rpcFor(env, "shibarium-puppynet"), fetch: f, coingeckoKey });
  // Fase 7: cada testnet EVM só existe com o PRÓPRIO flag ligado (VERTAL_TRADE_CHAIN_<REDE>)
  for (const k of Object.keys(EVM_TESTNETS) as Phase7EvmChain[]) {
    // Fase 8: perna da taxa no roteador v1 (só Mantle Sepolia) com o PRÓPRIO flag
    const v1FeeLeg = k === "mantle-sepolia" && phase8Flags(env).mantleFeeLeg;
    if (isChainUsable(k, env)) reg[k] = evmTestnetAdapter(EVM_TESTNETS[k], { rpc: rpcFor(env, k), fetch: f, now, coingeckoKey, v1FeeLeg });
  }
  return reg;
}
