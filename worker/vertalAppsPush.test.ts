// @vitest-environment node
// Vertal Apps · notificações com o app fechado (Web Push). docs/VERTAL-APPS-INSTALAR.md
import { describe, expect, it, vi } from 'vitest';
import {
  b64urlDecode,
  b64urlEncode,
  encryptPayload,
  handleVertalAppsPush,
  parseMessage,
  parseSubscription,
  vapidAuthorization,
  vapidKey,
  vertalAppsPushEnabled,
  type KVLike,
  type VertalAppsPushEnv,
} from './vertalAppsPush';
import { serviceWorkerSource } from './vertalAppsRoutes';

const APP = '11111111-2222-4333-8444-555555555555';
const OWNER = '5441b397-7be8-44fc-87e8-8057fdb79a0e';
const enc = new TextEncoder();

async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, n: number) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, n * 8));
}

/** Lado do aparelho (RFC 8291): decifra o que o Worker mandou. */
async function decrypt(body: Uint8Array, ua: CryptoKeyPair, auth: Uint8Array) {
  const salt = body.slice(0, 16);
  const idlen = body[20];
  const asPublic = body.slice(21, 21 + idlen);
  const cipher = body.slice(21 + idlen);
  const uaPublic = new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey));
  const asKey = await crypto.subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, ua.privateKey, 256));
  const info = new Uint8Array([...enc.encode('WebPush: info\0'), ...uaPublic, ...asPublic]);
  const ikm = await hkdf(auth, ecdh, info, 32);
  const cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, cipher));
  expect(plain[plain.length - 1]).toBe(2); // delimitador do último registro
  return new TextDecoder().decode(plain.slice(0, -1));
}

async function device() {
  const ua = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const p256dh = b64urlEncode(new Uint8Array(await crypto.subtle.exportKey('raw', ua.publicKey)));
  return { ua, auth, sub: { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', keys: { p256dh, auth: b64urlEncode(auth) } } };
}

async function vapidPair() {
  const k = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  const pub = b64urlEncode(new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey)));
  const jwk = await crypto.subtle.exportKey('jwk', k.privateKey);
  return { pub, d: jwk.d as string, verifyKey: k.publicKey };
}

function memKV(): KVLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, get: async (k) => data.get(k) ?? null, put: async (k, v) => void data.set(k, v), delete: async (k) => void data.delete(k) };
}

describe('Web Push · cifra (RFC 8291) e VAPID (RFC 8292)', () => {
  it('o aparelho decifra a mensagem', async () => {
    const d = await device();
    const body = await encryptPayload(d.sub, enc.encode('{"title":"Oi"}'));
    expect(new DataView(body.buffer).getUint32(16)).toBe(4096);
    expect(await decrypt(body, d.ua, d.auth)).toBe('{"title":"Oi"}');
  });

  it('JWT ES256 válido para a origem do serviço de push, com a chave pública no k=', async () => {
    const v = await vapidPair();
    const key = await vapidKey(v.pub, v.d);
    const h = await vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', v.pub, key, 'mailto:a@b.c', 1_000);
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(h)!;
    expect(m[4]).toBe(v.pub);
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(m[2])));
    expect(claims).toEqual({ aud: 'https://fcm.googleapis.com', exp: 1_000 + 43_200, sub: 'mailto:a@b.c' });
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, v.verifyKey, b64urlDecode(m[3]), enc.encode(`${m[1]}.${m[2]}`));
    expect(ok).toBe(true);
  });
});

describe('Web Push · validação', () => {
  it('só aceita serviços de push conhecidos (sem SSRF)', async () => {
    const d = await device();
    expect(parseSubscription(d.sub)).not.toBeNull();
    for (const endpoint of ['https://web.push.apple.com/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-par02p.notify.windows.com/w/?token=x']) {
      expect(parseSubscription({ ...d.sub, endpoint })).not.toBeNull();
    }
    for (const endpoint of ['https://evil.example/x', 'http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.io/x', 'https://169.254.169.254/']) {
      expect(parseSubscription({ ...d.sub, endpoint })).toBeNull();
    }
    expect(parseSubscription({ ...d.sub, keys: { p256dh: 'x', auth: 'y' } })).toBeNull();
  });
  it('mensagem: título obrigatório, cortes, link só dentro do app', () => {
    expect(parseMessage({ title: '' }, APP)).toBeNull();
    expect(parseMessage({ title: 'a'.repeat(300), body: 'b'.repeat(900) }, APP)).toMatchObject({ title: 'a'.repeat(120), body: 'b'.repeat(400), url: `/apps/${APP}/` });
    expect(parseMessage({ title: 'x', url: 'https://evil.example' }, APP)!.url).toBe(`/apps/${APP}/`);
    expect(parseMessage({ title: 'x', url: `/apps/${APP}/?a=1` }, APP)!.url).toBe(`/apps/${APP}/?a=1`);
  });
});

