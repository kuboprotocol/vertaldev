// Regressão 2026-12-07: no Vertal Chat, "leve o splittpecas do GitHub para o GitMoon" terminou em
// "Sincronização concluída!" sem nada copiado. Causas: (1) "Sim"/"Ok"/"splittpecas" iam pelo prompt curto
// (isTrivialChat, sem ferramentas); (2) não existia ação para espelhar um repositório do GitHub no GitMoon.
import { describe, expect, it } from 'vitest';
import { describeGithubOp, isGithubWrite, parseGithubOp, wantsGithub } from '../../supabase/functions/_shared/githubOps';
import { gitmoonImportStatus, mirrorGithubToGitmoon, summarizeGitmoonMirror, type MirrorDeps } from '../../supabase/functions/_shared/gitmoonMirror';
import { isTrivialChat } from '../../supabase/functions/_shared/vertalPersonaV21';
import { GITMOON_MIRROR_TOOL, buildAgentSystemPrompt } from '../../supabase/functions/_shared/chatAgent';
import { summarizeGithubResult } from '../lib/github/client';

const USER = '5441b397-7be8-44fc-87e8-8057fdb79a0e';
const REPO_ID = '11111111-2222-3333-4444-555555555555';
const IMPORT_ID = '99999999-8888-7777-6666-555555555555';
const START = 'https://gitmoon.dev/api/auth/vertal/start?next=/dashboard';

type Call = { path: string; method: string; body?: Record<string, unknown> };

function fakeDeps(opts: { gh?: number; importStatus?: number; existing?: boolean; finalStatus?: string; doneAfter?: number } = {}) {
  const calls: Call[] = [];
  let polls = 0;
  let t = 0;
  const deps: MirrorDeps = {
    gh: async (path) => {
      calls.push({ path, method: 'GH' });
      if ((opts.gh ?? 200) !== 200) return { status: opts.gh as number, body: { message: 'Not Found' } };
      return { status: 200, body: { full_name: 'kuboprotocol/splittpecas', private: true, html_url: 'https://github.com/kuboprotocol/splittpecas' } };
    },
    gm: async (path, init = {}) => {
      const method = init.method ?? 'GET';
      calls.push({ path, method, body: init.body ? JSON.parse(init.body) : undefined });
      if (path === '/tenants') return { status: 200, body: { created: false, tenant: { id: 't' } } };
      if (path.endsWith('/imports') && method === 'POST') {
        if (opts.importStatus && opts.importStatus !== 202) {
          return { status: opts.importStatus, body: { error: { code: opts.importStatus === 422 ? 'remote_error' : 'rate_limited', message: 'x' } } };
        }
        if (opts.existing) return { status: 200, body: { created: false, existing: true, repository: { id: REPO_ID, name: 'splittpecas' }, import: null, pullMirror: true } };
        return { status: 202, body: { created: true, repository: { id: REPO_ID, name: 'splittpecas' }, import: { id: IMPORT_ID, repositoryId: REPO_ID, status: 'queued', progress: {} }, pullMirror: true } };
      }
      if (path.includes('/imports?source=')) {
        return { status: 200, body: { imports: [{ id: IMPORT_ID, repositoryId: REPO_ID, status: 'running', progress: { refs: 34, step: 'git' }, mirror: true }] } };
      }
      if (path.includes('/imports/') && path.endsWith('/00000000-0000-0000-0000-000000000000')) return { status: 404, body: { error: { code: 'import_not_found' } } };
      if (path.includes('/imports/')) {
        polls++;
        const done = polls >= (opts.doneAfter ?? 2);
        const status = done ? (opts.finalStatus ?? 'done') : 'running';
        return { status: 200, body: { import: { id: IMPORT_ID, repositoryId: REPO_ID, status, progress: { git: { refs: 4 } }, error: status === 'failed' ? 'auth failed' : null } } };
      }
      return { status: 404, body: {} };
    },
    sleep: async (ms) => { t += ms; },
    now: () => t,
  };
  return { deps, calls };
}

const args = { repo: 'kuboprotocol/splittpecas', githubToken: 'gho_secret', userId: USER, email: 'kuboprotocol@gmail.com', mirror: true, gitmoonStartUrl: START, waitMs: 40_000 };

