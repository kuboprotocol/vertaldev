// Vertal Trade AI · adaptador Base Sepolia (EVM). Independente dos outros adaptadores; reaproveita os
// codificadores do Trader por prompt (vertalWallet/trade.ts) com os contratos Uniswap v3 OFICIAIS da Base Sepolia
// (https://docs.uniswap.org/contracts/v3/reference/deployments/base-deployments, lidos em 08/12/2026).
// A carteira (MetaMask) assina e envia; o servidor confere na rede que a transação é exatamente a validada.

import { buildOrderTxs, decodeQuote, decodeUint, encodeAllowance, encodeQuote, type TokenInfo } from "../../vertalWallet/trade.ts";
import { normAddress } from "../../vertalWallet/core.ts";
import { type AdapterQuote, type AdapterQuoteRequest, type AdapterUnsignedTx, CHAINS, type ChainAdapter, type FeeLegRequest, type SimulationResult } from "../chains.ts";
import { isValidEvmAddress } from "../feeRecipients.ts";
import { toBase } from "./solana.ts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const BASE_SEPOLIA_DEX = {
  chainId: 84532,
  quoterV2: "0xC5290058841028F1614F3A6F0F5816cAd0df5E27",
  swapRouter02: "0x94cC0AaC535CCDB3C01d6787D6413C739ae12bc4",
  weth: "0x4200000000000000000000000000000000000006",
  fees: [500, 3000, 10000] as const,
};

export const BASE_SEPOLIA_TOKENS: Record<string, TokenInfo> = {
  USDC: { symbol: "USDC", address: "0x036CbD53842c5426634e7929541eC2318f3dCF7e", decimals: 6 }, // USDC de teste da Circle
};

export function evmFingerprint(chainId: number, from: string, tx: { to: string; data: string; value: string }): string {
  return `${chainId}|${from.toLowerCase()}|${tx.to.toLowerCase()}|${tx.data.toLowerCase()}|${BigInt(tx.value).toString()}`;
}

