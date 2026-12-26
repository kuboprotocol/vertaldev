// Vertal Provisionamento (docs/PROVISIONING-ACTIONS.md): flag, validação, token do cartão, chamadas aos
// serviços (fetch falso) e a camada do servidor com um banco falso. Regra que mais importa aqui:
// o valor do segredo criado NUNCA aparece na resposta, no texto do chat nem na auditoria.
import { describe, expect, it, vi } from 'vitest';
import {
  canonicalJson, describeProvision, looksLikeSecret, parseProvisionAgentAction, parseProvisionParams,
  pickCredentialKeys, provisioningAllowed, provisioningConfig, signConfirmToken, verifyConfirmToken,
  wantsProvisioning, type ProvisionParams,
} from '../../supabase/functions/_shared/provisioning/core';
import { runProvider, type Fetch } from '../../supabase/functions/_shared/provisioning/providers';
import { provisionCatalog, provisionCheck, provisionExecute, provisionPrepare, type ProvisionDeps } from '../../supabase/functions/_shared/provisioning/server';
import { runProvision } from '@/lib/provisioning/runProvision';
import { maskSecret } from '../../supabase/functions/_shared/kuboSecretsCore';

const LAERCIO = '5441b397-7be8-44fc-87e8-8057fdb79a0e';
const OTHER = '11111111-2222-3333-4444-555555555555';
const SIGN = 'test-signing-secret';
const ok = <T,>(r: { ok: boolean; data?: T; error?: string }): T => { if (!r.ok) throw new Error(r.error); return r.data as T; };
const P = (raw: Record<string, unknown>) => ok<ProvisionParams>(parseProvisionParams(raw) as never);

// ─── flag ────────────────────────────────────────────────────────────────
describe('provisioning flag', () => {
  it('padrão: só a conta do Laércio', () => {
    const cfg = provisioningConfig({});
    expect(provisioningAllowed(cfg, LAERCIO)).toBe(true);
    expect(provisioningAllowed(cfg, OTHER)).toBe(false);
    expect(provisioningAllowed(cfg, null)).toBe(false);
  });
  it('"false" desliga para todos (interruptor), inclusive dentro do VERTAL_GPU_CONFIG', () => {
    expect(provisioningAllowed(provisioningConfig({ VERTAL_PROVISIONING_ENABLED: 'false' }), LAERCIO)).toBe(false);
    expect(provisioningAllowed(provisioningConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_PROVISIONING_ENABLED: 'off' }) }), LAERCIO)).toBe(false);
  });
  it('"*" abre para todos; lista troca o padrão; ACTIONS limita ações', () => {
    expect(provisioningAllowed(provisioningConfig({ VERTAL_PROVISIONING_USER_IDS: '*' }), OTHER)).toBe(true);
    const only = provisioningConfig({ VERTAL_PROVISIONING_USER_IDS: OTHER });
    expect(provisioningAllowed(only, OTHER)).toBe(true);
    expect(provisioningAllowed(only, LAERCIO)).toBe(false);
    const acts = provisioningConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_PROVISIONING_ACTIONS: ['gitmoon_webhook'] }) });
    expect(provisioningAllowed(acts, LAERCIO, 'gitmoon_webhook')).toBe(true);
    expect(provisioningAllowed(acts, LAERCIO, 'cloudflare_token')).toBe(false);
  });
  it('wantsProvisioning só liga o prompt quando a conversa fala do assunto', () => {
    expect(wantsProvisioning(['crie um webhook de push no gitmoon'])).toBe(true);
    expect(wantsProvisioning(['me conta uma piada'])).toBe(false);
  });
});

