// Vertal Trade AI · Fase 7 · adaptadores das testnets EVM onde a Vertal tem carteira de taxa. Cada rede tem o PRÓPRIO
// flag (VERTAL_TRADE_CHAIN_<REDE>), desligado por padrão, e a sua própria configuração abaixo — nada é suposto entre redes
// (chainId, RPC, contratos, ativo e regra de taxa são de cada uma). Mainnet de cada rede é recusada pelo chainId.
//
// DEX real só onde existe E foi conferida na rede (eth_getCode + pool com liquidez + QuoterV2 respondendo), em 09/12/2026:
//   - Kaia Kairos (1001): Uniswap v3 publicado pela própria Kaia (github.com/kaiachain/kairos-dex, env.example):
//       SwapRouter02 0xd28909Ef8bd258DCeFD8B5A380ff55f92eD8ae4b · QuoterV2 0x56a4BD4a66785Af030A2003254E93f111892BfB5
//       WKAIA 0x043c471bee060e00a56ccd02c0ca286808a5a436 · USDT de teste 0xd077a400968890eacc75cdc901f0356c943e4fdb (6 casas)
//       pool WKAIA/USDT 0,01% com liquidez. SwapRouter02 padrão → a taxa entra na MESMA transação (igual à Base Sepolia).
//   - Mantle Sepolia (5003): FusionX v3 (fork Uniswap v3; github.com/FusionX-Finance/v3-example, src/config.ts):
//       SwapRouter (v1, com deadline) 0x9425F9c882b947Ef7be4ABFdbd08A68837fa6307 · QuoterV2 0x93a3eF3ad457c7A046D5Da268b4e990E72b8E495
//       WMNT 0xc0eecfa24e391e4259b7ef17be54be5139da1ac7 · WETH 0xdeaddeaddeaddeaddeaddeaddeaddeaddead1111 · pool 0,01%.
//       O roteador v1 não tem wrapETH/pull: a perna da taxa NÃO cabe na mesma transação → nesta rede a taxa fica de fora,
//       com o motivo na tela (nunca vira uma segunda transação escondida).
// Sem DEX oficial na testnet → preço de REFERÊNCIA (CoinGecko) + transação de TESTE de valor zero para a própria carteira
// (como Boba/Shibarium): Polygon Amoy (o fórum da Polygon diz que não há DEX na Amoy), Linea Sepolia (Uniswap só na
// mainnet da Linea), Gnosis Chiado (nenhuma DEX documentada) e Celo Sepolia (a Celo documenta só Uniswap v4 na Celo
// Sepolia; v4 não está integrado nesta fase).

import { buildOrderTxs, decodeQuote, decodeUint, encodeAllowance, encodeApprove, encodeQuote, minOut, type TokenInfo } from "../../vertalWallet/trade.ts";
import { normAddress } from "../../vertalWallet/core.ts";
import { type AdapterQuote, type AdapterQuoteRequest, type AdapterUnsignedTx, type ChainAdapter, type ChainKey, CHAINS, type FeeLegRequest, type SimulationResult } from "../chains.ts";
import { isValidEvmAddress } from "../feeRecipients.ts";
import { coingeckoUsd, type FetchLike, referenceOut } from "./refPrice.ts";
import { toBase } from "./solana.ts";

export type Phase7EvmChain = "polygon-amoy" | "linea-sepolia" | "celo-sepolia" | "mantle-sepolia" | "gnosis-chiado" | "kaia-kairos";

export type EvmDex =
  | { kind: "uniswap_v3_router02"; name: string; source: string; quoterV2: string; router: string; wnative: string; fees: number[] }
  | { kind: "uniswap_v3_router_v1"; name: string; source: string; quoterV2: string; router: string; wnative: string; fees: number[] };

export interface EvmTestnetConfig {
  key: Phase7EvmChain;
  chainId: number;
  mainnetChainId: number;
  native: string;
  /** Ativo negociado contra a moeda nativa (DEX: token real da testnet; referência: só o preço). */
  asset: TokenInfo;
  coingecko: Record<string, string>;
  dex: EvmDex | null;
  /** Por que não há DEX (texto curto que vai para o "venue"). */
  noDexReason?: string;
}

