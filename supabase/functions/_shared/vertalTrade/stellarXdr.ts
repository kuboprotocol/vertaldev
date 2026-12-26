// Vertal Trade AI · Stellar sem SDK (Fase 2). Codificador XDR mínimo e puro (roda no Deno, no navegador e no Vitest).
//
// Por que sem SDK: o build do Vertal Dev não leva @stellar/stellar-base, e o servidor só precisa MONTAR a transação
// não assinada e calcular o HASH que ela terá. A carteira (Freighter) assina; o navegador do usuário envia ao Horizon.
// Como o hash de uma transação Stellar não depende da assinatura, o servidor sabe de antemão o hash exato que a
// transação aprovada terá: a confirmação na rede só vale se o hash for idêntico (anti-troca mais forte possível).
//
// Formatos seguidos (Stellar XDR, stellar-xdr/Stellar-transaction.x e Stellar-types.x; SEP-23 strkey):
//   TransactionEnvelope(ENVELOPE_TYPE_TX=2) → TransactionV1Envelope { Transaction tx; DecoratedSignature signatures<20>; }
//   Transaction { MuxedAccount source; uint32 fee; int64 seqNum; Preconditions cond; Memo memo; Operation ops<100>; ext 0 }
//   Hash = sha256( sha256(networkPassphrase) || int32 ENVELOPE_TYPE_TX || Transaction )
// Conferido em testnet real (transação enviada ao Horizon com o hash calculado aqui) — ver teste vertal-trade-phase2.

export const STELLAR_TESTNET_PASSPHRASE = "Test SDF Network ; September 2015";
export const STROOPS_PER_UNIT = 10_000_000n;
export const INT64_MAX = 0x7fffffffffffffffn;

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const VERSION_ACCOUNT_ID = 6 << 3; // 'G'

export function crc16xmodem(bytes: Uint8Array): number {
  let crc = 0;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc;
}

