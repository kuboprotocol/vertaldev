// Vertal Trade AI · endereço Nervos CKB (RFC 0021, formato "full" 0x00 em bech32m). Puro, sem SDK.
// Testnet usa o prefixo "ckt"; mainnet ("ckb") é RECUSADO nesta fase. Formatos antigos (short/full legados) também
// são recusados: carteiras atuais (JoyID, Neuron) mostram o formato full.
// Fonte: github.com/nervosnetwork/rfcs (0021-ckb-address-format) e docs.nervos.org (prefixo ckt na testnet Pudge).

export interface CkbScript { code_hash: string; hash_type: "data" | "type" | "data1" | "data2"; args: string }

const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const BECH32M_CONST = 0x2bc830a3;

function polymod(values: number[]): number {
  const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= G[i];
  }
  return chk >>> 0;
}

const hrpExpand = (hrp: string) => [...[...hrp].map((c) => c.charCodeAt(0) >> 5), 0, ...[...hrp].map((c) => c.charCodeAt(0) & 31)];

function convertBits(data: number[], from: number, to: number, pad: boolean): number[] | null {
  let acc = 0, bits = 0;
  const out: number[] = [];
  const maxv = (1 << to) - 1;
  for (const v of data) {
    if (v < 0 || v >> from) return null;
    acc = (acc << from) | v;
    bits += from;
    while (bits >= to) {
      bits -= to;
      out.push((acc >> bits) & maxv);
    }
  }
  if (pad) {
    if (bits) out.push((acc << (to - bits)) & maxv);
  } else if (bits >= from || ((acc << (to - bits)) & maxv)) return null;
  return out;
}

const HASH_TYPES: Record<number, CkbScript["hash_type"]> = { 0: "data", 1: "type", 2: "data1", 4: "data2" };
const hex = (b: number[]) => "0x" + b.map((x) => x.toString(16).padStart(2, "0")).join("");

/** "ckt1q..." → lock script. null se não for testnet, não for bech32m válido ou não for o formato full (0x00). */
export function decodeCkbTestnetAddress(addr: string): CkbScript | null {
  if (typeof addr !== "string" || addr.length > 1000) return null;
  const a = addr.trim();
  if (a !== a.toLowerCase()) return null;
  const sep = a.lastIndexOf("1");
  const hrp = a.slice(0, sep);
  if (hrp !== "ckt") return null; // mainnet "ckb" recusado
  const data: number[] = [];
  for (const c of a.slice(sep + 1)) {
    const i = CHARSET.indexOf(c);
    if (i < 0) return null;
    data.push(i);
  }
  if (data.length < 7 || polymod([...hrpExpand(hrp), ...data]) !== BECH32M_CONST) return null;
  const bytes = convertBits(data.slice(0, -6), 5, 8, false);
  if (!bytes || bytes.length < 34 || bytes[0] !== 0x00) return null;
  const ht = HASH_TYPES[bytes[33]];
  if (!ht) return null;
  return { code_hash: hex(bytes.slice(1, 33)), hash_type: ht, args: hex(bytes.slice(34)) };
}

/** lock script → "ckt1q..." (formato full). Usado nos testes e para mostrar o endereço normalizado. */
export function encodeCkbTestnetAddress(s: CkbScript): string {
  const htByte = Number(Object.entries(HASH_TYPES).find(([, v]) => v === s.hash_type)?.[0] ?? -1);
  if (htByte < 0) throw new Error("invalid_hash_type");
  const unhex = (h: string) => (h.replace(/^0x/, "").match(/../g) ?? []).map((x) => parseInt(x, 16));
  const bytes = [0x00, ...unhex(s.code_hash), htByte, ...unhex(s.args)];
  const data = convertBits(bytes, 8, 5, true)!;
  const hrp = "ckt";
  const mod = polymod([...hrpExpand(hrp), ...data, 0, 0, 0, 0, 0, 0]) ^ BECH32M_CONST;
  const chk = [0, 1, 2, 3, 4, 5].map((i) => (mod >>> (5 * (5 - i))) & 31);
  return hrp + "1" + [...data, ...chk].map((d) => CHARSET[d]).join("");
}

export const sameScript = (a: CkbScript, b: CkbScript) =>
  a.code_hash.toLowerCase() === b.code_hash.toLowerCase() && a.hash_type === b.hash_type && a.args.toLowerCase() === b.args.toLowerCase();