export const EVM_TESTNETS: Record<Phase7EvmChain, EvmTestnetConfig> = {
  "kaia-kairos": {
    key: "kaia-kairos", chainId: 1001, mainnetChainId: 8217, native: "KAIA",
    asset: { symbol: "USDT", address: "0xd077a400968890eacc75cdc901f0356c943e4fdb", decimals: 6 },
    coingecko: { KAIA: "kaia", USDT: "tether" },
    dex: {
      kind: "uniswap_v3_router02", name: "uniswap-v3-kairos", source: "github.com/kaiachain/kairos-dex",
      quoterV2: "0x56a4BD4a66785Af030A2003254E93f111892BfB5", router: "0xd28909Ef8bd258DCeFD8B5A380ff55f92eD8ae4b",
      wnative: "0x043c471bee060e00a56ccd02c0ca286808a5a436", fees: [100, 500],
    },
  },
  "mantle-sepolia": {
    key: "mantle-sepolia", chainId: 5003, mainnetChainId: 5000, native: "MNT",
    asset: { symbol: "WETH", address: "0xdeaddeaddeaddeaddeaddeaddeaddeaddead1111", decimals: 18 },
    coingecko: { MNT: "mantle", WETH: "ethereum" },
    dex: {
      kind: "uniswap_v3_router_v1", name: "fusionx-v3-testnet", source: "github.com/FusionX-Finance/v3-example",
      quoterV2: "0x93a3eF3ad457c7A046D5Da268b4e990E72b8E495", router: "0x9425F9c882b947Ef7be4ABFdbd08A68837fa6307",
      wnative: "0xc0eecfa24e391e4259b7ef17be54be5139da1ac7", fees: [100],
    },
  },
  "polygon-amoy": {
    key: "polygon-amoy", chainId: 80002, mainnetChainId: 137, native: "POL",
    asset: { symbol: "USDC", address: "", decimals: 6 }, coingecko: { POL: "polygon-ecosystem-token", USDC: "usd-coin" },
    dex: null, noDexReason: "sem DEX na Amoy",
  },
  "linea-sepolia": {
    key: "linea-sepolia", chainId: 59141, mainnetChainId: 59144, native: "ETH",
    asset: { symbol: "USDC", address: "", decimals: 6 }, coingecko: { ETH: "ethereum", USDC: "usd-coin" },
    dex: null, noDexReason: "sem DEX oficial na Linea Sepolia",
  },
  "celo-sepolia": {
    key: "celo-sepolia", chainId: 11142220, mainnetChainId: 42220, native: "CELO",
    asset: { symbol: "USDC", address: "", decimals: 6 }, coingecko: { CELO: "celo", USDC: "usd-coin" },
    dex: null, noDexReason: "só Uniswap v4 na Celo Sepolia (não integrado)",
  },
  "gnosis-chiado": {
    key: "gnosis-chiado", chainId: 10200, mainnetChainId: 100, native: "XDAI",
    asset: { symbol: "USDC", address: "", decimals: 6 }, coingecko: { XDAI: "xdai", USDC: "usd-coin" },
    dex: null, noDexReason: "sem DEX oficial na Chiado",
  },
};

export const isPhase7EvmChain = (k: string): k is Phase7EvmChain => k in EVM_TESTNETS;

const enc = new TextEncoder();
export const evmTestData = (proposalId: string) => "0x" + [...enc.encode(`vertal-trade:${proposalId}`)].map((b) => b.toString(16).padStart(2, "0")).join("");

export function evmFingerprint7(chainId: number, from: string, tx: { to: string; data: string; value: string }): string {
  return `${chainId}|${from.toLowerCase()}|${tx.to.toLowerCase()}|${tx.data.toLowerCase()}|${BigInt(tx.value).toString()}`;
}

// ───── codificação do SwapRouter v1 (FusionX/Uniswap v3 original: struct com deadline, multicall(bytes[])) ─────

