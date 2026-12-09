// Vertal Trade AI · adaptador Solana (devnet). Independente dos outros adaptadores.
//
// Honestidade da Fase 1: a devnet não tem liquidez real e a Jupiter só cota/roteia na MAINNET. Então:
//   - cotação = Jupiter (mainnet) como PREÇO DE REFERÊNCIA (referenceOnly=true), nunca executada;
//   - execução na devnet = transação de TESTE (programa Memo, nenhum valor sai da carteira) com o id da proposta,
//     assinada e enviada pela carteira do usuário (Phantom/Solflare). Prova o pipeline ponta a ponta.
//   - troca real via Jupiter = só com VERTAL_TRADE_MAINNET + validação jurídica (fora da Fase 1).

import { b58decode, b58encode, fromBase64, isSolanaAddress, toBase64 } from "../b58.ts";
import { type AdapterQuote, type AdapterQuoteRequest, type AdapterUnsignedTx, CHAINS, type ChainAdapter, type SimulationResult } from "../chains.ts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const JUPITER_QUOTE_URL = "https://lite-api.jup.ag/swap/v1/quote";
export const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
export const SOL_TX_FEE_LAMPORTS = 5000n;

/** Mints da MAINNET (só para a cotação de referência da Jupiter). */
export const SOLANA_MINTS: Record<string, { mint: string; decimals: number }> = {
  SOL: { mint: "So11111111111111111111111111111111111111112", decimals: 9 },
  USDC: { mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", decimals: 6 },
  JUP: { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", decimals: 6 },
  BONK: { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", decimals: 5 },
};

const enc = new TextEncoder();

function compactU16(n: number): number[] {
  const out: number[] = [];
  let v = n;
  for (;;) {
    let b = v & 0x7f;
    v >>= 7;
    if (v === 0) {
      out.push(b);
      return out;
    }
    b |= 0x80;
    out.push(b);
  }
}

export function memoText(proposalId: string): string {
  return `vertal-trade:${proposalId}`;
}

/** Mensagem legada com 1 assinante (o dono) e 1 instrução Memo. */
export function buildMemoMessage(owner: string, recentBlockhash: string, memo: string): Uint8Array {
  const payer = b58decode(owner), prog = b58decode(MEMO_PROGRAM), bh = b58decode(recentBlockhash);
  if (!payer || payer.length !== 32 || !prog || !bh || bh.length !== 32) throw new Error("invalid_solana_key");
  const data = enc.encode(memo);
  return new Uint8Array([
    1, 0, 1, // header: 1 assinatura, 0 assinados só-leitura, 1 não assinado só-leitura (programa)
    ...compactU16(2), ...payer, ...prog,
    ...bh,
    ...compactU16(1), // 1 instrução
    1, // programIdIndex = Memo
    ...compactU16(0), // sem contas
    ...compactU16(data.length), ...data,
  ]);
}

/** Transação serializada SEM assinatura (64 bytes zerados), no formato que a carteira (Wallet Standard) assina. */
export function unsignedTxBytes(message: Uint8Array): Uint8Array {
  return new Uint8Array([...compactU16(1), ...new Uint8Array(64), ...message]);
}

export function solanaAdapter(deps: { rpc: string; fetch: FetchLike }): ChainAdapter & { lastBlockhash?: string } {
  const info = CHAINS["solana-devnet"];
  async function rpc<T>(method: string, params: unknown[]): Promise<T> {
    const r = await deps.fetch(deps.rpc, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    const d = (await r.json().catch(() => null)) as { result?: T; error?: { message?: string } } | null;
    if (!r.ok || !d || d.error) throw new Error(`rpc_error:${d?.error?.message ?? r.status}`);
    return d.result as T;
  }
  return {
    key: "solana-devnet",
    info,
    validateAddress: (a) => isSolanaAddress(a),
    async quote(req: AdapterQuoteRequest): Promise<AdapterQuote> {
      const asset = req.asset.toUpperCase();
      const tok = SOLANA_MINTS[asset];
      if (!tok || asset === "SOL") throw new Error("unknown_asset");
      // compra = paga SOL e recebe o ativo; venda = paga o ativo e recebe SOL
      const input = req.side === "buy" ? SOLANA_MINTS.SOL : tok;
      const output = req.side === "buy" ? tok : SOLANA_MINTS.SOL;
      const amt = toBase(req.amount, input.decimals);
      if (amt === null || amt <= 0n) throw new Error("invalid_amount");
      const url = `${JUPITER_QUOTE_URL}?inputMint=${input.mint}&outputMint=${output.mint}&amount=${amt}&slippageBps=${req.slippageBps}&restrictIntermediateTokens=true`;
      const r = await deps.fetch(url);
      if (!r.ok) throw new Error("no_route");
      const q = (await r.json()) as { outAmount?: string; otherAmountThreshold?: string; routePlan?: Array<{ swapInfo?: { label?: string; feeAmount?: string; outAmount?: string }; percent?: number }> };
      if (!q.outAmount) throw new Error("no_route");
      const routes = (q.routePlan ?? []).map((p) => ({ venue: p.swapInfo?.label ?? "jupiter", outputBaseUnits: p.swapInfo?.outAmount ?? "0" }));
      return {
        chain: "solana-devnet", venue: "jupiter(reference)", inputSymbol: req.side === "buy" ? "SOL" : asset, outputSymbol: req.side === "buy" ? asset : "SOL",
        inputBaseUnits: amt.toString(), outputBaseUnits: q.outAmount, minOutputBaseUnits: q.otherAmountThreshold ?? q.outAmount,
        inputDecimals: input.decimals, outputDecimals: output.decimals, venueFeeBps: 0, gasNative: SOL_TX_FEE_LAMPORTS.toString(),
        referenceOnly: true, routes,
      };
    },
    async buildUnsignedTxs(_q, owner, proposalId): Promise<AdapterUnsignedTx[]> {
      if (!isSolanaAddress(owner)) throw new Error("invalid_address");
      const bh = await rpc<{ value: { blockhash: string } }>("getLatestBlockhash", [{ commitment: "finalized" }]);
      const memo = memoText(proposalId);
      const msg = buildMemoMessage(owner, bh.value.blockhash, memo);
      return [{
        chain: "solana-devnet",
        payload: { kind: "solana_memo_test", transactionBase64: toBase64(unsignedTxBytes(msg)), memo, owner, chain: "solana:devnet" },
        description: "devnet_test_memo",
        fingerprint: `solana-devnet|${owner}|${memo}`,
      }];
    },
    async simulate(tx): Promise<SimulationResult> {
      try {
        const r = await rpc<{ value: { err: unknown; logs?: string[]; unitsConsumed?: number } }>("simulateTransaction", [
          String(tx.payload.transactionBase64), { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "processed" },
        ]);
        return r.value.err ? { ok: false, error: JSON.stringify(r.value.err), logs: r.value.logs } : { ok: true, gasNative: SOL_TX_FEE_LAMPORTS.toString(), logs: r.value.logs };
      } catch (e) {
        return { ok: false, error: e instanceof Error ? e.message : "simulation_failed" };
      }
    },
    async verifySignedMatches(tx, signature) {
      // A carteira envia; aqui conferimos na REDE que a transação com essa assinatura é exatamente a validada.
      if (!/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(signature)) return false;
      try {
        const t = await rpc<{ transaction: { message: { accountKeys: string[]; instructions: Array<{ programIdIndex: number; data: string; accounts: number[] }> } } } | null>(
          "getTransaction", [signature, { encoding: "json", commitment: "confirmed", maxSupportedTransactionVersion: 0 }],
        );
        if (!t) return "pending";
        const keys = t.transaction.message.accountKeys;
        if (keys[0] !== tx.payload.owner) return false;
        const ins = t.transaction.message.instructions;
        if (ins.length !== 1 || keys[ins[0].programIdIndex] !== MEMO_PROGRAM) return false;
        const data = b58decode(ins[0].data);
        return !!data && new TextDecoder().decode(data) === tx.payload.memo;
      } catch {
        return "pending";
      }
    },
    async broadcast() {
      throw new Error("client_broadcast_only"); // a carteira do usuário transmite (signAndSendTransaction)
    },
    async confirm(sig) {
      const s = await rpc<{ value: Array<{ confirmationStatus?: string; err: unknown } | null> }>("getSignatureStatuses", [[sig], { searchTransactionHistory: true }]);
      const v = s.value[0];
      if (!v) return { status: "pending" };
      if (v.err) return { status: "failed" };
      return { status: v.confirmationStatus === "confirmed" || v.confirmationStatus === "finalized" ? "confirmed" : "pending" };
    },
    async balances(owner) {
      if (!isSolanaAddress(owner)) return [];
      const b = await rpc<{ value: number }>("getBalance", [owner, { commitment: "confirmed" }]);
      return [{ symbol: "SOL", baseUnits: String(b.value), decimals: 9 }];
    },
  };
}

export function toBase(amount: string, decimals: number): bigint | null {
  const s = String(amount ?? "").trim();
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const [i, f = ""] = s.split(".");
  if (f.length > decimals) return null;
  return BigInt(i) * 10n ** BigInt(decimals) + BigInt((f + "0".repeat(decimals)).slice(0, decimals) || "0");
}

export { b58encode, fromBase64 };
