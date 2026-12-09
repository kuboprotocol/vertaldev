// Vertal Trade AI · adaptador Boba Sepolia (EVM, MetaMask). Fase 2, DESLIGADO por padrão (VERTAL_TRADE_CHAIN_BOBA).
// Independente dos outros adaptadores: constantes, RPC, conferência de chainId e regras próprias.
//
// Fontes oficiais (lidas em 09/12/2026):
//   - Boba Sepolia: chainId 28882, RPC https://sepolia.boba.network (rate-limited, "not for production"),
//     explorer https://testnet.bobascan.com — docs.boba.network/addresses/network-eth
//   - Token BOBA na L2 de teste: 0x4200000000000000000000000000000000000023 — docs.boba.network/addresses/token-addresses
// DEX: a OolongSwap (DEX nativa da Boba) só tem implantação documentada na MAINNET (docs.oolongswap.com); não achamos
// DEX oficial na Boba Sepolia. Por isso, com honestidade:
//   - cotação = PREÇO DE REFERÊNCIA (CoinGecko), rotulado, nunca executado;
//   - execução = transação de TESTE de valor zero para a própria carteira, com o id da proposta no campo data.
//     Prova o pipeline ponta a ponta (aprovação → MetaMask assina → servidor confere na rede) sem fingir troca.
// Mainnet da Boba (chainId 288) é recusada aqui de propósito.

import { normAddress } from "../../vertalWallet/core.ts";
import { type AdapterQuote, type AdapterQuoteRequest, type AdapterUnsignedTx, CHAINS, type ChainAdapter, type SimulationResult } from "../chains.ts";
import { coingeckoUsd, type FetchLike, referenceOut } from "./refPrice.ts";
import { toBase } from "./solana.ts";

export const BOBA_SEPOLIA = {
  chainId: 28882,
  chainIdHex: "0x70d2",
  mainnetChainId: 288, // recusado
  bobaToken: "0x4200000000000000000000000000000000000023",
  coingecko: { ETH: "ethereum", BOBA: "boba-network" } as Record<string, string>,
  venue: "reference:coingecko (sem DEX oficial na Boba Sepolia)",
} as const;

const enc = new TextEncoder();
export const bobaTestData = (proposalId: string) => "0x" + [...enc.encode(`vertal-trade:${proposalId}`)].map((b) => b.toString(16).padStart(2, "0")).join("");

export function bobaFingerprint(from: string, data: string): string {
  return `boba-sepolia|${BOBA_SEPOLIA.chainId}|${from.toLowerCase()}|${from.toLowerCase()}|${data.toLowerCase()}|0`;
}

