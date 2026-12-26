// Vertal Trade AI · adaptador Stellar Testnet (Freighter). Fase 2, DESLIGADO por padrão (VERTAL_TRADE_CHAIN_STELLAR).
// Independente dos outros adaptadores: endereço G..., 7 casas decimais, assinatura ed25519 da própria Freighter.
//
// Fontes oficiais (lidas em 09/12/2026):
//   - Horizon testnet https://horizon-testnet.stellar.org, passphrase "Test SDF Network ; September 2015"
//     (conferido na raiz do próprio Horizon).
//   - Cotação de rota: GET /paths/strict-send (developers.stellar.org — Horizon aggregations/paths). A SDEX da testnet tem
//     livro/pools reais, então aqui a troca é REAL na testnet (path payment strict send), não um memo de teste.
//   - USDC de teste da Circle: USDC-GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5
//     (developers.circle.com/stablecoins/usdc-contract-addresses, seção Testnet).
// O servidor monta o envelope NÃO assinado (stellarXdr.ts) e já sabe o hash que ele terá; a Freighter assina e o
// navegador envia ao Horizon. A confirmação só vale se o hash na rede for exatamente o aprovado.
// Simulação: transação clássica da Stellar não tem "simulate" no Horizon → pré-checagens reais (conta, saldo, reserva,
// trustline, rota ainda disponível ≥ mínimo). Rotulado como "preflight".

import { type AdapterQuote, type AdapterQuoteRequest, type AdapterUnsignedTx, CHAINS, type ChainAdapter, type FeeLegRequest, type SimulationResult } from "../chains.ts";
import type { FeeLeg } from "../feeRecipients.ts";
import {
  assetFromHorizon, assetKey, fromStroops, isStellarAccount, STELLAR_TESTNET_PASSPHRASE, type StellarAsset, type StellarOp,
  type StellarTxParams, toStroops, transactionHashHex, unsignedEnvelopeB64,
} from "../stellarXdr.ts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const STELLAR_TESTNET = {
  passphrase: STELLAR_TESTNET_PASSPHRASE,
  usdc: { type: "credit_alphanum4", code: "USDC", issuer: "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5" } as StellarAsset,
  baseFeePerOp: 200, // stroops; a rede cobra no mínimo 100 por operação
  /** Janela de validade da transação depois de montada (a proposta vale 2 min; assinar pode levar mais). */
  maxValiditySec: 15 * 60,
  venue: "stellar-sdex(path-payment)",
};

const NATIVE: StellarAsset = { type: "native" };

export const stellarMemo = (proposalId: string) => `vt:${proposalId.replace(/^tp_/, "").slice(0, 24)}`;

function horizonAssetQuery(prefix: "source" | "destination", a: StellarAsset): string {
  if (a.type === "native") return prefix === "source" ? "source_asset_type=native" : "destination_assets=native";
  return prefix === "source"
    ? `source_asset_type=${a.type}&source_asset_code=${a.code}&source_asset_issuer=${a.issuer}`
    : `destination_assets=${a.code}:${a.issuer}`;
}

interface HorizonAccount { sequence: string; subentry_count: number; balances: Array<{ asset_type: string; asset_code?: string; asset_issuer?: string; balance: string }> }

