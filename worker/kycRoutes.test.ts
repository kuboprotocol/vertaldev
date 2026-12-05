// @vitest-environment node
// KYC no celular — rotas do Worker com Supabase, creative-router e navd simulados.
// Garante: flag desligada = 404 e nenhuma chamada ao navd; link de uso único preso a um aparelho;
// o arquivo vai direto ao navd (em pedaços) e nunca para o banco; cancelar/terminar responde o navd.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { __test, handleKyc, type KycEnv } from './kycRoutes';
import { kycPermissionsPolicy } from './index';
import { encryptWithConnectorKey } from './navigatorCrypto';

const KEY = 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=';
const USER = '5441b397-7be8-44fc-87e8-8057fdb79a0e';
const SESSION = '22222222-2222-4222-8222-222222222222';
const REQ = 'abcdef0123456789';
const env = {
  SUPABASE_URL: 'https://db.example.co', SUPABASE_SECRET_KEY: 'service', SUPABASE_PUBLISHABLE_KEY: 'pub', CONNECTOR_ENC_KEY: KEY,
  E2B_API_KEY: 'k', E2B_DOMAIN: 'vertalrun.com', APP_ORIGIN: 'https://vertal.dev',
} as unknown as KycEnv;

const DOC_PROBE = {
  url: 'https://exchange.example.com/kyc?session=SECRET', text: 'Envie seu documento: frente do documento e verso do documento',
  fileInputs: [{ slot: 0, accept: 'image/*', label: 'Frente do documento' }, { slot: 1, accept: 'image/*', label: 'Verso do documento' }],
};

interface NavdCall { path: string; body: Record<string, unknown> }
let flagOn: boolean;
let armSupported: boolean;
let pending: Array<Record<string, unknown>>;
let navdCalls: NavdCall[];
let store: Map<string, { content: string; expires_at: string }>;
let sessionRow: Record<string, unknown>;

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(async () => {
  if (typeof (AbortSignal as { timeout?: unknown }).timeout !== 'function') {
    (AbortSignal as unknown as { timeout: (ms: number) => AbortSignal }).timeout = () => new AbortController().signal;
  }
  __test.accessCache.clear();
  __test.armed.clear();
  flagOn = true;
  armSupported = true;
  pending = [{ id: REQ, kind: 'kyc', kycKind: 'document', probe: DOC_PROBE }];
  navdCalls = [];
  store = new Map();
  const sealed = await encryptWithConnectorKey(KEY, JSON.stringify({ token: 't'.repeat(40), viewPassword: 'aaaaaa', controlPassword: 'bbbbbb' }));
  sessionRow = {
    id: SESSION, user_id: USER, sandbox_id: 'sbx1', status: 'active', expires_at: new Date(Date.now() + 3_600_000).toISOString(),
    secret_ciphertext: sealed.ciphertext, secret_iv: sealed.iv, secret_tag: sealed.tag,
  };
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url);
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    if (url.hostname === 'db.example.co') {
      if (url.pathname === '/auth/v1/user') {
        const auth = new Headers(init?.headers).get('Authorization');
        return auth === 'Bearer good' ? json(200, { id: USER }) : json(401, {});
      }
      if (url.pathname === '/functions/v1/creative-router') return flagOn ? json(200, { ok: true, enabled: true }) : json(404, { ok: false, error: 'not_found' });
      if (url.pathname === '/rest/v1/navigator_sessions') return json(200, url.searchParams.get('id') === `eq.${SESSION}` ? [sessionRow] : []);
      if (url.pathname === '/rest/v1/ai_gateway_cache') {
        if (method === 'POST') {
          store.set(body.key, { content: body.content, expires_at: body.expires_at });
          return new Response(null, { status: 201 });
        }
        if (method === 'DELETE') return new Response(null, { status: 204 });
        const key = (url.searchParams.get('key') ?? '').replace(/^eq\./, '');
        const row = store.get(key);
        const gt = (url.searchParams.get('expires_at') ?? '').replace(/^gt\./, '');
        return json(200, row && row.expires_at > gt ? [{ content: row.content }] : []);
      }
    }
    if (url.hostname.includes('sbx1')) {
      navdCalls.push({ path: url.pathname, body: body ?? {} });
      if (url.pathname === '/kyc/arm') return armSupported ? json(200, { ok: true, armed: true }) : new Response('404: Not Found', { status: 404 });
      if (url.pathname === '/pending') return json(200, { ok: true, pending });
      if (url.pathname === '/kyc/file') {
        if (body.op === 'begin') return json(200, { ok: true, uploadId: 'u1' });
        return json(200, { ok: true, files: 1 });
      }
      if (url.pathname === '/input') {
        pending = pending.filter((p) => p.id !== body.id);
        return json(200, { ok: true });
      }
    }
    return json(500, { error: `unexpected ${url}` });
  }));
});