// ─── validação ───────────────────────────────────────────────────────────
describe('parseProvisionParams', () => {
  it('gitmoon_key: sempre repo:read, nunca admin, validade fixa (padrão sem validade), save_as não pode ser a credencial', () => {
    const p = P({ action: 'gitmoon_key', repo: 'vertal-dev', scopes: ['statuses'] });
    expect(p).toMatchObject({ scopes: ['repo:read', 'statuses'], expires_days: 0, save_as: 'GITMOON_API_KEY' });
    for (const never of [0, '0', 'never', 'nunca', 'sem validade', null]) {
      expect(P({ action: 'gitmoon_key', repo: 'x1', expires_days: never }).expires_days, String(never)).toBe(0);
    }
    expect(P({ action: 'gitmoon_key', repo: 'x1', expires_days: 90 }).expires_days).toBe(90);
    expect(parseProvisionParams({ action: 'gitmoon_key', repo: 'x1', expires_days: 45 }).ok).toBe(false);
    expect(parseProvisionParams({ action: 'gitmoon_key', repo: 'x1', expires_days: -1 }).ok).toBe(false);
    expect(parseProvisionParams({ action: 'gitmoon_key', repo: 'x1', scopes: ['admin'] }).ok).toBe(false);
    expect(parseProvisionParams({ action: 'gitmoon_key', repo: 'x1', expires_days: 1000 }).ok).toBe(false);
    expect(parseProvisionParams({ action: 'gitmoon_key', repo: 'x1', save_as: 'GITMOON_ADMIN_TOKEN' }).ok).toBe(false);
  });
  it('gitmoon_webhook: só https público', () => {
    expect(P({ action: 'gitmoon_webhook', repo: 'vertal-dev', url: 'https://hooks.example.com/x' })).toMatchObject({ events: ['push'] });
    for (const url of ['http://example.com', 'https://localhost/x', 'https://10.0.0.1/x', 'https://192.168.1.2/a', 'https://user:pw@example.com', 'https://intranet/x']) {
      expect(parseProvisionParams({ action: 'gitmoon_webhook', repo: 'vertal-dev', url }).ok, url).toBe(false);
    }
  });
  it('cloudflare_token: recusa permissões que criam tokens ou mexem na conta', () => {
    expect(P({ action: 'cloudflare_token', permissions: ['Workers Scripts Write', 'Account Settings Read'] })).toMatchObject({ save_as: 'CLOUDFLARE_API_TOKEN', expires_days: 0 });
    expect(P({ action: 'cloudflare_token', permissions: ['Workers Scripts Write'], expires_days: 'never' }).expires_days).toBe(0);
    expect(P({ action: 'cloudflare_token', permissions: ['Workers Scripts Write'], expires_days: 30 }).expires_days).toBe(30);
    expect(parseProvisionParams({ action: 'cloudflare_token', permissions: ['Workers Scripts Write'], expires_days: 366 }).ok).toBe(false);
    expect(parseProvisionParams({ action: 'cloudflare_token', permissions: ['API Tokens Write'] }).ok).toBe(false);
    expect(parseProvisionParams({ action: 'cloudflare_token', permissions: ['Account API Tokens Write'] }).ok).toBe(false);
    expect(parseProvisionParams({ action: 'cloudflare_token', permissions: ['Workers Scripts Write'], save_as: 'CLOUDFLARE_TOKEN_CREATOR' }).ok).toBe(false);
  });
  it('railway_variables: segredo literal é recusado (tem que vir do Cofre)', () => {
    const ids = { project_id: '8aa3939d-0000-4000-8000-000000000001', environment_id: '8aa3939d-0000-4000-8000-000000000002', service_id: '8aa3939d-0000-4000-8000-000000000003' };
    expect(P({ action: 'railway_variables', ...ids, variables: [{ name: 'NODE_ENV', value: 'production' }, { name: 'GITMOON_API_KEY', from_cofre: 'gitmoon_api_key' }] })).toMatchObject({
      variables: [{ name: 'GITMOON_API_KEY', from_cofre: 'GITMOON_API_KEY' }, { name: 'NODE_ENV', value: 'production' }],
    });
    expect(parseProvisionParams({ action: 'railway_variables', ...ids, variables: [{ name: 'API_TOKEN', value: 'abc' }] }).ok).toBe(false);
    expect(parseProvisionParams({ action: 'railway_variables', ...ids, variables: [{ name: 'FOO', value: ['sk', 'live', '123456'].join('_') }] }).ok).toBe(false);
    expect(parseProvisionParams({ action: 'railway_variables', ...ids, project_id: 'nope', variables: [{ name: 'A', value: 'b' }] }).ok).toBe(false);
    expect(looksLikeSecret('PUBLIC_URL', 'https://example.com')).toBe(false);
  });
  it('supabase_readonly_db: papéis reservados e schemas internos são recusados', () => {
    expect(P({ action: 'supabase_readonly_db', project_ref: 'sccizjlpwezsgaxkclot' })).toMatchObject({ role: 'vertal_readonly', schemas: ['public'], conn_limit: 5 });
    for (const role of ['postgres', 'service_role', 'authenticator', 'supabase_admin', 'pg_monitor', 'x"; drop']) {
      expect(parseProvisionParams({ action: 'supabase_readonly_db', project_ref: 'sccizjlpwezsgaxkclot', role }).ok, role).toBe(false);
    }
    expect(parseProvisionParams({ action: 'supabase_readonly_db', project_ref: 'sccizjlpwezsgaxkclot', schemas: ['auth'] }).ok).toBe(false);
    expect(parseProvisionParams({ action: 'supabase_readonly_db', project_ref: 'sccizjlpwezsgaxkclot', schemas: ['vault'] }).ok).toBe(false);
  });
  it('ação do modelo: descarta token/segredo que o modelo inventar', () => {
    const a = parseProvisionAgentAction({ tool: 'provision', params: { action: 'gitmoon_webhook', repo: 'r', token: 'x', confirmToken: 'y', password: 'z' } });
    expect(a).toEqual({ tool: 'provision', params: { action: 'gitmoon_webhook', repo: 'r' } });
    expect(parseProvisionAgentAction({ tool: 'provision', params: { action: 'delete_everything' } })).toBeNull();
  });
  it('credenciais: a primeira variável do grupo que existir no Cofre', () => {
    expect(pickCredentialKeys('cloudflare_token', ['CLOUDFLARE_ACCOUNT_ID'])).toEqual({ picked: ['CLOUDFLARE_ACCOUNT_ID'], missing: [['CLOUDFLARE_TOKEN_CREATOR']] });
    expect(pickCredentialKeys('gitmoon_webhook', ['GITMOON_TOKEN', 'GITMOON_API_KEY']).picked).toEqual(['GITMOON_TOKEN']);
  });
  it('cartão diz quando substitui um valor do Cofre', () => {
    const p = P({ action: 'gitmoon_webhook', repo: 'vertal-dev', url: 'https://a.example.com/h' });
    expect(describeProvision(p, { credentialKeys: ['GITMOON_TOKEN'], overwrites: true })).toContain('SUBSTITUI');
  });
});

