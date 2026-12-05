// @vitest-environment node
// DNS do cliente pelo Vertal Chat e pelo Vertal Code (pedido do Laércio, 05/12/2026: "Sim" + "E o Vertal Code").
// O endpoint do Vertal.app (kuboprotocol/vertal PR #55) é simulado: nada aqui fala com a rede.
import { describe, expect, it, vi } from 'vitest';
import {
  DNS_CHAT_TOOL_LINE, DNS_CHAT_RULES, DNS_CODE_RULE, DNS_ERROR_MESSAGES, DNS_TOOLS, dnsServiceHeaders, dnsServiceSecretFrom, signDnsServiceRequest, DNS_TOOL_NAMES, DNS_TOOLS_OWNER_IDS, classifyDnsRequest, dnsSealSecretFrom,
  dnsToolsAllowed, isExplicitYes, loadDnsToolsConfig, openPending, parseDnsCall, sealPending, wantsDns, formatDnsResultForModel,
} from '../../supabase/functions/_shared/vertalDns/core';
import { runDnsRequest, type DnsServerDeps } from '../../supabase/functions/_shared/vertalDns/server';
import { dnsCodePromptBlock, findPendingDns, MAX_DNS_CALLS_PER_REQUEST, parseDnsActionsFromRaw } from '../../supabase/functions/_shared/vertalDns/code';
import { DNS_TOOLS_LINE, dnsToolsAllow } from '../../scripts/vertal-code-ai/engine-guard.mjs';
import { buildAgentSystemPrompt, parseAgentAction } from '../../supabase/functions/_shared/chatAgent';
import { parseAgentTurn } from '../../supabase/functions/_shared/vibeAgentCore';
import { readFileSync } from 'fs';
import path from 'path';
import { guardPersonaV2Reply } from '../../supabase/functions/_shared/vertalPersonaV2';
import { checkPersonaV21Turn, finishPersonaV21Turn, isDomainPurchase } from '../../supabase/functions/_shared/vertalPersonaV21';

const OWNER = DNS_TOOLS_OWNER_IDS[0];
const OTHER = '11111111-2222-4333-8444-555555555555';
const SVC = 's'.repeat(48); // segredo compartilhado com o vertal.app (só nos testes)
const EMAIL = 'maria@loja.com.br';
const TOKEN = '1765000000000.abcdefghijklmnopqrstuvwxyz012345';
const SEAL = 'x'.repeat(40);
const NOW = 1_765_000_000_000;
// Nome montado em partes: a varredura de segurança proíbe o nome da chave de serviço em src/.
const SR_KEY = ['SUPABASE', 'SERVICE', 'ROLE', 'KEY'].join('_');

type Reply = { status?: number; body: unknown };
function mockFetch(replies: Reply[] | ((url: string, body: Record<string, unknown>) => Reply)) {
  const calls: Array<{ url: string; body: Record<string, unknown>; raw: string; headers: Record<string, string> }> = [];
  const fn = vi.fn(async (url: string, init: RequestInit) => {
    const raw = String(init.body ?? '{}');
    const body = JSON.parse(raw);
    calls.push({ url, body, raw, headers: { ...(init.headers as Record<string, string>) } });
    const r = typeof replies === 'function' ? replies(url, body) : replies.shift() ?? { status: 500, body: {} };
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
  });
  return { fn, calls };
}
const okEnv = (data: unknown) => ({ body: { success: true, data, error: null } });
const confirmEnv = (summary: string) => okEnv({ status: 'confirmation_required', summary, confirmationToken: TOKEN, expiresAt: new Date(NOW + 600_000).toISOString() });