describe('Vertal Chat → GitMoon: ops', () => {
  it('mirror_to_gitmoon valida o repo, espelho ligado por padrão e pede confirmação', () => {
    const op = parseGithubOp({ op: 'mirror_to_gitmoon', repo: 'https://github.com/kuboprotocol/splittpecas.git' });
    expect(op).toEqual({ op: 'mirror_to_gitmoon', repo: 'kuboprotocol/splittpecas', mirror: true });
    expect(isGithubWrite(op!)).toBe(true);
    expect(parseGithubOp({ op: 'mirror_to_gitmoon', repo: 'splittpecas' })).toBeNull();
    expect(parseGithubOp({ op: 'mirror_to_gitmoon', repo: 'a/b', mirror: false })).toMatchObject({ mirror: false });
    expect(describeGithubOp(op!)).toContain('GitMoon');
  });
  it('gitmoon_import_status é leitura e exige uuid', () => {
    const op = parseGithubOp({ op: 'gitmoon_import_status', importId: IMPORT_ID });
    expect(op).toEqual({ op: 'gitmoon_import_status', importId: IMPORT_ID });
    expect(isGithubWrite(op!)).toBe(false);
    expect(parseGithubOp({ op: 'gitmoon_import_status', importId: '1' })).toBeNull();
  });
  it('pedido com GitMoom/espelhar liga a ferramenta github', () => {
    expect(wantsGithub(['Pegue a conta do splidpecas e leve para o GitMoom'])).toBe(true);
    expect(wantsGithub(['espelhe o splittpecas'])).toBe(true);
  });
});

describe('Vertal Chat → GitMoon: import', () => {
  it('importa privado + espelho com o token no corpo (nunca na URL), espera terminar e devolve link gitmoon.dev', async () => {
    const { deps, calls } = fakeDeps();
    const out = await mirrorGithubToGitmoon(deps, args);
    expect(out.status).toBe(200);
    expect(out.body).toMatchObject({ ok: true, existing: false, import_status: 'done', refs: 4, pull_mirror: true, gitmoon_repo_id: REPO_ID });
    expect(String(out.body.gitmoon_url)).toMatch(/^https:\/\/gitmoon\.dev\/api\/auth\/vertal\/start\?next=%2Fdashboard%2Frepositories%2F11111111/);
    const post = calls.find((c) => c.path.endsWith('/imports') && c.method === 'POST')!;
    expect(post.path).toBe(`/tenants/vd_${USER}/imports`);
    expect(post.body).toMatchObject({ url: 'https://github.com/kuboprotocol/splittpecas.git', token: 'gho_secret', visibility: 'PRIVATE', mirror: true, issues: false });
    expect(String(post.body?.url)).not.toContain('gho_secret');
    expect(JSON.stringify(out.body)).not.toContain('gho_secret');
    const msg = summarizeGitmoonMirror(out.body);
    expect(msg).toContain('Pronto');
    expect(msg).not.toContain('gitmoon.com');
  });
  it('já existe → não duplica e devolve o link', async () => {
    const { deps, calls } = fakeDeps({ existing: true });
    const out = await mirrorGithubToGitmoon(deps, args);
    expect(out.body).toMatchObject({ ok: true, existing: true, gitmoon_repo_id: REPO_ID });
    expect(calls.filter((c) => c.path.includes('/imports/')).length).toBe(0);
    expect(summarizeGitmoonMirror(out.body)).toContain('já está no seu GitMoon');
  });
  it('repo que o GitHub não mostra → not_found, nada chamado no GitMoon', async () => {
    const { deps, calls } = fakeDeps({ gh: 404 });
    const out = await mirrorGithubToGitmoon(deps, args);
    expect(out.body).toMatchObject({ ok: false, code: 'not_found' });
    expect(calls.some((c) => c.method !== 'GH')).toBe(false);
  });
  it('limite e erro do remoto viram códigos com mensagem', async () => {
    expect((await mirrorGithubToGitmoon(fakeDeps({ importStatus: 429 }).deps, args)).body).toMatchObject({ ok: false, code: 'gitmoon_rate_limited' });
    expect((await mirrorGithubToGitmoon(fakeDeps({ importStatus: 422 }).deps, args)).body).toMatchObject({ ok: false, code: 'gitmoon_remote_error' });
  });
  it('import que falha não vira "pronto"', async () => {
    const out = await mirrorGithubToGitmoon(fakeDeps({ finalStatus: 'failed' }).deps, args);
    expect(out.body).toMatchObject({ ok: false, code: 'gitmoon_import_failed', import_status: 'failed' });
  });
  it('import demorado volta "em andamento" com o link, e o status pode ser consultado depois', async () => {
    const out = await mirrorGithubToGitmoon(fakeDeps({ doneAfter: 1000 }).deps, { ...args, waitMs: 9000 });
    expect(out.body).toMatchObject({ ok: true, import_status: 'running', import_id: IMPORT_ID });
    expect(summarizeGitmoonMirror(out.body)).toContain('em andamento');
    const st = await gitmoonImportStatus(fakeDeps({ doneAfter: 1 }).deps, { userId: USER, importId: IMPORT_ID, gitmoonStartUrl: START });
    expect(st.body).toMatchObject({ ok: true, import_status: 'done' });
    expect(summarizeGithubResult({ op: 'gitmoon_import_status', importId: IMPORT_ID }, st.body)).toContain('Pronto');
  });
});

