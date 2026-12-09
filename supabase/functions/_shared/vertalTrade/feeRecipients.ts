// Vertal Trade AI · carteiras que RECEBEM a taxa de 0,10% (lógica pura: sem Deno, sem rede).
//
// Só endereços PÚBLICOS, uma chave por rede, dentro do VERTAL_GPU_CONFIG (nenhum segredo novo):
//   VERTAL_TRADE_FEE_RECIPIENT_BASE       0x… (EIP-55 obrigatório quando tem maiúsculas)  → base-sepolia
//   VERTAL_TRADE_FEE_RECIPIENT_BOBA       0x…                                            → boba-sepolia
//   VERTAL_TRADE_FEE_RECIPIENT_SHIBARIUM  0x…                                            → shibarium-puppynet
//   VERTAL_TRADE_FEE_RECIPIENT_POLYGON    0x… (rede ainda fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_CELO       0x… (rede ainda fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_CRONOS     0x… (Cronos EVM; rede ainda fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_KAIA       0x… (Kaia EVM; rede ainda fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_SOLANA     base58 de 32 bytes                             → solana-devnet
//   VERTAL_TRADE_FEE_RECIPIENT_STELLAR    G… (strkey com CRC)                            → stellar-testnet
//   VERTAL_TRADE_FEE_RECIPIENT_NERVOS     (vazio = taxa da Nervos DESLIGADA, mostrado na tela; perna ainda não existe)
//   VERTAL_TRADE_FEE_RECIPIENT_CARDANO    addr1… (bech32; rede fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_COSMOS     cosmos1… (bech32; rede fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_JUNO       juno1… (bech32; rede fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_KAVA       kava1… (bech32, lado Cosmos da Kava; fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_KAVA_EVM   0x… (Kava EVM; fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_KCC        0x… (KuCoin Community Chain; fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_LINEA      0x… (Linea; fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_MANTA      0x… (Manta Pacific; fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_MANTLE / _MERLIN / _SONIC   0x… (EVM; fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_SUI        0x + 64 hex (Sui; fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_STRIDE     stride1… (bech32; fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_STARGAZE   stars1… (bech32; fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_TON        UQ…/EQ… (amigável, 36 bytes, CRC16; fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_TRON       T… (base58check, prefixo 0x41; fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_VECHAIN    0x… (endereço próprio da VeChain; fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_VICTION / _WANCHAIN / _GNOSIS / _ZETA / _ZKLINK_NOVA / _3ULL (3ULL/Playa3ull, nome a confirmar)   0x… (EVM; fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_NEUTRON    neutron1… / _INJECTIVE inj1… / _MULTIVERSX erd1… / _AXELAR axelar1… / _AKASH akash1… (bech32; fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_ALGORAND   58 caracteres base32 (checksum SHA-512/256; rede deduzida do formato; só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_ZILLIQA    zil1… (bech32, 20 bytes; fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_WAVES      3P… (mainnet, checksum keccak(blake2b); fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_KUSAMA     SS58 prefixo 2 com checksum blake2b (fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_POLKADOT   SS58 prefixo 0 com checksum blake2b (rede deduzida do prefixo; fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_RONIN      0x… (Ronin é EVM; o "ronin:" da carteira Ronin = o mesmo 0x; fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_SEI        sei1… (bech32, lado Cosmos da Sei; fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_RECIPIENT_TERRA      terra1… (bech32; fora do Trade AI: só guardado)
//   VERTAL_TRADE_FEE_COLLECT_TESTNET      "true" = a taxa vira uma perna DENTRO da transação que o usuário assina (só testnet)
//   VERTAL_TRADE_FEE_COLLECT_USER_IDS     quem tem a cobrança ligada (vazio = ninguém; "*" é ignorado)
//
// Regras: endereço inválido = perna de taxa DESLIGADA naquela rede (nunca manda para endereço errado). Mainnet: cobrança
// IMPOSSÍVEL por código nesta fase (parecer jurídico pendente — Lei 14.478/2022, Res. BCB 519/520/521), mesmo com flag.

import { b58decode } from "./b58.ts";
import { CHAINS, type ChainKey, isChainUsable } from "./chains.ts";
import { crc16xmodem, decodeAccountId } from "./stellarXdr.ts";

export type FeeRecipientNetwork = "base" | "boba" | "shibarium" | "polygon" | "celo" | "cronos" | "kaia" | "kava_evm" | "kcc" | "linea" | "manta" | "mantle" | "merlin" | "sonic" | "sui" | "ton" | "tron" | "vechain" | "viction" | "wanchain" | "gnosis" | "waves" | "zeta" | "zklink_nova" | "3ull" | "solana" | "stellar" | "nervos" | "cardano" | "cosmos" | "juno" | "kava" | "kusama" | "stride" | "stargaze" | "zilliqa" | "neutron" | "injective" | "multiversx" | "axelar" | "akash" | "algorand" | "polkadot" | "ronin" | "sei" | "terra";
export type AddressFormat = "evm" | "solana" | "stellar" | "ckb" | "cardano" | "cosmos" | "juno" | "kava" | "ss58_kusama" | "stride" | "stargaze" | "sui" | "ton" | "tron" | "waves" | "zilliqa" | "neutron" | "injective" | "multiversx" | "axelar" | "akash" | "algorand" | "ss58_polkadot" | "sei" | "terra";

