// Registro de adaptadores: Fase 1 = Solana devnet + Base Sepolia; as outras quatro redes existem desligadas.
import { type ChainAdapter, type ChainKey, CHAINS, DisabledAdapter, rpcFor } from "../chains.ts";
import { baseSepoliaAdapter } from "./base.ts";
import { solanaAdapter } from "./solana.ts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function buildRegistry(env: Record<string, string | undefined>, f: FetchLike, now?: () => number): Record<ChainKey, ChainAdapter> {
  const reg = {} as Record<ChainKey, ChainAdapter>;
  for (const key of Object.keys(CHAINS) as ChainKey[]) reg[key] = new DisabledAdapter(key);
  reg["solana-devnet"] = solanaAdapter({ rpc: rpcFor(env, "solana-devnet"), fetch: f });
  reg["base-sepolia"] = baseSepoliaAdapter({ rpc: rpcFor(env, "base-sepolia"), fetch: f, now });
  return reg;
}