describe('Web Push · rotas', () => {
  const base = async (over: Partial<VertalAppsPushEnv> = {}) => {
    const v = await vapidPair();
    const env: VertalAppsPushEnv = {
      VERTAL_APPS_INSTALL_ENABLED: 'true',
      VERTAL_APPS_PUSH_ENABLED: 'true',
      VERTAL_APPS_VAPID_PUBLIC_KEY: v.pub,
      VERTAL_APPS_VAPID_PRIVATE_KEY: v.d,
      VERTAL_APPS_PUSH: memKV(),
      SUPABASE_URL: 'https://proj.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'pk',
      SUPABASE_SECRET_KEY: 'sk',
      ...over,
    };
    return env;
  };
  const req = (path: string, body?: unknown, auth?: string) =>
    new Request(`https://vertal.dev${path}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const call = (env: VertalAppsPushEnv, r: Request, f?: typeof fetch) => handleVertalAppsPush(r, env, new URL(r.url), f);

  it('desligado por padrão: rotas não existem (o Worker segue como antes)', async () => {
    const env = await base({ VERTAL_APPS_PUSH_ENABLED: '' });
    expect(vertalAppsPushEnabled(env)).toBe(false);
    expect(await call(env, req('/apps/api/push/key'))).toBeNull();
  });

  it('assina (dono liberado), envia só pelo dono, remove aparelho que sumiu (410)', async () => {
    const env = await base();
    const kv = env.VERTAL_APPS_PUSH as ReturnType<typeof memKV>;
    const d = await device();
    const realFetch = globalThis.fetch;
    // Supabase: dono do projeto e usuário da sessão.
    globalThis.fetch = vi.fn(async (u: RequestInfo | URL) => {
      const s = String(u);
      if (s.includes('/rest/v1/projects')) return new Response(JSON.stringify([{ user_id: OWNER }]), { headers: { 'Content-Type': 'application/json' } });
      if (s.includes('/auth/v1/user')) return new Response(JSON.stringify({ id: OWNER }), { headers: { 'Content-Type': 'application/json' } });
      return new Response('', { status: 500 });
    }) as typeof fetch;
    try {
      expect(await (await call(env, req('/apps/api/push/key')))!.json()).toEqual({ publicKey: env.VERTAL_APPS_VAPID_PUBLIC_KEY });
      const s1 = await call(env, req('/apps/api/push/subscribe', { appId: APP, subscription: d.sub }));
      expect(s1!.status).toBe(200);
      const gone = { ...d.sub, endpoint: 'https://fcm.googleapis.com/fcm/send/gone' };
      await call(env, req('/apps/api/push/subscribe', { appId: APP, subscription: gone }));
      expect(JSON.parse(kv.data.get(`push:${APP}`)!).subs).toHaveLength(2);

      expect((await call(env, req('/apps/api/push/send', { appId: APP, title: 'Oi' })))!.status).toBe(401);

      const pushes: Array<{ url: string; body: Uint8Array; headers: Headers }> = [];
      const pushFetch = (async (u: RequestInfo | URL, init?: RequestInit) => {
        pushes.push({ url: String(u), body: init!.body as Uint8Array, headers: new Headers(init!.headers) });
        return new Response('', { status: String(u).endsWith('/gone') ? 410 : 201 });
      }) as typeof fetch;
      const sent = await call(env, req('/apps/api/push/send', { appId: APP, title: 'Novo pedido', body: 'Mesa 4' }, 'Bearer tok'), pushFetch);
      expect(await sent!.json()).toMatchObject({ ok: true, sent: 1, removed: 1, devices: 1 });
      expect(pushes[0].headers.get('Content-Encoding')).toBe('aes128gcm');
      const msg = JSON.parse(await decrypt(pushes.find((p) => p.url.endsWith('/abc'))!.body, d.ua, d.auth));
      expect(msg).toMatchObject({ title: 'Novo pedido', body: 'Mesa 4', url: `/apps/${APP}/` });
      expect(JSON.parse(kv.data.get(`push:${APP}`)!).subs).toHaveLength(1);
      // Limite: 1 envio a cada 10 s por app.
      expect((await call(env, req('/apps/api/push/send', { appId: APP, title: 'De novo' }, 'Bearer tok'), pushFetch))!.status).toBe(429);
      // Desligar notificações no aparelho tira a assinatura.
      await call(env, req('/apps/api/push/unsubscribe', { appId: APP, endpoint: d.sub.endpoint }));
      expect(JSON.parse(kv.data.get(`push:${APP}`)!).subs).toHaveLength(0);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('app de dono fora da lista não recebe assinaturas', async () => {
    const env = await base();
    const d = await device();
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify([{ user_id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee' }]), { headers: { 'Content-Type': 'application/json' } })) as typeof fetch;
    try {
      expect((await call(env, req('/apps/api/push/subscribe', { appId: APP, subscription: d.sub })))!.status).toBe(404);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('service worker: tratamento de push só quando ligado', () => {
    expect(serviceWorkerSource(APP, 'v1')).not.toContain('addEventListener("push"');
    expect(serviceWorkerSource(APP, 'v1', { push: true })).toContain('addEventListener("push"');
  });
});