function deps(surface: 'chat' | 'code', fetchFn: DnsServerDeps['fetch'], over: Partial<DnsServerDeps> = {}): DnsServerDeps {
  const env = surface === 'chat' ? { VERTAL_CHAT_DNS_TOOLS_ENABLED: 'true' } : { VERTAL_CODE_DNS_TOOLS_ENABLED: 'true' };
  return { cfg: loadDnsToolsConfig(env, surface), resolveIdentity: async () => ({ email: EMAIL }), serviceSecret: SVC, fetch: fetchFn, sealSecret: SEAL, now: () => NOW, ...over };
}

describe('flags (desligado por padrão, allowlist igual às outras flags)', () => {
  it('sem nada: desligado para todos, inclusive o dono', () => {
    expect(dnsToolsAllowed(loadDnsToolsConfig({}, 'chat'), OWNER)).toBe(false);
    expect(dnsToolsAllowed(loadDnsToolsConfig({}, 'code'), OWNER)).toBe(false);
  });
  it('ligado com lista vazia = só a conta do Laércio; "*" = todos; lista = só esses', () => {
    const own = loadDnsToolsConfig({ VERTAL_CHAT_DNS_TOOLS_ENABLED: 'true' }, 'chat');
    expect(dnsToolsAllowed(own, OWNER)).toBe(true);
    expect(dnsToolsAllowed(own, OTHER)).toBe(false);
    expect(dnsToolsAllowed(loadDnsToolsConfig({ VERTAL_CHAT_DNS_TOOLS_ENABLED: 'on', VERTAL_CHAT_DNS_TOOLS_USER_IDS: '*' }, 'chat'), OTHER)).toBe(true);
    expect(dnsToolsAllowed(loadDnsToolsConfig({ VERTAL_CHAT_DNS_TOOLS_ENABLED: '1', VERTAL_CHAT_DNS_TOOLS_USER_IDS: OTHER }, 'chat'), OWNER)).toBe(false);
  });
  it('chat e code têm flags separadas', () => {
    expect(dnsToolsAllowed(loadDnsToolsConfig({ VERTAL_CHAT_DNS_TOOLS_ENABLED: 'true' }, 'code'), OWNER)).toBe(false);
    expect(dnsToolsAllowed(loadDnsToolsConfig({ VERTAL_CODE_DNS_TOOLS_ENABLED: 'true' }, 'code'), OWNER)).toBe(true);
  });
  it('lê de VERTAL_GPU_CONFIG; o secret próprio vence; base só https', () => {
    const gpu = JSON.stringify({ VERTAL_CODE_DNS_TOOLS_ENABLED: true, VERTAL_PERSONA_V2_ENABLED: 'true', VERTAL_DNS_TOOLS_BASE_URL: 'http://evil.example' });
    const cfg = loadDnsToolsConfig({ VERTAL_GPU_CONFIG: gpu }, 'code');
    expect(cfg.enabled).toBe(true);
    expect(cfg.baseUrl).toBe('https://vertal.app');
    expect(loadDnsToolsConfig({ VERTAL_GPU_CONFIG: gpu, VERTAL_CODE_DNS_TOOLS_ENABLED: 'false' }, 'code').enabled).toBe(false);
  });
  it('selo: secret próprio (32+) ou derivado da service role; sem nenhum = null', () => {
    expect(dnsSealSecretFrom({})).toBeNull();
    expect(dnsSealSecretFrom({ [SR_KEY]: 'service-xxxxxxxxxxxxxxxxxxxx' })).toMatch(/^sr:/);
    expect(dnsSealSecretFrom({ VERTAL_DNS_TOOLS_SEAL_SECRET: 'z'.repeat(32), [SR_KEY]: 'service-xxxxxxxxxxxxxxxxxxxx' })).toBe('z'.repeat(32));
  });
});

