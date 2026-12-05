// Vertal Câmeras · pareamento por QR/código e chaves de sala. Módulo puro (Web Crypto: Deno, navegador, Node 18+).
//
// Como funciona (sem tabela nova, sem servidor de vídeo):
// 1. O Hub (/creative/cameras, logado) gera um código de 8 letras (validade 10 min) e mostra o QR com o link
//    /cameras/transmitir?c=CODIGO. O canal de pareamento é derivado do código por SHA-256.
// 2. O aparelho (celular, PC, TV com câmera, ou a Ponte de câmeras) entra no canal e manda "hello" com um nonce.
//    Os dois lados mostram os mesmos 4 dígitos de conferência (derivados do código + nonce).
// 3. O DONO aprova no Hub (nada entra sozinho). O Hub manda a chave da sala (32 bytes aleatórios) de cada câmera.
// 4. Daí em diante a câmera escuta só o canal da sala (SHA-256 da chave) e só responde a quem prova ter a chave
//    (viewerProof). O vídeo vai direto por WebRTC (DTLS-SRTP, ponta a ponta); o Supabase Realtime só leva a
//    sinalização (SDP), nunca imagem.

export const PAIR_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"; // sem 0/O, 1/I/L
export const PAIR_CODE_LEN = 8;
export const PAIR_TTL_MS = 10 * 60_000;
export const MAX_HELLOS_PER_CODE = 5;

const enc = new TextEncoder();

function rand(n: number): Uint8Array {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return b;
}

const hex = (buf: ArrayBuffer | Uint8Array) =>
  [...new Uint8Array(buf instanceof Uint8Array ? buf : new Uint8Array(buf))].map((x) => x.toString(16).padStart(2, "0")).join("");

export async function sha256Hex(text: string): Promise<string> {
  return hex(await globalThis.crypto.subtle.digest("SHA-256", enc.encode(text)));
}

export function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Código novo, sem viés (rejeição de bytes ≥ 248 para o alfabeto de 31). */
export function generatePairCode(): string {
  let out = "";
  while (out.length < PAIR_CODE_LEN) {
    for (const b of rand(16)) {
      if (b >= 248) continue;
      out += PAIR_ALPHABET[b % PAIR_ALPHABET.length];
      if (out.length === PAIR_CODE_LEN) break;
    }
  }
  return out;
}

/** "abcd-efgh", " AbCd EfGh " → "ABCDEFGH". Inválido → "". O e o 0 viram... nada: o alfabeto não tem. */
export function normalizePairCode(input: unknown): string {
  const s = String(input ?? "").toUpperCase().replace(/[\s\-_.]/g, "");
  if (s.length !== PAIR_CODE_LEN) return "";
  for (const ch of s) if (!PAIR_ALPHABET.includes(ch)) return "";
  return s;
}

export const formatPairCode = (code: string) => (code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code);

export const isPairExpired = (createdAtMs: number, nowMs: number) => nowMs - createdAtMs > PAIR_TTL_MS || nowMs < createdAtMs - 60_000;

export async function pairChannel(code: string): Promise<string> {
  return `vcam-pair-${(await sha256Hex(`vertal-cam-pair:${code}`)).slice(0, 32)}`;
}

/** 4 dígitos que aparecem no aparelho e no Hub; o dono confere antes de aprovar. */
export async function confirmDigits(code: string, nonce: string): Promise<string> {
  const h = await sha256Hex(`vertal-cam-confirm:${code}:${nonce}`);
  return String(parseInt(h.slice(0, 8), 16) % 10_000).padStart(4, "0");
}

