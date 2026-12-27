// WEB_PUSH · notificação por push do site vertal.dev (Web Push + VAPID). Ver docs/PUSH-VERTAL-DEV.md.
// Lógica pura, sem Deno: roda na Edge Function e no Vitest.
//
// Flag: VERTAL_WEB_PUSH=on + VERTAL_WEB_PUSH_USER_IDS (vazio = ninguém; "*" = todos). Desligado por padrão.
// As duas podem ficar na tabela vertal_flags (o projeto está no limite de 100 chaves do Supabase).
//
// Chave VAPID: se existirem as chaves VERTAL_WEB_PUSH_VAPID_PRIVATE_KEY ("d" base64url) e
// VERTAL_WEB_PUSH_VAPID_PUBLIC_KEY (65 bytes base64url), valem elas. Sem elas, a chave é DERIVADA (HKDF-SHA256,
// rótulo próprio) da CONNECTOR_ENC_KEY que o projeto já tem: nenhuma chave nova. Se a CONNECTOR_ENC_KEY mudar, a
// chave pública muda e os aparelhos assinam de novo sozinhos na próxima visita (o navegador compara a chave).
//
// Cifra (RFC 8291, aes128gcm) e assinatura (RFC 8292, ES256) com WebCrypto, iguais às do Worker dos Vertal Apps
// (worker/vertalAppsPush.ts), sem biblioteca.
export type Env = (k: string) => string | undefined;
type Bytes = Uint8Array<ArrayBuffer>;

export const WEB_PUSH_SUBS_TABLE = "web_push_subscriptions";
export const WEB_PUSH_SETTINGS_TABLE = "web_push_settings";
export const WEB_PUSH_LIMITS = { maxSubsPerUser: 10, maxTitle: 120, maxBody: 240, ttlSeconds: 86_400, maxFails: 5 } as const;
export const DEFAULT_VAPID_SUBJECT = "mailto:contato@vertal.dev";

/** Tipos de aviso que a pessoa liga e desliga na tela. */
export const PUSH_KINDS = ["reminders", "chat_tasks", "messages", "builds"] as const;
export type PushKind = (typeof PUSH_KINDS)[number];

export interface PushSettings {
  reminders: boolean;
  chat_tasks: boolean;
  messages: boolean;
  builds: boolean;
  /** Mostrar o começo da mensagem do WhatsApp/Telegram no aviso (senão, só "Nova mensagem de Fulano"). */
  show_preview: boolean;
}
export const DEFAULT_PUSH_SETTINGS: PushSettings = { reminders: true, chat_tasks: true, messages: true, builds: true, show_preview: false };

export function webPushFlagOn(env: Env): boolean {
  return /^(1|true|yes|on|sim)$/i.test(String(env("VERTAL_WEB_PUSH") ?? "").trim());
}

/** Flag ligada E a conta na lista (VERTAL_WEB_PUSH_USER_IDS; "*" = todos). Falha fechada. */
export function webPushAllowed(env: Env, userId: string | null | undefined): boolean {
  if (!userId || !webPushFlagOn(env)) return false;
  const list = (env("VERTAL_WEB_PUSH_USER_IDS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return list.includes("*") || list.includes(userId);
}

export function normalizeSettings(raw: unknown): PushSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pick = (k: keyof PushSettings) => (typeof r[k] === "boolean" ? (r[k] as boolean) : DEFAULT_PUSH_SETTINGS[k]);
  return { reminders: pick("reminders"), chat_tasks: pick("chat_tasks"), messages: pick("messages"), builds: pick("builds"), show_preview: pick("show_preview") };
}

export function kindEnabled(settings: PushSettings, kind: PushKind): boolean {
  return settings[kind] === true;
}

// ─── base64url ───────────────────────────────────────────────────────────

export function b64urlEncode(bytes: Bytes): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(s: string): Bytes {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

// ─── Assinatura do aparelho ──────────────────────────────────────────────

/** Serviços de push dos navegadores (Chrome/Edge/Android, Firefox, Safari/iOS, Windows). Qualquer outro host é recusado. */
const PUSH_HOSTS = /^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/i;

export interface PushSub {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** PushSubscription.toJSON() do navegador → assinatura válida, ou null (host desconhecido, chaves erradas). */
export function parseSubscription(raw: unknown): PushSub | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (typeof r.endpoint !== "string" || r.endpoint.length > 1000) return null;
  let u: URL;
  try {
    u = new URL(r.endpoint);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || !PUSH_HOSTS.test(u.hostname)) return null;
  const p256dh = r.keys?.p256dh;
  const auth = r.keys?.auth;
  if (typeof p256dh !== "string" || typeof auth !== "string" || !/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,32}$/.test(auth)) return null;
  try {
    if (b64urlDecode(p256dh).length !== 65 || b64urlDecode(auth).length !== 16) return null;
  } catch {
    return null;
  }
  return { endpoint: r.endpoint, p256dh, auth };
}

// ─── Mensagem ────────────────────────────────────────────────────────────

export interface PushMessage {
  kind: PushKind;
  title: string;
  body?: string;
  /** Caminho DENTRO do vertal.dev (começa com "/"). Outro valor vira "/dashboard". */
  url?: string;
  /** Avisos com a mesma tag se substituem no aparelho (ex.: a mesma conversa). */
  tag?: string;
}

const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s);
// eslint-disable-next-line no-control-regex
const clean = (v: unknown, max: number) => cut(String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim(), max);

