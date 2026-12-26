// Vertal Trade AI · Fase 6 · TROCA REAL NA SOLANA DEVNET (flag VERTAL_TRADE_SOLANA_DEVNET_SWAP, desligado por padrão).
//
// Até a Fase 5 a devnet só tinha transação de teste (Memo) porque a Jupiter não roteia na devnet. A Orca mantém pools
// Whirlpool REAIS na devnet (SOL/devUSDC, programa whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc). Aqui:
//   1) lemos o estado do pool na devnet (preço, liquidez, tick) — dado real, só leitura;
//   2) cotamos SOL → devUSDC pela fórmula de liquidez concentrada dentro do tick atual (só valores pequenos; se a troca
//      sair do intervalo do tick, recusamos em vez de chutar);
//   3) montamos a transação SEM assinatura (conta wSOL temporária, troca, fecha a conta) com piso mínimo de saída;
//   4) a CARTEIRA DO USUÁRIO assina e envia (Wallet Standard). O servidor nunca vê chave nem semente.
// Tokens de devnet não têm valor. Nada disso existe em mainnet.

import { b58decode, b58encode, toBase64 } from "../b58.ts";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export const WHIRLPOOL_PROGRAM = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc";
/** Pool SOL/devUSDC da Orca na devnet (tick spacing 64). */
export const DEVNET_SOL_DEVUSDC_POOL = "3KBZiL2g8C7tiJ32hTv5v3KM7aK9htpqTw4cTXz1HvPt";
export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
export const SYSTEM_PROGRAM = "11111111111111111111111111111111";
export const WSOL_MINT = "So11111111111111111111111111111111111111112";
/** sha256("global:swap")[0..8] (Anchor). */
export const SWAP_DISCRIMINATOR = [0xf8, 0xc6, 0x9e, 0x91, 0xe1, 0x75, 0x87, 0xc8];
export const TICK_ARRAY_SIZE = 88;
export const MIN_SQRT_PRICE = 4295048016n;
export const MAX_DEVNET_SWAP_LAMPORTS = 500_000_000n; // 0,5 SOL de devnet por troca (teto do teste)

const enc = new TextEncoder();

// ─────────── ed25519: ponto na curva (para PDAs) ───────────
const P = 2n ** 255n - 19n;
const D = (-121665n * modInv(121666n)) % P;
function mod(a: bigint) { const r = a % P; return r < 0n ? r + P : r; }
function modPow(b: bigint, e: bigint) { let r = 1n; b = mod(b); while (e > 0n) { if (e & 1n) r = mod(r * b); b = mod(b * b); e >>= 1n; } return r; }
function modInv(a: bigint) { return modPow(((a % P) + P) % P, P - 2n); }
/** true se os 32 bytes são um ponto válido da curva ed25519 (endereço com chave privada possível). */
export function isOnCurve(bytes: Uint8Array): boolean {
  if (bytes.length !== 32) return false;
  const b = bytes.slice(); b[31] &= 0x7f;
  let y = 0n; for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(b[i]);
  if (y >= P) return false;
  const y2 = mod(y * y), u = mod(y2 - 1n), v = mod(D * y2 + 1n);
  const x2 = mod(u * modInv(v));
  if (x2 === 0n) return true;
  return modPow(x2, (P - 1n) / 2n) === 1n; // x² tem raiz quadrada
}

async function sha256(data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data as unknown as ArrayBuffer));
}
const key = (s: string) => { const k = b58decode(s); if (!k || k.length !== 32) throw new Error("invalid_solana_key"); return k; };

export async function findProgramAddress(seeds: Uint8Array[], program: string): Promise<{ address: string; bump: number }> {
  const prog = key(program);
  for (let bump = 255; bump >= 0; bump--) {
    const h = await sha256(new Uint8Array([...seeds.flatMap((s) => [...s]), bump, ...prog, ...enc.encode("ProgramDerivedAddress")]));
    if (!isOnCurve(h)) return { address: b58encode(h), bump };
  }
  throw new Error("no_pda");
}
export const ata = async (owner: string, mint: string) => (await findProgramAddress([key(owner), key(TOKEN_PROGRAM), key(mint)], ATA_PROGRAM)).address;

// ─────────── estado do pool ───────────
export interface PoolState { address: string; tickSpacing: number; feeRate: number; liquidity: bigint; sqrtPrice: bigint; tick: number; mintA: string; vaultA: string; mintB: string; vaultB: string }
const u128 = (b: Uint8Array, o: number) => { let x = 0n; for (let i = 15; i >= 0; i--) x = (x << 8n) | BigInt(b[o + i]); return x; };
const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const i32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24));

