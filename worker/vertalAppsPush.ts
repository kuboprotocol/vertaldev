// Vertal Apps · notificações com o app FECHADO (Web Push + VAPID). docs/VERTAL-APPS-INSTALAR.md. DESLIGADO por padrão.
//
//   GET  /apps/api/push/key                         → { publicKey }  (chave pública VAPID)
//   POST /apps/api/push/subscribe   { appId, subscription }   o aparelho que instalou o app e LIGOU "Notificações"
//   POST /apps/api/push/unsubscribe { appId, endpoint }       desligou a permissão / removeu o app
//   POST /apps/api/push/send        { appId, title, body?, url? }  só o DONO do app (Authorization: Bearer <sessão>)
//
// Guardado no KV VERTAL_APPS_PUSH (uma chave por app: "push:<appId>" com a lista de assinaturas, até 200). Sem tabela,
// sem migração. Chave privada VAPID = segredo do Worker VERTAL_APPS_VAPID_PRIVATE_KEY (o "d" da chave P-256, base64url);
// pública = var VERTAL_APPS_VAPID_PUBLIC_KEY. Mensagem cifrada (RFC 8291, aes128gcm) e assinada (RFC 8292, ES256) com
// WebCrypto, sem biblioteca. Só aceita endpoints dos serviços de push conhecidos (Google, Mozilla, Apple, Microsoft).
// iPhone/iPad: só app adicionado à Tela de Início, iOS/iPadOS 16.4 ou mais novo.
import { getUserId, table, type SupabaseEnv } from './supabaseRest';
import { vertalAppsEnabled, vertalAppsUserAllowed, type VertalAppsEnv } from './vertalAppsRoutes';