export function bobaSepoliaAdapter(deps: { rpc: string; fetch: FetchLike; coingeckoKey?: string | null }): ChainAdapter {
  const info = CHAINS["boba-sepolia"];
  async function rpc<T>(method: string, params: unknown[]): Promise<T> {
    const r = await deps.fetch(deps.rpc, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    const d = (await r.json().catch(() => null)) as { result?: T; error?: { message?: string } } | null;
    if (!r.ok || !d || d.error) throw new Error(`rpc_error:${d?.error?.message ?? r.status}`);
    return d.result as T;
  }
  /** Nunca fala com a rede errada: o RPC tem de responder 28882 (Boba Sepolia). */
  async function assertChain(): Promise<void> {
    const id = BigInt(await rpc<string>("eth_chainId", []));
    if (id !== BigInt(BOBA_SEPOLIA.chainId)) throw new Error(`wrong_chain:${id}`);
  }
  return {
    key: "boba-sepolia",
    info,
    validateAddress: (a) => !!normAddress(a),
    async quote(req: AdapterQuoteRequest): Promise<AdapterQuote> {
      const asset = req.asset.toUpperCase();
      if (asset !== "BOBA") throw new Error("unknown_asset");
      await assertChain();
      const inSym = req.side === "buy" ? "ETH" : "BOBA", outSym = req.side === "buy" ? "BOBA" : "ETH";
      const amountIn = toBase(req.amount, 18);
      if (amountIn === null || amountIn <= 0n) throw new Error("invalid_amount");
      const px = await coingeckoUsd([BOBA_SEPOLIA.coingecko.ETH, BOBA_SEPOLIA.coingecko.BOBA], deps.fetch, deps.coingeckoKey);
      const out = referenceOut(amountIn, 18, 18, px[BOBA_SEPOLIA.coingecko[inSym]] ?? 0, px[BOBA_SEPOLIA.coingecko[outSym]] ?? 0);
      let gasPrice = 0n;
      try { gasPrice = BigInt(await rpc<string>("eth_gasPrice", [])); } catch { /* sem preço de gás */ }
      return {
        chain: "boba-sepolia", venue: BOBA_SEPOLIA.venue, inputSymbol: inSym, outputSymbol: outSym,
        inputBaseUnits: amountIn.toString(), outputBaseUnits: out.toString(), minOutputBaseUnits: out.toString(),
        inputDecimals: 18, outputDecimals: 18, venueFeeBps: 0, gasNative: (30_000n * gasPrice).toString(),
        referenceOnly: true, routes: [{ venue: "coingecko(reference)", outputBaseUnits: out.toString() }],
      };
    },
    async buildUnsignedTxs(_q, owner, proposalId): Promise<AdapterUnsignedTx[]> {
      const from = normAddress(owner);
      if (!from) throw new Error("invalid_address");
      const data = bobaTestData(proposalId);
      return [{
        chain: "boba-sepolia",
        payload: { kind: "evm_tx", chainId: BOBA_SEPOLIA.chainId, from, to: from, data, value: "0x0", testOnly: true },
        description: "boba_sepolia_test_tx",
        fingerprint: bobaFingerprint(from, data),
      }];
    },
    async simulate(tx): Promise<SimulationResult> {
      const p = tx.payload as { from: string; to: string; data: string; value: string };
      try {
        await assertChain();
        await rpc<string>("eth_call", [{ from: p.from, to: p.to, data: p.data, value: p.value }, "latest"]);
        const gas = await rpc<string>("eth_estimateGas", [{ from: p.from, to: p.to, data: p.data, value: p.value }]);
        return { ok: true, gasNative: BigInt(gas).toString() };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : "simulation_failed" };
      }
    },
    async verifySignedMatches(tx, txHash) {
      if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) return false;
      try {
        const t = await rpc<{ from: string; to: string | null; input: string; value: string; chainId?: string } | null>("eth_getTransactionByHash", [txHash]);
        if (!t) return "pending";
        if (!t.to || BigInt(t.value) !== 0n) return false;
        if (t.chainId && BigInt(t.chainId) !== BigInt(BOBA_SEPOLIA.chainId)) return false;
        if (t.from.toLowerCase() !== t.to.toLowerCase()) return false;
        return bobaFingerprint(t.from, t.input) === tx.fingerprint;
      } catch {
        return "pending";
      }
    },
    async broadcast() {
      throw new Error("client_broadcast_only"); // a MetaMask transmite
    },
    async confirm(txHash) {
      const r = await rpc<{ status?: string } | null>("eth_getTransactionReceipt", [txHash]);
      if (!r) return { status: "pending" };
      return { status: r.status === "0x1" ? "confirmed" : "failed" };
    },
    async balances(owner) {
      const a = normAddress(owner);
      if (!a) return [];
      const eth = BigInt(await rpc<string>("eth_getBalance", [a, "latest"]));
      const out = [{ symbol: "ETH", baseUnits: eth.toString(), decimals: 18 }];
      try {
        const b = await rpc<string>("eth_call", [{ to: BOBA_SEPOLIA.bobaToken, data: "0x70a08231" + a.slice(2).padStart(64, "0") }, "latest"]);
        out.push({ symbol: "BOBA", baseUnits: BigInt(b || "0x0").toString(), decimals: 18 });
      } catch { /* ignora */ }
      return out;
    },
  };
}
