// Vertal Chain Studio · codificação ABI mínima (Solidity ABI v2) para argumentos de construtor e chamadas simples.
// Sem dependências. Tipos suportados: uintN, intN (>= 0), address, bool, bytes32, string, address[].

const strip = (h: string) => h.replace(/^0x/i, '')
const pad64 = (hex: string) => hex.padStart(64, '0')

function encodeUint(v: unknown, bits = 256): string {
  const n = BigInt(String(v))
  if (n < 0n) throw new Error('número negativo')
  if (n >= 1n << BigInt(bits)) throw new Error(`número grande demais para uint${bits}`)
  return pad64(n.toString(16))
}

function encodeAddress(v: unknown): string {
  const a = strip(String(v)).toLowerCase()
  if (!/^[0-9a-f]{40}$/.test(a)) throw new Error(`endereço inválido: ${String(v)}`)
  return pad64(a)
}

function utf8Hex(s: string): string {
  return Array.from(new TextEncoder().encode(s)).map((b) => b.toString(16).padStart(2, '0')).join('')
}

function encodeBytesDynamic(hex: string): string {
  const len = hex.length / 2
  const padded = hex.padEnd(Math.ceil(hex.length / 64) * 64, '0')
  return encodeUint(len) + padded
}

const isDynamic = (t: string) => t === 'string' || t === 'bytes' || t.endsWith('[]')

function encodeStatic(t: string, v: unknown): string {
  if (t === 'address') return encodeAddress(v)
  if (t === 'bool') return encodeUint(v ? 1 : 0)
  if (t === 'bytes32') { const h = strip(String(v)); if (!/^[0-9a-fA-F]{64}$/.test(h)) throw new Error('bytes32 inválido'); return h.toLowerCase() }
  const m = t.match(/^u?int(\d*)$/)
  if (m) return encodeUint(v, Number(m[1] || 256))
  throw new Error(`tipo não suportado: ${t}`)
}

function encodeDynamic(t: string, v: unknown): string {
  if (t === 'string') return encodeBytesDynamic(utf8Hex(String(v)))
  if (t === 'bytes') return encodeBytesDynamic(strip(String(v)))
  if (t.endsWith('[]')) {
    const inner = t.slice(0, -2)
    const arr = Array.isArray(v) ? v : []
    if (isDynamic(inner)) throw new Error('array de tipo dinâmico não suportado')
    return encodeUint(arr.length) + arr.map((x) => encodeStatic(inner, x)).join('')
  }
  throw new Error(`tipo não suportado: ${t}`)
}

/** abi.encode(types..., values...) sem o 0x. */
export function encodeParams(types: string[], values: unknown[]): string {
  if (types.length !== values.length) throw new Error('quantidade de argumentos diferente do ABI')
  let head = ''
  let tail = ''
  const headSize = types.length * 32
  types.forEach((t, i) => {
    if (isDynamic(t)) {
      head += encodeUint(headSize + tail.length / 2)
      tail += encodeDynamic(t, values[i])
    } else head += encodeStatic(t, values[i])
  })
  return head + tail
}

/** Bytecode + argumentos do construtor (dado do deploy). */
export function deployData(bytecode: string, types: string[], values: unknown[]): `0x${string}` {
  return `0x${strip(bytecode)}${encodeParams(types, values)}`
}

/** Chamada: seletor (4 bytes) + argumentos. */
export function callData(selector: string, types: string[], values: unknown[]): `0x${string}` {
  return `0x${strip(selector)}${encodeParams(types, values)}`
}

// Constantes fixas (keccak256 calculado com `cast keccak` / `cast sig`; o teste confere com o Foundry).
export const ROLE = {
  DEFAULT_ADMIN: `0x${'0'.repeat(64)}`,
  PROPOSER: '0xb09aa5aeb3702cfd50b6b62bc4532604938f21248a27a1d5ca736082b6819cc1',
  CANCELLER: '0xfd643c72710c63c0180259aba6b2d05451e3591a24e58b62239378085726f783',
  EXECUTOR: '0xd8aa0f3194971a2a116679f7c2090f6939c8d4e01a2a8d7e41d55e5351469e63',
} as const
export const SELECTOR = { grantRole: '0x2f2ff15d', renounceRole: '0x36568abe' } as const