describe('Vertal Chat → GitMoon: status (live 2026-12-07: id errado → "Não encontrei essa importação")', () => {
  it('aceita o repo no lugar do id', () => {
    expect(parseGithubOp({ op: 'gitmoon_import_status', repo: 'kuboprotocol/splittpecas' })).toEqual({ op: 'gitmoon_import_status', repo: 'kuboprotocol/splittpecas' });
    expect(parseGithubOp({ op: 'gitmoon_import_status' })).toBeNull();
  });
  it('id errado + repo → acha o import mais recente do repositório', async () => {
    const { deps, calls } = fakeDeps();
    const st = await gitmoonImportStatus(deps, { userId: USER, importId: '00000000-0000-0000-0000-000000000000', repo: 'kuboprotocol/splittpecas', gitmoonStartUrl: START });
    expect(st.body).toMatchObject({ ok: true, import_status: 'running', import_id: IMPORT_ID, repo: 'kuboprotocol/splittpecas', pull_mirror: true });
    expect(calls.some((c) => c.path === `/tenants/vd_${USER}/imports?source=${encodeURIComponent('https://github.com/kuboprotocol/splittpecas')}`)).toBe(true);
  });
  it('em andamento não diz que o espelho já está ligado nem que terminou', async () => {
    const st = await gitmoonImportStatus(fakeDeps().deps, { userId: USER, repo: 'kuboprotocol/splittpecas', gitmoonStartUrl: START });
    const msg = summarizeGitmoonMirror(st.body);
    expect(msg).toContain('em andamento');
    expect(msg).toContain('NÃO terminou');
    expect(msg).not.toContain('Espelho ligado');
    expect(msg).toContain('quando a cópia terminar');
  });
});

describe('Vertal Chat: resposta curta no meio de um pedido não é "trivial"', () => {
  const previous = [
    { role: 'user', content: 'Pegue a conta do splidpecas e leve para o GitMoom e deixe tanto quanto no Github' },
    { role: 'assistant', content: 'Beleza, é **splittpecas**. Vou procurar esse repositório e espelho no GitMoon — confirma que pode criar o repositório lá?' },
  ];
  it('"Sim", "Ok", "Positivo", "Continue", "Tudo no automático" e "splittpecas" seguem o caminho completo', () => {
    for (const t of ['Sim', 'Ok', 'Positivo', 'Continue', 'Tudo no automático', 'splittpecas', 'Sim, quero']) {
      expect(isTrivialChat({ lastUserText: t, firstRound: true, previous })).toBe(false);
    }
  });
  it('conversa nova ou papo leve continua rápido', () => {
    expect(isTrivialChat({ lastUserText: 'oi', firstRound: true })).toBe(true);
    expect(isTrivialChat({ lastUserText: 'qual a capital da Austrália?', firstRound: true, previous: [{ role: 'user', content: 'oi' }, { role: 'assistant', content: 'Oi! Tudo bem.' }] })).toBe(true);
  });
});

describe('Vertal Chat: prompt', () => {
  const base = { secretNames: [], today: '2026-12-07', connections: [], localNow: 'segunda', timezone: 'America/Sao_Paulo', memoryEnabled: false, memories: '' };
  it('a ação de espelhar só entra com o gate ligado', () => {
    expect(buildAgentSystemPrompt({ ...base, github: true, gitmoonMirror: true })).toContain('mirror_to_gitmoon');
    expect(buildAgentSystemPrompt({ ...base, github: true })).not.toContain('mirror_to_gitmoon');
    expect(GITMOON_MIRROR_TOOL).toContain('gitmoon.dev');
    expect(GITMOON_MIRROR_TOOL).toContain('nunca invente URL');
  });
});