function base32Decode(s: string): Uint8Array | null {
  let bits = 0, value = 0;
  const out: number[] = [];
  for (const ch of s) {
    const i = B32.indexOf(ch);
    if (i < 0) return null;
    value = (value << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

function base32Encode(b: Uint8Array): string {
  let bits = 0, value = 0, out = "";
  for (const x of b) {
    value = (value << 8) | x;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

/** Conta Stellar "G..." → chave ed25519 de 32 bytes (null se inválida: versão, tamanho ou CRC). */
export function decodeAccountId(g: string): Uint8Array | null {
  if (typeof g !== "string" || !/^G[A-Z2-7]{55}$/.test(g)) return null;
  const raw = base32Decode(g);
  if (!raw || raw.length !== 35 || raw[0] !== VERSION_ACCOUNT_ID) return null;
  const body = raw.slice(0, 33);
  const crc = crc16xmodem(body);
  if (raw[33] !== (crc & 0xff) || raw[34] !== (crc >> 8)) return null;
  return raw.slice(1, 33);
}

export function encodeAccountId(pk: Uint8Array): string {
  const body = new Uint8Array([VERSION_ACCOUNT_ID, ...pk]);
  const crc = crc16xmodem(body);
  return base32Encode(new Uint8Array([...body, crc & 0xff, crc >> 8]));
}

export const isStellarAccount = (g: string) => decodeAccountId(g) !== null;

/** Texto decimal ("12.5") → stroops (7 casas). null se inválido ou com mais de 7 casas. */
export function toStroops(amount: string): bigint | null {
  const s = String(amount ?? "").trim();
  if (!/^\d+(\.\d{1,7})?$/.test(s)) return null;
  const [i, f = ""] = s.split(".");
  return BigInt(i) * STROOPS_PER_UNIT + BigInt((f + "0000000").slice(0, 7));
}

export function fromStroops(v: bigint): string {
  const neg = v < 0n;
  const a = neg ? -v : v;
  const i = a / STROOPS_PER_UNIT, f = (a % STROOPS_PER_UNIT).toString().padStart(7, "0");
  return `${neg ? "-" : ""}${i}.${f}`;
}

export type StellarAsset = { type: "native" } | { type: "credit_alphanum4" | "credit_alphanum12"; code: string; issuer: string };

export function assetKey(a: StellarAsset): string {
  return a.type === "native" ? "native" : `${a.code}:${a.issuer}`;
}

/** Ativo no formato do Horizon (asset_type/asset_code/asset_issuer). */
export function assetFromHorizon(r: { asset_type?: string; asset_code?: string; asset_issuer?: string }): StellarAsset | null {
  if (r.asset_type === "native") return { type: "native" };
  if ((r.asset_type === "credit_alphanum4" || r.asset_type === "credit_alphanum12") && r.asset_code && r.asset_issuer) {
    return { type: r.asset_type, code: r.asset_code, issuer: r.asset_issuer };
  }
  return null;
}

class XdrWriter {
  private parts: number[] = [];
  u32(n: number) {
    this.parts.push((n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff);
  }
  i32(n: number) {
    this.u32(n >>> 0);
  }
  u64(n: bigint) {
    const v = BigInt.asUintN(64, n);
    for (let i = 7; i >= 0; i--) this.parts.push(Number((v >> BigInt(i * 8)) & 0xffn));
  }
  i64(n: bigint) {
    this.u64(BigInt.asUintN(64, n));
  }
  fixed(b: Uint8Array) {
    for (const x of b) this.parts.push(x);
    while (this.parts.length % 4) this.parts.push(0);
  }
  varOpaque(b: Uint8Array) {
    this.u32(b.length);
    this.fixed(b);
  }
  bytes(): Uint8Array {
    return new Uint8Array(this.parts);
  }
}

function writeMuxed(w: XdrWriter, g: string) {
  const pk = decodeAccountId(g);
  if (!pk) throw new Error("invalid_stellar_account");
  w.i32(0); // KEY_TYPE_ED25519
  w.fixed(pk);
}

function writeAccountId(w: XdrWriter, g: string) {
  const pk = decodeAccountId(g);
  if (!pk) throw new Error("invalid_stellar_account");
  w.i32(0); // PUBLIC_KEY_TYPE_ED25519
  w.fixed(pk);
}

function writeAsset(w: XdrWriter, a: StellarAsset) {
  if (a.type === "native") return w.i32(0);
  const code = new TextEncoder().encode(a.code);
  if (a.type === "credit_alphanum4") {
    if (code.length < 1 || code.length > 4) throw new Error("invalid_asset_code");
    w.i32(1);
    const b = new Uint8Array(4);
    b.set(code);
    w.fixed(b);
  } else {
    if (code.length < 5 || code.length > 12) throw new Error("invalid_asset_code");
    w.i32(2);
    const b = new Uint8Array(12);
    b.set(code);
    w.fixed(b);
  }
  writeAccountId(w, a.issuer);
}

export type StellarOp =
  | { type: "change_trust"; asset: Exclude<StellarAsset, { type: "native" }>; limit?: bigint }
  | { type: "path_payment_strict_send"; sendAsset: StellarAsset; sendAmount: bigint; destination: string; destAsset: StellarAsset; destMin: bigint; path: StellarAsset[] }
  /** Pagamento simples (usado pela perna da taxa Vertal, na MESMA transação: tudo ou nada). */
  | { type: "payment"; destination: string; asset: StellarAsset; amount: bigint };

export interface StellarTxParams {
  source: string;
  fee: number; // stroops (total)
  seq: bigint;
  minTime: bigint;
  maxTime: bigint;
  memoText: string; // até 28 bytes
  ops: StellarOp[];
}

function writeTransaction(w: XdrWriter, t: StellarTxParams) {
  writeMuxed(w, t.source);
  w.u32(t.fee);
  w.i64(t.seq);
  w.i32(1); // PRECOND_TIME
  w.u64(t.minTime);
  w.u64(t.maxTime);
  const memo = new TextEncoder().encode(t.memoText);
  if (memo.length > 28) throw new Error("memo_too_long");
  w.i32(1); // MEMO_TEXT
  w.varOpaque(memo);
  if (!t.ops.length || t.ops.length > 100) throw new Error("invalid_ops");
  w.u32(t.ops.length);
  for (const op of t.ops) {
    w.u32(0); // sem conta de origem própria (usa a da transação)
    if (op.type === "change_trust") {
      w.i32(6); // CHANGE_TRUST
      writeAsset(w, op.asset); // ChangeTrustAsset: mesmos braços do Asset para alphanum4/12
      w.i64(op.limit ?? INT64_MAX);
    } else if (op.type === "payment") {
      if (op.amount <= 0n) throw new Error("invalid_amount");
      w.i32(1); // PAYMENT
      writeMuxed(w, op.destination);
      writeAsset(w, op.asset);
      w.i64(op.amount);
    } else {
      if (op.sendAmount <= 0n || op.destMin <= 0n) throw new Error("invalid_amount");
      if (op.path.length > 5) throw new Error("path_too_long");
      w.i32(13); // PATH_PAYMENT_STRICT_SEND
      writeAsset(w, op.sendAsset);
      w.i64(op.sendAmount);
      writeMuxed(w, op.destination);
      writeAsset(w, op.destAsset);
      w.i64(op.destMin);
      w.u32(op.path.length);
      for (const p of op.path) writeAsset(w, p);
    }
  }
  w.i32(0); // ext v0
}

export function transactionXdr(t: StellarTxParams): Uint8Array {
  const w = new XdrWriter();
  writeTransaction(w, t);
  return w.bytes();
}

/** Envelope SEM assinaturas (base64) — o formato que a Freighter recebe para assinar. */
export function unsignedEnvelopeB64(t: StellarTxParams): string {
  const w = new XdrWriter();
  w.i32(2); // ENVELOPE_TYPE_TX
  writeTransaction(w, t);
  w.u32(0); // 0 assinaturas
  return b64(w.bytes());
}

async function sha256(b: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new Uint8Array(b).buffer as ArrayBuffer));
}

/** Hash da transação (hex) — idêntico ao que o Horizon mostra depois de enviada. */
export async function transactionHashHex(t: StellarTxParams, passphrase = STELLAR_TESTNET_PASSPHRASE): Promise<string> {
  const netId = await sha256(new TextEncoder().encode(passphrase));
  const tx = transactionXdr(t);
  const payload = new Uint8Array(32 + 4 + tx.length);
  payload.set(netId, 0);
  payload.set([0, 0, 0, 2], 32);
  payload.set(tx, 36);
  return [...(await sha256(payload))].map((x) => x.toString(16).padStart(2, "0")).join("");
}

function b64(b: Uint8Array): string {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
}