export interface KVLike {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export interface VertalAppsPushEnv extends VertalAppsEnv, SupabaseEnv {
  /** "true" liga as rotas /apps/api/push/*. Vazio = desligado (padrão). */
  VERTAL_APPS_PUSH_ENABLED?: string;
  VERTAL_APPS_VAPID_PUBLIC_KEY?: string;
  VERTAL_APPS_VAPID_PRIVATE_KEY?: string;
  /** Contato exigido pelo VAPID (mailto: ou https:). */
  VERTAL_APPS_VAPID_SUBJECT?: string;
  VERTAL_APPS_PUSH?: KVLike;
}

export const PUSH_PREFIX = '/apps/api/push/';
export const PUSH_LIMITS = { maxSubsPerApp: 200, maxTitle: 120, maxBody: 400, sendGapMs: 10_000, ttlSeconds: 86_400 } as const;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Serviços de push dos navegadores (Chrome/Edge/Android, Firefox, Safari/iOS, Windows). Qualquer outro host é recusado. */
const PUSH_HOSTS = /^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/i;

export interface PushSub {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  at: number;
}
interface PushRecord {
  subs: PushSub[];
  lastSend?: number;
}

export function vertalAppsPushEnabled(env: VertalAppsPushEnv): boolean {
  return vertalAppsEnabled(env) && /^(1|true|yes|on|sim)$/i.test(String(env.VERTAL_APPS_PUSH_ENABLED ?? '').trim());
}

const enc = new TextEncoder();

export function b64urlEncode(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64urlDecode(s: string): Uint8Array {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** Assinatura vinda do navegador (PushSubscription.toJSON()). null = inválida ou host desconhecido. */
export function parseSubscription(raw: unknown, now = Date.now()): PushSub | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
  if (typeof r.endpoint !== 'string' || r.endpoint.length > 1000) return null;
  let u: URL;
  try {
    u = new URL(r.endpoint);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || !PUSH_HOSTS.test(u.hostname)) return null;
  const p256dh = r.keys?.p256dh;
  const auth = r.keys?.auth;
  if (typeof p256dh !== 'string' || typeof auth !== 'string' || !/^[A-Za-z0-9_-]{80,100}$/.test(p256dh) || !/^[A-Za-z0-9_-]{16,32}$/.test(auth)) return null;
  try {
    if (b64urlDecode(p256dh).length !== 65 || b64urlDecode(auth).length !== 16) return null;
  } catch {
    return null;
  }
  return { endpoint: r.endpoint, keys: { p256dh, auth }, at: now };
}

/** Aviso do dono: título obrigatório, textos cortados, link só dentro do próprio app. */
export function parseMessage(raw: unknown, appId: string): { title: string; body: string; url: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  // eslint-disable-next-line no-control-regex
  const clean = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
  const title = clean(r.title, PUSH_LIMITS.maxTitle);
  if (!title) return null;
  const base = `/apps/${appId}/`;
  const url = typeof r.url === 'string' && r.url.startsWith(base) && !r.url.includes('//') ? r.url.slice(0, 300) : base;
  return { title, body: clean(r.body, PUSH_LIMITS.maxBody), url };
}

const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
};

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

/**
 * Cifra a mensagem para o aparelho (RFC 8291, Content-Encoding: aes128gcm, um registro só).
 * `ephemeral`/`salt` só para teste; em produção são novos a cada envio.
 */
export async function encryptPayload(
  sub: Pick<PushSub, 'keys'>,
  plaintext: Uint8Array,
  opts: { ephemeral?: CryptoKeyPair; salt?: Uint8Array } = {},
): Promise<Uint8Array> {
  const uaPublic = b64urlDecode(sub.keys.p256dh);
  const authSecret = b64urlDecode(sub.keys.auth);
  const as = opts.ephemeral ?? ((await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair);
  const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', as.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, as.privateKey, 256));
  const ikm = await hkdf(authSecret, ecdh, concat(enc.encode('WebPush: info\0'), uaPublic, asPublic), 32);
  const salt = opts.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(plaintext, new Uint8Array([2]))));
  const header = new Uint8Array(16 + 4 + 1 + asPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concat(header, cipher);
}

/** Chave privada VAPID (só o "d") + pública (65 bytes) → CryptoKey ES256. */
export async function vapidKey(publicKeyB64: string, privateD: string): Promise<CryptoKey> {
  const pub = b64urlDecode(publicKeyB64);
  if (pub.length !== 65 || pub[0] !== 4) throw new Error('vapid_public_key');
  const jwk = { kty: 'EC', crv: 'P-256', d: privateD, x: b64urlEncode(pub.slice(1, 33)), y: b64urlEncode(pub.slice(33, 65)), ext: true };
  return crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
}

/** Header Authorization VAPID (RFC 8292): JWT ES256 para a origem do serviço de push, válido 12 h. */
export async function vapidAuthorization(endpoint: string, publicKeyB64: string, key: CryptoKey, subject: string, nowS = Math.floor(Date.now() / 1000)): Promise<string> {
  const aud = new URL(endpoint).origin;
  const head = b64urlEncode(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64urlEncode(enc.encode(JSON.stringify({ aud, exp: nowS + 12 * 3600, sub: subject })));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, enc.encode(`${head}.${body}`)));
  return `vapid t=${head}.${body}.${b64urlEncode(sig)}, k=${publicKeyB64}`;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}

async function readRecord(kv: KVLike, appId: string): Promise<PushRecord> {
  try {
    const raw = await kv.get(`push:${appId}`);
    const r = raw ? (JSON.parse(raw) as PushRecord) : { subs: [] };
    return { subs: Array.isArray(r.subs) ? r.subs : [], lastSend: typeof r.lastSend === 'number' ? r.lastSend : undefined };
  } catch {
    return { subs: [] };
  }
}

async function projectOwner(env: VertalAppsPushEnv, appId: string): Promise<string | null> {
  const rows = await table(env, 'projects').select<{ user_id: string }>({ id: `eq.${appId}`, select: 'user_id', limit: '1' });
  return rows[0]?.user_id ?? null;
}

