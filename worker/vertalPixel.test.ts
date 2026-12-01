import { describe, expect, it } from 'vitest';
import { handleVertalPixelConfig, vertalPixelConfig } from './vertalPixel';
import worker from './index';
import { isCustomerAppPath } from '../src/lib/vertalPixel';

const ON = {
  VERTAL_PIXEL_ENABLED: 'true',
  VERTAL_JS_SRC: 'https://vertal-depin-gateway-production.up.railway.app/sdk/v1/vertal.js',
  VERTAL_PIXEL_LEGAL_BASIS: 'legitimate_interest',
};

describe('vertal.js pixel (Vertal Dev)', () => {
  it('off by default, without legal basis, or over http', () => {
    expect(vertalPixelConfig({})).toEqual({ on: false, src: '', appId: '' });
    expect(vertalPixelConfig({ ...ON, VERTAL_PIXEL_LEGAL_BASIS: '' }).on).toBe(false);
    expect(vertalPixelConfig({ ...ON, VERTAL_JS_SRC: 'http://x/sdk/v1/vertal.js' }).on).toBe(false);
    expect(vertalPixelConfig(ON)).toEqual({ on: true, src: ON.VERTAL_JS_SRC, appId: 'vertal-dev' });
  });

  it('config endpoint returns only public fields', async () => {
    const r = handleVertalPixelConfig({ ...ON, VERTAL_PIXEL_SERVER_TOKEN: 'secret' } as never);
    const body = await r.text();
    expect(JSON.parse(body)).toEqual({ on: true, src: ON.VERTAL_JS_SRC, appId: 'vertal-dev' });
    expect(body).not.toContain('secret');
  });

  it('never runs on customer apps', () => {
    expect(isCustomerAppPath('/app/123')).toBe(true);
    expect(isCustomerAppPath('/app/123/home')).toBe(true);
    expect(isCustomerAppPath('/embed')).toBe(true);
    expect(isCustomerAppPath('/')).toBe(false);
    expect(isCustomerAppPath('/builder/abc')).toBe(false);
    expect(isCustomerAppPath('/apps')).toBe(false);
  });

  it('config points the SDK at the first-party path /vt', async () => {
    const r = handleVertalPixelConfig(ON, new URL('https://vertal.dev/api/vertal-pixel/config'));
    expect(await r.json()).toEqual({ on: true, src: 'https://vertal.dev/vt/sdk/v1/vertal.js', appId: 'vertal-dev' });
    const off = handleVertalPixelConfig({ ...ON, VERTAL_FIRST_PARTY: 'false' }, new URL('https://vertal.dev/x'));
    expect((await off.json()).src).toBe(ON.VERTAL_JS_SRC);
  });

  it('/vt proxies only the SDK, config and events to the gateway, without cookies', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const orig = globalThis.fetch;
    globalThis.fetch = (async (u: string | URL | Request, init?: RequestInit) => {
      seen.push({ url: String(u), init: init ?? {} });
      return new Response('ok', { status: 200, headers: { 'Set-Cookie': 'x=1' } });
    }) as typeof fetch;
    try {
      const env = { ...ON, ASSETS: { fetch: async () => new Response('asset') } } as never;
      const sdk = await worker.fetch(new Request('https://vertal.dev/vt/sdk/v1/vertal.js', {
        headers: { 'CF-Connecting-IP': '177.10.20.30', Cookie: 'sb=secret' },
      }), env);
      expect(sdk.status).toBe(200);
      expect(sdk.headers.get('Set-Cookie')).toBeNull();
      expect(seen[0].url).toBe('https://vertal-depin-gateway-production.up.railway.app/sdk/v1/vertal.js');
      const h = seen[0].init.headers as Headers;
      expect(h.get('Cookie')).toBeNull();
      expect(h.get('X-Forwarded-For')).toBe('177.10.20.30');
      expect(h.get('X-Vertal-Client-IP')).toBe('177.10.20.30');
      const ev = await worker.fetch(new Request('https://vertal.dev/vt/v1/pixel/events?app=vertal-dev', {
        method: 'POST', headers: { Origin: 'https://vertal.dev', 'Content-Type': 'text/plain' }, body: '{}',
      }), env);
      expect(ev.status).toBe(200);
      expect(seen[1].url).toBe('https://vertal-depin-gateway-production.up.railway.app/v1/pixel/events?app=vertal-dev');
      expect((seen[1].init.headers as Headers).get('Origin')).toBe('https://vertal.dev');
      expect((await worker.fetch(new Request('https://vertal.dev/vt/admin/depin'), env)).status).toBe(404);
      expect((await worker.fetch(new Request('https://vertal.dev/vt/v1/pixel/server', { method: 'POST', body: '{}' }), env)).status).toBe(404);
      expect(seen.length).toBe(2);
    } finally {
      globalThis.fetch = orig;
    }
  });
});
