// Vertal Trade AI · adaptador Nervos CKB Testnet (Pudge). Fase 2, DESLIGADO por padrão (VERTAL_TRADE_CHAIN_NERVOS).
// Independente dos outros adaptadores: modelo de células (UTXO), 8 casas decimais (shannons), endereço ckt1...
//
// Fontes (lidas em 09/12/2026):
//   - RPC público da testnet: https://testnet.ckb.dev (docs.nervos.org/docs/getting-started/ckb-networks;
//     inclui o indexer desde a v0.105 — get_cells_capacity). Explorer: https://pudge.explorer.nervos.org
//   - Godwoken (camada EVM): DESLIGADO — os RPCs v0/v1 foram encerrados (Nervos Talk, Ecosystem Biweekly #10, jan/2026;
//     Ankr: "sunset of the Godwoken network by Nervos (June 2025)"). Por isso nada aqui usa Godwoken/MetaMask.
//   - Carteira: JoyID testnet (https://testnet.joyid.dev). O SDK @joyid/ckb NÃO está no build (o registro npm não estava
//     acessível ao preparar esta fase), então a assinatura é feita pelo usuário no próprio app da JoyID.
//   - DEX: não achamos DEX oficial com liquidez na testnet → sem troca. Cotação = PREÇO DE REFERÊNCIA (CoinGecko).
// Execução honesta = TRANSFERÊNCIA DE TESTE para a própria carteira (o CKB volta para o mesmo endereço; só a taxa da
// rede é gasta), feita pelo usuário na JoyID com o valor exato aprovado. O servidor confere na rede:
//   (1) todas as entradas pertencem ao endereço do usuário (prova de que foi ele quem assinou),
//   (2) há uma saída para o próprio endereço com exatamente o valor aprovado,
//   (3) o bloco é posterior à aprovação,
//   (4) o hash só vale uma vez (anti-replay, no handler).

import { type AdapterQuote, type AdapterQuoteRequest, type AdapterUnsignedTx, CHAINS, type ChainAdapter, type SimulationResult } from "../chains.ts";
import { type CkbScript, decodeCkbTestnetAddress, sameScript } from "../ckbAddress.ts";
import { coingeckoUsd, type FetchLike } from "./refPrice.ts";
import { toBase } from "./solana.ts";

export const CKB_TESTNET = {
  shannonsPerCkb: 100_000_000n,
  /** Capacidade mínima de uma célula com lock secp256k1/JoyID ≈ 61 CKB; a troca volta numa célula própria também. */
  minTransferCkb: 61n,
  feeReserveShannons: 1_000_000n, // 0,01 CKB de folga para a taxa
  joyidApp: "https://testnet.joyid.dev",
  explorer: "https://pudge.explorer.nervos.org",
  coingeckoId: "nervos-network",
  venue: "reference:coingecko (sem DEX na testnet CKB)",
  maxInputsChecked: 20,
};

interface CkbTx {
  transaction: { inputs: Array<{ previous_output: { tx_hash: string; index: string } }>; outputs: Array<{ capacity: string; lock: CkbScript }> };
  tx_status: { status: "pending" | "proposed" | "committed" | "unknown" | "rejected"; block_hash: string | null };
}