/** Só caminhos internos: "/x", nunca "//host" nem "https://…". */
export function safePath(url: unknown): string {
  return typeof url === "string" && /^\/(?!\/)[^\s\\]*$/.test(url) && url.length <= 300 ? url : "/dashboard";
}

/** Tira Markdown simples para o aviso (o Agendador escreve **negrito**, links e emoji). */
export function plainText(s: string): string {
  return s
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`#>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Corpo cifrado do aviso (o que o service worker recebe e mostra). null = sem título. */
export function buildPayload(msg: PushMessage): { title: string; body: string; url: string; tag: string; kind: PushKind } | null {
  const title = clean(plainText(msg.title), WEB_PUSH_LIMITS.maxTitle);
  if (!title) return null;
  const body = clean(plainText(msg.body ?? ""), WEB_PUSH_LIMITS.maxBody);
  const tag = clean(msg.tag ?? `vertal-${msg.kind}`, 80).replace(/[^A-Za-z0-9:_-]/g, "") || `vertal-${msg.kind}`;
  return { title, body, url: safePath(msg.url), tag, kind: msg.kind };
}

/** Aviso de mensagem nova do WhatsApp/Telegram. Sem show_preview, não mostra o texto (aparece na tela bloqueada). */
export function inboundMessage(input: { channel: "whatsapp" | "telegram"; displayName: string | null; contact: string; text: string | null; showPreview: boolean }): PushMessage {
  const ch = input.channel === "whatsapp" ? "WhatsApp" : "Telegram";
  const who = clean(input.displayName ?? "", 60) || "um contato";
  const preview = input.showPreview ? clean(input.text ?? "", WEB_PUSH_LIMITS.maxBody) : "";
  return {
    kind: "messages",
    title: `Nova mensagem no ${ch}`,
    body: preview ? `${who}: ${preview}` : `De ${who}. Toque para abrir no Vertal.`,
    url: "/dashboard",
    tag: `msg:${input.channel}:${clean(input.contact, 40).replace(/[^A-Za-z0-9]/g, "")}`,
  };
}

// ─── P-256 (só para tirar a chave pública da chave derivada) ─────────────
// Roda uma vez por instância da função, com uma chave do próprio servidor (nada vem de fora).

const P = 0xffffffff00000001000000000000000000000000ffffffffffffffffffffffffn;
const N = 0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551n;
const GX = 0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296n;
const GY = 0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5n;

const mod = (a: bigint, m = P) => ((a % m) + m) % m;
function inv(a: bigint): bigint {
  let [r0, r1] = [mod(a), P];
  let [s0, s1] = [1n, 0n];
  while (r1 !== 0n) {
    const q = r0 / r1;
    [r0, r1] = [r1, r0 - q * r1];
    [s0, s1] = [s1, s0 - q * s1];
  }
  return mod(s0);
}
type Pt = { x: bigint; y: bigint } | null;
function add(a: Pt, b: Pt): Pt {
  if (!a) return b;
  if (!b) return a;
  if (a.x === b.x) {
    if (mod(a.y + b.y) === 0n) return null;
    const l = mod((3n * a.x * a.x - 3n) * inv(2n * a.y));
    const x = mod(l * l - 2n * a.x);
    return { x, y: mod(l * (a.x - x) - a.y) };
  }
  const l = mod((b.y - a.y) * inv(b.x - a.x));
  const x = mod(l * l - a.x - b.x);
  return { x, y: mod(l * (a.x - x) - a.y) };
}
function mul(k: bigint): Pt {
  let r: Pt = null;
  let q: Pt = { x: GX, y: GY };
  while (k > 0n) {
    if (k & 1n) r = add(r, q);
    q = add(q, q);
    k >>= 1n;
  }
  return r;
}
const toBytes = (v: bigint) => {
  const out = new Uint8Array(32);
  for (let i = 31; i >= 0; i--) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
};
const toBig = (b: Bytes) => b.reduce((acc, x) => (acc << 8n) | BigInt(x), 0n);

/** Chave pública P-256 (65 bytes, 0x04‖x‖y) da chave privada "d" (32 bytes). */
export function p256PublicFromPrivate(d: Bytes): Bytes {
  const k = toBig(d);
  if (k <= 0n || k >= N) throw new Error("vapid_private_key");
  const pt = mul(k)!;
  const out = new Uint8Array(65);
  out[0] = 4;
  out.set(toBytes(pt.x), 1);
  out.set(toBytes(pt.y), 33);
  return out;
}

const enc = new TextEncoder();

async function hkdf(salt: Bytes, ikm: Bytes, info: Bytes, bytes: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

export interface VapidPair {
  /** Chave pública (65 bytes, base64url): vai para o navegador como applicationServerKey. */
  publicKey: string;
  /** "d" da chave privada (base64url). Nunca sai do servidor. */
  privateD: string;
  source: "secret" | "derived";
}

/** Chave VAPID de uma semente de 32 bytes (a CONNECTOR_ENC_KEY). Determinística: a mesma semente dá a mesma chave. */
export async function deriveVapid(seed: Bytes): Promise<VapidPair> {
  for (let i = 0; i < 16; i++) {
    const d = await hkdf(enc.encode("vertal-web-push"), seed, enc.encode(`vapid-p256-v1:${i}`), 32);
    const k = toBig(d);
    if (k > 0n && k < N) return { publicKey: b64urlEncode(p256PublicFromPrivate(d)), privateD: b64urlEncode(d), source: "derived" };
  }
  throw new Error("vapid_derive");
}

/** Chave VAPID das chaves explícitas, ou derivada da semente. null = nada configurado. */
export async function resolveVapid(env: Env, seed: Bytes | null): Promise<VapidPair | null> {
  const pub = (env("VERTAL_WEB_PUSH_VAPID_PUBLIC_KEY") ?? "").trim();
  const priv = (env("VERTAL_WEB_PUSH_VAPID_PRIVATE_KEY") ?? "").trim();
  if (pub && priv) return { publicKey: pub, privateD: priv, source: "secret" };
  return seed && seed.length === 32 ? await deriveVapid(seed) : null;
}

// ─── Cifra e VAPID ───────────────────────────────────────────────────────

const concat = (...parts: Bytes[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

/** Cifra a mensagem para o aparelho (RFC 8291, aes128gcm, um registro). `ephemeral`/`salt` só para teste. */
export async function encryptPayload(sub: Pick<PushSub, "p256dh" | "auth">, plaintext: Bytes, opts: { ephemeral?: CryptoKeyPair; salt?: Bytes } = {}): Promise<Bytes> {
  const uaPublic = b64urlDecode(sub.p256dh);
  const authSecret = b64urlDecode(sub.auth);
  const as = opts.ephemeral ?? ((await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", as.publicKey));
  const uaKey = await crypto.subtle.importKey("raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, as.privateKey, 256));
  const ikm = await hkdf(authSecret, ecdh, concat(enc.encode("WebPush: info\0"), uaPublic, asPublic), 32);
  const salt = opts.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, key, concat(plaintext, new Uint8Array([2]))));
  const header = new Uint8Array(16 + 4 + 1 + asPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concat(header, cipher);
}

/** Chave privada VAPID ("d") + pública (65 bytes) → CryptoKey ES256. */
export async function vapidSigningKey(pair: Pick<VapidPair, "publicKey" | "privateD">): Promise<CryptoKey> {
  const pub = b64urlDecode(pair.publicKey);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error("vapid_public_key");
  const jwk = { kty: "EC", crv: "P-256", d: pair.privateD, x: b64urlEncode(pub.slice(1, 33)), y: b64urlEncode(pub.slice(33, 65)), ext: true };
  return crypto.subtle.importKey("jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
}

/** Header Authorization VAPID (RFC 8292): JWT ES256 para a origem do serviço de push, válido 12 h. */
export async function vapidAuthorization(endpoint: string, publicKey: string, key: CryptoKey, subject: string, nowS = Math.floor(Date.now() / 1000)): Promise<string> {
  const aud = new URL(endpoint).origin;
  const head = b64urlEncode(enc.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const body = b64urlEncode(enc.encode(JSON.stringify({ aud, exp: nowS + 12 * 3600, sub: subject })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, enc.encode(`${head}.${body}`)));
  return `vapid t=${head}.${body}.${b64urlEncode(sig)}, k=${publicKey}`;
}

export type SendOutcome = "sent" | "gone" | "failed";

/** Manda um aviso cifrado para um aparelho. Nunca lança. */
export async function sendToSubscription(
  sub: PushSub,
  payload: object,
  vapid: { publicKey: string; key: CryptoKey; subject: string },
  fetcher: typeof fetch = fetch,
): Promise<{ outcome: SendOutcome; status: number }> {
  try {
    const res = await fetcher(sub.endpoint, {
      method: "POST",
      headers: {
        Authorization: await vapidAuthorization(sub.endpoint, vapid.publicKey, vapid.key, vapid.subject),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(WEB_PUSH_LIMITS.ttlSeconds),
        Urgency: "normal",
      },
      body: await encryptPayload(sub, enc.encode(JSON.stringify(payload))),
    });
    if (res.status === 404 || res.status === 410) return { outcome: "gone", status: res.status };
    return { outcome: res.ok ? "sent" : "failed", status: res.status };
  } catch {
    return { outcome: "failed", status: 0 };
  }
}