/** Chave da sala de uma câmera (256 bits). */
export const newRoomSecret = () => b64url(rand(32));
export const newNonce = () => b64url(rand(12));
export const newId = () => {
  const b = rand(16);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = hex(b);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

export const isRoomSecret = (s: unknown): s is string => typeof s === "string" && /^[A-Za-z0-9_-]{43}$/.test(s);

export async function roomChannel(secret: string): Promise<string> {
  return `vcam-room-${(await sha256Hex(`vertal-cam-room:${secret}`)).slice(0, 40)}`;
}

/** Prova de quem quer ver: só quem tem a chave calcula. Nonce novo a cada pedido. */
export async function viewerProof(secret: string, viewerId: string, nonce: string): Promise<string> {
  return await sha256Hex(`vertal-cam-proof:${secret}:${viewerId}:${nonce}`);
}

export async function checkViewerProof(secret: string, viewerId: string, nonce: string, proof: unknown): Promise<boolean> {
  if (typeof proof !== "string" || proof.length !== 64 || !viewerId || !nonce) return false;
  const want = await viewerProof(secret, viewerId, nonce);
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= want.charCodeAt(i) ^ proof.charCodeAt(i);
  return diff === 0;
}

// ─── mensagens do pareamento ────────────────────────────────────────────────

export type SourceKind = "device" | "bridge";

export interface PairHello {
  t: "hello";
  nonce: string;
  kind: SourceKind;
  name: string;
  /** Ponte: as câmeras que ela encontrou (chave local + nome + marca). Aparelho: uma só. */
  cameras: { key: string; name: string; brand?: string }[];
  hasMic?: boolean;
}

export interface PairApprove {
  t: "approve";
  nonce: string;
  cameras: { key: string; cameraId: string; secret: string; audio: boolean }[];
}

export interface PairDeny {
  t: "deny";
  nonce: string;
}

const clip = (v: unknown, n: number) => String(v ?? "").replace(/[\u0000-\u001f<>]/g, " ").trim().slice(0, n);

export function parseHello(raw: unknown): PairHello | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.t !== "hello" || typeof o.nonce !== "string" || !/^[A-Za-z0-9_-]{8,64}$/.test(o.nonce)) return null;
  const kind: SourceKind = o.kind === "bridge" ? "bridge" : "device";
  const cams = (Array.isArray(o.cameras) ? o.cameras : [])
    .slice(0, kind === "bridge" ? 32 : 1)
    .map((c) => {
      const r = (c ?? {}) as Record<string, unknown>;
      return { key: clip(r.key, 64) || "main", name: clip(r.name, 60) || "Câmera", ...(r.brand ? { brand: clip(r.brand, 30) } : {}) };
    });
  return {
    t: "hello",
    nonce: o.nonce,
    kind,
    name: clip(o.name, 60) || (kind === "bridge" ? "Ponte de câmeras" : "Aparelho"),
    cameras: cams.length ? cams : [{ key: "main", name: clip(o.name, 60) || "Câmera" }],
    hasMic: o.hasMic === true,
  };
}

export function parseApprove(raw: unknown, nonce: string): PairApprove | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.t !== "approve" || o.nonce !== nonce || !Array.isArray(o.cameras)) return null;
  const cameras = o.cameras
    .map((c) => (c ?? {}) as Record<string, unknown>)
    .filter((c) => isRoomSecret(c.secret) && typeof c.cameraId === "string" && /^[0-9a-f-]{36}$/.test(c.cameraId))
    .map((c) => ({ key: clip(c.key, 64) || "main", cameraId: String(c.cameraId), secret: String(c.secret), audio: c.audio === true }));
  return cameras.length ? { t: "approve", nonce, cameras } : null;
}

/** O Hub aceita poucos "hello" por código (evita alguém insistindo com um código vazado). */
export class PairGuard {
  private seen = new Set<string>();
  constructor(readonly code: string, readonly createdAt: number) {}
  accept(nonce: string, now: number): "ok" | "expired" | "too_many" | "repeat" {
    if (isPairExpired(this.createdAt, now)) return "expired";
    if (this.seen.has(nonce)) return "repeat";
    if (this.seen.size >= MAX_HELLOS_PER_CODE) return "too_many";
    this.seen.add(nonce);
    return "ok";
  }
}