/** Rotas /apps/api/push/*. null = não é deste módulo ou está desligado (o Worker segue como antes). */
export async function handleVertalAppsPush(request: Request, env: VertalAppsPushEnv, url: URL, fetcher: typeof fetch = fetch): Promise<Response | null> {
  if (!url.pathname.startsWith(PUSH_PREFIX) || !vertalAppsPushEnabled(env)) return null;
  const route = url.pathname.slice(PUSH_PREFIX.length);
  const publicKey = env.VERTAL_APPS_VAPID_PUBLIC_KEY ?? '';
  if (!publicKey || !env.VERTAL_APPS_PUSH) return json(503, { error: 'not_configured' });

  if (route === 'key') return json(200, { publicKey });
  if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const appId = typeof body?.appId === 'string' ? body.appId.toLowerCase() : '';
  if (!UUID_RE.test(appId)) return json(400, { error: 'bad_app' });
  const kv = env.VERTAL_APPS_PUSH;

  if (route === 'subscribe') {
    const sub = parseSubscription(body?.subscription);
    if (!sub) return json(400, { error: 'bad_subscription' });
    // Só apps de donos liberados (mesma lista do "Instalar como app"): ninguém enche o KV com apps de outros.
    const owner = await projectOwner(env, appId).catch(() => null);
    if (!owner || !vertalAppsUserAllowed(env, owner)) return json(404, { error: 'not_found' });
    const rec = await readRecord(kv, appId);
    const subs = [sub, ...rec.subs.filter((s) => s.endpoint !== sub.endpoint)].slice(0, PUSH_LIMITS.maxSubsPerApp);
    await kv.put(`push:${appId}`, JSON.stringify({ ...rec, subs }));
    return json(200, { ok: true });
  }

  if (route === 'unsubscribe') {
    const endpoint = typeof body?.endpoint === 'string' ? body.endpoint : '';
    const rec = await readRecord(kv, appId);
    const subs = rec.subs.filter((s) => s.endpoint !== endpoint);
    if (subs.length !== rec.subs.length) await kv.put(`push:${appId}`, JSON.stringify({ ...rec, subs }));
    return json(200, { ok: true });
  }

  if (route === 'send') {
    const userId = await getUserId(env, request.headers.get('Authorization')).catch(() => null);
    if (!userId) return json(401, { error: 'login_required' });
    if (!vertalAppsUserAllowed(env, userId)) return json(403, { error: 'not_enabled' });
    const owner = await projectOwner(env, appId).catch(() => null);
    if (!owner || owner !== userId) return json(404, { error: 'not_found' });
    const msg = parseMessage(body, appId);
    if (!msg) return json(400, { error: 'bad_message' });
    if (!env.VERTAL_APPS_VAPID_PRIVATE_KEY) return json(503, { error: 'not_configured' });
    const rec = await readRecord(kv, appId);
    const now = Date.now();
    if (rec.lastSend && now - rec.lastSend < PUSH_LIMITS.sendGapMs) return json(429, { error: 'too_fast' });
    const key = await vapidKey(publicKey, env.VERTAL_APPS_VAPID_PRIVATE_KEY);
    const subject = env.VERTAL_APPS_VAPID_SUBJECT || 'mailto:contato@vertal.dev';
    const payload = enc.encode(JSON.stringify({ title: msg.title, body: msg.body, url: msg.url, tag: `vertal-app-${appId}` }));
    let sent = 0;
    let failed = 0;
    const gone = new Set<string>();
    for (const s of rec.subs) {
      try {
        const res = await fetcher(s.endpoint, {
          method: 'POST',
          headers: {
            Authorization: await vapidAuthorization(s.endpoint, publicKey, key, subject),
            'Content-Encoding': 'aes128gcm',
            'Content-Type': 'application/octet-stream',
            TTL: String(PUSH_LIMITS.ttlSeconds),
            Urgency: 'normal',
          },
          body: await encryptPayload(s, payload),
        });
        if (res.status === 404 || res.status === 410) gone.add(s.endpoint);
        else if (res.ok) sent++;
        else failed++;
      } catch {
        failed++;
      }
    }
    await kv.put(`push:${appId}`, JSON.stringify({ subs: rec.subs.filter((s) => !gone.has(s.endpoint)), lastSend: now }));
    return json(200, { ok: true, sent, failed, removed: gone.size, devices: rec.subs.length - gone.size });
  }

  return json(404, { error: 'not_found' });
}