export function decodeWhirlpool(address: string, data: Uint8Array): PoolState {
  if (data.length < 261) throw new Error("not_a_whirlpool");
  return {
    address, tickSpacing: u16(data, 41), feeRate: u16(data, 45), liquidity: u128(data, 49), sqrtPrice: u128(data, 65), tick: i32(data, 81),
    mintA: b58encode(data.slice(101, 133)), vaultA: b58encode(data.slice(133, 165)), mintB: b58encode(data.slice(181, 213)), vaultB: b58encode(data.slice(213, 245)),
  };
}

/** Preço de A em B (ajustado pelas casas decimais). */
export const poolPrice = (p: PoolState, decA = 9, decB = 6) => (Number(p.sqrtPrice) / 2 ** 64) ** 2 * 10 ** (decA - decB);

/** sqrt(1.0001^tick) em Q64.64. */
export function tickToSqrtPriceX64(tick: number): bigint {
  return BigInt(Math.floor(Math.sqrt(1.0001 ** tick) * 2 ** 64));
}

export interface SwapQuote { amountIn: bigint; feeAmount: bigint; estimatedOut: bigint; minOut: bigint; sqrtPriceAfter: bigint; priceImpactBps: number; withinTick: boolean }

/** A → B (SOL → devUSDC), entrada exata, dentro do tick atual. Fora do tick = withinTick false (recusamos). */
export function quoteAtoB(p: PoolState, amountIn: bigint, slippageBps: number): SwapQuote {
  const fee = (amountIn * BigInt(p.feeRate) + 999_999n) / 1_000_000n; // feeRate em milionésimos, arredonda para cima
  const net = amountIn - fee;
  const L = p.liquidity, Q = 1n << 64n, sp = p.sqrtPrice;
  if (L === 0n || net <= 0n) return { amountIn, feeAmount: fee, estimatedOut: 0n, minOut: 0n, sqrtPriceAfter: sp, priceImpactBps: 10_000, withinTick: false };
  // sqrtP' = L·sqrtP / (L + Δx·sqrtP/Q)   (A→B: preço cai)
  const spAfter = (L * sp) / (L + (net * sp) / Q);
  const out = (L * (sp - spAfter)) / Q;
  const lower = tickToSqrtPriceX64(Math.floor(p.tick / p.tickSpacing) * p.tickSpacing);
  const impact = Number(((sp * sp - spAfter * spAfter) * 10_000n) / (sp * sp));
  const minOut = (out * BigInt(10_000 - Math.max(0, Math.min(slippageBps, 1000)))) / 10_000n;
  return { amountIn, feeAmount: fee, estimatedOut: out, minOut, sqrtPriceAfter: spAfter, priceImpactBps: impact, withinTick: spAfter >= lower };
}

/** Início do tick array que contém `tick` e os dois seguintes no sentido A→B (para baixo). */
export function tickArrayStarts(tick: number, tickSpacing: number): number[] {
  const span = tickSpacing * TICK_ARRAY_SIZE;
  const start = Math.floor(tick / span) * span;
  return [start, start - span, start - 2 * span];
}

// ─────────── montagem da transação (mensagem legada) ───────────
interface Meta { pubkey: string; signer: boolean; writable: boolean }
interface Ix { program: string; keys: Meta[]; data: number[] }

function compactU16(n: number): number[] {
  const out: number[] = []; let v = n;
  for (;;) { let b = v & 0x7f; v >>= 7; if (v === 0) { out.push(b); return out; } b |= 0x80; out.push(b); }
}
const u64le = (n: bigint) => Array.from({ length: 8 }, (_, i) => Number((n >> BigInt(8 * i)) & 0xffn));
const u128le = (n: bigint) => Array.from({ length: 16 }, (_, i) => Number((n >> BigInt(8 * i)) & 0xffn));

