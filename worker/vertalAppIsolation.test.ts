// @vitest-environment node
// Regression test: CSP reforçada dos apps publicados (/app/<id>) só com VERTAL_APP_ISOLATION_CSP. docs/VERTAL-APP-ISOLATION.md
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import worker, { FRAME_ANCESTORS } from './index';
import { isPublicAppPath, PUBLIC_APP_CSP, vertalAppIsolationCspEnabled } from './vertalAppIsolation';

const A = '11111111-2222-4333-8444-555555555555';
const assets = { fetch: async () => new Response('<html></html>', { headers: { 'Content-Type': 'text/html', 'Content-Security-Policy': FRAME_ANCESTORS } }) };
const get = (path: string, extra: Record<string, string> = {}) =>
  worker.fetch(new Request(`https://vertal.dev${path}`), { ASSETS: assets, ...extra } as never);

describe('CSP dos apps publicados (/app/<id>)', () => {
  it('casa só /app/<uuid> e /app/<uuid>/<slug>', () => {
    expect(isPublicAppPath(`/app/${A}`)).toBe(true);
    expect(isPublicAppPath(`/app/${A}/`)).toBe(true);
    expect(isPublicAppPath(`/app/${A}/meu-app`)).toBe(true);
    expect(isPublicAppPath('/app')).toBe(false);
    expect(isPublicAppPath(`/apps/${A}/`)).toBe(false);
    expect(isPublicAppPath('/app/nao-e-uuid')).toBe(false);
    expect(isPublicAppPath(`/app/${A}/a/b`)).toBe(false);
  });

  it('desligada (padrão) = header igual a antes', async () => {
    expect(vertalAppIsolationCspEnabled({})).toBe(false);
    const res = await get(`/app/${A}`);
    expect(res.headers.get('Content-Security-Policy')).toBe(FRAME_ANCESTORS);
  });

  it('ligada = mantém frame-ancestors do site e acrescenta object-src/base-uri/upgrade só em /app/<id>', async () => {
    const on = { VERTAL_APP_ISOLATION_CSP: 'true' };
    const res = await get(`/app/${A}/x`, on);
    expect(res.headers.get('Content-Security-Policy')).toBe(PUBLIC_APP_CSP);
    expect(PUBLIC_APP_CSP.startsWith(FRAME_ANCESTORS)).toBe(true);
    expect(PUBLIC_APP_CSP).toContain("object-src 'none'");
    expect(PUBLIC_APP_CSP).not.toMatch(/script-src|connect-src|default-src/); // não quebra CDNs/APIs dos apps
    const home = await get('/', on);
    expect(home.headers.get('Content-Security-Policy')).toBe(FRAME_ANCESTORS);
  });

  it('wrangler.jsonc começa desligado', () => {
    const w = readFileSync(fileURLToPath(new URL('../wrangler.jsonc', import.meta.url)), 'utf8');
    expect(w).toMatch(/"VERTAL_APP_ISOLATION_CSP": ""/);
  });
});