export const FEE_NETWORKS: Record<FeeRecipientNetwork, { key: string; format: AddressFormat; chain: ChainKey | null }> = {
  base: { key: "VERTAL_TRADE_FEE_RECIPIENT_BASE", format: "evm", chain: "base-sepolia" },
  boba: { key: "VERTAL_TRADE_FEE_RECIPIENT_BOBA", format: "evm", chain: "boba-sepolia" },
  shibarium: { key: "VERTAL_TRADE_FEE_RECIPIENT_SHIBARIUM", format: "evm", chain: "shibarium-puppynet" },
  polygon: { key: "VERTAL_TRADE_FEE_RECIPIENT_POLYGON", format: "evm", chain: "polygon-amoy" }, // Fase 7: só com o flag da rede ligado
  celo: { key: "VERTAL_TRADE_FEE_RECIPIENT_CELO", format: "evm", chain: "celo-sepolia" }, // Fase 7: só com o flag da rede ligado
  cronos: { key: "VERTAL_TRADE_FEE_RECIPIENT_CRONOS", format: "evm", chain: null },
  kaia: { key: "VERTAL_TRADE_FEE_RECIPIENT_KAIA", format: "evm", chain: "kaia-kairos" }, // Fase 7: só com o flag da rede ligado
  kava_evm: { key: "VERTAL_TRADE_FEE_RECIPIENT_KAVA_EVM", format: "evm", chain: null },
  kcc: { key: "VERTAL_TRADE_FEE_RECIPIENT_KCC", format: "evm", chain: null },
  linea: { key: "VERTAL_TRADE_FEE_RECIPIENT_LINEA", format: "evm", chain: "linea-sepolia" }, // Fase 7: só com o flag da rede ligado
  manta: { key: "VERTAL_TRADE_FEE_RECIPIENT_MANTA", format: "evm", chain: null },
  mantle: { key: "VERTAL_TRADE_FEE_RECIPIENT_MANTLE", format: "evm", chain: "mantle-sepolia" }, // Fase 7: só com o flag da rede ligado
  merlin: { key: "VERTAL_TRADE_FEE_RECIPIENT_MERLIN", format: "evm", chain: null },
  sonic: { key: "VERTAL_TRADE_FEE_RECIPIENT_SONIC", format: "evm", chain: null },
  sui: { key: "VERTAL_TRADE_FEE_RECIPIENT_SUI", format: "sui", chain: null },
  ton: { key: "VERTAL_TRADE_FEE_RECIPIENT_TON", format: "ton", chain: null },
  tron: { key: "VERTAL_TRADE_FEE_RECIPIENT_TRON", format: "tron", chain: null },
  vechain: { key: "VERTAL_TRADE_FEE_RECIPIENT_VECHAIN", format: "evm", chain: null },
  viction: { key: "VERTAL_TRADE_FEE_RECIPIENT_VICTION", format: "evm", chain: null },
  wanchain: { key: "VERTAL_TRADE_FEE_RECIPIENT_WANCHAIN", format: "evm", chain: null },
  gnosis: { key: "VERTAL_TRADE_FEE_RECIPIENT_GNOSIS", format: "evm", chain: "gnosis-chiado" }, // Fase 7: só com o flag da rede ligado
  zeta: { key: "VERTAL_TRADE_FEE_RECIPIENT_ZETA", format: "evm", chain: null },
  zklink_nova: { key: "VERTAL_TRADE_FEE_RECIPIENT_ZKLINK_NOVA", format: "evm", chain: null },
  "3ull": { key: "VERTAL_TRADE_FEE_RECIPIENT_3ULL", format: "evm", chain: null },
  waves: { key: "VERTAL_TRADE_FEE_RECIPIENT_WAVES", format: "waves", chain: null },
  solana: { key: "VERTAL_TRADE_FEE_RECIPIENT_SOLANA", format: "solana", chain: "solana-devnet" },
  stellar: { key: "VERTAL_TRADE_FEE_RECIPIENT_STELLAR", format: "stellar", chain: "stellar-testnet" },
  nervos: { key: "VERTAL_TRADE_FEE_RECIPIENT_NERVOS", format: "ckb", chain: "nervos-testnet" },
  cardano: { key: "VERTAL_TRADE_FEE_RECIPIENT_CARDANO", format: "cardano", chain: null },
  cosmos: { key: "VERTAL_TRADE_FEE_RECIPIENT_COSMOS", format: "cosmos", chain: null },
  juno: { key: "VERTAL_TRADE_FEE_RECIPIENT_JUNO", format: "juno", chain: null },
  kava: { key: "VERTAL_TRADE_FEE_RECIPIENT_KAVA", format: "kava", chain: null },
  kusama: { key: "VERTAL_TRADE_FEE_RECIPIENT_KUSAMA", format: "ss58_kusama", chain: null },
  stride: { key: "VERTAL_TRADE_FEE_RECIPIENT_STRIDE", format: "stride", chain: null },
  stargaze: { key: "VERTAL_TRADE_FEE_RECIPIENT_STARGAZE", format: "stargaze", chain: null },
  zilliqa: { key: "VERTAL_TRADE_FEE_RECIPIENT_ZILLIQA", format: "zilliqa", chain: null },
  neutron: { key: "VERTAL_TRADE_FEE_RECIPIENT_NEUTRON", format: "neutron", chain: null },
  injective: { key: "VERTAL_TRADE_FEE_RECIPIENT_INJECTIVE", format: "injective", chain: null },
  multiversx: { key: "VERTAL_TRADE_FEE_RECIPIENT_MULTIVERSX", format: "multiversx", chain: null },
  axelar: { key: "VERTAL_TRADE_FEE_RECIPIENT_AXELAR", format: "axelar", chain: null },
  akash: { key: "VERTAL_TRADE_FEE_RECIPIENT_AKASH", format: "akash", chain: null },
  algorand: { key: "VERTAL_TRADE_FEE_RECIPIENT_ALGORAND", format: "algorand", chain: null },
  polkadot: { key: "VERTAL_TRADE_FEE_RECIPIENT_POLKADOT", format: "ss58_polkadot", chain: null },
  ronin: { key: "VERTAL_TRADE_FEE_RECIPIENT_RONIN", format: "evm", chain: null },
  sei: { key: "VERTAL_TRADE_FEE_RECIPIENT_SEI", format: "sei", chain: null },
  terra: { key: "VERTAL_TRADE_FEE_RECIPIENT_TERRA", format: "terra", chain: null },
};

