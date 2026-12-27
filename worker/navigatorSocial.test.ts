import { describe, expect, it } from 'vitest';
import { handleNavigator, NAVIGATOR_API_PREFIX, parseSocialInternalBody, type NavigatorEnv } from './navigatorRoutes';

// Posts automáticos "via navegador": rota interna creative-router → Worker (token interno + NAVIGATOR_SOCIAL=on).
const U = '5441b397-7be8-44fc-87e8-8057fdb79a0e';
const url = new URL(`https://vertal.dev${NAVIGATOR_API_PREFIX}/internal/social`);
const req = (body: unknown, token?: string) => new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { 'x-navigator-token': token } : {}) }, body: JSON.stringify(body) });

describe('parseSocialInternalBody', () => {
  it('aceita post e check válidos', () => {
    expect(parseSocialInternalBody({ userId: U, op: 'check', network: 'x' })).toEqual({ ok: true, data: { userId: U, op: 'check', network: 'x' } });
    const r = parseSocialInternalBody({ userId: U, op: 'post', network: 'facebook', text: ' Oi ', target: { pageUrl: 'https://www.facebook.com/vertal' }, dryRun: true });
    expect(r).toEqual({ ok: true, data: { userId: U, op: 'post', network: 'facebook', text: 'Oi', imageUrl: null, target: { pageUrl: 'https://www.facebook.com/vertal' }, dryRun: true } });
  });
  it('recusa usuário, rede, texto, foto e Página inválidos', () => {
    expect(parseSocialInternalBody({ userId: 'x', op: 'post', network: 'x', text: 'a' })).toEqual({ ok: false, detail: 'userId' });
    expect(parseSocialInternalBody({ userId: U, op: 'post', network: 'tiktok', text: 'a' })).toEqual({ ok: false, detail: 'network' });
    expect(parseSocialInternalBody({ userId: U, op: 'post', network: 'x', text: '' })).toEqual({ ok: false, detail: 'text' });
    expect(parseSocialInternalBody({ userId: U, op: 'post', network: 'x', text: 'a', imageUrl: 'http://10.0.0.1/a.jpg' })).toEqual({ ok: false, detail: 'imageUrl' });
    expect(parseSocialInternalBody({ userId: U, op: 'post', network: 'facebook', text: 'a', target: { pageUrl: 'https://evil.com/p' } })).toEqual({ ok: false, detail: 'target' });
    expect(parseSocialInternalBody({ userId: U, op: 'delete', network: 'x' })).toEqual({ ok: false, detail: 'op' });
  });
});

describe('rota interna /api/navigator/internal/social', () => {
  const base = { NAVIGATOR_INTERNAL_TOKEN: 'segredo-interno-com-32-caracteres!!' } as NavigatorEnv;
  it('desligada sem NAVIGATOR_SOCIAL=on (404), mesmo com token certo', async () => {
    const res = await handleNavigator(req({ userId: U, op: 'check', network: 'x' }, base.NAVIGATOR_INTERNAL_TOKEN), base, url);
    expect(res.status).toBe(404);
  });
  it('token errado ou ausente → 401 (nunca usa JWT de usuário)', async () => {
    const env = { ...base, NAVIGATOR_SOCIAL: 'on' } as NavigatorEnv;
    expect((await handleNavigator(req({ userId: U, op: 'check', network: 'x' }), env, url)).status).toBe(401);
    expect((await handleNavigator(req({ userId: U, op: 'check', network: 'x' }, 'outro-token-com-32-caracteres-xxxx'), env, url)).status).toBe(401);
  });
  it('sem E2B/Supabase configurados → 503 sem abrir navegador', async () => {
    const env = { ...base, NAVIGATOR_SOCIAL: 'on' } as NavigatorEnv;
    const res = await handleNavigator(req({ userId: U, op: 'check', network: 'x' }, base.NAVIGATOR_INTERNAL_TOKEN), env, url);
    expect(res.status).toBe(503);
  });
  it('corpo inválido → 400', async () => {
    const env = { ...base, NAVIGATOR_SOCIAL: 'on', E2B_API_KEY: 'k', SUPABASE_SECRET_KEY: 's', NAVIGATOR_ENC_KEY: 'MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=' } as NavigatorEnv;
    const res = await handleNavigator(req({ userId: U, op: 'post', network: 'x', text: '' }, base.NAVIGATOR_INTERNAL_TOKEN), env, url);
    expect(res.status).toBe(400);
  });
});