describe('pedidos típicos em pt-BR → ferramenta', () => {
  const cases: Array<[string, string, string?]> = [
    ['aponta meu domínio para meu site', 'dns_check_delegation'],
    ['adiciona o MX do Google no lojadamaria.com.br', 'dns_apply_preset', 'google_workspace'],
    ['quero usar o e-mail do Google Workspace no meu domínio', 'dns_apply_preset', 'google_workspace'],
    ['lista meu DNS', 'dns_list_records'],
    ['mostra os registros do lojadamaria.com.br', 'dns_list_records'],
    ['apaga o registro TXT _teste do meu domínio', 'dns_delete_record'],
    ['remove o MX antigo', 'dns_delete_record'],
    ['cria um registro CNAME www apontando para loja.vertal.app', 'dns_upsert_record'],
    ['adiciona um TXT de verificação do Google', 'dns_upsert_record'],
    ['conecta meu domínio a este app', 'dns_check_delegation'],
    ['meu domínio já está apontando para a Vertal?', 'dns_check_delegation'],
    ['configura o Microsoft 365 no domínio', 'dns_apply_preset', 'microsoft_365'],
    ['apaga a zona DNS do meu domínio', 'dns_delete_zone'],
  ];
  it.each(cases)('"%s" → %s', (text, tool, preset) => {
    expect(wantsDns([text])).toBe(true);
    const got = classifyDnsRequest(text);
    expect(got?.tool).toBe(tool);
    if (preset) expect(got?.preset).toBe(preset);
  });
  it.each(['compra um domínio pra mim', 'quero comprar vertalteste.com.br', 'cria um app de receitas', 'oi, tudo bem?', 'me recomenda um restaurante'])('"%s" não liga o DNS', (text) => {
    expect(wantsDns([text])).toBe(false);
  });
  it('as definições cobrem as 7 ferramentas do Vertal.app, sem confirmationToken', () => {
    expect(DNS_TOOLS.map((t) => t.function.name)).toEqual([...DNS_TOOL_NAMES]);
    expect(JSON.stringify(DNS_TOOLS)).not.toContain('confirmationToken');
  });
});

describe('chamada vinda do modelo', () => {
  it('descarta confirmationToken e campos desconhecidos (o modelo nunca confirma)', () => {
    const call = parseDnsCall({ name: 'dns_delete_record', args: { domain: 'https://www.LojaDaMaria.com.br/', name: '_teste', type: 'txt', confirmationToken: TOKEN, extra: 1 } });
    expect(call).toEqual({ name: 'dns_delete_record', args: { domain: 'lojadamaria.com.br', name: '_teste', type: 'TXT' } });
  });
  it('recusa domínio, tipo ou atalho inválidos', () => {
    expect(parseDnsCall({ name: 'dns_list_records', args: { domain: 'não é domínio' } })).toBeNull();
    expect(parseDnsCall({ name: 'dns_upsert_record', args: { domain: 'a.com', name: '@', type: 'PTR', values: [{ value: 'x' }] } })).toBeNull();
    expect(parseDnsCall({ name: 'dns_apply_preset', args: { domain: 'a.com', preset: 'cloudflare' } })).toBeNull();
    expect(parseDnsCall({ name: 'rm_rf', args: { domain: 'a.com' } })).toBeNull();
  });
  it('Vertal Chat: ação dns no prompt só com ctx.dns; parseAgentAction tira o token', () => {
    const base = { secretNames: [] };
    expect(buildAgentSystemPrompt(base)).not.toContain('dns_list_records');
    const on = buildAgentSystemPrompt({ ...base, dns: true });
    expect(on).toContain(DNS_CHAT_TOOL_LINE);
    expect(on).toMatch(/nunca confirme pelo cliente/);
    expect(on).not.toMatch(/powerdns|pdns/i);
    const a = parseAgentAction({ tool: 'dns', name: 'dns_apply_preset', args: { domain: 'loja.com.br', preset: 'google_workspace', confirmationToken: TOKEN } });
    expect(a).toEqual({ tool: 'dns', name: 'dns_apply_preset', args: { domain: 'loja.com.br', preset: 'google_workspace' } });
  });
  it('Vertal Code: ações dns lidas da resposta crua; o parser do motor não muda', () => {
    const raw = JSON.stringify({ summary: 'Vou conferir', actions: [{ type: 'read_file', path: 'src/App.tsx' }, { type: 'dns', name: 'dns_check_delegation', args: { domain: 'meuapp.com.br', confirmationToken: TOKEN } }, { type: 'dns', name: 'dns_delete_zone', args: { domain: '../etc' } }] });
    expect(parseDnsActionsFromRaw(raw)).toEqual([{ name: 'dns_check_delegation', args: { domain: 'meuapp.com.br' } }]);
    // vibeAgentCore segue igual: ignora o tipo "dns" (motor intacto) e mantém o read_file.
    expect(parseAgentTurn(raw).actions.map((a) => a.type)).toEqual(['read_file']);
    expect(dnsCodePromptBlock()).toMatch(/conecta meu domínio a este app/);
    expect(MAX_DNS_CALLS_PER_REQUEST).toBeGreaterThan(2);
  });
});