/** Cobrança em mainnet: desligada por CÓDIGO (não há flag que ligue nesta fase). */
export const FEE_COLLECT_MAINNET = false as const;

// ───────────────────────────── keccak-256 (para EIP-55) ─────────────────────────────

const RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n, 0x000000000000808bn, 0x0000000080000001n,
  0x8000000080008081n, 0x8000000000008009n, 0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n, 0x8000000000008002n, 0x8000000000000080n,
  0x000000000000800an, 0x800000008000000an, 0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
const ROT = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
const M64 = (1n << 64n) - 1n;
const rotl = (x: bigint, n: number) => (n === 0 ? x : ((x << BigInt(n)) | (x >> BigInt(64 - n))) & M64);

function keccakF(s: bigint[]) {
  for (let round = 0; round < 24; round++) {
    const c = [0, 1, 2, 3, 4].map((x) => s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20]);
    for (let x = 0; x < 5; x++) {
      const d = c[(x + 4) % 5] ^ rotl(c[(x + 1) % 5], 1);
      for (let y = 0; y < 25; y += 5) s[x + y] ^= d;
    }
    const b = new Array<bigint>(25).fill(0n);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) b[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(s[x + 5 * y], ROT[x + 5 * y]);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) s[x + 5 * y] = b[x + 5 * y] ^ (~b[((x + 1) % 5) + 5 * y] & M64 & b[((x + 2) % 5) + 5 * y]);
    s[0] ^= RC[round];
  }
}

/** keccak-256 (o do Ethereum, padding 0x01 — não é o SHA3-256 do NIST). */
export function keccak256(data: Uint8Array): Uint8Array {
  const rate = 136;
  const padded = new Uint8Array(Math.ceil((data.length + 1) / rate) * rate);
  padded.set(data);
  padded[data.length] ^= 0x01;
  padded[padded.length - 1] ^= 0x80;
  const s = new Array<bigint>(25).fill(0n);
  for (let off = 0; off < padded.length; off += rate) {
    for (let i = 0; i < rate / 8; i++) {
      let lane = 0n;
      for (let k = 7; k >= 0; k--) lane = (lane << 8n) | BigInt(padded[off + i * 8 + k]);
      s[i] ^= lane;
    }
    keccakF(s);
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 4; i++) for (let k = 0; k < 8; k++) out[i * 8 + k] = Number((s[i] >> BigInt(8 * k)) & 0xffn);
  return out;
}

/** Endereço EVM com checksum EIP-55. */
export function toChecksumAddress(addr: string): string | null {
  if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) return null;
  const lower = addr.slice(2).toLowerCase();
  const h = keccak256(new TextEncoder().encode(lower));
  let out = "0x";
  for (let i = 0; i < 40; i++) {
    const nib = (h[i >> 1] >> (i % 2 === 0 ? 4 : 0)) & 0xf;
    out += nib >= 8 ? lower[i].toUpperCase() : lower[i];
  }
  return out;
}