export function stellarTestnetAdapter(deps: { horizon: string; fetch: FetchLike; now?: () => number }): ChainAdapter {
  const info = CHAINS["stellar-testnet"];
  const H = deps.horizon.replace(/\/+$/, "");
  const now = deps.now ?? Date.now;
  async function get<T>(path: string): Promise<T | null> {
    const r = await deps.fetch(`${H}${path}`, { headers: { Accept: "application/json" } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`horizon_error:${r.status}`);
    return (await r.json()) as T;
  }
  async function assertTestnet(): Promise<void> {
    const root = await get<{ network_passphrase?: string }>("/");
    if (root?.network_passphrase !== STELLAR_TESTNET.passphrase) throw new Error("wrong_network");
  }
  const assetsFor = (side: "buy" | "sell") => (side === "buy" ? { send: NATIVE, dest: STELLAR_TESTNET.usdc } : { send: STELLAR_TESTNET.usdc, dest: NATIVE });
  const sym = (a: StellarAsset) => (a.type === "native" ? "XLM" : a.code);
  const balanceOf = (acc: HorizonAccount, a: StellarAsset) => {
    const b = acc.balances.find((x) => assetFromHorizon(x) && assetKey(assetFromHorizon(x)!) === assetKey(a));
    return b ? toStroops(b.balance) : null; // null = sem trustline
  };
  return {
    key: "stellar-testnet",
    info,
    validateAddress: (a) => isStellarAccount(a),
    async quote(req: AdapterQuoteRequest): Promise<AdapterQuote> {
      if (req.asset.toUpperCase() !== "USDC") throw new Error("unknown_asset");
      await assertTestnet();
      const { send, dest } = assetsFor(req.side);
      const amountIn = toStroops(req.amount);
      if (amountIn === null || amountIn <= 0n) throw new Error("invalid_amount");
      const q = await get<{ _embedded?: { records?: Array<{ destination_amount: string; path: Array<{ asset_type: string; asset_code?: string; asset_issuer?: string }> }> } }>(
        `/paths/strict-send?${horizonAssetQuery("source", send)}&source_amount=${fromStroops(amountIn)}&${horizonAssetQuery("destination", dest)}`,
      );
      const recs = (q?._embedded?.records ?? []).map((r) => ({ out: toStroops(r.destination_amount) ?? 0n, path: r.path })).filter((r) => r.out > 0n);
      if (!recs.length) throw new Error("no_liquidity");
      recs.sort((a, b) => (b.out > a.out ? 1 : b.out < a.out ? -1 : 0));
      const best = recs[0];
      const bps = BigInt(Math.min(Math.max(Math.floor(req.slippageBps) || 100, 1), 500));
      return {
        chain: "stellar-testnet", venue: STELLAR_TESTNET.venue, inputSymbol: sym(send), outputSymbol: sym(dest),
        inputBaseUnits: amountIn.toString(), outputBaseUnits: best.out.toString(), minOutputBaseUnits: ((best.out * (10_000n - bps)) / 10_000n).toString(),
        inputDecimals: 7, outputDecimals: 7, venueFeeBps: 0, gasNative: String(STELLAR_TESTNET.baseFeePerOp * 2),
        referenceOnly: false,
        routes: recs.slice(0, 5).map((r) => ({ venue: r.path.length ? `path:${r.path.map((p) => p.asset_code ?? "XLM").join(">")}` : "direct", outputBaseUnits: r.out.toString() })),
      };
    },
    async buildUnsignedTxs(q, owner, proposalId, feeReq?: FeeLegRequest | null): Promise<AdapterUnsignedTx[]> {
      if (!isStellarAccount(owner)) throw new Error("invalid_address");
      const acc = await get<HorizonAccount>(`/accounts/${owner}`);
      if (!acc) throw new Error("account_not_found");
      const side = q.inputSymbol === "XLM" ? "buy" : "sell";
      const { send, dest } = assetsFor(side);
      // rota de novo, na hora de montar (a escolhida na cotação pode ter mudado)
      const pq = await get<{ _embedded?: { records?: Array<{ destination_amount: string; path: Array<{ asset_type: string; asset_code?: string; asset_issuer?: string }> }> } }>(
        `/paths/strict-send?${horizonAssetQuery("source", send)}&source_amount=${fromStroops(BigInt(q.inputBaseUnits))}&${horizonAssetQuery("destination", dest)}`,
      );
      const rec = (pq?._embedded?.records ?? []).find((r) => (toStroops(r.destination_amount) ?? 0n) >= BigInt(q.minOutputBaseUnits));
      if (!rec) throw new Error("no_liquidity");
      const path = rec.path.map((p) => assetFromHorizon(p)).filter(Boolean) as StellarAsset[];
      const ops: StellarOp[] = [];
      if (dest.type !== "native" && balanceOf(acc, dest) === null) ops.push({ type: "change_trust", asset: dest as Exclude<StellarAsset, { type: "native" }> });
      ops.push({ type: "path_payment_strict_send", sendAsset: send, sendAmount: BigInt(q.inputBaseUnits), destination: owner, destAsset: dest, destMin: BigInt(q.minOutputBaseUnits), path });
      // Perna da taxa: pagamento do MESMO ativo enviado, na MESMA transação (se a troca falhar, nada é pago).
      // O destinatário precisa existir na testnet (e ter trustline, se o ativo não for XLM); senão, a perna fica de fora
      // com o motivo na tela — nunca manda para outro endereço.
      let feeLeg: FeeLeg | null = null;
      let feeLegSkipped: string | null = null;
      if (feeReq) {
        if (feeReq.amountBase <= 0n) feeLegSkipped = "fee_rounds_to_zero";
        else if (!isStellarAccount(feeReq.recipient) || feeReq.recipient === owner) feeLegSkipped = "invalid_recipient";
        else {
          const rec = await get<HorizonAccount>(`/accounts/${feeReq.recipient}`);
          if (!rec) feeLegSkipped = "recipient_not_activated";
          else if (send.type !== "native" && balanceOf(rec, send) === null) feeLegSkipped = `recipient_no_trustline:${sym(send)}`;
          else {
            ops.push({ type: "payment", destination: feeReq.recipient, asset: send, amount: feeReq.amountBase });
            feeLeg = { recipient: feeReq.recipient, amountBase: feeReq.amountBase.toString(), asset: sym(send), decimals: 7, bps: feeReq.bps, basis: "exact_input", mode: "same_transaction" };
          }
        }
      }
      const t: StellarTxParams = {
        source: owner, fee: STELLAR_TESTNET.baseFeePerOp * ops.length, seq: BigInt(acc.sequence) + 1n,
        minTime: 0n, maxTime: BigInt(Math.floor(now() / 1000) + STELLAR_TESTNET.maxValiditySec), memoText: stellarMemo(proposalId), ops,
      };
      const hash = await transactionHashHex(t, STELLAR_TESTNET.passphrase);
      return [{
        chain: "stellar-testnet",
        payload: {
          kind: "stellar_tx", network: "TESTNET", networkPassphrase: STELLAR_TESTNET.passphrase, horizon: H, xdr: unsignedEnvelopeB64(t), hash,
          source: owner, memo: t.memoText, ops: ops.map((o) => o.type), changeTrust: ops.some((o) => o.type === "change_trust"), seq: t.seq.toString(), maxTime: t.maxTime.toString(),
          sendAsset: assetKey(send), sendAmount: q.inputBaseUnits, ...(feeLeg ? { vertalFee: feeLeg } : {}),
        },
        description: (ops.some((o) => o.type === "change_trust") ? "stellar_trustline_and_path_payment" : "stellar_path_payment") + (feeLeg ? "+vertal_fee" : ""),
        fingerprint: `stellar-testnet|${hash}`,
        feeLeg,
        feeLegSkipped,
      }];
    },
    async simulate(tx): Promise<SimulationResult> {
      const p = tx.payload as { source: string; changeTrust: boolean; xdr: string; sendAsset: string; sendAmount: string; vertalFee?: { amountBase: string } };
      try {
        await assertTestnet();
        const acc = await get<HorizonAccount>(`/accounts/${p.source}`);
        if (!acc) return { ok: false, error: "account_not_found" };
        // Reserva mínima da Stellar: (2 + subentradas) × 0,5 XLM; a trustline nova soma mais uma subentrada.
        const reserve = BigInt(2 + acc.subentry_count + (p.changeTrust ? 1 : 0)) * 5_000_000n;
        const xlm = balanceOf(acc, NATIVE) ?? 0n;
        const logs = [`preflight:reserve=${fromStroops(reserve)}`, `preflight:xlm=${fromStroops(xlm)}`];
        const fee = BigInt(STELLAR_TESTNET.baseFeePerOp * 3);
        // a taxa Vertal sai do mesmo ativo enviado: o saldo precisa cobrir troca + taxa
        const amt = BigInt(p.sendAmount || "0") + BigInt(p.vertalFee?.amountBase ?? "0");
        if (p.vertalFee) logs.push(`preflight:vertal_fee=${fromStroops(BigInt(p.vertalFee.amountBase))}`);
        if (p.sendAsset === "native") {
          if (xlm < reserve + fee + amt) return { ok: false, error: "insufficient_balance", logs };
        } else {
          if (xlm < reserve + fee) return { ok: false, error: "insufficient_reserve", logs };
          const sendBal = balanceOf(acc, STELLAR_TESTNET.usdc);
          if (sendBal === null || sendBal < amt) return { ok: false, error: "insufficient_balance", logs };
        }
        // A rota ≥ mínimo foi conferida ao montar (buildUnsignedTxs).
        return { ok: true, gasNative: String(STELLAR_TESTNET.baseFeePerOp * (Array.isArray(tx.payload.ops) ? tx.payload.ops.length : (p.changeTrust ? 2 : 1))), logs: [...logs, "preflight_only:stellar_classic_has_no_simulation"] };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : "simulation_failed" };
      }
    },
    async verifySignedMatches(tx, hash) {
      const expected = String(tx.payload.hash ?? "").toLowerCase();
      if (!/^[0-9a-f]{64}$/.test(hash.toLowerCase()) || hash.toLowerCase() !== expected) return false;
      try {
        const t = await get<{ hash: string; source_account: string; memo?: string; successful: boolean }>(`/transactions/${expected}`);
        if (!t) return "pending";
        return t.hash === expected && t.source_account === tx.payload.source && t.memo === tx.payload.memo;
      } catch {
        return "pending";
      }
    },
    async broadcast() {
      throw new Error("client_broadcast_only"); // o navegador do usuário envia ao Horizon
    },
    async confirm(hash) {
      const t = await get<{ successful: boolean }>(`/transactions/${hash.toLowerCase()}`);
      if (!t) return { status: "pending" };
      return { status: t.successful ? "confirmed" : "failed" };
    },
    async balances(owner) {
      if (!isStellarAccount(owner)) return [];
      const acc = await get<HorizonAccount>(`/accounts/${owner}`);
      if (!acc) return [{ symbol: "XLM", baseUnits: "0", decimals: 7 }];
      return [
        { symbol: "XLM", baseUnits: (balanceOf(acc, NATIVE) ?? 0n).toString(), decimals: 7 },
        { symbol: "USDC", baseUnits: (balanceOf(acc, STELLAR_TESTNET.usdc) ?? 0n).toString(), decimals: 7 },
      ];
    },
  };
}