// ─── token do cartão ─────────────────────────────────────────────────────
describe('token de confirmação', () => {
  const p = P({ action: 'gitmoon_webhook', repo: 'vertal-dev', url: 'https://a.example.com/h' });
  it('vale para o mesmo usuário e os mesmos parâmetros', async () => {
    const { token } = await signConfirmToken(SIGN, LAERCIO, p, 1000);
    expect((await verifyConfirmToken(SIGN, token, LAERCIO, p, 1100)).ok).toBe(true);
  });
  it('recusa outro usuário, parâmetro trocado, vencido e assinatura falsa', async () => {
    const { token } = await signConfirmToken(SIGN, LAERCIO, p, 1000);
    expect(await verifyConfirmToken(SIGN, token, OTHER, p, 1100)).toEqual({ ok: false, error: 'mismatch' });
    const other = { ...p, url: 'https://evil.example.com/h' } as ProvisionParams;
    expect(await verifyConfirmToken(SIGN, token, LAERCIO, other, 1100)).toEqual({ ok: false, error: 'mismatch' });
    expect(await verifyConfirmToken(SIGN, token, LAERCIO, p, 1000 + 301)).toEqual({ ok: false, error: 'expired' });
    expect(await verifyConfirmToken('another-secret', token, LAERCIO, p, 1100)).toEqual({ ok: false, error: 'bad_token' });
    expect(await verifyConfirmToken(SIGN, `${token}x`, LAERCIO, p, 1100)).toEqual({ ok: false, error: 'bad_token' });
  });
  it('JSON canônico ignora a ordem das chaves', () => {
    expect(canonicalJson({ b: 1, a: [2, { d: 1, c: 0 }] })).toBe(canonicalJson({ a: [2, { c: 0, d: 1 }], b: 1 }));
  });
});

// ─── serviços (fetch falso) ──────────────────────────────────────────────
type Call = { url: string; init?: RequestInit };
function fakeFetch(routes: Array<[RegExp, (c: Call) => { status?: number; body: unknown }]>): { fetch: Fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: Fetch = async (url, init) => {
    const c = { url, init };
    calls.push(c);
    const m = routes.find(([re]) => re.test(`${init?.method ?? 'GET'} ${url}`));
    const r = m ? m[1](c) : { status: 404, body: { error: 'no route' } };
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
  };
  return { fetch, calls };
}
const bodyOf = (c: Call) => JSON.parse(String(c.init?.body ?? '{}'));
const hex = (n: number) => 'ab'.repeat(n);