export function compileLegacyMessage(payer: string, ixs: Ix[], recentBlockhash: string): Uint8Array {
  const metas = new Map<string, { signer: boolean; writable: boolean }>();
  const touch = (k: string, s: boolean, w: boolean) => { const m = metas.get(k) ?? { signer: false, writable: false }; metas.set(k, { signer: m.signer || s, writable: m.writable || w }); };
  touch(payer, true, true);
  for (const ix of ixs) { for (const k of ix.keys) touch(k.pubkey, k.signer, k.writable); touch(ix.program, false, false); }
  const all = [...metas.entries()];
  const order = (s: boolean, w: boolean) => all.filter(([k, m]) => k !== payer && m.signer === s && m.writable === w).map(([k]) => k);
  const keys = [payer, ...order(true, true), ...order(true, false), ...order(false, true), ...order(false, false)];
  const nSig = 1 + order(true, true).length + order(true, false).length;
  const nRoSigned = order(true, false).length, nRoUnsigned = order(false, false).length;
  const idx = (k: string) => keys.indexOf(k);
  const bh = key(recentBlockhash);
  const body: number[] = [nSig, nRoSigned, nRoUnsigned, ...compactU16(keys.length), ...keys.flatMap((k) => [...key(k)]), ...bh, ...compactU16(ixs.length)];
  for (const ix of ixs) body.push(idx(ix.program), ...compactU16(ix.keys.length), ...ix.keys.map((k) => idx(k.pubkey)), ...compactU16(ix.data.length), ...ix.data);
  return new Uint8Array(body);
}

export function unsignedTx(message: Uint8Array): Uint8Array {
  const nSig = message[0];
  return new Uint8Array([...compactU16(nSig), ...new Uint8Array(64 * nSig), ...message]);
}

export interface BuiltSwap { txBase64: string; messageBase64: string; accounts: { wsolAta: string; outAta: string; tickArrays: string[]; oracle: string }; quote: SwapQuote }

/** Transferência de SOL (SystemProgram::Transfer) — usada pela perna da taxa Vertal na MESMA transação. */
export function systemTransferIx(from: string, to: string, lamports: bigint): Ix {
  if (lamports <= 0n) throw new Error("invalid_amount");
  return { program: SYSTEM_PROGRAM, keys: [{ pubkey: from, signer: true, writable: true }, { pubkey: to, signer: false, writable: true }], data: [2, 0, 0, 0, ...u64le(lamports)] };
}

export async function buildSwapTx(
  owner: string, pool: PoolState, amountIn: bigint, slippageBps: number, recentBlockhash: string,
  /** Taxa Vertal (lamports) para o destinatário, dentro desta transação: se a troca falhar, a taxa não sai. */
  vertalFee?: { recipient: string; lamports: bigint } | null,
): Promise<BuiltSwap> {
  if (pool.mintA !== WSOL_MINT) throw new Error("pool_not_sol_a");
  if (amountIn <= 0n || amountIn > MAX_DEVNET_SWAP_LAMPORTS) throw new Error("amount_out_of_range");
  const q = quoteAtoB(pool, amountIn, slippageBps);
  if (!q.withinTick || q.minOut <= 0n) throw new Error("amount_crosses_tick_or_too_small");
  const wsolAta = await ata(owner, WSOL_MINT), outAta = await ata(owner, pool.mintB);
  const ticks = await Promise.all(tickArrayStarts(pool.tick, pool.tickSpacing).map(async (s) => (await findProgramAddress([enc.encode("tick_array"), key(pool.address), enc.encode(String(s))], WHIRLPOOL_PROGRAM)).address));
  const oracle = (await findProgramAddress([enc.encode("oracle"), key(pool.address)], WHIRLPOOL_PROGRAM)).address;
  const createAta = (ataAddr: string, mint: string): Ix => ({
    program: ATA_PROGRAM, data: [1], // CreateIdempotent
    keys: [{ pubkey: owner, signer: true, writable: true }, { pubkey: ataAddr, signer: false, writable: true }, { pubkey: owner, signer: false, writable: false }, { pubkey: mint, signer: false, writable: false }, { pubkey: SYSTEM_PROGRAM, signer: false, writable: false }, { pubkey: TOKEN_PROGRAM, signer: false, writable: false }],
  });
  const ixs: Ix[] = [
    createAta(wsolAta, WSOL_MINT),
    createAta(outAta, pool.mintB),
    { program: SYSTEM_PROGRAM, keys: [{ pubkey: owner, signer: true, writable: true }, { pubkey: wsolAta, signer: false, writable: true }], data: [2, 0, 0, 0, ...u64le(amountIn)] },
    { program: TOKEN_PROGRAM, keys: [{ pubkey: wsolAta, signer: false, writable: true }], data: [17] }, // SyncNative
    {
      program: WHIRLPOOL_PROGRAM,
      keys: [
        { pubkey: TOKEN_PROGRAM, signer: false, writable: false }, { pubkey: owner, signer: true, writable: false }, { pubkey: pool.address, signer: false, writable: true },
        { pubkey: wsolAta, signer: false, writable: true }, { pubkey: pool.vaultA, signer: false, writable: true }, { pubkey: outAta, signer: false, writable: true }, { pubkey: pool.vaultB, signer: false, writable: true },
        { pubkey: ticks[0], signer: false, writable: true }, { pubkey: ticks[1], signer: false, writable: true }, { pubkey: ticks[2], signer: false, writable: true }, { pubkey: oracle, signer: false, writable: false },
      ],
      data: [...SWAP_DISCRIMINATOR, ...u64le(amountIn), ...u64le(q.minOut), ...u128le(MIN_SQRT_PRICE), 1, 1], // entrada exata, A→B
    },
    { program: TOKEN_PROGRAM, keys: [{ pubkey: wsolAta, signer: false, writable: true }, { pubkey: owner, signer: false, writable: true }, { pubkey: owner, signer: true, writable: false }], data: [9] }, // CloseAccount
  ];
  if (vertalFee && vertalFee.lamports > 0n) {
    if (vertalFee.recipient === owner) throw new Error("invalid_fee_recipient");
    ixs.push(systemTransferIx(owner, vertalFee.recipient, vertalFee.lamports));
  }
  const msg = compileLegacyMessage(owner, ixs, recentBlockhash);
  return { txBase64: toBase64(unsignedTx(msg)), messageBase64: toBase64(msg), accounts: { wsolAta, outAta, tickArrays: ticks, oracle }, quote: q };
}