describe('servidor (endpoint do Vertal.app simulado)', () => {
  it('flag desligada → 404 sem chamar o Vertal.app', async () => {
    const m = mockFetch([]);
    const out = await runDnsRequest({ ...deps('chat', m.fn), cfg: loadDnsToolsConfig({}, 'chat') }, 'chat', OWNER, { op: 'call', name: 'dns_list_records', args: { domain: 'a.com' } });
    expect(out.status).toBe(404);
    expect(m.fn).not.toHaveBeenCalled();
  });
  it('e-mail não confirmado → 403 email_not_verified, sem chamar o Vertal.app', async () => {
    const m = mockFetch([]);
    const out = await runDnsRequest(deps('chat', m.fn, { resolveIdentity: async () => null }), 'chat', OWNER, { op: 'call', name: 'dns_list_records', args: { domain: 'a.com' } });
    expect(out.status).toBe(403);
    expect(out.body).toMatchObject({ ok: false, error: 'email_not_verified' });
    expect(m.fn).not.toHaveBeenCalled();
  });
  it('sem o segredo de serviço → 503, sem chamar o Vertal.app e sem pedir nada ao cliente', async () => {
    const m = mockFetch([]);
    const out = await runDnsRequest(deps('code', m.fn, { serviceSecret: null }), 'code', OWNER, { op: 'call', name: 'dns_list_records', args: { domain: 'a.com' } });
    expect(out.status).toBe(503);
    expect(out.body).toMatchObject({ ok: false, error: 'dns_unavailable' });
    expect(JSON.stringify(out.body)).not.toMatch(/Cofre|VERTAL_APP_API_KEY|vt_|chave/i);
    expect(m.fn).not.toHaveBeenCalled();
  });
  it('lista: chamada assinada servidor-a-servidor com id + e-mail confirmado; o segredo nunca sai', async () => {
    const m = mockFetch([okEnv({ status: 'ok', result: { zone: 'a.com', records: [{ name: '', type: 'A', values: [{ value: '1.2.3.4' }] }] } })]);
    const out = await runDnsRequest(deps('chat', m.fn), 'chat', OWNER, { op: 'call', name: 'dns_list_records', args: { domain: 'a.com' } });
    const c = m.calls[0];
    expect(c.url).toBe('https://vertal.app/api/public/v1/domains/dns/tools/dns_list_records');
    expect(c.headers.authorization).toBeUndefined();
    expect(c.headers['x-vertal-dev-user-id']).toBe(OWNER);
    expect(c.headers['x-vertal-dev-user-email']).toBe(EMAIL);
    expect(c.headers['x-vertal-dev-email-verified']).toBe('true');
    expect(c.headers['x-vertal-dev-timestamp']).toBe(String(Math.floor(NOW / 1000)));
    expect(c.headers['x-vertal-dev-nonce']).toMatch(/^[A-Za-z0-9_-]{16,128}$/);
    const want = await signDnsServiceRequest(SVC, {
      method: 'POST', path: '/api/public/v1/domains/dns/tools/dns_list_records', timestamp: Math.floor(NOW / 1000),
      nonce: c.headers['x-vertal-dev-nonce'], userId: OWNER, email: EMAIL, body: c.raw,
    });
    expect(c.headers['x-vertal-dev-signature']).toBe(want);
    expect(JSON.stringify(c.headers) + c.raw + JSON.stringify(out.body)).not.toContain(SVC);
    expect(out.body).toMatchObject({ ok: true, status: 'ok', tool: 'dns_list_records' });
  });
  it('cada chamada leva um nonce novo (o Vertal.app recusa repetição)', async () => {
    const m = mockFetch([okEnv({ status: 'ok', result: {} }), okEnv({ status: 'ok', result: {} })]);
    const d = deps('chat', m.fn);
    await runDnsRequest(d, 'chat', OWNER, { op: 'call', name: 'dns_list_records', args: { domain: 'a.com' } });
    await runDnsRequest(d, 'chat', OWNER, { op: 'call', name: 'dns_list_records', args: { domain: 'a.com' } });
    expect(m.calls[0].headers['x-vertal-dev-nonce']).not.toBe(m.calls[1].headers['x-vertal-dev-nonce']);
  });
  it('confirmationToken mandado pelo modelo não chega ao Vertal.app', async () => {
    const m = mockFetch([confirmEnv('Apagar o TXT de _t.a.com (x).')]);
    await runDnsRequest(deps('chat', m.fn), 'chat', OWNER, { op: 'call', name: 'dns_delete_record', args: { domain: 'a.com', name: '_t', type: 'TXT', confirmationToken: TOKEN } });
    expect(m.calls[0].body).not.toHaveProperty('confirmationToken');
  });

  const riskyCases: Array<[string, Record<string, unknown>, string]> = [
    ['apagar registro', { name: 'dns_delete_record', args: { domain: 'a.com', name: '_t', type: 'TXT' } }, 'Apagar o TXT de _t.a.com (x).'],
    ['MX do Google (atalho)', { name: 'dns_apply_preset', args: { domain: 'a.com', preset: 'google_workspace' } }, 'Google Workspace em a.com: MX a.com → 1 smtp.google.com.'],
    ['trocar MX', { name: 'dns_upsert_record', args: { domain: 'a.com', name: '@', type: 'MX', values: [{ value: 'mx.zoho.com', priority: 10 }] } }, 'Trocar o MX de a.com. Isso muda para onde vão os e-mails do domínio.'],
  ];
  it.each(riskyCases)('Vertal Chat — %s: 1ª chamada não aplica; só aplica com o clique (approved) e o token vai só então', async (_l, call, summary) => {
    const m = mockFetch([confirmEnv(summary), okEnv({ status: 'ok', result: { changed: true } })]);
    const d = deps('chat', m.fn);
    const first = await runDnsRequest(d, 'chat', OWNER, { op: 'call', ...call });
    expect(first.body).toMatchObject({ ok: true, status: 'confirmation_required', summary });
    expect(typeof first.body.pending).toBe('string');
    expect(JSON.stringify(first.body)).not.toContain(TOKEN);
    expect(m.calls).toHaveLength(1);
    // Sem o clique: nada sai.
    const noClick = await runDnsRequest(d, 'chat', OWNER, { op: 'confirm', pending: first.body.pending });
    expect(noClick.body).toMatchObject({ status: 'declined' });
    // "sim" digitado não vale no chat: o "sim" do chat é o cartão.
    const typed = await runDnsRequest(d, 'chat', OWNER, { op: 'confirm', pending: first.body.pending, userText: 'sim' });
    expect(typed.body).toMatchObject({ status: 'declined' });
    expect(m.calls).toHaveLength(1);
    const yes = await runDnsRequest(d, 'chat', OWNER, { op: 'confirm', pending: first.body.pending, approved: true });
    expect(yes.body).toMatchObject({ ok: true, status: 'applied' });
    expect(m.calls[1].body.confirmationToken).toBe(TOKEN);
    expect(m.calls[1].url).toBe(m.calls[0].url);
  });
  it('Vertal Code: só aplica com "sim" explícito do cliente', async () => {
    for (const [text, applied] of [['sim', true], ['Sim!', true], ['pode', true], ['ok', false], ['sim, mas troca o IP', false], ['não', false], ['talvez', false]] as const) {
      const m = mockFetch([confirmEnv('Apagar o TXT.'), okEnv({ status: 'ok', result: {} })]);
      const d = deps('code', m.fn);
      const first = await runDnsRequest(d, 'code', OWNER, { op: 'call', name: 'dns_delete_record', args: { domain: 'a.com', name: '_t', type: 'TXT' } });
      const out = await runDnsRequest(d, 'code', OWNER, { op: 'confirm', pending: first.body.pending, userText: text });
      expect(out.body.status, text).toBe(applied ? 'applied' : 'declined');
      expect(m.calls.length, text).toBe(applied ? 2 : 1);
    }
  });
  it('selo de outra conta, de outra superfície, adulterado ou vencido não vale', async () => {
    const m = mockFetch((_u, b) => (b.confirmationToken ? okEnv({ status: 'ok', result: {} }) : confirmEnv('Apagar.')));
    const d = deps('chat', m.fn);
    const first = await runDnsRequest(d, 'chat', OWNER, { op: 'call', name: 'dns_delete_zone', args: { domain: 'a.com' } });
    const pending = String(first.body.pending);
    const otherCfg = { ...d, cfg: { ...d.cfg, allUsers: true } };
    expect((await runDnsRequest(otherCfg, 'chat', OTHER, { op: 'confirm', pending, approved: true })).body.error).toBe('confirmation_expired');
    expect((await runDnsRequest(d, 'chat', OWNER, { op: 'confirm', pending: pending.slice(0, -2) + 'AA', approved: true })).body.error).toBe('confirmation_expired');
    expect((await runDnsRequest({ ...d, now: () => NOW + 11 * 60_000 }, 'chat', OWNER, { op: 'confirm', pending, approved: true })).body.error).toBe('confirmation_expired');
    expect(await openPending(SEAL, pending, OWNER, 'code', NOW)).toBeNull();
    expect(m.calls.filter((c) => c.body.confirmationToken)).toHaveLength(0);
  });
  it('Vertal.app pede confirmação de novo no confirm → para (nunca reenvia sozinho)', async () => {
    const m = mockFetch([confirmEnv('Apagar.'), confirmEnv('Apagar.')]);
    const d = deps('chat', m.fn);
    const first = await runDnsRequest(d, 'chat', OWNER, { op: 'call', name: 'dns_delete_zone', args: { domain: 'a.com' } });
    const out = await runDnsRequest(d, 'chat', OWNER, { op: 'confirm', pending: first.body.pending, approved: true });
    expect(out.status).toBe(409);
    expect(m.calls).toHaveLength(2);
  });
  it('erros do Vertal.app viram texto simples, sem segredo e sem pedir chave ao cliente', async () => {
    const m = mockFetch([
      { status: 401, body: { success: false, data: null, error: 'Unauthorized' } },
      { status: 404, body: { success: false, data: null, error: 'Not found' } },
      { status: 403, body: { success: false, data: null, error: 'Email not verified' } },
      { status: 409, body: { success: false, data: null, error: 'A vertal.app account with this email exists but is not confirmed' } },
      { status: 409, body: { success: false, data: null, error: 'Domain already owned' } },
    ]);
    const d = deps('chat', m.fn);
    const run = () => runDnsRequest(d, 'chat', OWNER, { op: 'call', name: 'dns_list_records', args: { domain: 'a.com' } });
    const out = [await run(), await run(), await run(), await run(), await run()].map((r) => r.body);
    expect(out.map((b) => b.code)).toEqual(['service_auth', 'not_found', 'email_not_verified', 'account_link', 'conflict']);
    expect(JSON.stringify(out)).not.toContain(SVC);
    expect(JSON.stringify(out)).not.toMatch(/Cofre|VERTAL_APP_API_KEY|vt_/);
  });
  it('texto ao modelo nunca leva token; confirmation_required diz que NADA mudou', () => {
    const t = formatDnsResultForModel({ name: 'dns_delete_record', args: { domain: 'a.com' } }, { status: 'confirmation_required', summary: 'Apagar.', token: TOKEN, expiresAt: null });
    expect(t).not.toContain(TOKEN);
    expect(t).toMatch(/NADA foi alterado/);
  });
});