const pad = (hex: string) => hex.replace(/^0x/, "").toLowerCase().padStart(64, "0");
const addr = (a: string) => pad(a);
const u = (v: bigint | number) => pad(BigInt(v).toString(16));

/** exactInputSingle((tokenIn,tokenOut,fee,recipient,deadline,amountIn,amountOutMinimum,sqrtPriceLimitX96)) — 0x414bf389. */
export function encodeExactInputSingleV1(p: { tokenIn: string; tokenOut: string; fee: number; recipient: string; deadline: number; amountIn: bigint; amountOutMinimum: bigint }): string {
  return "0x414bf389" + addr(p.tokenIn) + addr(p.tokenOut) + u(p.fee) + addr(p.recipient) + u(p.deadline) + u(p.amountIn) + u(p.amountOutMinimum) + u(0);
}
/** unwrapWETH9(uint256 amountMinimum, address recipient) — 0x49404b7c. */
export const encodeUnwrapV1 = (min: bigint, to: string) => "0x49404b7c" + u(min) + addr(to);
/** unwrapWETH9WithFee(uint256 amountMinimum, address recipient, uint256 feeBips, address feeRecipient) — 0x9b2c0a37.
 *  PeripheryPaymentsWithFee do Uniswap v3 original (FusionX herdou; conferido por eth_call na Mantle Sepolia em 09/12/2026). */
export const encodeUnwrapWithFeeV1 = (min: bigint, to: string, feeBips: number, feeTo: string) => "0x9b2c0a37" + u(min) + addr(to) + u(feeBips) + addr(feeTo);
/** sweepTokenWithFee(address token, uint256 amountMinimum, address recipient, uint256 feeBips, address feeRecipient) — 0xe0e189a0. */
export const encodeSweepWithFeeV1 = (token: string, min: bigint, to: string, feeBips: number, feeTo: string) => "0xe0e189a0" + addr(token) + u(min) + addr(to) + u(feeBips) + addr(feeTo);
/** O contrato aceita 1..100 bips (até 1%); fora disso (ou fracionário) a perna não é montada. */
export const validFeeBips = (bps: number) => Number.isInteger(bps) && bps >= 1 && bps <= 100;

/** multicall(bytes[]) — 0xac9650d8. */
export function encodeMulticallV1(calls: string[]): string {
  const bodies = calls.map((c) => c.replace(/^0x/, ""));
  let head = "", tail = "";
  let off = 32 * bodies.length;
  for (const b of bodies) {
    head += u(off);
    const len = b.length / 2;
    const padded = b.padEnd(Math.ceil(len / 32) * 64, "0");
    tail += u(len) + padded;
    off += 32 + padded.length / 2;
  }
  return "0xac9650d8" + u(32) + u(bodies.length) + head + tail;
}