describe('runProvider', () => {
  it('gitmoon_webhook: cria com segredo novo e devolve o segredo só em secret.value', async () => {
    const f = fakeFetch([[/POST .*\/repos\/vertal-dev\/hooks$/, () => ({ status: 201, body: { webhook: { id: 'hook-1', active: true } } })]]);
    const out = await runProvider({ params: P({ action: 'gitmoon_webhook', repo: 'vertal-dev', url: 'https://a.example.com/h' }), creds: { GITMOON_TOKEN: 'gitmoon_admin' }, cofre: {}, fetch: f.fetch, randomHex: hex });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.secret?.value).toBe(hex(32));
    expect(JSON.stringify(out.info)).not.toContain(hex(32));
    expect(bodyOf(f.calls[0])).toMatchObject({ url: 'https://a.example.com/h', events: ['push'], secret: hex(32) });
    expect((f.calls[0].init?.headers as Record<string, string>).Authorization).toBe('Bearer gitmoon_admin');
  });
  it('gitmoon_key: GitMoon sem a ferramenta → provider_unsupported (nada é salvo)', async () => {
    const f = fakeFetch([[/POST .*\/user\/keys$/, () => ({ status: 404, body: { error: { code: 'not_found', message: 'Unknown route. See https://gitmoon.dev/openapi.json' } } })]]);
    const out = await runProvider({ params: P({ action: 'gitmoon_key', repo: 'vertal-dev', scopes: ['statuses'] }), creds: { GITMOON_ADMIN_TOKEN: 't' }, cofre: {}, fetch: f.fetch });
    expect(out).toMatchObject({ ok: false, code: 'provider_unsupported' });
  });
  it('gitmoon_key: POST /user/keys com escopos/repo/validade e guarda a chave', async () => {
    const f = fakeFetch([[/POST .*\/api\/v1\/user\/keys$/, () => ({ status: 201, body: { created: true, key: `gitmoon_${'c'.repeat(64)}`, apiKey: { id: 'k1', expiresAt: '2027-03-18' } } })]]);
    const out = await runProvider({ params: P({ action: 'gitmoon_key', repo: 'kuboprotocol/vertal-dev', scopes: ['statuses'], expires_days: 90 }), creds: { GITMOON_ADMIN_TOKEN: 't' }, cofre: {}, fetch: f.fetch });
    expect(bodyOf(f.calls[0])).toEqual({ name: 'Vertal · kuboprotocol/vertal-dev', scopes: ['repo:read', 'statuses'], repositories: ['vertal-dev'], expiresInDays: 90 });
    expect(out).toMatchObject({ ok: true, info: { key_id: 'k1' }, secret: { env_key: 'GITMOON_API_KEY' } });
  });
  it('gitmoon_key: limite do plano, falta keys:write, escalada e repo inexistente viram códigos claros', async () => {
    const run = async (status: number, code: string) => {
      const f = fakeFetch([[/POST .*\/user\/keys$/, () => ({ status, body: { error: { code, message: code } } })]]);
      return runProvider({ params: P({ action: 'gitmoon_key', repo: 'vertal-dev', scopes: ['statuses'] }), creds: { GITMOON_ADMIN_TOKEN: 't' }, cofre: {}, fetch: f.fetch });
    };
    expect(await run(403, 'plan_limit')).toMatchObject({ ok: false, code: 'provider_plan_limit' });
    expect(await run(403, 'insufficient_scope')).toMatchObject({ ok: false, code: 'provider_missing_scope' });
    expect(await run(403, 'oauth_not_allowed')).toMatchObject({ ok: false, code: 'provider_missing_scope' });
    expect(await run(403, 'scope_escalation')).toMatchObject({ ok: false, code: 'provider_escalation' });
    expect(await run(404, 'repository_not_found')).toMatchObject({ ok: false, code: 'provider_not_found' });
  });
  it('cloudflare_token: resolve permissões por nome, conta da Cofre, cai para /user se precisar', async () => {
    const acct = 'a'.repeat(32);
    const f = fakeFetch([
      [/GET .*\/accounts\/a+\/tokens\/permission_groups/, () => ({ status: 403, body: { success: false } })],
      [/GET .*\/user\/tokens\/permission_groups/, () => ({ body: { success: true, result: [{ id: 'pg-w', name: 'Workers Scripts Write', scopes: ['com.cloudflare.api.account'] }, { id: 'pg-z', name: 'Zone Read', scopes: ['com.cloudflare.api.account.zone'] }] } })],
      [/POST .*\/user\/tokens$/, () => ({ body: { success: true, result: { id: 'tok-1', value: 'cf_'.padEnd(40, 'x') } } })],
    ]);
    const out = await runProvider({ params: P({ action: 'cloudflare_token', permissions: ['workers scripts write', 'Zone Read'], expires_days: 30 }), creds: { CLOUDFLARE_TOKEN_CREATOR: 'creator', CLOUDFLARE_ACCOUNT_ID: acct }, cofre: {}, fetch: f.fetch, now: () => new Date('2026-12-18T05:00:00Z') });
    expect(out).toMatchObject({ ok: true, info: { token_id: 'tok-1', owner: 'user', expires_on: '2027-01-17T05:00:00Z' } });
    const sent = bodyOf(f.calls[2]);
    expect(sent.policies).toEqual([
      { effect: 'allow', resources: { [`com.cloudflare.api.account.${acct}`]: '*' }, permission_groups: [{ id: 'pg-w' }] },
      { effect: 'allow', resources: { [`com.cloudflare.api.account.${acct}`]: { 'com.cloudflare.api.account.zone.*': '*' } }, permission_groups: [{ id: 'pg-z' }] },
    ]);
  });
  it('sem validade: GitMoon recebe expiresInDays 0, Cloudflare não recebe expires_on, cartão diz "sem validade"', async () => {
    const g = fakeFetch([[/POST .*\/user\/keys$/, () => ({ status: 201, body: { created: true, key: `gitmoon_${'d'.repeat(64)}`, apiKey: { id: 'k2', expiresAt: null } } })]]);
    const gp = P({ action: 'gitmoon_key', repo: 'vertal-dev', scopes: ['statuses'] });
    const go = await runProvider({ params: gp, creds: { GITMOON_ADMIN_TOKEN: 't' }, cofre: {}, fetch: g.fetch });
    expect(bodyOf(g.calls[0]).expiresInDays).toBe(0);
    expect(go).toMatchObject({ ok: true, info: { expires_at: null } });
    expect(go.ok && go.secret?.description).toContain('sem validade');
    expect(describeProvision(gp, { credentialKeys: ['GITMOON_ADMIN_TOKEN'], overwrites: false })).toContain('validade: sem validade');
    const c = fakeFetch([
      [/GET .*\/permission_groups/, () => ({ body: { success: true, result: [{ id: 'pg-w', name: 'Workers Scripts Write', scopes: ['com.cloudflare.api.account'] }] } })],
      [/POST .*\/tokens$/, () => ({ body: { success: true, result: { id: 'tok-2', value: 'cf_'.padEnd(40, 'y') } } })],
    ]);
    const cp = P({ action: 'cloudflare_token', permissions: ['Workers Scripts Write'] });
    const co = await runProvider({ params: cp, creds: { CLOUDFLARE_TOKEN_CREATOR: 'c', CLOUDFLARE_ACCOUNT_ID: 'e'.repeat(32) }, cofre: {}, fetch: c.fetch });
    expect('expires_on' in bodyOf(c.calls[1])).toBe(false);
    expect(co).toMatchObject({ ok: true, info: { expires_on: null } });
    expect(co.ok && co.secret?.description).toContain('sem validade');
    expect(describeProvision(cp, { credentialKeys: ['CLOUDFLARE_TOKEN_CREATOR'], overwrites: false })).toContain('validade: sem validade');
  });
  it('escalada de validade do GitMoon (chave do Cofre vence) vira provider_escalation', async () => {
    const f = fakeFetch([[/POST .*\/user\/keys$/, () => ({ status: 403, body: { error: { code: 'expiry_escalation', message: 'This key expires' } } })]]);
    const out = await runProvider({ params: P({ action: 'gitmoon_key', repo: 'vertal-dev' }), creds: { GITMOON_ADMIN_TOKEN: 't' }, cofre: {}, fetch: f.fetch });
    expect(out).toMatchObject({ ok: false, code: 'provider_escalation' });
  });
  it('cloudflare_token: permissão inexistente não cria nada', async () => {
    const f = fakeFetch([[/permission_groups/, () => ({ body: { success: true, result: [] } })]]);
    const out = await runProvider({ params: P({ action: 'cloudflare_token', permissions: ['Workers Scripts Write'] }), creds: { CLOUDFLARE_TOKEN_CREATOR: 'c', CLOUDFLARE_ACCOUNT_ID: 'b'.repeat(32) }, cofre: {}, fetch: f.fetch });
    expect(out).toMatchObject({ ok: false, code: 'unknown_permission' });
    expect(f.calls.some((c) => c.init?.method === 'POST')).toBe(false);
  });
  it('railway_variables: valor do Cofre vai direto; token de projeto usa Project-Access-Token', async () => {
    const f = fakeFetch([[/POST .*graphql/, () => ({ body: { data: { variableCollectionUpsert: true } } })]]);
    const params = P({ action: 'railway_variables', project_id: '8aa3939d-0000-4000-8000-000000000001', environment_id: '8aa3939d-0000-4000-8000-000000000002', service_id: '8aa3939d-0000-4000-8000-000000000003', variables: [{ name: 'GITMOON_API_KEY', from_cofre: 'GITMOON_API_KEY' }, { name: 'NODE_ENV', value: 'production' }], skip_deploys: true });
    const out = await runProvider({ params, creds: { RAILWAY_PROJECT_TOKEN: 'ptok' }, cofre: { GITMOON_API_KEY: 'gitmoon_secret_value' }, fetch: f.fetch });
    expect(out).toMatchObject({ ok: true, info: { names: ['GITMOON_API_KEY', 'NODE_ENV'], redeploy: false } });
    expect(JSON.stringify(out)).not.toContain('gitmoon_secret_value');
    expect((f.calls[0].init?.headers as Record<string, string>)['Project-Access-Token']).toBe('ptok');
    expect(bodyOf(f.calls[0]).variables.input).toMatchObject({ variables: { GITMOON_API_KEY: 'gitmoon_secret_value', NODE_ENV: 'production' }, replace: false, skipDeploys: true });
  });
  it('railway_variables: erro GraphQL "Not Authorized" vira provider_unauthorized', async () => {
    const f = fakeFetch([[/graphql/, () => ({ body: { errors: [{ message: 'Not Authorized' }] } })]]);
    const params = P({ action: 'railway_variables', project_id: '8aa3939d-0000-4000-8000-000000000001', environment_id: '8aa3939d-0000-4000-8000-000000000002', service_id: '8aa3939d-0000-4000-8000-000000000003', variables: [{ name: 'A', value: 'b' }] });
    expect(await runProvider({ params, creds: { RAILWAY_API_TOKEN: 't' }, cofre: {}, fetch: f.fetch })).toMatchObject({ ok: false, code: 'provider_unauthorized' });
  });
  const supa = (roleRow: unknown[]) => fakeFetch([
    [/GET .*config\/database\/pooler/, () => ({ body: [{ database_type: 'PRIMARY', db_host: 'aws-0-us-east-2.pooler.supabase.com', db_port: 6543, pool_mode: 'transaction' }] })],
    [/POST .*database\/query/, (c) => ({ status: 201, body: /from pg_roles/.test(bodyOf(c).query) ? roleRow : [] })],
  ]);
  it('supabase_readonly_db: cria papel somente leitura e monta a URL do session pooler', async () => {
    const f = supa([]);
    const out = await runProvider({ params: P({ action: 'supabase_readonly_db', project_ref: 'sccizjlpwezsgaxkclot', role: 'app_ro', schemas: ['public'] }), creds: { SUPABASE_ACCESS_TOKEN: 'sbp_x' }, cofre: {}, fetch: f.fetch, randomHex: hex });
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.secret?.value).toBe(`postgresql://app_ro.sccizjlpwezsgaxkclot:${hex(24)}@aws-0-us-east-2.pooler.supabase.com:5432/postgres?sslmode=require`);
    const sql = bodyOf(f.calls[2]).query as string;
    expect(sql).toContain('create role "app_ro" with login');
    expect(sql).toContain('default_transaction_read_only = on');
    expect(sql).toContain('grant select on all tables in schema "public" to "app_ro"');
    expect(sql).not.toMatch(/grant (insert|update|delete|all)/i);
    expect(JSON.stringify(out.info)).not.toContain(hex(24));
  });
  it('supabase_readonly_db: papel existente pede rotate; papel que não é nosso nunca é tocado', async () => {
    const base = { project_ref: 'sccizjlpwezsgaxkclot', role: 'app_ro' };
    expect(await runProvider({ params: P({ action: 'supabase_readonly_db', ...base }), creds: { SUPABASE_ACCESS_TOKEN: 't' }, cofre: {}, fetch: supa([{ rolname: 'app_ro', rolsuper: false, note: 'vertal-provisioned read-only' }]).fetch })).toMatchObject({ ok: false, code: 'role_exists' });
    const f = supa([{ rolname: 'app_ro', rolsuper: false, note: 'made by hand' }]);
    expect(await runProvider({ params: P({ action: 'supabase_readonly_db', ...base, rotate: true }), creds: { SUPABASE_ACCESS_TOKEN: 't' }, cofre: {}, fetch: f.fetch })).toMatchObject({ ok: false, code: 'role_not_ours' });
    expect(f.calls.length).toBe(2); // pooler + consulta; nenhum ALTER
    const g = supa([{ rolname: 'app_ro', rolsuper: false, note: 'vertal-provisioned read-only (2026-12-18)' }]);
    const out = await runProvider({ params: P({ action: 'supabase_readonly_db', ...base, rotate: true }), creds: { SUPABASE_ACCESS_TOKEN: 't' }, cofre: {}, fetch: g.fetch, randomHex: hex });
    expect(out).toMatchObject({ ok: true, info: { rotated: true } });
    expect(bodyOf(g.calls[2]).query).toContain('alter role "app_ro" with login password');
  });
});