export function baseSepoliaAdapter(deps: { rpc: string; fetch: FetchLike; now?: () => number }): ChainAdapter {
  const info = CHAINS["base-sepolia"];
  async function rpc<T>(method: string, params: unknown[]): Promise<T> {
    const r = await deps.fetch(deps.rpc, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    const d = (await r.json().catch(() => null)) as { result?: T; error?: { message?: string } } | null;
    if (!r.ok || !d || d.error) throw new Error(`rpc_error:${d?.error?.message ?? r.status}`);
    return d.result as T;
  }
  const ethCall = (to: string, data: string, from?: string, value?: string) => rpc<string>("eth_call", [{ to, data, ...(from ? { from } : {}), ...(value ? { value } : {}) }, "latest"]);
  const now = deps.now ?? Date.now;
  return {
    key: "base-sepolia",
    info,
    validateAddress: (a) => !!normAddress(a),
    async quote(req: AdapterQuoteRequest): Promise<AdapterQuote> {
      const token = BASE_SEPOLIA_TOKENS[req.asset.toUpperCase()];
      if (!token) throw new Error("unknown_asset");
      const inDec = req.side === "buy" ? 18 : token.decimals;
      const outDec = req.side === "buy" ? token.decimals : 18;
      const amountIn = toBase(req.amount, inDec);
      if (amountIn === null || amountIn <= 0n) throw new Error("invalid_amount");
      const tokenIn = req.side === "buy" ? BASE_SEPOLIA_DEX.weth : token.address;
      const tokenOut = req.side === "buy" ? token.address : BASE_SEPOLIA_DEX.weth;
      const routes: Array<{ venue: string; outputBaseUnits: string; fee: number; gas: bigint }> = [];
      for (const fee of BASE_SEPOLIA_DEX.fees) {
        try {
          const q = decodeQuote(await ethCall(BASE_SEPOLIA_DEX.quoterV2, encodeQuote(tokenIn, tokenOut, amountIn, fee)));
          if (q && q.amountOut > 0n) routes.push({ venue: `uniswap-v3:${fee}`, outputBaseUnits: q.amountOut.toString(), fee, gas: q.gasEstimate });
        } catch { /* sem pool nessa faixa */ }
      }
      if (!routes.length) throw new Error("no_liquidity");
      routes.sort((a, b) => (BigInt(b.outputBaseUnits) > BigInt(a.outputBaseUnits) ? 1 : -1));
      const best = routes[0];
      const out = BigInt(best.outputBaseUnits);
      const bps = Math.min(Math.max(Math.floor(req.slippageBps) || 100, 1), 500);
      let gasPrice = 0n;
      try { gasPrice = BigInt(await rpc<string>("eth_gasPrice", [])); } catch { /* sem preço de gás */ }
      return {
        chain: "base-sepolia", venue: best.venue,
        inputSymbol: req.side === "buy" ? "ETH" : token.symbol, outputSymbol: req.side === "buy" ? token.symbol : "WETH",
        inputBaseUnits: amountIn.toString(), outputBaseUnits: out.toString(), minOutputBaseUnits: ((out * BigInt(10_000 - bps)) / 10_000n).toString(),
        inputDecimals: inDec, outputDecimals: outDec, venueFeeBps: best.fee / 100, gasNative: ((best.gas + 60_000n) * gasPrice).toString(),
        referenceOnly: false, routes: routes.map((r) => ({ venue: r.venue, outputBaseUnits: r.outputBaseUnits })),
      };
    },
    async buildUnsignedTxs(q, owner, _proposalId, feeReq?: FeeLegRequest | null): Promise<AdapterUnsignedTx[]> {
      const from = normAddress(owner);
      if (!from) throw new Error("invalid_address");
      const side = q.inputSymbol === "ETH" ? "buy" : "sell";
      const token = BASE_SEPOLIA_TOKENS[side === "buy" ? q.outputSymbol : q.inputSymbol];
      // Perna da taxa: só com destinatário EVM válido e valor > 0 (senão, nenhuma perna — nunca um endereço errado)
      const vfee = feeReq && feeReq.amountBase > 0n && isValidEvmAddress(feeReq.recipient) ? feeReq : null;
      let allowance: bigint | null = null;
      if (side === "sell") {
        try { allowance = decodeUint(await ethCall(token.address, encodeAllowance(from, BASE_SEPOLIA_DEX.swapRouter02))); } catch { allowance = 0n; }
      }
      const fee = Number(q.venue.split(":")[1]);
      const txs = buildOrderTxs({
        side, token, recipient: from, amountIn: BigInt(q.inputBaseUnits), amountOut: BigInt(q.outputBaseUnits), fee,
        slippageBps: Number(((BigInt(q.outputBaseUnits) - BigInt(q.minOutputBaseUnits)) * 10_000n) / (BigInt(q.outputBaseUnits) || 1n)) || 100,
        deadline: Math.floor(now() / 1000) + 20 * 60, allowance, dex: BASE_SEPOLIA_DEX,
        vertalFee: vfee ? { recipient: vfee.recipient, amount: vfee.amountBase } : null,
      });
      const leg = vfee
        ? { recipient: vfee.recipient, amountBase: vfee.amountBase.toString(), asset: side === "buy" ? "ETH" : token.symbol, decimals: side === "buy" ? 18 : token.decimals, bps: vfee.bps, basis: "exact_input" as const, mode: "same_transaction" as const }
        : null;
      return txs.map((t) => {
        const isSwap = t.to.toLowerCase() === BASE_SEPOLIA_DEX.swapRouter02.toLowerCase();
        return {
          chain: "base-sepolia" as const,
          payload: { kind: "evm_tx", chainId: BASE_SEPOLIA_DEX.chainId, from, to: t.to, data: t.data, value: t.value, ...(isSwap && leg ? { vertalFee: leg } : {}) },
          description: t.description,
          fingerprint: evmFingerprint(BASE_SEPOLIA_DEX.chainId, from, t),
          feeLeg: isSwap ? leg : null,
          feeLegSkipped: feeReq && !vfee && isSwap ? (feeReq.amountBase <= 0n ? "fee_rounds_to_zero" : "invalid_recipient") : null,
        };
      });
    },
    async simulate(tx): Promise<SimulationResult> {
      const p = tx.payload as { from: string; to: string; data: string; value: string };
      try {
        await ethCall(p.to, p.data, p.from, p.value);
        const gas = await rpc<string>("eth_estimateGas", [{ from: p.from, to: p.to, data: p.data, value: p.value }]);
        return { ok: true, gasNative: BigInt(gas).toString() };
      } catch (e) {
        // venda com approve pendente: a troca só simula depois do approve — o approve em si precisa simular
        return { ok: false, error: e instanceof Error ? e.message : "simulation_failed" };
      }
    },
    async verifySignedMatches(tx, txHash) {
      if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) return false;
      try {
        const t = await rpc<{ from: string; to: string; input: string; value: string; chainId?: string } | null>("eth_getTransactionByHash", [txHash]);
        if (!t) return "pending";
        if (!t.to) return false;
        if (t.chainId && BigInt(t.chainId) !== BigInt(BASE_SEPOLIA_DEX.chainId)) return false;
        return evmFingerprint(BASE_SEPOLIA_DEX.chainId, t.from, { to: t.to, data: t.input, value: t.value }) === tx.fingerprint;
      } catch {
        return "pending";
      }
    },
    async broadcast() {
      throw new Error("client_broadcast_only"); // a MetaMask transmite (eth_sendTransaction)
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
      for (const t of Object.values(BASE_SEPOLIA_TOKENS)) {
        try {
          const b = decodeUint(await ethCall(t.address, "0x70a08231" + a.slice(2).padStart(64, "0")));
          out.push({ symbol: t.symbol, baseUnits: (b ?? 0n).toString(), decimals: t.decimals });
        } catch { /* ignora */ }
      }
      return out;
    },
  };
}
