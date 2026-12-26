// Vertal Trade AI · adaptador Shibarium Puppynet (EVM, MetaMask). Fase 2, DESLIGADO por padrão
// (VERTAL_TRADE_CHAIN_SHIBARIUM). Independente dos outros adaptadores.
//
// Fontes oficiais (lidas em 09/12/2026):
//   - Puppynet: chainId 157, RPC https://rpc.puppynet.shib.io, explorer https://puppyscan.shib.io, moeda BONE
//     (docs.shib.io/get-started/shibarium e docs.shib.io/faucet). Shibarium mainnet = chainId 109 (recusado aqui).
//   - O RPC antigo puppynet.shibrpc.com (que estava no registro da Fase 1) não responde mais — trocado pelo oficial.
// DEX: a documentação lista a ShibaSwap só em Ethereum mainnet e Shibarium mainnet (docs.shib.io/llms.txt,
// "Supported Networks: Ethereum Mainnet, Shibarium"); não há ShibaSwap documentada na Puppynet. Portanto:
//   - cotação = PREÇO DE REFERÊNCIA (CoinGecko), rotulado, nunca executado;
//   - execução = transação de TESTE de valor zero para a própria carteira, com o id da proposta no campo data.
// Nenhum endereço de token SHIB na Puppynet é usado: não achamos um endereço oficial, então não inventamos.

import { normAddress } from "../../vertalWallet/core.ts";
import { type AdapterQuote, type AdapterQuoteRequest, type AdapterUnsignedTx, CHAINS, type ChainAdapter, type SimulationResult } from "../chains.ts";
import { coingeckoUsd, type FetchLike, referenceOut } from "./refPrice.ts";
import { toBase } from "./solana.ts";

export const PUPPYNET = {
  chainId: 157,
  chainIdHex: "0x9d",
  mainnetChainId: 109, // recusado
  coingecko: { BONE: "bone-shibaswap", SHIB: "shiba-inu" } as Record<string, string>,
  venue: "reference:coingecko (ShibaSwap não existe na Puppynet)",
} as const;

const enc = new TextEncoder();
export const puppynetTestData = (proposalId: string) => "0x" + [...enc.encode(`vertal-trade:${proposalId}`)].map((b) => b.toString(16).padStart(2, "0")).join("");

export function puppynetFingerprint(from: string, data: string): string {
  return `shibarium-puppynet|${PUPPYNET.chainId}|${from.toLowerCase()}|${from.toLowerCase()}|${data.toLowerCase()}|0`;
}

export function shibariumPuppynetAdapter(deps: { rpc: string; fetch: FetchLike; coingeckoKey?: string | null }): ChainAdapter {
  const info = CHAINS["shibarium-puppynet"];
  async function rpc<T>(method: string, params: unknown[]): Promise<T> {
    const r = await deps.fetch(deps.rpc, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    const d = (await r.json().catch(() => null)) as { result?: T; error?: { message?: string } } | null;
    if (!r.ok || !d || d.error) throw new Error(`rpc_error:${d?.error?.message ?? r.status}`);
    return d.result as T;
  }
  async function assertChain(): Promise<void> {
    const id = BigInt(await rpc<string>("eth_chainId", []));
    if (id !== BigInt(PUPPYNET.chainId)) throw new Error(`wrong_chain:${id}`);
  }
  return {
    key: "shibarium-puppynet",
    info,
    validateAddress: (a) => !!normAddress(a),
    async quote(req: AdapterQuoteRequest): Promise<AdapterQuote> {
      const asset = req.asset.toUpperCase();
      if (asset !== "SHIB") throw new Error("unknown_asset");
      await assertChain();
      // compra = paga BONE (moeda da rede) e recebe SHIB; venda = o contrário (ambos 18 decimais)
      const inSym = req.side === "buy" ? "BONE" : "SHIB", outSym = req.side === "buy" ? "SHIB" : "BONE";
      const amountIn = toBase(req.amount, 18);
      if (amountIn === null || amountIn <= 0n) throw new Error("invalid_amount");
      const px = await coingeckoUsd([PUPPYNET.coingecko.BONE, PUPPYNET.coingecko.SHIB], deps.fetch, deps.coingeckoKey);
      const out = referenceOut(amountIn, 18, 18, px[PUPPYNET.coingecko[inSym]] ?? 0, px[PUPPYNET.coingecko[outSym]] ?? 0);
      let gasPrice = 0n;
      try { gasPrice = BigInt(await rpc<string>("eth_gasPrice", [])); } catch { /* sem preço de gás */ }
      return {
        chain: "shibarium-puppynet", venue: PUPPYNET.venue, inputSymbol: inSym, outputSymbol: outSym,
        inputBaseUnits: amountIn.toString(), outputBaseUnits: out.toString(), minOutputBaseUnits: out.toString(),
        inputDecimals: 18, outputDecimals: 18, venueFeeBps: 0, gasNative: (30_000n * gasPrice).toString(),
        referenceOnly: true, routes: [{ venue: "coingecko(reference)", outputBaseUnits: out.toString() }],
      };
    },
    async buildUnsignedTxs(_q, owner, proposalId): Promise<AdapterUnsignedTx[]> {
      const from = normAddress(owner);
      if (!from) throw new Error("invalid_address");
      const data = puppynetTestData(proposalId);
      return [{
        chain: "shibarium-puppynet",
        payload: { kind: "evm_tx", chainId: PUPPYNET.chainId, from, to: from, data, value: "0x0", testOnly: true },
        description: "puppynet_test_tx",
        fingerprint: puppynetFingerprint(from, data),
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
        if (t.chainId && BigInt(t.chainId) !== BigInt(PUPPYNET.chainId)) return false;
        if (t.from.toLowerCase() !== t.to.toLowerCase()) return false;
        return puppynetFingerprint(t.from, t.input) === tx.fingerprint;
      } catch {
        return "pending";
      }
    },
    async broadcast() {
      throw new Error("client_broadcast_only");
    },
    async confirm(txHash) {
      const r = await rpc<{ status?: string } | null>("eth_getTransactionReceipt", [txHash]);
      if (!r) return { status: "pending" };
      return { status: r.status === "0x1" ? "confirmed" : "failed" };
    },
    async balances(owner) {
      const a = normAddress(owner);
      if (!a) return [];
      const bone = BigInt(await rpc<string>("eth_getBalance", [a, "latest"]));
      return [{ symbol: "BONE", baseUnits: bone.toString(), decimals: 18 }];
    },
  };
}
