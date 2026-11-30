import { describe, expect, it } from 'vitest';
import { handleVertalPixelConfig, vertalPixelConfig } from './vertalPixel';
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
});