// ─── servidor (banco falso) ──────────────────────────────────────────────
type Row = Record<string, any>;
function fakeDb(tables: Record<string, Row[]>) {
  let seq = 0;
  const from = (table: string) => {
    const rows = (tables[table] ??= []);
    const filters: Array<(r: Row) => boolean> = [];
    let op: 'select' | 'insert' | 'update' | 'delete' = 'select';
    let payload: Row | null = null;
    let countMode = false;
    const run = () => {
      if (op === 'insert') { const r = { id: `id-${++seq}`, ...payload }; rows.push(r); return [r]; }
      const hit = rows.filter((r) => filters.every((f) => f(r)));
      if (op === 'update') hit.forEach((r) => Object.assign(r, payload));
      return hit;
    };
    const q: any = {
      select: (_c?: string, o?: { count?: string }) => { if (o?.count) countMode = true; return q; },
      insert: (p: Row) => { op = 'insert'; payload = p; return q; },
      update: (p: Row) => { op = 'update'; payload = p; return q; },
      eq: (k: string, v: unknown) => { filters.push((r) => r[k] === v); return q; },
      in: (k: string, v: unknown[]) => { filters.push((r) => v.includes(r[k])); return q; },
      contains: (k: string, v: Row) => { filters.push((r) => Object.entries(v).every(([kk, vv]) => r[k]?.[kk] === vv)); return q; },
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      single: async () => { const d = run()[0]; return { data: d ?? null, error: d ? null : { message: 'no row' } }; },
      then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => {
        try { const d = run(); return Promise.resolve(countMode ? { count: d.length, data: null, error: null } : { data: d, error: null }).then(res, rej); } catch (e) { return Promise.reject(e).then(res, rej); }
      },
    };
    return q;
  };
  return { from, tables };
}
const cipher = {
  encrypt: async (plain: string) => ({ ciphertext: `enc(${plain})`, iv: 'iv', tag: 'tag' }),
  decrypt: async (r: { ciphertext: string }) => r.ciphertext.replace(/^enc\(|\)$/g, ''),
};
const secretRow = (owner: string, env_key: string, value: string) => ({ id: `s-${env_key}-${owner.slice(0, 4)}`, owner_id: owner, env_key, ciphertext: `enc(${value})`, iv: 'iv', tag: 'tag' });

