// @vitest-environment node
// Vertal Apps · "Instalar como app": rotas do Worker (worker/vertalAppsRoutes.ts). docs/VERTAL-APPS-INSTALAR.md
import { inflateSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker, { type Env } from './index';
import {
  appColor,
  appInitials,
  buildManifest,
  cleanAppName,
  encodePng,
  handleVertalApps,
  iconPixels,
  isVertalAppPage,
  serviceWorkerSource,
  signTicket,
  verifyTicket,
  vertalAppsEnabled,
  vertalAppsUserAllowed,
  VERTAL_APPS_OWNER_IDS,
  VERTAL_APPS_TICKET_TTL_S,
  type VertalAppsEnv,
} from './vertalAppsRoutes';

const A = '11111111-2222-4333-8444-555555555555';
const B = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const OWNER = VERTAL_APPS_OWNER_IDS[0];
const ON: VertalAppsEnv = {
  VERTAL_APPS_INSTALL_ENABLED: 'true',
  SUPABASE_URL: 'https://proj.supabase.co',
  SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x',
  SUPABASE_SECRET_KEY: 'sb_secret_x',
};
const req = (path: string, init?: RequestInit) => new Request(`https://vertal.dev${path}`, init);
const call = (path: string, env: VertalAppsEnv = ON, init?: RequestInit) => handleVertalApps(req(path, init), env, new URL(`https://vertal.dev${path}`));

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Vertal Apps · flag', () => {
  it('desligado por padrão: nenhuma rota responde (o Worker segue como antes)', async () => {
    expect(vertalAppsEnabled({})).toBe(false);
    expect(await call(`/apps/${A}/manifest.webmanifest`, {})).toBeNull();
    expect(await call('/apps/api/ticket', {}, { method: 'POST' })).toBeNull();
  });

  it('allowlist vazia = só a conta do Laércio; "*" = todos', () => {
    expect(vertalAppsUserAllowed({}, OWNER)).toBe(true);
    expect(vertalAppsUserAllowed({}, 'someone-else')).toBe(false);
    expect(vertalAppsUserAllowed({ VERTAL_APPS_INSTALL_USER_IDS: '*' }, 'someone-else')).toBe(true);
    expect(vertalAppsUserAllowed({}, null)).toBe(false);
  });

  it('a página /apps/<id>/ não é respondida aqui (cai no index.html do site)', async () => {
    expect(await call(`/apps/${A}/`)).toBeNull();
    expect(await call('/apps/')).toBeNull();
    expect(await call(`/apps/${A}/qualquer-coisa.js`)).toBeNull();
    expect(await call('/apps/nao-e-uuid/manifest.webmanifest')).toBeNull();
  });
});