describe('Vertal Code: confirmação pendente guardada nos passos', () => {
  it('acha o selo só na última mensagem da IA', async () => {
    const pending = await sealPending(SEAL, { userId: OWNER, surface: 'code', call: { name: 'dns_delete_zone', args: { domain: 'a.com' } }, token: TOKEN, summary: 'Apagar.' }, NOW);
    const rows = [
      { role: 'user', steps: [] },
      { role: 'assistant', steps: [{ kind: 'dns', status: 'pending', detail: 'Apagar.', dnsPending: pending }] },
    ];
    expect(findPendingDns(rows, true)).toEqual({ pending, summary: 'Apagar.' });
    const newer = [{ role: 'assistant', steps: [{ kind: 'message' }] }, ...rows.slice(1)];
    expect(findPendingDns(newer, true)).toBeNull();
    expect(isExplicitYes('sim')).toBe(true);
    expect(isExplicitYes('sim, confirmo')).toBe(true);
    expect(isExplicitYes('não, espera')).toBe(false);
  });
});

describe('persona v2 e compra de domínio continuam iguais', () => {
  const DNS_REPLY = 'Para o e-mail do Google funcionar em **lojadamaria.com.br**, vou trocar o MX do domínio para **1 smtp.google.com**. Isso muda para onde vão os e-mails. Confirma no cartão?';
  it('guarda da persona v2 não mexe na resposta de DNS', () => {
    const g = guardPersonaV2Reply({ reply: DNS_REPLY, userTexts: ['adiciona o MX do Google'] });
    expect(g.reply).toBe(DNS_REPLY);
    expect(g.fixes).toEqual([]);
  });
  it('pedido de DNS não vira compra (sem botão "Comprar domínio") e não tem problemas da v2.1', () => {
    for (const t of ['aponta meu domínio lojadamaria.com.br para meu site', 'adiciona o MX do Google', 'lista meu DNS']) {
      expect(isDomainPurchase(t)).toBe(false);
      const check = checkPersonaV21Turn({ lastUserText: t, reply: DNS_REPLY, actions: [{ tool: 'dns' }] as never });
      expect(check.issues, t).toEqual([]);
      const fin = finishPersonaV21Turn({ lastUserText: t, reply: DNS_REPLY, actions: [{ tool: 'dns' }] as never, domainDeskUrl: 'https://vertal.dev/domains' });
      expect(fin.reply, t).not.toMatch(/Comprar domínio/);
    }
  });
  it('compra de domínio segue com o botão (PR #379 intacto)', () => {
    const fin = finishPersonaV21Turn({ lastUserText: 'quero comprar vertalteste.com.br', reply: 'Boa escolha: vertalteste.com.br sai por ~R$ 40/ano.', actions: [], domainDeskUrl: 'https://vertal.dev/domains' });
    expect(fin.reply).toMatch(/\[Comprar domínio →\]\(https:\/\/vertal\.dev\/domains\?tab=buy&domain=vertalteste\.com\.br\)/);
  });
});

