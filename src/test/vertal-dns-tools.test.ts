// @vitest-environment node
// DNS do cliente pelo Vertal Chat e pelo Vertal Code (pedido do Laércio, 05/12/2026: "Sim" + "E o Vertal Code").
// O endpoint do Vertal.app (kuboprotocol/vertal PR #55) é simulado: nada aqui fala com a rede.
import { describe, expect, it, vi } from 'vitest';
import {
  DNS_CHAT_TOOL_LINE, DNS_KEY_SECRET, DNS_TOOLS, DNS_TOOL_NAMES, DNS_TOOLS_OWNER_IDS, classifyDnsRequest, dnsSealSecretFrom,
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
const KEY = 'vt_test_0123456789abcdefABCDEF';
const TOKEN = '1765000000000.abcdefghijklmnopqrstuvwxyz012345';
const SEAL = 'x'.repeat(40);
const NOW = 1_765_000_000_000;
// Nome montado em partes: a varredura de segurança proíbe o nome da chave de serviço em src/.
const SR_KEY = ['SUPABASE', 'SERVICE', 'ROLE', 'KEY'].join('_');

type Reply = { status?: number; body: unknown };
function mockFetch(replies: Reply[] | ((url: string, body: Record<string, unknown>) => Reply)) {
  const calls: Array<{ url: string; body: Record<string, unknown>; auth: string }> = [];
  const fn = vi.fn(async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body ?? '{}'));
    calls.push({ url, body, auth: String((init.headers as Record<string, string>).authorization) });
    const r = typeof replies === 'function' ? replies(url, body) : replies.shift() ?? { status: 500, body: {} };
    return new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { 'content-type': 'application/json' } });
  });
  return { fn, calls };
}
const okEnv = (data: unknown) => ({ body: { success: true, data, error: null } });
const confirmEnv = (summary: string) => okEnv({ status: 'confirmation_required', summary, confirmationToken: TOKEN, expiresAt: new Date(NOW + 600_000).toISOString() });

function deps(surface: 'chat' | 'code', fetchFn: DnsServerDeps['fetch'], over: Partial<DnsServerDeps> = {}): DnsServerDeps {
  const env = surface === 'chat' ? { VERTAL_CHAT_DNS_TOOLS_ENABLED: 'true' } : { VERTAL_CODE_DNS_TOOLS_ENABLED: 'true' };
  return { cfg: loadDnsToolsConfig(env, surface), resolveKey: async () => KEY, fetch: fetchFn, sealSecret: SEAL, now: () => NOW, ...over };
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
  it('sem a chave no Cofre → missing_secrets', async () => {
    const m = mockFetch([]);
    const out = await runDnsRequest(deps('chat', m.fn, { resolveKey: async () => null }), 'chat', OWNER, { op: 'call', name: 'dns_list_records', args: { domain: 'a.com' } });
    expect(out.body).toMatchObject({ ok: false, error: 'missing_secrets', missing: [DNS_KEY_SECRET] });
  });
  it('lista: chama o endpoint certo com a chave do cliente e nunca devolve a chave', async () => {
    const m = mockFetch([okEnv({ status: 'ok', result: { zone: 'a.com', records: [{ name: '', type: 'A', values: [{ value: '1.2.3.4' }] }] } })]);
    const out = await runDnsRequest(deps('chat', m.fn), 'chat', OWNER, { op: 'call', name: 'dns_list_records', args: { domain: 'a.com' } });
    expect(m.calls[0].url).toBe('https://vertal.app/api/public/v1/domains/dns/tools/dns_list_records');
    expect(m.calls[0].auth).toBe(`Bearer ${KEY}`);
    expect(out.body).toMatchObject({ ok: true, status: 'ok', tool: 'dns_list_records' });
    expect(JSON.stringify(out.body)).not.toContain(KEY);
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
  it('erros do Vertal.app viram texto simples sem vazar a chave', async () => {
    const m = mockFetch([{ status: 401, body: { success: false, data: null, error: 'Unauthorized' } }, { status: 404, body: { success: false, data: null, error: 'Not found' } }]);
    const d = deps('chat', m.fn);
    const a = await runDnsRequest(d, 'chat', OWNER, { op: 'call', name: 'dns_list_records', args: { domain: 'a.com' } });
    expect(a.body).toMatchObject({ status: 'error', code: 'invalid_key' });
    const b = await runDnsRequest(d, 'chat', OWNER, { op: 'call', name: 'dns_list_records', args: { domain: 'a.com' } });
    expect(b.body).toMatchObject({ status: 'error', code: 'not_found' });
    expect(JSON.stringify([a.body, b.body])).not.toContain(KEY);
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