/** EVM: 0x + 40 hex; se misturar maiúsculas/minúsculas, o checksum EIP-55 tem de bater. Endereço zero é recusado. */
export function isValidEvmAddress(a: string): boolean {
  if (!/^0x[0-9a-fA-F]{40}$/.test(a)) return false;
  if (/^0x0{40}$/i.test(a)) return false;
  const body = a.slice(2);
  if (body === body.toLowerCase() || body === body.toUpperCase()) return true;
  return toChecksumAddress(a) === a;
}

// ───────────────────────────── bech32 (Cardano / Cosmos) ─────────────────────────────

const BECH = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
function bechPolymod(values: number[]): number {
  const G = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const v of values) {
    const b = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ v;
    for (let i = 0; i < 5; i++) if ((b >>> i) & 1) chk ^= G[i];
  }
  return chk >>> 0;
}
const hrpExpand = (hrp: string) => [...hrp].map((c) => c.charCodeAt(0) >> 5).concat([0], [...hrp].map((c) => c.charCodeAt(0) & 31));

/** Decodifica bech32 (BIP-173; Cardano usa sem o limite de 90 caracteres). Devolve hrp + bytes, ou null. */
export function bech32Decode(s: string, maxLen = 1023): { hrp: string; bytes: Uint8Array } | null {
  if (s.length > maxLen || s !== s.toLowerCase()) return null;
  const pos = s.lastIndexOf("1");
  if (pos < 1 || pos + 7 > s.length) return null;
  const hrp = s.slice(0, pos);
  const data: number[] = [];
  for (const c of s.slice(pos + 1)) {
    const v = BECH.indexOf(c);
    if (v < 0) return null;
    data.push(v);
  }
  if (bechPolymod([...hrpExpand(hrp), ...data]) !== 1) return null; // bech32 (não bech32m)
  const words = data.slice(0, -6);
  let acc = 0, bits = 0;
  const out: number[] = [];
  for (const w of words) {
    acc = (acc << 5) | w;
    bits += 5;
    while (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
    }
  }
  if (bits >= 5 || ((acc << (8 - bits)) & 0xff) !== 0) return null;
  return { hrp, bytes: new Uint8Array(out) };
}

export function isValidSolanaAddress(a: string): boolean {
  const k = b58decode(a);
  return !!k && k.length === 32;
}
export function isValidStellarAccount(a: string): boolean {
  return /^G[A-Z2-7]{55}$/.test(a) && decodeAccountId(a) !== null;
}
/** Cardano Shelley mainnet (addr1…): cabeçalho tipo 0–7, rede 1, 57 bytes (base) ou 29 (enterprise). */
export function isValidCardanoAddress(a: string): boolean {
  const d = bech32Decode(a);
  if (!d || d.hrp !== "addr" || !d.bytes.length) return false;
  const type = d.bytes[0] >> 4, net = d.bytes[0] & 0x0f;
  if (net !== 1) return false;
  if (type <= 3) return d.bytes.length === 57;
  if (type === 6 || type === 7) return d.bytes.length === 29;
  return false;
}
/** Cosmos Hub: cosmos1… com 20 bytes (conta) ou 32 (módulo/ICA). */
export function isValidCosmosAddress(a: string, hrp = "cosmos"): boolean {
  const d = bech32Decode(a, 90);
  return !!d && d.hrp === hrp && (d.bytes.length === 20 || d.bytes.length === 32);
}
/** Juno (Cosmos SDK): juno1… com 20 ou 32 bytes. */
export function isValidJunoAddress(a: string): boolean {
  return isValidCosmosAddress(a, "juno");
}
// ───────────────────────────── blake2b-512 + SS58 (Kusama/Polkadot) ─────────────────────────────