export function nervosTestnetAdapter(deps: { rpc: string; fetch: FetchLike; coingeckoKey?: string | null; now?: () => number }): ChainAdapter {
  const info = CHAINS["nervos-testnet"];
  const now = deps.now ?? Date.now;
  async function rpc<T>(method: string, params: unknown[]): Promise<T> {
    const r = await deps.fetch(deps.rpc, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    const d = (await r.json().catch(() => null)) as { result?: T; error?: { message?: string } } | null;
    if (!r.ok || !d || d.error) throw new Error(`rpc_error:${d?.error?.message ?? r.status}`);
    return d.result as T;
  }
  /** Só testnet: o nó tem de se identificar como "ckb_testnet" (RPC get_blockchain_info.chain). */
  async function assertTestnet(): Promise<void> {
    const i = await rpc<{ chain: string }>("get_blockchain_info", []);
    if (i.chain !== "ckb_testnet") throw new Error(`wrong_chain:${i.chain}`);
  }
  async function capacityOf(lock: CkbScript): Promise<bigint> {
    const r = await rpc<{ capacity: string } | null>("get_cells_capacity", [{ script: lock, script_type: "lock" }]);
    return r ? BigInt(r.capacity) : 0n;
  }
  return {
    key: "nervos-testnet",
    info,
    validateAddress: (a) => decodeCkbTestnetAddress(a) !== null,
    async quote(req: AdapterQuoteRequest): Promise<AdapterQuote> {
      if (req.asset.toUpperCase() !== "CKB") throw new Error("unknown_asset");
      await assertTestnet();
      const amount = toBase(req.amount, 8);
      if (amount === null || amount <= 0n) throw new Error("invalid_amount");
      if (amount < CKB_TESTNET.minTransferCkb * CKB_TESTNET.shannonsPerCkb) throw new Error("ckb_min_61");
      const px = await coingeckoUsd([CKB_TESTNET.coingeckoId], deps.fetch, deps.coingeckoKey);
      if (!px[CKB_TESTNET.coingeckoId]) throw new Error("price_unavailable");
      return {
        chain: "nervos-testnet", venue: CKB_TESTNET.venue, inputSymbol: "CKB", outputSymbol: "CKB",
        inputBaseUnits: amount.toString(), outputBaseUnits: amount.toString(), minOutputBaseUnits: amount.toString(),
        inputDecimals: 8, outputDecimals: 8, venueFeeBps: 0, gasNative: "100000", referenceOnly: true,
        routes: [{ venue: "self_transfer_test", outputBaseUnits: amount.toString() }],
      };
    },
    async buildUnsignedTxs(q, owner, proposalId): Promise<AdapterUnsignedTx[]> {
      const lock = decodeCkbTestnetAddress(owner);
      if (!lock) throw new Error("invalid_address");
      const amount = BigInt(q.inputBaseUnits);
      const ckb = `${amount / CKB_TESTNET.shannonsPerCkb}.${(amount % CKB_TESTNET.shannonsPerCkb).toString().padStart(8, "0")}`.replace(/\.?0+$/, "");
      return [{
        chain: "nervos-testnet",
        payload: {
          kind: "ckb_manual_transfer", proposalId, from: owner, to: owner, lock, amountShannons: amount.toString(), amountCkb: ckb,
          notBefore: now(), joyidApp: CKB_TESTNET.joyidApp, explorer: CKB_TESTNET.explorer, testOnly: true,
        },
        description: "ckb_testnet_self_transfer",
        fingerprint: `nervos-testnet|${owner}|${amount}`,
      }];
    },
    async simulate(tx): Promise<SimulationResult> {
      const p = tx.payload as { lock: CkbScript; amountShannons: string };
      try {
        await assertTestnet();
        const cap = await capacityOf(p.lock);
        const need = BigInt(p.amountShannons) + CKB_TESTNET.feeReserveShannons;
        const logs = [`preflight:capacity=${cap}`, `preflight:need=${need}`, "preflight_only:ckb_has_no_dry_run_without_full_tx"];
        // a transferência para si mesmo precisa de células livres que cubram o valor + taxa (o troco também precisa ≥ 61 CKB
        // se houver; a JoyID resolve isso — aqui só garantimos saldo mínimo)
        return cap >= need ? { ok: true, gasNative: "100000", logs } : { ok: false, error: "insufficient_balance", logs };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : "simulation_failed" };
      }
    },
    async verifySignedMatches(tx, hash) {
      if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) return false;
      const p = tx.payload as { lock: CkbScript; amountShannons: string; notBefore: number };
      try {
        const t = await rpc<CkbTx | null>("get_transaction", [hash]);
        if (!t || !t.transaction) return "pending";
        // (2) saída para o próprio endereço com o valor exato aprovado
        const want = BigInt(p.amountShannons);
        if (!t.transaction.outputs.some((o) => sameScript(o.lock, p.lock) && BigInt(o.capacity) === want)) return false;
        // (1) todas as entradas são do usuário
        const ins = t.transaction.inputs;
        if (!ins.length || ins.length > CKB_TESTNET.maxInputsChecked) return false;
        for (const i of ins) {
          const prev = await rpc<CkbTx | null>("get_transaction", [i.previous_output.tx_hash]);
          const out = prev?.transaction.outputs[Number(BigInt(i.previous_output.index))];
          if (!out || !sameScript(out.lock, p.lock)) return false;
        }
        // (3) bloco depois da aprovação (ainda sem bloco = pendente)
        if (!t.tx_status.block_hash) return "pending";
        const h = await rpc<{ timestamp: string }>("get_header", [t.tx_status.block_hash]);
        return Number(BigInt(h.timestamp)) >= Number(p.notBefore);
      } catch {
        return "pending";
      }
    },
    async broadcast() {
      throw new Error("client_broadcast_only"); // o usuário envia pela JoyID
    },
    async confirm(hash) {
      const t = await rpc<CkbTx | null>("get_transaction", [hash]);
      if (!t) return { status: "pending" };
      if (t.tx_status.status === "committed") return { status: "confirmed" };
      if (t.tx_status.status === "rejected") return { status: "failed" };
      return { status: "pending" };
    },
    async balances(owner) {
      const lock = decodeCkbTestnetAddress(owner);
      if (!lock) return [];
      return [{ symbol: "CKB", baseUnits: (await capacityOf(lock)).toString(), decimals: 8 }];
    },
  };
}