function deps(db: ReturnType<typeof fakeDb>, fetch: Fetch, userId = LAERCIO, env: Record<string, string> = {}): ProvisionDeps {
  return { admin: db, userId, env, cipher, fetch, signingSecret: SIGN, mask: maskSecret, randomHex: hex };
}

describe('servidor: prepare → execute', () => {
  const params = { action: 'gitmoon_webhook', repo: 'vertal-dev', url: 'https://engine.example.com/webhooks/gitmoon' };
  const hookFetch = () => fakeFetch([[/hooks$/, () => ({ status: 201, body: { webhook: { id: 'hook-9', active: true } } })]]);

  it('conta fora da lista: 404 not_enabled, sem tocar no banco', async () => {
    const db = fakeDb({});
    expect((await provisionPrepare(deps(db, hookFetch().fetch, OTHER), params)).status).toBe(404);
    expect((await provisionCatalog(deps(db, hookFetch().fetch, OTHER))).body).toMatchObject({ ok: false, code: 'not_enabled' });
  });
  it('falta credencial: diz QUAL variável guardar, sem pedir valor no chat', async () => {
    const db = fakeDb({ kubo_secrets: [] });
    const r = await provisionPrepare(deps(db, hookFetch().fetch), params);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: 'missing_credentials', missing: ['GITMOON_ADMIN_TOKEN'] });
    expect(String(r.body.message)).toContain('Não cole no chat');
  });
  it('segredo COMPARTILHADO com o usuário não serve de credencial (só o próprio)', async () => {
    const db = fakeDb({ kubo_secrets: [secretRow(OTHER, 'GITMOON_TOKEN', 'gitmoon_of_someone_else')] });
    expect((await provisionPrepare(deps(db, hookFetch().fetch), params)).body).toMatchObject({ code: 'missing_credentials' });
  });
  it('fluxo completo: cartão → execute → segredo cifrado no Cofre, resposta sem o valor, token de uso único', async () => {
    const db = fakeDb({ kubo_secrets: [secretRow(LAERCIO, 'GITMOON_TOKEN', 'gitmoon_admin_value')], kubo_secret_audit: [] });
    const f = hookFetch();
    const prep = await provisionPrepare(deps(db, f.fetch), params);
    expect(prep.body).toMatchObject({ ok: true, status: 'confirmation_required' });
    expect(f.calls.length).toBe(0); // prepare nunca chama o serviço
    const pending = prep.body.pending as { params: unknown; token: string };

    expect((await provisionExecute(deps(db, f.fetch), { params: pending.params })).body).toMatchObject({ code: 'confirmation_required' });

    const done = await provisionExecute(deps(db, f.fetch), pending);
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ ok: true, saved: { env_key: 'GITMOON_WEBHOOK_SECRET', replaced: false }, info: { webhook_id: 'hook-9' } });
    const everything = JSON.stringify({ body: done.body, audit: db.tables.kubo_secret_audit });
    expect(everything).not.toContain(hex(32));
    expect(everything).not.toContain('gitmoon_admin_value');
    const saved = db.tables.kubo_secrets.find((r) => r.env_key === 'GITMOON_WEBHOOK_SECRET');
    expect(saved).toMatchObject({ owner_id: LAERCIO, ciphertext: `enc(${hex(32)})`, group_name: 'provisionado' });
    expect(db.tables.kubo_secret_audit.map((a) => a.action)).toEqual(['inject', 'inject', 'create']);

    const again = await provisionExecute(deps(db, f.fetch), pending);
    expect(again.body).toMatchObject({ code: 'replayed' });
    expect(f.calls.length).toBe(1);
  });
  it('token de outro usuário ou com parâmetro trocado não executa', async () => {
    const db = fakeDb({ kubo_secrets: [secretRow(LAERCIO, 'GITMOON_TOKEN', 'v')], kubo_secret_audit: [] });
    const f = hookFetch();
    const prep = await provisionPrepare(deps(db, f.fetch), params);
    const pending = prep.body.pending as { params: Record<string, unknown>; token: string };
    const swapped = await provisionExecute(deps(db, f.fetch), { params: { ...pending.params, url: 'https://evil.example.com/x' }, token: pending.token });
    expect(swapped.body).toMatchObject({ code: 'mismatch' });
    expect(f.calls.length).toBe(0);
  });
  it('interruptor desligado entre o cartão e o sim: não executa', async () => {
    const db = fakeDb({ kubo_secrets: [secretRow(LAERCIO, 'GITMOON_TOKEN', 'v')], kubo_secret_audit: [] });
    const f = hookFetch();
    const prep = await provisionPrepare(deps(db, f.fetch), params);
    const off = await provisionExecute(deps(db, f.fetch, LAERCIO, { VERTAL_PROVISIONING_ENABLED: 'false' }), prep.body.pending as never);
    expect(off.status).toBe(404);
    expect(f.calls.length).toBe(0);
  });
  it('teste de credencial: só leitura, sem valor na resposta; conta fora da lista não testa nada', async () => {
    const db = fakeDb({ kubo_secrets: [secretRow(LAERCIO, 'SUPABASE_ACCESS_TOKEN', 'sbp_secretvalue'), secretRow(LAERCIO, 'CLOUDFLARE_TOKEN_CREATOR', 'cf_creatorvalue'), secretRow(LAERCIO, 'CLOUDFLARE_ACCOUNT_ID', 'f'.repeat(32))], kubo_secret_audit: [] });
    const f = fakeFetch([
      [/GET .*api\.supabase\.com\/v1\/projects$/, () => ({ body: [{ id: 'a' }, { id: 'b' }] })],
      [/GET .*\/user\/tokens\/verify$/, () => ({ status: 401, body: { success: false, errors: [{ message: 'Invalid API Token' }] } })],
      [/GET .*\/accounts\/f+\/tokens\/verify$/, () => ({ body: { success: true, result: { id: 't', status: 'active', expires_on: null } } })],
    ]);
    const r = await provisionCheck(deps(db, f.fetch));
    expect(r.body).toMatchObject({ ok: true, checks: [
      { env_key: 'SUPABASE_ACCESS_TOKEN', ok: true, detail: { projects: 2 } },
      { env_key: 'CLOUDFLARE_TOKEN_CREATOR', ok: true, detail: { owner: 'account', expires_on: null } },
    ], missing: ['GITMOON_ADMIN_TOKEN'] });
    expect(f.calls.every((c) => (c.init?.method ?? 'GET') === 'GET')).toBe(true);
    const txt = JSON.stringify(r.body) + JSON.stringify(db.tables.kubo_secret_audit);
    expect(txt).not.toContain('sbp_secretvalue');
    expect(txt).not.toContain('cf_creatorvalue');
    const other = fakeFetch([]);
    expect((await provisionCheck(deps(db, other.fetch, OTHER))).status).toBe(404);
    const scoped = fakeFetch([[/GET .*\/v1\/projects$/, () => ({ status: 403, body: { message: 'Missing required permission(s): projects_read' } })]]);
    const sc = await provisionCheck(deps(fakeDb({ kubo_secrets: [secretRow(LAERCIO, 'SUPABASE_ACCESS_TOKEN', 'sbp_x')], kubo_secret_audit: [] }), scoped.fetch));
    expect(sc.body).toMatchObject({ checks: [{ env_key: 'SUPABASE_ACCESS_TOKEN', ok: true, detail: { scoped: true } }] });
    const bad = fakeFetch([[/GET .*\/v1\/projects$/, () => ({ status: 401, body: { message: 'Unauthorized' } })]]);
    const bd = await provisionCheck(deps(fakeDb({ kubo_secrets: [secretRow(LAERCIO, 'SUPABASE_ACCESS_TOKEN', 'sbp_x')], kubo_secret_audit: [] }), bad.fetch));
    expect(bd.body).toMatchObject({ checks: [{ env_key: 'SUPABASE_ACCESS_TOKEN', ok: false, status: 401 }] });
    expect(other.calls.length).toBe(0);
  });
  it('catálogo: só nomes do que está pronto/faltando', async () => {
    const db = fakeDb({ kubo_secrets: [secretRow(LAERCIO, 'SUPABASE_ACCESS_TOKEN', 'sbp_v')] });
    const r = await provisionCatalog(deps(db, hookFetch().fetch));
    const acts = r.body.actions as Array<{ action: string; ready: boolean }>;
    expect(acts.find((a) => a.action === 'supabase_readonly_db')?.ready).toBe(true);
    expect(acts.find((a) => a.action === 'cloudflare_token')?.ready).toBe(false);
    expect(JSON.stringify(r.body)).not.toContain('sbp_v');
  });
});