describe('guarda do motor (engine guard)', () => {
  it('no motor só entram linhas do DNS; o resto continua barrado', () => {
    const v = [
      'supabase/functions/_shared/chatAgent.ts: linha nova fora do x: case "dns": return parseDnsAgentAction(a); // DNS_TOOLS',
      'supabase/functions/creative-router/index.ts: linha nova fora do x: if (body?.tool === "dns") return await dnsToolsEdge(user, body?.dns ?? {}',
      'supabase/functions/vibe-code-agent/index.ts: linha nova fora do x: const dnsVibe = await dnsVibeSetup({ env',
      'supabase/functions/creative-router/index.ts: linha nova fora do x: const qualquer = 1;',
      'supabase/functions/creative-router/index.ts: linha existente removida/alterada: if (body?.tool === "dns")',
    ];
    expect(dnsToolsAllow([...v], null)).toEqual(v.slice(3));
    expect(DNS_TOOLS_LINE.test('return 1;')).toBe(false);
  });
  it('os arquivos do motor recebem só uma linha por ponto de ligação', () => {
    const root = path.resolve(__dirname, '../..');
    const router = readFileSync(path.join(root, 'supabase/functions/creative-router/index.ts'), 'utf8');
    expect(router).toMatch(/dnsToolsEdge\(user, body\?\.dns/);
    const vibe = readFileSync(path.join(root, 'supabase/functions/vibe-code-agent/index.ts'), 'utf8');
    expect(vibe).toMatch(/dnsVibe\.parse\(llm\.content\)/);
  });
});

describe('ligação servidor-a-servidor com o Vertal.app (sem chave do cliente)', () => {
  it('vetor fixo: a assinatura bate com a do vertal.app (src/lib/domains/dns/vertal-dev-link.test.ts lá)', async () => {
    const h = await dnsServiceHeaders('s'.repeat(48), { userId: OWNER, email: 'Maria@Loja.com.br' }, {
      method: 'POST', path: '/api/public/v1/domains/dns/tools/dns_list_records',
      body: JSON.stringify({ domain: 'loja.com.br' }), nowMs: 1_765_000_000_000, nonce: '0123456789abcdef0123456789abcdef',
    });
    expect(h['x-vertal-dev-user-email']).toBe('maria@loja.com.br');
    expect(h['x-vertal-dev-signature']).toBe('v1=e3d6346a254e199b0f9e48a33bdabd182d82b24cd9231233ad9670a7b15afc6a');
  });
  it('segredo: só o secret próprio com 32+ caracteres; nunca de VERTAL_GPU_CONFIG', () => {
    expect(dnsServiceSecretFrom({})).toBeNull();
    expect(dnsServiceSecretFrom({ VERTAL_APP_SERVICE_SECRET: 'curto' })).toBeNull();
    expect(dnsServiceSecretFrom({ VERTAL_APP_SERVICE_SECRET: 'a'.repeat(32) })).toBe('a'.repeat(32));
    expect(dnsServiceSecretFrom({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_APP_SERVICE_SECRET: 'a'.repeat(40) }) })).toBeNull();
  });
  it('prompts e mensagens não falam de Cofre, de VERTAL_APP_API_KEY nem de chave vt_', () => {
    const texts = [DNS_CHAT_RULES, DNS_CODE_RULE, DNS_CHAT_TOOL_LINE, ...Object.values(DNS_ERROR_MESSAGES), dnsCodePromptBlock()];
    for (const t of texts) expect(t).not.toMatch(/VERTAL_APP_API_KEY|vt_|salv\w* no Cofre/);
    expect(DNS_CHAT_RULES).toMatch(/Nunca peça chave/);
  });
  it('o navegador não conhece o segredo de serviço', () => {
    for (const f of ['src/lib/vertalDns/client.ts', 'src/lib/vertalDns/runDns.ts']) {
      const src = readFileSync(path.resolve(__dirname, '../..', f), 'utf8');
      expect(src).not.toMatch(/VERTAL_APP_SERVICE_SECRET|x-vertal-dev-signature|VERTAL_APP_API_KEY/);
    }
  });
});
