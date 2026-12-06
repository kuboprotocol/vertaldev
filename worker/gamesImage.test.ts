// @vitest-environment node
// /api/games/img/<id>: pictures of the Games list served by vertal.dev (worker/gamesImageRoutes.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker, { type Env } from './index';
import { gamesImageId } from '../supabase/functions/_shared/gamesImageProxy.ts';

const assets = { fetch: vi.fn(async () => new Response('<html></html>')) };
const env: Env = {
  ASSETS: assets,
  SUPABASE_URL: 'https://proj.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
  SUPABASE_SECRET_KEY: 'sb_secret_x',
  BROWSER: { fetch: (async () => new Response('')) as typeof fetch },
};

const GOOD = 'https://api.lootably.com/api/offerwall/image/106-aff_1555a5d8e058';
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]);

/** id -> URL rows the table returns. */
let rows: Record<string, string> = {};
/** What the image host answers (by URL). */
let upstream: Record<string, () => Response> = {};
let imageFetches: Array<{ url: string; headers: Headers; redirect?: RequestRedirect }> = [];

beforeEach(() => {
  rows = {};
  upstream = {};
  imageFetches = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.host === 'proj.supabase.co' && url.pathname === '/rest/v1/games_offer_images') {
      expect(new Headers(init?.headers).get('apikey')).toBe('sb_secret_x');
      const id = (url.searchParams.get('id') ?? '').replace(/^eq\./, '');
      return new Response(JSON.stringify(rows[id] ? [{ url: rows[id] }] : []), { headers: { 'Content-Type': 'application/json' } });
    }
    imageFetches.push({ url: url.href, headers: new Headers(init?.headers), redirect: init?.redirect });
    const answer = upstream[url.href];
    if (!answer) throw new Error(`unexpected fetch: ${url.href}`);
    return answer();
  }));
});
afterEach(() => vi.unstubAllGlobals());

const get = (path: string, headers: Record<string, string> = {}) =>
  worker.fetch(new Request(`https://vertal.dev${path}`, { headers }), env);

async function stored(url: string): Promise<string> {
  const id = await gamesImageId(url);
  rows[id] = url;
  return id;
}

const webp = (extra: Record<string, string> = {}) => () =>
  new Response(WEBP, { headers: { 'Content-Type': 'image/webp', Server: 'cloudflare', 'Set-Cookie': 'x=1', 'X-Network': 'yes', ...extra } });

describe('/api/games/img/<id>', () => {
  it('serves an allowlisted picture with only our own headers, without forwarding visitor headers', async () => {
    const id = await stored(GOOD);
    upstream[GOOD] = webp();
    const res = await get(`/api/games/img/${id}`, { Cookie: 'sb-access-token=secret', Referer: 'https://vertal.dev/recompensas', 'CF-Connecting-IP': '1.2.3.4' });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/webp');
    expect(res.headers.get('cache-control')).toMatch(/public, max-age=86400/);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('set-cookie')).toBeNull();
    expect(res.headers.get('server')).toBeNull();
    expect(res.headers.get('x-network')).toBeNull();
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(WEBP);
    expect(imageFetches).toHaveLength(1);
    const sent = imageFetches[0];
    expect(sent.redirect).toBe('manual');
    expect(sent.headers.get('cookie')).toBeNull();
    expect(sent.headers.get('referer')).toBeNull();
    expect(sent.headers.get('cf-connecting-ip')).toBeNull();
    expect(sent.headers.get('x-forwarded-for')).toBeNull();
  });

  it('rejects ids that are not 32 hex (no URL ever goes in the address)', async () => {
    for (const p of ['/api/games/img/abc', `/api/games/img/${encodeURIComponent(GOOD)}`, `/api/games/img/${'g'.repeat(32)}`]) {
      expect((await get(p)).status).toBe(404);
    }
    expect(imageFetches).toHaveLength(0);
  });

  it('answers 404 for an id the server never stored (ids cannot be forged)', async () => {
    const res = await get(`/api/games/img/${'a'.repeat(32)}`);
    expect(res.status).toBe(404);
    expect(imageFetches).toHaveLength(0);
  });

  it('never fetches a stored URL outside the allowlist (no open proxy / SSRF)', async () => {
    const bad = [
      'https://evil.example/a.webp',
      'http://api.lootably.com/api/offerwall/image/1-2',
      'https://api.lootably.com/api/other/secret',
      'https://api.lootably.com/api/offerwall/image/1-2?x=1',
      'https://user:pw@api.lootably.com/api/offerwall/image/1-2',
      'https://api.lootably.com:8443/api/offerwall/image/1-2',
      'https://169.254.169.254/latest/meta-data',
      'https://127.0.0.1/api/offerwall/image/1-2',
      'https://api.lootably.com.evil.example/api/offerwall/image/1-2',
    ];
    for (const u of bad) {
      const id = await stored(u);
      expect((await get(`/api/games/img/${id}`)).status).toBe(404);
    }
    expect(imageFetches).toHaveLength(0);
  });

  it('refuses a redirect to a host outside the allowlist', async () => {
    const id = await stored(GOOD);
    upstream[GOOD] = () => new Response(null, { status: 302, headers: { Location: 'http://10.0.0.1/admin' } });
    expect((await get(`/api/games/img/${id}`)).status).toBe(502);
    expect(imageFetches.map((f) => f.url)).toEqual([GOOD]);
  });

  it('follows a redirect only to another allowlisted picture', async () => {
    const id = await stored(GOOD);
    const next = 'https://api.lootably.com/api/offerwall/image/81-271558';
    upstream[GOOD] = () => new Response(null, { status: 301, headers: { Location: '/api/offerwall/image/81-271558' } });
    upstream[next] = webp();
    expect((await get(`/api/games/img/${id}`)).status).toBe(200);
  });

  it('rejects anything that is not a raster image', async () => {
    const id = await stored(GOOD);
    upstream[GOOD] = () => new Response('<script>alert(1)</script>', { headers: { 'Content-Type': 'text/html' } });
    expect((await get(`/api/games/img/${id}`)).status).toBe(415);
    upstream[GOOD] = () => new Response('<svg onload="alert(1)"/>', { headers: { 'Content-Type': 'image/svg+xml' } });
    expect((await get(`/api/games/img/${id}`)).status).toBe(415);
    // Declared as an image but the bytes are not.
    upstream[GOOD] = () => new Response('<html>hi</html>', { headers: { 'Content-Type': 'image/png' } });
    expect((await get(`/api/games/img/${id}`)).status).toBe(415);
  });

  it('rejects pictures over 2 MB, declared or streamed', async () => {
    const id = await stored(GOOD);
    upstream[GOOD] = webp({ 'Content-Length': String(3 * 1024 * 1024) });
    expect((await get(`/api/games/img/${id}`)).status).toBe(413);
    const big = new Uint8Array(2 * 1024 * 1024 + 10);
    big.set(WEBP);
    upstream[GOOD] = () => new Response(new ReadableStream({ start(c) { c.enqueue(big); c.close(); } }), { headers: { 'Content-Type': 'image/webp' } });
    expect((await get(`/api/games/img/${id}`)).status).toBe(413);
  });

  it('passes upstream errors on as 502 and only answers GET/HEAD', async () => {
    const id = await stored(GOOD);
    upstream[GOOD] = () => new Response('nope', { status: 500 });
    expect((await get(`/api/games/img/${id}`)).status).toBe(502);
    const post = await worker.fetch(new Request(`https://vertal.dev/api/games/img/${id}`, { method: 'POST' }), env);
    expect(post.status).toBe(405);
  });
});