const B2_IV = [
  0x6a09e667f3bcc908n, 0xbb67ae8584caa73bn, 0x3c6ef372fe94f82bn, 0xa54ff53a5f1d36f1n,
  0x510e527fade682d1n, 0x9b05688c2b3e6c1fn, 0x1f83d9abfb41bd6bn, 0x5be0cd19137e2179n,
];
const B2_SIGMA = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15], [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
  [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4], [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
  [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13], [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
  [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11], [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
  [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5], [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0],
];
const rotr64 = (x: bigint, n: number) => ((x >> BigInt(n)) | (x << BigInt(64 - n))) & M64;

/** BLAKE2b sem chave (RFC 7693). outLen em bytes (1..64). */
export function blake2b(data: Uint8Array, outLen = 64): Uint8Array {
  const h = B2_IV.slice();
  h[0] ^= 0x01010000n ^ BigInt(outLen);
  const blocks = Math.max(1, Math.ceil(data.length / 128));
  for (let b = 0; b < blocks; b++) {
    const chunk = new Uint8Array(128);
    chunk.set(data.subarray(b * 128, b * 128 + 128));
    const m: bigint[] = [];
    for (let i = 0; i < 16; i++) {
      let w = 0n;
      for (let k = 7; k >= 0; k--) w = (w << 8n) | BigInt(chunk[i * 8 + k]);
      m.push(w);
    }
    const last = b === blocks - 1;
    const t = BigInt(last ? data.length : (b + 1) * 128);
    const v = [...h, ...B2_IV];
    v[12] ^= t & M64;
    v[13] ^= t >> 64n;
    if (last) v[14] ^= M64;
    const G = (a: number, bb: number, c: number, d: number, x: bigint, y: bigint) => {
      v[a] = (v[a] + v[bb] + x) & M64; v[d] = rotr64(v[d] ^ v[a], 32);
      v[c] = (v[c] + v[d]) & M64; v[bb] = rotr64(v[bb] ^ v[c], 24);
      v[a] = (v[a] + v[bb] + y) & M64; v[d] = rotr64(v[d] ^ v[a], 16);
      v[c] = (v[c] + v[d]) & M64; v[bb] = rotr64(v[bb] ^ v[c], 63);
    };
    for (let r = 0; r < 12; r++) {
      const s = B2_SIGMA[r % 10];
      G(0, 4, 8, 12, m[s[0]], m[s[1]]); G(1, 5, 9, 13, m[s[2]], m[s[3]]);
      G(2, 6, 10, 14, m[s[4]], m[s[5]]); G(3, 7, 11, 15, m[s[6]], m[s[7]]);
      G(0, 5, 10, 15, m[s[8]], m[s[9]]); G(1, 6, 11, 12, m[s[10]], m[s[11]]);
      G(2, 7, 8, 13, m[s[12]], m[s[13]]); G(3, 4, 9, 14, m[s[14]], m[s[15]]);
    }
    for (let i = 0; i < 8; i++) h[i] ^= v[i] ^ v[i + 8];
  }
  const out = new Uint8Array(outLen);
  for (let i = 0; i < outLen; i++) out[i] = Number((h[i >> 3] >> BigInt(8 * (i & 7))) & 0xffn);
  return out;
}

/** SS58 (Substrate) com prefixo de rede de 1 byte (< 64), conta de 32 bytes e checksum de 2 bytes. */
export function isValidSs58Address(a: string, prefix: number): boolean {
  const d = b58decode(a);
  if (!d || d.length !== 35 || d[0] !== prefix) return false;
  const pre = new TextEncoder().encode("SS58PRE");
  const buf = new Uint8Array(pre.length + 33);
  buf.set(pre);
  buf.set(d.subarray(0, 33), pre.length);
  const h = blake2b(buf, 64);
  return h[0] === d[33] && h[1] === d[34];
}

/** Sui: 0x + 64 hex (32 bytes), sem checksum; endereço zero recusado. */
export function isValidSuiAddress(a: string): boolean {
  return /^0x[0-9a-fA-F]{64}$/.test(a) && !/^0x0{64}$/.test(a);
}

// ───────────────────────────── SHA-256 síncrono (Tron base58check) ─────────────────────────────

const K256 = Uint32Array.from([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
/** SHA-256 síncrono (validação de endereço; sem crypto.subtle, que é assíncrono). */
export function sha256Sync(data: Uint8Array): Uint8Array {
  const h = Uint32Array.from([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const len = data.length;
  const total = Math.ceil((len + 9) / 64) * 64;
  const buf = new Uint8Array(total);
  buf.set(data);
  buf[len] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(total - 4, (len * 8) >>> 0);
  dv.setUint32(total - 8, Math.floor((len * 8) / 2 ** 32));
  const w = new Uint32Array(64);
  const r = (x: number, n: number) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = r(w[i - 15], 7) ^ r(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = r(w[i - 2], 17) ^ r(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + K256[i] + w[i]) >>> 0;
      const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
  }
  const out = new Uint8Array(32);
  const ov = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) ov.setUint32(i * 4, h[i]);
  return out;
}

/** Tron: base58check de 25 bytes, prefixo 0x41, checksum = sha256(sha256(21 bytes))[0..4]. */
export function isValidTronAddress(a: string): boolean {
  if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(a)) return false;
  const d = b58decode(a);
  if (!d || d.length !== 25 || d[0] !== 0x41) return false;
  const c = sha256Sync(sha256Sync(d.subarray(0, 21)));
  return c[0] === d[21] && c[1] === d[22] && c[2] === d[23] && c[3] === d[24];
}

/** TON amigável: 48 caracteres base64/base64url = 36 bytes (flag, workchain 0 ou -1, hash 32, CRC16-XMODEM). */
export function isValidTonAddress(a: string): boolean {
  if (!/^[A-Za-z0-9_\-+/]{48}$/.test(a)) return false;
  let bin: string;
  try { bin = atob(a.replace(/-/g, "+").replace(/_/g, "/")); } catch { return false; }
  if (bin.length !== 36) return false;
  const b = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
  if (![0x11, 0x51].includes(b[0])) return false; // bounceable / non-bounceable, só mainnet (sem bit de testnet)
  if (b[1] !== 0x00 && b[1] !== 0xff) return false;
  const crc = crc16xmodem(b.subarray(0, 34));
  return b[34] === (crc >> 8) && b[35] === (crc & 0xff);
}

/** Waves mainnet: 26 bytes (versão 1, rede 'W', hash 20, checksum = keccak256(blake2b-256(22 bytes))[0..4]). */
export function isValidWavesAddress(a: string): boolean {
  const d = b58decode(a);
  if (!d || d.length !== 26 || d[0] !== 1 || d[1] !== 0x57) return false;
  const c = keccak256(blake2b(d.subarray(0, 22), 32));
  return c[0] === d[22] && c[1] === d[23] && c[2] === d[24] && c[3] === d[25];
}

// ───────────────────────────── SHA-512/256 (Algorand) ─────────────────────────────

const K512 = [
  "428a2f98d728ae22", "7137449123ef65cd", "b5c0fbcfec4d3b2f", "e9b5dba58189dbbc", "3956c25bf348b538", "59f111f1b605d019", "923f82a4af194f9b", "ab1c5ed5da6d8118",
  "d807aa98a3030242", "12835b0145706fbe", "243185be4ee4b28c", "550c7dc3d5ffb4e2", "72be5d74f27b896f", "80deb1fe3b1696b1", "9bdc06a725c71235", "c19bf174cf692694",
  "e49b69c19ef14ad2", "efbe4786384f25e3", "0fc19dc68b8cd5b5", "240ca1cc77ac9c65", "2de92c6f592b0275", "4a7484aa6ea6e483", "5cb0a9dcbd41fbd4", "76f988da831153b5",
  "983e5152ee66dfab", "a831c66d2db43210", "b00327c898fb213f", "bf597fc7beef0ee4", "c6e00bf33da88fc2", "d5a79147930aa725", "06ca6351e003826f", "142929670a0e6e70",
  "27b70a8546d22ffc", "2e1b21385c26c926", "4d2c6dfc5ac42aed", "53380d139d95b3df", "650a73548baf63de", "766a0abb3c77b2a8", "81c2c92e47edaee6", "92722c851482353b",
  "a2bfe8a14cf10364", "a81a664bbc423001", "c24b8b70d0f89791", "c76c51a30654be30", "d192e819d6ef5218", "d69906245565a910", "f40e35855771202a", "106aa07032bbd1b8",
  "19a4c116b8d2d0c8", "1e376c085141ab53", "2748774cdf8eeb99", "34b0bcb5e19b48a8", "391c0cb3c5c95a63", "4ed8aa4ae3418acb", "5b9cca4f7763e373", "682e6ff3d6b2b8a3",
  "748f82ee5defb2fc", "78a5636f43172f60", "84c87814a1f0ab72", "8cc702081a6439ec", "90befffa23631e28", "a4506cebde82bde9", "bef9a3f7b2c67915", "c67178f2e372532b",
  "ca273eceea26619c", "d186b8c721c0c207", "eada7dd6cde0eb1e", "f57d4f7fee6ed178", "06f067aa72176fba", "0a637dc5a2c898a6", "113f9804bef90dae", "1b710b35131c471b",
  "28db77f523047d84", "32caab7b40c72493", "3c9ebe0a15c9bebc", "431d67c49c100d4c", "4cc5d4becb3e42b6", "597f299cfc657e2a", "5fcb6fab3ad6faec", "6c44198c4a475817",
].map((h) => BigInt("0x" + h));
const SHA512_256_IV = [
  "22312194fc2bf72c", "9f555fa3c84c64c2", "2393b86b6f53b151", "963877195940eabd", "96283ee2a88effe3", "be5e1e2553863992", "2b0199fc2c85b8aa", "0eb72ddc81c52ca2",
].map((h) => BigInt("0x" + h));

/** SHA-512/256 (FIPS 180-4; o hash do checksum de endereço da Algorand). */
export function sha512_256(data: Uint8Array): Uint8Array {
  const h = SHA512_256_IV.slice();
  const len = data.length;
  const total = Math.ceil((len + 17) / 128) * 128;
  const buf = new Uint8Array(total);
  buf.set(data);
  buf[len] = 0x80;
  const bits = BigInt(len) * 8n;
  for (let i = 0; i < 16; i++) buf[total - 1 - i] = Number((bits >> BigInt(8 * i)) & 0xffn);
  const r = rotr64;
  const w = new Array<bigint>(80);
  for (let off = 0; off < total; off += 128) {
    for (let i = 0; i < 16; i++) {
      let x = 0n;
      for (let k = 0; k < 8; k++) x = (x << 8n) | BigInt(buf[off + i * 8 + k]);
      w[i] = x;
    }
    for (let i = 16; i < 80; i++) {
      const s0 = r(w[i - 15], 1) ^ r(w[i - 15], 8) ^ (w[i - 15] >> 7n);
      const s1 = r(w[i - 2], 19) ^ r(w[i - 2], 61) ^ (w[i - 2] >> 6n);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) & M64;
    }
    let [a, b, c, d, e, f, g, hh] = h;
    for (let i = 0; i < 80; i++) {
      const t1 = (hh + (r(e, 14) ^ r(e, 18) ^ r(e, 41)) + ((e & f) ^ (~e & M64 & g)) + K512[i] + w[i]) & M64;
      const t2 = ((r(a, 28) ^ r(a, 34) ^ r(a, 39)) + ((a & b) ^ (a & c) ^ (b & c))) & M64;
      hh = g; g = f; f = e; e = (d + t1) & M64; d = c; c = b; b = a; a = (t1 + t2) & M64;
    }
    h[0] = (h[0] + a) & M64; h[1] = (h[1] + b) & M64; h[2] = (h[2] + c) & M64; h[3] = (h[3] + d) & M64;
    h[4] = (h[4] + e) & M64; h[5] = (h[5] + f) & M64; h[6] = (h[6] + g) & M64; h[7] = (h[7] + hh) & M64;
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 4; i++) for (let k = 0; k < 8; k++) out[i * 8 + k] = Number((h[i] >> BigInt(56 - 8 * k)) & 0xffn);
  return out;
}

/** Algorand: 58 caracteres base32 (RFC 4648, sem "=") = chave 32 bytes + checksum = últimos 4 bytes de SHA-512/256(chave). */
export function isValidAlgorandAddress(a: string): boolean {
  if (!/^[A-Z2-7]{58}$/.test(a)) return false;
  const AL = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let acc = 0, bits = 0;
  const out: number[] = [];
  for (const ch of a) {
    acc = (acc << 5) | AL.indexOf(ch);
    bits += 5;
    if (bits >= 8) { bits -= 8; out.push((acc >> bits) & 0xff); }
  }
  if (out.length !== 36 || (acc & ((1 << bits) - 1)) !== 0) return false;
  const pk = Uint8Array.from(out.slice(0, 32));
  const c = sha512_256(pk);
  return c[28] === out[32] && c[29] === out[33] && c[30] === out[34] && c[31] === out[35];
}

/** CKB: formato conferido, mas a perna de taxa da Nervos NÃO existe nesta versão (ele decidiu deixar sem carteira). */
export function isValidCkbAddress(a: string): boolean {
  return /^ck[bt]1[02-9ac-hj-np-z]{40,}$/.test(a); // formato aceito, mas a cobrança da Nervos não está implementada
}

export function validateAddress(format: AddressFormat, a: string): boolean {
  switch (format) {
    case "evm": return isValidEvmAddress(a);
    case "solana": return isValidSolanaAddress(a);
    case "stellar": return isValidStellarAccount(a);
    case "cardano": return isValidCardanoAddress(a);
    case "cosmos": return isValidCosmosAddress(a);
    case "juno": return isValidJunoAddress(a);
    case "kava": return isValidCosmosAddress(a, "kava");
    case "ss58_kusama": return isValidSs58Address(a, 2);
    case "ss58_polkadot": return isValidSs58Address(a, 0);
    case "sei": return isValidCosmosAddress(a, "sei");
    case "terra": return isValidCosmosAddress(a, "terra");
    case "stride": return isValidCosmosAddress(a, "stride");
    case "stargaze": return isValidCosmosAddress(a, "stars");
    case "neutron": return isValidCosmosAddress(a, "neutron");
    case "injective": return isValidCosmosAddress(a, "inj");
    case "axelar": return isValidCosmosAddress(a, "axelar");
    case "akash": return isValidCosmosAddress(a, "akash");
    case "algorand": return isValidAlgorandAddress(a);
    case "multiversx": { const d = bech32Decode(a, 90); return !!d && d.hrp === "erd" && d.bytes.length === 32; }
    case "sui": return isValidSuiAddress(a);
    case "ton": return isValidTonAddress(a);
    case "tron": return isValidTronAddress(a);
    case "waves": return isValidWavesAddress(a);
    case "zilliqa": { const d = bech32Decode(a, 90); return !!d && d.hrp === "zil" && d.bytes.length === 20; }
    case "ckb": return isValidCkbAddress(a);
  }
}

// ───────────────────────────── leitura da configuração ─────────────────────────────

export type RecipientStatus = "ok" | "missing" | "invalid";
export interface RecipientEntry { network: FeeRecipientNetwork; chain: ChainKey | null; status: RecipientStatus; address: string | null }

/** Lê e VALIDA todas as carteiras (feito na subida do módulo e a cada pedido; barato). Inválido nunca vira endereço. */
export function readFeeRecipients(env: Record<string, string | undefined>): Record<FeeRecipientNetwork, RecipientEntry> {
  const out = {} as Record<FeeRecipientNetwork, RecipientEntry>;
  for (const [net, def] of Object.entries(FEE_NETWORKS) as Array<[FeeRecipientNetwork, (typeof FEE_NETWORKS)[FeeRecipientNetwork]]>) {
    const raw = (env[def.key] ?? "").trim();
    if (!raw) out[net] = { network: net, chain: def.chain, status: "missing", address: null };
    else if (!validateAddress(def.format, raw)) out[net] = { network: net, chain: def.chain, status: "invalid", address: null };
    else out[net] = { network: net, chain: def.chain, status: "ok", address: raw };
  }
  return out;
}

/** Problemas de configuração para log na subida (sem o valor do endereço inválido). */
export function feeRecipientProblems(env: Record<string, string | undefined>): string[] {
  return Object.values(readFeeRecipients(env)).filter((r) => r.status === "invalid").map((r) => `${FEE_NETWORKS[r.network].key}:invalid`);
}

const truthy = (v: string | undefined) => /^(1|true|yes|on|sim)$/i.test((v ?? "").trim());
const ids = (v: string | undefined) => (v ?? "").split(/[\s,;]+/).map((s) => s.trim().toLowerCase()).filter((s) => s && s !== "*");

export type FeeOffReason =
  | "collection_flag_off" | "user_not_allowed" | "mainnet_never" | "no_recipient" | "invalid_recipient" | "chain_not_in_trade_ai"
  | "fee_leg_not_implemented";

export interface FeePolicy { collect: boolean; recipient: string | null; reason: FeeOffReason | null; network: FeeRecipientNetwork | null }

/** Decide se a taxa vira uma perna na transação desta rede, para este usuário. Falha fechada em qualquer dúvida. */
export function feePolicy(env: Record<string, string | undefined>, userId: string | null | undefined, chain: ChainKey, testnet: boolean): FeePolicy {
  const entry = Object.values(readFeeRecipients(env)).find((r) => r.chain === chain) ?? null;
  const network = entry?.network ?? null;
  const off = (reason: FeeOffReason): FeePolicy => ({ collect: false, recipient: null, reason, network });
  if (!testnet) return off("mainnet_never");
  if (!entry) return off("chain_not_in_trade_ai");
  // Fase 7: a rede só entra na cobrança quando o flag DELA está ligado (desligada = como se estivesse fora do Trade AI)
  if (CHAINS[chain].phase === 7 && !isChainUsable(chain, env)) return off("chain_not_in_trade_ai");
  if (entry.status === "missing") return off("no_recipient");
  if (entry.status === "invalid") return off("invalid_recipient");
  if (chain === "nervos-testnet") return off("fee_leg_not_implemented");
  if (!truthy(env.VERTAL_TRADE_FEE_COLLECT_TESTNET)) return off("collection_flag_off");
  if (!userId || !ids(env.VERTAL_TRADE_FEE_COLLECT_USER_IDS).includes(userId.trim().toLowerCase())) return off("user_not_allowed");
  return { collect: true, recipient: entry.address, reason: null, network };
}

/** Resumo público (tela de status): cada rede, se há carteira válida e se cobra. Endereços são públicos. */
export function feeRecipientsSummary(env: Record<string, string | undefined>, userId: string | null | undefined) {
  return Object.values(readFeeRecipients(env)).map((r) => ({
    network: r.network, chain: r.chain, status: r.status, address: r.address,
    collect: r.chain ? feePolicy(env, userId, r.chain, true).collect : false,
    reason: r.chain ? feePolicy(env, userId, r.chain, true).reason : "chain_not_in_trade_ai",
  }));
}

/** A perna de taxa que entra NA MESMA transação do usuário (o que a tela mostra e o que o teste confere). */
export interface FeeLeg {
  recipient: string;
  /** Unidades-base do ativo da taxa (inteiro, arredondado para baixo). */
  amountBase: string;
  asset: string;
  decimals: number;
  bps: number;
  /** exact_input: sobre o valor de ENTRADA exato (troca de entrada exata: o valor executado é exatamente esse, ou nada
   *  acontece). output_bips (Fase 8, só Mantle Sepolia): o roteador v1 tira `bps` da SAÍDA da troca na mesma transação
   *  (sweepTokenWithFee / unwrapWETH9WithFee); amountBase é a estimativa sobre a saída cotada. */
  basis: "exact_input" | "output_bips";
  mode: "same_transaction";
}