// ─── chat ────────────────────────────────────────────────────────────────
describe('runProvision (Vertal Chat)', () => {
  const action = { tool: 'provision' as const, params: { action: 'gitmoon_webhook', repo: 'vertal-dev', url: 'https://a.example.com/h' } };
  const prepared = { ok: true as const, body: { ok: true, status: 'confirmation_required', summary: 'Criar um webhook…', pending: { params: { action: 'gitmoon_webhook' }, token: 'tok' } } };
  it('sem o sim do cartão, não chama execute', async () => {
    const invoke = vi.fn().mockResolvedValueOnce(prepared);
    const out = await runProvision(action, { approveApi: async () => false, invoke });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(out.result.ok).toBe(false);
  });
  it('com o sim: executa com o token e o resumo leva só nome + dica mascarada', async () => {
    const invoke = vi.fn()
      .mockResolvedValueOnce(prepared)
      .mockResolvedValueOnce({ ok: true, body: { ok: true, action: 'gitmoon_webhook', saved: { env_key: 'GITMOON_WEBHOOK_SECRET', masked_hint: 'abab••••abab' }, info: { webhook_id: 'hook-9' } } });
    const approveApi = vi.fn().mockResolvedValue(true);
    const out = await runProvision(action, { approveApi, invoke });
    expect(approveApi.mock.calls[0][0].reason).toContain('Confirma');
    expect(invoke.mock.calls[1][0]).toEqual({ action: 'provision_execute', params: { action: 'gitmoon_webhook' }, token: 'tok' });
    expect(out.result).toMatchObject({ ok: true });
    expect(out.result.summary).toContain('GITMOON_WEBHOOK_SECRET');
    expect(out.result.summary).toContain('hook-9');
  });
  it('credencial faltando: abre Conectores e não pede o valor', async () => {
    const invoke = vi.fn().mockResolvedValueOnce({ ok: false, code: 'missing_credentials', message: 'Guarde no seu Cofre: GITMOON_ADMIN_TOKEN.', body: {} });
    const out = await runProvision(action, { approveApi: async () => true, invoke });
    expect(out.panel).toBe('connectors');
    expect(out.result.summary).toContain('não peça o valor');
  });
});