// ─────────── RPC ───────────
export async function rpcCall<T>(rpc: string, f: FetchLike, method: string, params: unknown[]): Promise<T> {
  const r = await f(rpc, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const d = (await r.json().catch(() => null)) as { result?: T; error?: { message?: string; code?: number } } | null;
  if (!r.ok || !d || d.error) throw new Error(`rpc_error:${d?.error?.code ?? r.status}:${(d?.error?.message ?? "").slice(0, 80)}`);
  return d.result as T;
}

export async function readPool(rpc: string, f: FetchLike, address = DEVNET_SOL_DEVUSDC_POOL): Promise<PoolState> {
  const v = await rpcCall<{ value: { data: [string, string]; owner: string } | null }>(rpc, f, "getAccountInfo", [address, { encoding: "base64" }]);
  if (!v.value || v.value.owner !== WHIRLPOOL_PROGRAM) throw new Error("pool_not_found");
  const bin = Uint8Array.from(atob(v.value.data[0]), (c) => c.charCodeAt(0));
  return decodeWhirlpool(address, bin);
}

/** Simulação na devnet SEM assinatura (sigVerify false, blockhash trocado pelo RPC). Não envia nada. */
export async function simulateUnsigned(rpc: string, f: FetchLike, txBase64: string): Promise<{ ok: boolean; err: unknown; logs: string[]; unitsConsumed: number | null }> {
  const r = await rpcCall<{ value: { err: unknown; logs: string[] | null; unitsConsumed?: number } }>(rpc, f, "simulateTransaction", [txBase64, { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "processed" }]);
  return { ok: r.value.err === null, err: r.value.err, logs: (r.value.logs ?? []).slice(-12), unitsConsumed: r.value.unitsConsumed ?? null };
}

/** Confere na devnet que a assinatura informada é uma troca neste pool, assinada pelo dono, e sem erro. */
export async function verifySwapSignature(rpc: string, f: FetchLike, signature: string, owner: string): Promise<{ ok: boolean; reason: string | null; slot: number | null; accountKeys?: string[] }> {
  const tx = await rpcCall<{ slot: number; meta: { err: unknown } | null; transaction: { message: { accountKeys: Array<string | { pubkey: string; signer?: boolean }> } } } | null>(rpc, f, "getTransaction", [signature, { encoding: "json", maxSupportedTransactionVersion: 0, commitment: "confirmed" }]);
  if (!tx) return { ok: false, reason: "not_found_yet", slot: null };
  const keys = tx.transaction.message.accountKeys.map((k) => (typeof k === "string" ? k : k.pubkey));
  if (keys[0] !== owner) return { ok: false, reason: "not_signed_by_owner", slot: tx.slot };
  if (!keys.includes(WHIRLPOOL_PROGRAM) || !keys.includes(DEVNET_SOL_DEVUSDC_POOL)) return { ok: false, reason: "not_a_pool_swap", slot: tx.slot };
  if (tx.meta?.err) return { ok: false, reason: "failed_on_chain", slot: tx.slot };
  return { ok: true, reason: null, slot: tx.slot, accountKeys: keys };
}