describe('Vertal Apps · manifesto por app', () => {
  it('escopo, id e start_url únicos por app (vários apps instalados lado a lado)', () => {
    const a = buildManifest(A, new URLSearchParams('n=Controle de Gastos&v=abc123'));
    const b = buildManifest(B, new URLSearchParams('n=Agenda&v=1'));
    expect(a.scope).toBe(`/apps/${A}/`);
    expect(a.id).toBe(`/apps/${A}/`);
    expect(String(a.start_url).startsWith(`/apps/${A}/`)).toBe(true);
    expect(a.display).toBe('standalone');
    expect(a.name).toBe('Controle de Gastos');
    expect(b.scope).not.toBe(a.scope);
    const icons = a.icons as Array<{ sizes: string; purpose: string; type: string }>;
    expect(icons.some((i) => i.sizes === '192x192' && i.type === 'image/png')).toBe(true);
    expect(icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true);
    expect((a.share_target as { action: string }).action).toBe(`/apps/${A}/`);
  });

  it('nome e cor vindos da URL são limpos', () => {
    const m = buildManifest(A, new URLSearchParams('n=<script>alert(1)</script>&c=red'));
    expect(String(m.name)).not.toMatch(/[<>]/);
    expect(String(m.theme_color)).toMatch(/^#[0-9A-F]{6}$/);
    expect(cleanAppName('   ')).toBe('App');
    expect(cleanAppName('x'.repeat(80)).length).toBeLessThanOrEqual(40);
  });

  it('rota do manifesto devolve JSON de manifesto', async () => {
    const r = await call(`/apps/${A}/manifest.webmanifest?n=Agenda&v=9`);
    expect(r?.status).toBe(200);
    expect(r?.headers.get('Content-Type')).toContain('manifest+json');
    const j = (await r!.json()) as { scope: string };
    expect(j.scope).toBe(`/apps/${A}/`);
  });
});

describe('Vertal Apps · ícone', () => {
  it('PNG válido no tamanho pedido (192 e 512)', async () => {
    for (const size of [192, 512]) {
      const png = await encodePng(size, iconPixels(size, '#1F3A5F', 'CG', false));
      expect([...png.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
      const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
      expect(view.getUint32(16)).toBe(size);
      expect(view.getUint32(20)).toBe(size);
      const idatLen = view.getUint32(33);
      const raw = inflateSync(Buffer.from(png.slice(41, 41 + idatLen)));
      expect(raw.length).toBe(size * (size * 4 + 1));
    }
  });

  it('maskable é fundo cheio; o normal tem cantos transparentes; há pixels brancos (letras)', () => {
    const plain = iconPixels(64, '#1F3A5F', 'A', false);
    const mask = iconPixels(64, '#1F3A5F', 'A', true);
    expect(plain[3]).toBe(0);
    expect(mask[3]).toBe(255);
    let white = 0;
    for (let i = 0; i < mask.length; i += 4) if (mask[i] === 255 && mask[i + 1] === 255 && mask[i + 2] === 255) white++;
    expect(white).toBeGreaterThan(0);
  });

  it('rotas do ícone respondem PNG e SVG', async () => {
    const r = await call(`/apps/${A}/icon-192.png?n=Agenda`);
    expect(r?.headers.get('Content-Type')).toBe('image/png');
    const svg = await call(`/apps/${A}/icon.svg?n=Agenda`);
    expect(await svg!.text()).toContain('>AG<');
  });

  it('iniciais e cor estáveis', () => {
    expect(appInitials('Controle de Gastos')).toBe('CG');
    expect(appInitials('ação')).toBe('AC');
    expect(appInitials('!!!')).toBe('V');
    expect(appColor(null, 'Agenda')).toBe(appColor(undefined, 'Agenda'));
  });
});

describe('Vertal Apps · service worker por app', () => {
  it('escopo do app, cache com a versão (versão nova troca o cache) e notificação abre o app', async () => {
    const src = serviceWorkerSource(A, 'v42');
    expect(src).toContain(`"${A}"`);
    expect(src).toContain('"v42"');
    expect(src).toContain('notificationclick');
    expect(src).toContain('skipWaiting');
    expect(() => new Function(src)).not.toThrow();
    const r = await call(`/apps/${A}/sw.js?v=v42`);
    expect(r?.headers.get('Content-Type')).toContain('javascript');
    expect(r?.headers.get('Cache-Control')).toBe('no-cache');
  });
});

describe('Vertal Apps · ticket do QR code', () => {
  it('assina e confere; expira; adulterado não passa; sem segredo não assina', async () => {
    const t = await signTicket(ON, A, OWNER, 1000);
    expect(t).toBeTruthy();
    expect(await verifyTicket(ON, t, 1000 + 60)).toEqual({ p: A, u: OWNER });
    expect(await verifyTicket(ON, t, 1000 + VERTAL_APPS_TICKET_TTL_S + 1)).toBeNull();
    const [body, sig] = t!.split('.');
    expect(await verifyTicket(ON, `${body}x.${sig}`, 1001)).toBeNull();
    expect(await verifyTicket({ ...ON, SUPABASE_SECRET_KEY: 'outra' }, t, 1001)).toBeNull();
    expect(await signTicket({}, A, OWNER)).toBeNull();
    expect(await verifyTicket(ON, 'lixo', 1001)).toBeNull();
  });

  it('POST /apps/api/ticket: sem login 401; fora da allowlist 403; dono recebe ticket que libera o código', async () => {
    expect((await call('/apps/api/ticket', ON, { method: 'POST' }))?.status).toBe(401);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const u = String(input);
        if (u.includes('/auth/v1/user')) return new Response(JSON.stringify({ id: OWNER }), { status: 200 });
        if (u.includes('/rest/v1/projects')) return new Response(JSON.stringify([{ id: A, user_id: OWNER, title: 'T', generated_code: '<p>x</p>', updated_at: 'now' }]), { status: 200 });
        return new Response('[]', { status: 200 });
      }),
    );
    const ok = await call('/apps/api/ticket', ON, { method: 'POST', headers: { Authorization: 'Bearer tok', 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId: A }) });
    expect(ok?.status).toBe(200);
    const { ticket } = (await ok!.json()) as { ticket: string };
    const denied = await call('/apps/api/ticket', { ...ON, VERTAL_APPS_INSTALL_USER_IDS: 'other-id' }, { method: 'POST', headers: { Authorization: 'Bearer tok' }, body: JSON.stringify({ projectId: A }) });
    expect(denied?.status).toBe(403);
    const code = await call(`/apps/api/code?t=${encodeURIComponent(ticket)}`);
    expect(code?.status).toBe(200);
    const j = (await code!.json()) as { projectId: string; generatedCode: string };
    expect(j.projectId).toBe(A);
    expect(j.generatedCode).toBe('<p>x</p>');
  });

  it('GET /apps/api/code com ticket inválido = 401', async () => {
    expect((await call('/apps/api/code?t=abc'))?.status).toBe(401);
  });
});

describe('Vertal Apps · Worker (index.ts)', () => {
  const assets = { fetch: vi.fn(async () => new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } })) };
  const base = { ASSETS: assets, BROWSER: { fetch: (async () => new Response('')) as typeof fetch } } as unknown as Env;

  it('desligado: /apps/<id>/manifest cai nos assets (como antes) e a página mantém a Permissions-Policy do site', async () => {
    const r = await worker.fetch(req(`/apps/${A}/manifest.webmanifest`), base);
    expect(await r.text()).toBe('<html></html>');
    const page = await worker.fetch(req(`/apps/${A}/`), base);
    expect(page.headers.get('Permissions-Policy')).toContain('camera=()');
  });

  it('ligado: manifesto vem do Worker e a página do app delega câmera só ao iframe que o dono liberar', async () => {
    const env = { ...base, ...ON } as unknown as Env;
    const r = await worker.fetch(req(`/apps/${A}/manifest.webmanifest?n=Agenda`), env);
    expect(r.headers.get('Content-Type')).toContain('manifest+json');
    const page = await worker.fetch(req(`/apps/${A}/`), env);
    expect(page.headers.get('Permissions-Policy')).toContain('camera=*');
    expect(page.headers.get('X-Robots-Tag')).toBe('noindex');
    const other = await worker.fetch(req('/pricing'), env);
    expect(other.headers.get('Permissions-Policy')).toContain('camera=()');
    expect(isVertalAppPage('/apps')).toBe(true);
    expect(isVertalAppPage('/application')).toBe(false);
  });
});