afterEach(() => vi.unstubAllGlobals());

const owner = (route: string, body: Record<string, unknown>, auth = 'Bearer good') =>
  handleKyc(new Request(`https://vertal.dev/api/kyc/${route}`, { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), env, new URL(`https://vertal.dev/api/kyc/${route}`));
const phone = (token: string, op: string, body: Record<string, unknown> = {}) =>
  handleKyc(new Request(`https://vertal.dev/api/kyc/h/${token}/${op}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), env, new URL(`https://vertal.dev/api/kyc/h/${token}/${op}`));
const upload = (token: string, device: string, slot: number, bytes: Uint8Array, mime = 'image/jpeg') =>
  handleKyc(new Request(`https://vertal.dev/api/kyc/h/${token}/upload`, {
    method: 'POST', headers: { 'Content-Type': mime, 'X-Kyc-Device': device, 'X-Kyc-Slot': String(slot), 'X-Kyc-Side': slot ? 'back' : 'front', 'X-Kyc-Name': 'frente.jpg' }, body: bytes,
  }), env, new URL(`https://vertal.dev/api/kyc/h/${token}/upload`));

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 0x4b, 0x59, 0x43]);

async function watchLink() {
  const res = await owner('watch', { sessionId: SESSION, lang: 'pt' });
  const data = await res.json() as { ok: boolean; link?: string; handoff?: { status: string; id: string } };
  return { res, data, token: data.link?.split('/k/')[1] ?? '' };
}

describe('flag desligada', () => {
  it('404 e nenhuma chamada ao navegador na nuvem', async () => {
    flagOn = false;
    const res = await owner('watch', { sessionId: SESSION });
    expect(res.status).toBe(404);
    expect(navdCalls).toEqual([]);
  });
  it('sem login = 401', async () => {
    const res = await owner('watch', { sessionId: SESSION }, 'Bearer bad');
    expect(res.status).toBe(401);
  });
});

describe('passagem para o celular', () => {
  it('template antigo do navegador (sem /kyc/arm) = sem suporte, nada aparece', async () => {
    armSupported = false;
    const res = await owner('watch', { sessionId: SESSION });
    expect(await res.json()).toMatchObject({ ok: true, supported: false, reason: 'template' });
  });

  it('cria o link curto de uso único e guarda só metadados cifrados', async () => {
    const { data, token } = await watchLink();
    expect(data.ok).toBe(true);
    expect(data.link).toMatch(/^https:\/\/vertal\.dev\/k\/[A-Za-z0-9_-]{32}$/);
    expect(data.handoff?.status).toBe('waiting');
    expect(token).toHaveLength(32);
    expect(navdCalls.map((c) => c.path)).toEqual(['/kyc/arm', '/pending']);
    const raw = JSON.stringify([...store.values()]);
    expect(raw).not.toContain('exchange.example.com');
    expect(raw).not.toContain('Frente do documento');
    // Mesmo pedido do navd = mesma passagem (não cria outra a cada poll).
    const again = await watchLink();
    expect(again.data.handoff?.id).toBe(data.handoff?.id);
  });

  it('o link só vale para o primeiro aparelho', async () => {
    const { token } = await watchLink();
    const first = await phone(token, 'open');
    const a = await first.json() as { ok: boolean; deviceKey: string; view: { uploadSlots: unknown[]; vendorPhoneUrl: unknown } };
    expect(a.ok).toBe(true);
    expect(a.deviceKey).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(a.view.uploadSlots).toHaveLength(2);
    expect(JSON.stringify(a.view)).not.toContain(SESSION);
    const same = await phone(token, 'open', { deviceKey: a.deviceKey });
    expect(same.status).toBe(200);
    const other = await phone(token, 'open');
    expect(other.status).toBe(409);
    expect(await other.json()).toMatchObject({ error: 'used_elsewhere' });
  });

  it('link adulterado = 404', async () => {
    const res = await phone('A'.repeat(32), 'open');
    expect(res.status).toBe(404);
  });

  it('frente e verso vão ao campo do site pelo navd; o arquivo nunca vai para o banco', async () => {
    const { token } = await watchLink();
    const { deviceKey } = await (await phone(token, 'open')).json() as { deviceKey: string };
    const r1 = await upload(token, deviceKey, 0, JPEG);
    expect(r1.status).toBe(200);
    const v1 = await r1.json() as { view: { status: string; sent: unknown[] } };
    expect(v1.view.status).toBe('applied');
    expect(v1.view.sent).toHaveLength(1);
    const ops = navdCalls.filter((c) => c.path === '/kyc/file').map((c) => c.body.op);
    expect(ops).toEqual(['begin', 'chunk', 'commit']);
    expect(navdCalls.find((c) => c.path === '/kyc/file' && c.body.op === 'begin')?.body).toMatchObject({ requestId: REQ, mime: 'image/jpeg', slot: 0, size: JPEG.length });
    const r2 = await upload(token, deviceKey, 1, JPEG);
    const v2 = await r2.json() as { view: { status: string } };
    expect(v2.view.status).toBe('done');
    expect(navdCalls.find((c) => c.path === '/input')?.body).toEqual({ id: REQ, kind: 'kyc', value: 'uploaded' });
    const b64 = Buffer.from(JPEG).toString('base64');
    expect(JSON.stringify([...store.values()])).not.toContain(b64);
  });

  it('upload de outro aparelho, de tipo trocado ou em campo inexistente é recusado', async () => {
    const { token } = await watchLink();
    const { deviceKey } = await (await phone(token, 'open')).json() as { deviceKey: string };
    expect((await upload(token, 'x'.repeat(32), 0, JPEG)).status).toBe(409);
    expect((await upload(token, deviceKey, 0, JPEG, 'image/png')).status).toBe(415);
    expect((await upload(token, deviceKey, 9, JPEG)).status).toBe(400);
    expect(navdCalls.some((c) => c.path === '/kyc/file')).toBe(false);
  });

  it('"Terminei" no celular faz o agente continuar', async () => {
    pending = [{ id: REQ, kind: 'kyc', kycKind: 'liveness', probe: { url: 'https://magic.veriff.me/v/eyJabc.def.ghi', text: 'Verify' } }];
    const { token } = await watchLink();
    const opened = await (await phone(token, 'open')).json() as { deviceKey: string; view: { vendorPhoneUrl: string } };
    expect(opened.view.vendorPhoneUrl).toBe('https://magic.veriff.me/v/eyJabc.def.ghi');
    const done = await phone(token, 'done', { deviceKey: opened.deviceKey });
    expect(done.status).toBe(200);
    expect(navdCalls.find((c) => c.path === '/input')?.body).toEqual({ id: REQ, kind: 'kyc', value: 'done' });
    // Depois do fim, o link não abre mais.
    expect((await phone(token, 'open', { deviceKey: opened.deviceKey })).status).toBe(410);
  });

  it('cancelar no cartão para o agente com status claro', async () => {
    const { data } = await watchLink();
    const res = await owner('cancel', { handoffId: data.handoff?.id });
    expect(await res.json()).toMatchObject({ ok: true, handoff: { status: 'cancelled' } });
    expect(navdCalls.find((c) => c.path === '/input')?.body).toEqual({ id: REQ, kind: 'kyc', value: 'cancelled' });
  });
});

describe('Permissions-Policy', () => {
  it('libera a câmera só na página do celular, mantendo o resto igual', () => {
    const p = kycPermissionsPolicy('camera=(), microphone=(self), geolocation=(self), payment=()');
    expect(p).toBe('camera=(self), microphone=(self), geolocation=(self), payment=()');
  });
});