export function evmTestnetAdapter(cfg: EvmTestnetConfig, deps: { rpc: string; fetch: FetchLike; now?: () => number; coingeckoKey?: string | null; v1FeeLeg?: boolean }): ChainAdapter {
  const key: ChainKey = cfg.key;
  const info = CHAINS[key];
  const now = deps.now ?? Date.now;
  async function rpc<T>(method: string, params: unknown[]): Promise<T> {
    const r = await deps.fetch(deps.rpc, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    const d = (await r.json().catch(() => null)) as { result?: T; error?: { message?: string } } | null;
    if (!r.ok || !d || d.error) throw new Error(`rpc_error:${d?.error?.message ?? r.status}`);
    return d.result as T;
  }
  /** Nunca fala com a rede errada: o RPC tem de responder o chainId da testnet (mainnet = recusa). */
  async function assertChain(): Promise<void> {
    const id = BigInt(await rpc<string>("eth_chainId", []));
    if (id === BigInt(cfg.mainnetChainId)) throw new Error("mainnet_refused");
    if (id !== BigInt(cfg.chainId)) throw new Error(`wrong_chain:${id}`);
  }
  const ethCall = (to: string, data: string, from?: string, value?: string) => rpc<string>("eth_call", [{ to, data, ...(from ? { from } : {}), ...(value ? { value } : {}) }, "latest"]);
  const gasPrice = async () => { try { return BigInt(await rpc<string>("eth_gasPrice", [])); } catch { return 0n; } };

  return {
    key,
    info,
    validateAddress: (a) => !!normAddress(a),
    async quote(req: AdapterQuoteRequest): Promise<AdapterQuote> {
      if (req.asset.toUpperCase() !== cfg.asset.symbol) throw new Error("unknown_asset");
      await assertChain();
      const buy = req.side === "buy";
      const inDec = buy ? 18 : cfg.asset.decimals;
      const outDec = buy ? cfg.asset.decimals : 18;
      const amountIn = toBase(req.amount, inDec);
      if (amountIn === null || amountIn <= 0n) throw new Error("invalid_amount");
      const inSym = buy ? cfg.native : cfg.asset.symbol;
      const outSym = buy ? cfg.asset.symbol : cfg.native;
      const bps = Math.min(Math.max(Math.floor(req.slippageBps) || 100, 1), 500);
      const gp = await gasPrice();
      if (!cfg.dex) {
        const px = await coingeckoUsd(Object.values(cfg.coingecko), deps.fetch, deps.coingeckoKey);
        const out = referenceOut(amountIn, inDec, outDec, px[cfg.coingecko[inSym]] ?? 0, px[cfg.coingecko[outSym]] ?? 0);
        return {
          chain: key, venue: `reference:coingecko (${cfg.noDexReason ?? "sem DEX"})`, inputSymbol: inSym, outputSymbol: outSym,
          inputBaseUnits: amountIn.toString(), outputBaseUnits: out.toString(), minOutputBaseUnits: out.toString(),
          inputDecimals: inDec, outputDecimals: outDec, venueFeeBps: 0, gasNative: (30_000n * gp).toString(),
          referenceOnly: true, routes: [{ venue: "coingecko(reference)", outputBaseUnits: out.toString() }],
        };
      }
      const dex = cfg.dex;
      const tokenIn = buy ? dex.wnative : cfg.asset.address;
      const tokenOut = buy ? cfg.asset.address : dex.wnative;
      const routes: Array<{ venue: string; outputBaseUnits: string; fee: number; gas: bigint }> = [];
      for (const fee of dex.fees) {
        try {
          const q = decodeQuote(await ethCall(dex.quoterV2, encodeQuote(tokenIn, tokenOut, amountIn, fee)));
          if (q && q.amountOut > 0n) routes.push({ venue: `${dex.name}:${fee}`, outputBaseUnits: q.amountOut.toString(), fee, gas: q.gasEstimate });
        } catch { /* sem pool/liquidez nessa faixa */ }
      }
      if (!routes.length) throw new Error("no_liquidity");
      routes.sort((a, b) => (BigInt(b.outputBaseUnits) > BigInt(a.outputBaseUnits) ? 1 : -1));
      const best = routes[0];
      const out = BigInt(best.outputBaseUnits);
      return {
        chain: key, venue: best.venue, inputSymbol: inSym, outputSymbol: outSym,
        inputBaseUnits: amountIn.toString(), outputBaseUnits: out.toString(), minOutputBaseUnits: ((out * BigInt(10_000 - bps)) / 10_000n).toString(),
        inputDecimals: inDec, outputDecimals: outDec, venueFeeBps: best.fee / 100, gasNative: ((best.gas + 60_000n) * gp).toString(),
        referenceOnly: false, routes: routes.map((r) => ({ venue: r.venue, outputBaseUnits: r.outputBaseUnits })),
      };
    },
    async buildUnsignedTxs(q, owner, proposalId, feeReq?: FeeLegRequest | null): Promise<AdapterUnsignedTx[]> {
      const from = normAddress(owner);
      if (!from) throw new Error("invalid_address");
      if (q.referenceOnly || !cfg.dex) {
        const data = evmTestData(proposalId);
        const t = { to: from, data, value: "0x0" };
        return [{
          chain: key, payload: { kind: "evm_tx", chainId: cfg.chainId, from, to: from, data, value: "0x0", testOnly: true },
          description: `${key.replace(/-/g, "_")}_test_tx`, fingerprint: evmFingerprint7(cfg.chainId, from, t),
          feeLegSkipped: feeReq ? "zero_value_test_tx" : null,
        }];
      }
      const dex = cfg.dex;
      const buy = q.inputSymbol === cfg.native;
      const amountIn = BigInt(q.inputBaseUnits), amountOut = BigInt(q.outputBaseUnits);
      const fee = Number(q.venue.split(":").pop());
      const slippageBps = Number(((amountOut - BigInt(q.minOutputBaseUnits)) * 10_000n) / (amountOut || 1n)) || 100;
      const deadline = Math.floor(now() / 1000) + 20 * 60;
      let allowance: bigint | null = null;
      if (!buy) {
        try { allowance = decodeUint(await ethCall(cfg.asset.address, encodeAllowance(from, dex.router))); } catch { allowance = 0n; }
      }
      const describe = (t: { to: string; data: string; value: string; description: string }, leg: AdapterUnsignedTx["feeLeg"], skipped: string | null): AdapterUnsignedTx => {
        const isSwap = t.to.toLowerCase() === dex.router.toLowerCase();
        return {
          chain: key,
          payload: { kind: "evm_tx", chainId: cfg.chainId, from, to: t.to, data: t.data, value: t.value, ...(isSwap && leg ? { vertalFee: leg } : {}) },
          description: t.description, fingerprint: evmFingerprint7(cfg.chainId, from, t),
          feeLeg: isSwap ? leg : null, feeLegSkipped: isSwap ? skipped : null,
        };
      };
      if (dex.kind === "uniswap_v3_router02") {
        // igual à Base Sepolia: a taxa entra no multicall do SwapRouter02 (compra: wrapETH+unwrapWETH9; venda: pull+sweepToken)
        const vfee = feeReq && feeReq.amountBase > 0n && isValidEvmAddress(feeReq.recipient) ? feeReq : null;
        const txs = buildOrderTxs({
          side: buy ? "buy" : "sell", token: cfg.asset, recipient: from, amountIn, amountOut, fee, slippageBps, deadline, allowance,
          dex: { swapRouter02: dex.router, weth: dex.wnative }, vertalFee: vfee ? { recipient: vfee.recipient, amount: vfee.amountBase } : null,
        });
        const leg = vfee
          ? { recipient: vfee.recipient, amountBase: vfee.amountBase.toString(), asset: buy ? cfg.native : cfg.asset.symbol, decimals: buy ? 18 : cfg.asset.decimals, bps: vfee.bps, basis: "exact_input" as const, mode: "same_transaction" as const }
          : null;
        const skipped = feeReq && !vfee ? (feeReq.amountBase <= 0n ? "fee_rounds_to_zero" : "invalid_recipient") : null;
        return txs.map((t) => describe(t, leg, skipped));
      }
      // SwapRouter v1 (Mantle/FusionX): sem wrapETH/pull. Fase 8 (flag VERTAL_TRADE_MANTLE_FEE_LEG): a taxa sai da SAÍDA da
      // troca na MESMA transação (multicall: troca para o roteador + sweepTokenWithFee / unwrapWETH9WithFee). Sem o flag,
      // a perna fica de fora com o motivo na tela (nunca vira uma segunda transação escondida).
      const minimum = minOut(amountOut, slippageBps);
      const v1fee = deps.v1FeeLeg && feeReq && isValidEvmAddress(feeReq.recipient) && validFeeBips(feeReq.bps) ? feeReq : null;
      if (v1fee) {
        const outSym = buy ? cfg.asset.symbol : cfg.native;
        const outDec = buy ? cfg.asset.decimals : 18;
        const est = (amountOut * BigInt(v1fee.bps)) / 10_000n;
        const leg = est > 0n
          ? { recipient: v1fee.recipient, amountBase: est.toString(), asset: outSym, decimals: outDec, bps: v1fee.bps, basis: "output_bips" as const, mode: "same_transaction" as const }
          : null;
        if (leg) {
          const out: Array<{ to: string; data: string; value: string; description: string }> = [];
          if (buy) {
            out.push({
              to: dex.router, value: `0x${amountIn.toString(16)}`, description: `swap:buy:${cfg.asset.symbol}`,
              data: encodeMulticallV1([
                encodeExactInputSingleV1({ tokenIn: dex.wnative, tokenOut: cfg.asset.address, fee, recipient: dex.router, deadline, amountIn, amountOutMinimum: minimum }),
                encodeSweepWithFeeV1(cfg.asset.address, minimum, from, v1fee.bps, v1fee.recipient),
              ]),
            });
          } else {
            if ((allowance ?? 0n) < amountIn) out.push({ to: cfg.asset.address, value: "0x0", description: `approve:${cfg.asset.symbol}`, data: encodeApprove(dex.router, amountIn) });
            out.push({
              to: dex.router, value: "0x0", description: `swap:sell:${cfg.asset.symbol}`,
              data: encodeMulticallV1([
                encodeExactInputSingleV1({ tokenIn: cfg.asset.address, tokenOut: dex.wnative, fee, recipient: dex.router, deadline, amountIn, amountOutMinimum: minimum }),
                encodeUnwrapWithFeeV1(minimum, from, v1fee.bps, v1fee.recipient),
              ]),
            });
          }
          return out.map((t) => describe(t, leg, null));
        }
      }
      const skipped = feeReq
        ? (deps.v1FeeLeg ? (!isValidEvmAddress(feeReq.recipient) ? "invalid_recipient" : !validFeeBips(feeReq.bps) ? "fee_bps_not_supported" : "fee_rounds_to_zero") : "fee_leg_not_supported")
        : null;
      const out: Array<{ to: string; data: string; value: string; description: string }> = [];
      if (buy) {
        out.push({
          to: dex.router, value: `0x${amountIn.toString(16)}`, description: `swap:buy:${cfg.asset.symbol}`,
          data: encodeExactInputSingleV1({ tokenIn: dex.wnative, tokenOut: cfg.asset.address, fee, recipient: from, deadline, amountIn, amountOutMinimum: minimum }),
        });
      } else {
        if ((allowance ?? 0n) < amountIn) out.push({ to: cfg.asset.address, value: "0x0", description: `approve:${cfg.asset.symbol}`, data: encodeApprove(dex.router, amountIn) });
        // vende o token por WMNT no roteador e desembrulha MNT para a carteira do usuário
        out.push({
          to: dex.router, value: "0x0", description: `swap:sell:${cfg.asset.symbol}`,
          data: encodeMulticallV1([
            encodeExactInputSingleV1({ tokenIn: cfg.asset.address, tokenOut: dex.wnative, fee, recipient: dex.router, deadline, amountIn, amountOutMinimum: minimum }),
            encodeUnwrapV1(minimum, from),
          ]),
        });
      }
      return out.map((t) => describe(t, null, skipped));
    },
    async simulate(tx): Promise<SimulationResult> {
      const p = tx.payload as { from: string; to: string; data: string; value: string };
      try {
        await assertChain();
        await ethCall(p.to, p.data, p.from, p.value);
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
        if (!t.to) return false;
        if (t.chainId && BigInt(t.chainId) !== BigInt(cfg.chainId)) return false;
        return evmFingerprint7(cfg.chainId, t.from, { to: t.to, data: t.input, value: t.value }) === tx.fingerprint;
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
      const nat = BigInt(await rpc<string>("eth_getBalance", [a, "latest"]));
      const out = [{ symbol: cfg.native, baseUnits: nat.toString(), decimals: 18 }];
      if (cfg.asset.address) {
        try {
          const b = await ethCall(cfg.asset.address, "0x70a08231" + a.slice(2).padStart(64, "0"));
          out.push({ symbol: cfg.asset.symbol, baseUnits: (decodeUint(b) ?? 0n).toString(), decimals: cfg.asset.decimals });
        } catch { /* ignora */ }
      }
      return out;
    },
  };
}
