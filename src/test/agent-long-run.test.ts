// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { checkEngine } from '../../scripts/vertal-code-ai/engine-guard.mjs';
import {
  LONG_RUN_LIMITS, actionSignature, agentBudgetFor, clampSteps, creditsStopLine, loadLongRunConfig, longRunAllowed,
  loopStopSummary, newLoopState, parseAgentBudget, parseCheckpoint, recordStep, resumeMessage,
} from '../../supabase/functions/_shared/agentLongRun';
import { ensureGitmoonCreateAction, gitmoonCreateAlreadyTried, parseGitmoonCreateRequest } from '../../supabase/functions/_shared/chatGitmoonRoute';
import { langLockLine, replyOffLanguage, userLang } from '../../supabase/functions/_shared/chatLangLock';
import { gitmoonCreateRepo, gitmoonListRepos } from '../../supabase/functions/_shared/gitmoonRepos';
import { describeGithubOp, isGitmoonOnlyOp, isGithubWrite, parseGithubOp } from '../../supabase/functions/_shared/githubOps';

const ME = '5441b397-7be8-44fc-87e8-8057fdb79a0e';

describe('LONG_RUN config', () => {
  it('is on for everyone by default with 2000 steps', () => {
    const cfg = loadLongRunConfig({});
    expect(cfg.enabled).toBe(true);
    expect(cfg.maxSteps).toBe(2000);
    expect(longRunAllowed(cfg, 'any-user')).toBe(true);
    expect(agentBudgetFor(cfg)).toEqual({ max_steps: 2000, max_calls: 2000 + LONG_RUN_LIMITS.extraCalls });
  });
  it('kill switch and allowlist', () => {
    expect(longRunAllowed(loadLongRunConfig({ VERTAL_AGENT_LONG_RUN_ENABLED: 'false' }), ME)).toBe(false);
    const only = loadLongRunConfig({ VERTAL_AGENT_LONG_RUN_USER_IDS: ME });
    expect(longRunAllowed(only, ME)).toBe(true);
    expect(longRunAllowed(only, '00000000-0000-0000-0000-000000000000')).toBe(false);
    expect(longRunAllowed(loadLongRunConfig({ VERTAL_AGENT_LONG_RUN_USER_IDS: '*' }), 'x')).toBe(true);
  });
  it('reads VERTAL_GPU_CONFIG and clamps steps to 20..2000', () => {
    expect(loadLongRunConfig({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_AGENT_MAX_STEPS: 500 }) }).maxSteps).toBe(500);
    expect(loadLongRunConfig({ VERTAL_AGENT_MAX_STEPS: '99999' }).maxSteps).toBe(2000);
    expect(clampSteps(3)).toBe(20);
    expect(parseAgentBudget({ max_steps: 5000, max_calls: 99999 })).toEqual({ max_steps: 2000, max_calls: 2040 });
    expect(parseAgentBudget(null)).toBeNull();
  });
});

describe('LONG_RUN loop guard', () => {
  const a = { tool: 'api_request', method: 'GET', url: 'https://api.gitmoon.dev/repos' };
  it('nudges at 3 identical failures and stops at 5', () => {
    let st = newLoopState();
    const verdicts: string[] = [];
    for (let i = 0; i < 5; i++) {
      const r = recordStep(st, a, false);
      st = r.state;
      verdicts.push(r.verdict);
    }
    expect(verdicts).toEqual(['ok', 'ok', 'nudge', 'ok', 'stop']);
    expect(st.stopReason).toBe('same_action_failing');
  });
  it('stops after 8 different failures in a row; success resets the streak', () => {
    let st = newLoopState();
    let last: string = 'ok';
    for (let i = 0; i < 7; i++) {
      const r = recordStep(st, { tool: 'x', n: i }, false);
      st = r.state;
      last = r.verdict;
    }
    expect(last).toBe('ok');
    st = recordStep(st, { tool: 'y' }, true).state;
    expect(st.streak).toBe(0);
    for (let i = 0; i < 8; i++) {
      const r = recordStep(st, { tool: 'z', n: i }, false);
      st = r.state;
      last = r.verdict;
    }
    expect(last).toBe('stop');
    expect(st.stopReason).toBe('too_many_failures');
  });
  it('2000 successful steps never stop by the guard', () => {
    let st = newLoopState();
    for (let i = 0; i < 2000; i++) {
      const r = recordStep(st, { tool: 'web_search', query: `q${i}` }, true);
      expect(r.verdict).toBe('ok');
      st = r.state;
    }
    expect(st.steps).toBe(2000);
  });
  it('signature ignores key order and case', () => {
    expect(actionSignature({ b: 'X', a: 1, tool: 't' })).toBe(actionSignature({ tool: 't', a: 1, b: 'x' }));
  });
  it('user-facing lines follow the language', () => {
    expect(creditsStopLine(12)).toMatch(/créditos acabaram/);
    expect(creditsStopLine(12, 'en')).toMatch(/credits ran out/);
    expect(loopStopSummary('budget', 2000)).toMatch(/2000 passos/);
  });
  it('checkpoint expires and resume text carries the request', () => {
    const now = Date.now();
    const c = { v: 1 as const, conversationId: 'c1', request: 'crie 60 arquivos', steps: 42, maxSteps: 2000, progress: ['ok 1'], updatedAt: now };
    expect(parseCheckpoint(JSON.stringify(c), now)?.steps).toBe(42);
    expect(parseCheckpoint(JSON.stringify({ ...c, updatedAt: now - 13 * 3600_000 }), now)).toBeNull();
    expect(resumeMessage(c)).toMatch(/passo 42 de 2000/);
  });
});

describe('GitMoon create repository (fix 2026-12-20)', () => {
  it('parses the exact request from the screenshot', () => {
    expect(parseGitmoonCreateRequest("Crie um novo repositório público 'vertal-industrial-skills' no GitMoon (conta @kuboprotocol)")).toEqual({ name: 'vertal-industrial-skills', private: false });
    expect(parseGitmoonCreateRequest('crie um repositório público teste no GitMoon')).toEqual({ name: 'teste', private: false });
    expect(parseGitmoonCreateRequest('crie um repositório privado chamado meu-app no gitmoon')).toEqual({ name: 'meu-app', private: true });
    expect(parseGitmoonCreateRequest('crie um repositório público teste no GitMoon chamado teste-hark-20261220')).toEqual({ name: 'teste-hark-20261220', private: false });
    expect(parseGitmoonCreateRequest('create a public repo on GitMoon named my-lib')).toEqual({ name: 'my-lib', private: false });
    expect(parseGitmoonCreateRequest('crie um repositório no GitHub')).toBeNull();
    expect(parseGitmoonCreateRequest('crie um repositório no GitMoon')).toBeNull(); // sem nome: o modelo pergunta
  });
  it('replaces MCP / invented API / Navigator with the deterministic op', () => {
    const r = ensureGitmoonCreateAction({
      enabled: true, final: false, firstRound: false, alreadyTried: false,
      lastUserText: "Crie um repositório público 'vertal-industrial-skills' no GitMoon",
      actions: [{ tool: 'mcp_call', server: 'GitMoon', method: 'call_tool', name: 'create_repository' }, { tool: 'api_request', method: 'GET', url: 'https://api.gitmoon.dev/user' }],
    });
    expect(r.forced).toBe(true);
    expect(r.replaced).toBe(2);
    expect(r.actions).toEqual([{ tool: 'github', op: 'gitmoon_create_repo', name: 'vertal-industrial-skills', private: false, readme: true }]);
  });
  it('does not force twice or on the final round', () => {
    const base = { enabled: true, firstRound: true, lastUserText: "crie o repositório 'x1' no GitMoon", actions: [] };
    expect(ensureGitmoonCreateAction({ ...base, final: true, alreadyTried: false }).forced).toBe(false);
    expect(ensureGitmoonCreateAction({ ...base, final: false, alreadyTried: true }).forced).toBe(false);
    expect(gitmoonCreateAlreadyTried([{ tool: 'github', summary: 'Repositório x1 criado no seu GitMoon (público)' }])).toBe(true);
  });
  it('op parses as a GitMoon-only write (no GitHub connection needed)', () => {
    const op = parseGithubOp({ op: 'gitmoon_create_repo', name: 'vertal-industrial-skills', visibility: 'public' })!;
    expect(op).toEqual({ op: 'gitmoon_create_repo', name: 'vertal-industrial-skills', private: false, readme: true });
    expect(isGithubWrite(op)).toBe(true);
    expect(isGitmoonOnlyOp(op.op)).toBe(true);
    expect(describeGithubOp(op)).toMatch(/PÚBLICO "vertal-industrial-skills"/);
    expect(parseGithubOp({ op: 'gitmoon_create_repo', name: 'kuboprotocol/meu-repo' })).toMatchObject({ name: 'meu-repo', private: true });
    expect(parseGithubOp({ op: 'gitmoon_create_repo', name: 'bad name!' })).toBeNull();
  });
  it('calls the Service API on the person tenant with a README commit', async () => {
    const calls: Array<{ path: string; body?: unknown }> = [];
    const gm = async (path: string, init: { method?: string; body?: string } = {}) => {
      calls.push({ path, body: init.body ? JSON.parse(init.body) : undefined });
      if (path === '/tenants') return { status: 200, body: { created: false } };
      if (path.endsWith('/repositories')) return { status: 201, body: { created: true, repository: { id: 'aaaaaaaa-1111-2222-3333-444444444444', name: 'vertal-industrial-skills', visibility: 'PUBLIC' } } };
      return { status: 201, body: { commit: { sha: 'abc123' } } };
    };
    const out = await gitmoonCreateRepo(gm, { userId: ME, email: 'k@x.com', repo: { name: 'vertal-industrial-skills', private: false, readme: true } });
    expect(out.status).toBe(200);
    expect(out.body).toMatchObject({ ok: true, created: true, visibility: 'PUBLIC', readme: true, head_sha: 'abc123', public_url: 'https://gitmoon.dev/r/aaaaaaaa-1111-2222-3333-444444444444' });
    expect(calls[1].path).toBe(`/tenants/vd_${ME}/repositories`);
    expect(calls[1].body).toMatchObject({ visibility: 'PUBLIC', defaultBranch: 'main' });
    expect(calls[2].path).toBe('/repositories/aaaaaaaa-1111-2222-3333-444444444444/commits');
  });
  it('existing repo is reused and nothing is changed', async () => {
    const gm = async (path: string) => path === '/tenants'
      ? { status: 200, body: {} }
      : { status: 200, body: { created: false, repository: { id: 'bbbbbbbb-1111-2222-3333-444444444444', name: 'x', visibility: 'PRIVATE' } } };
    const out = await gitmoonCreateRepo(gm, { userId: ME, repo: { name: 'x', private: false, readme: true } });
    expect(out.body).toMatchObject({ ok: true, already_existed: true, readme: false, visibility_mismatch: true, public_url: null });
  });
  it('lists repos', async () => {
    const gm = async (path: string) => path === '/tenants' ? { status: 200, body: {} } : { status: 200, body: { repositories: [{ id: 'c', name: 'r1', visibility: 'PUBLIC' }] } };
    const out = await gitmoonListRepos(gm, { userId: ME, max: 5 });
    expect(out.body).toMatchObject({ ok: true, total: 1 });
  });
});

describe('CHAT_LANG_LOCK', () => {
  it('detects the English narration from the screenshot as off-language for a pt user', () => {
    const lang = userLang(["Crie um novo repositório público 'vertal-industrial-skills' no GitMoon da minha conta"]);
    expect(lang).toBe('pt');
    expect(replyOffLanguage('I am going to search the web to identify the exact API structure of GitMoon (Gitea or custom engine) so we can bypass the browser redirects and create the repository directly via API.', lang)).toBe(true);
    expect(replyOffLanguage('Vou criar o repositório público no seu GitMoon agora e te mando o link.', lang)).toBe(false);
    expect(langLockLine('pt')).toMatch(/Nunca narre em inglês/);
  });
});

describe('LONG_RUN · engine guard', () => {
  it('motor intacto: só linhas novas com os marcadores', () => {
    let res: { violations: string[] } | null = null;
    try {
      res = checkEngine();
    } catch {
      return; // sem origin/main (checkout raso): o CI roda com a base
    }
    expect(res.violations).toEqual([]);
  });
});

describe('LONG_RUN · passos na tela', () => {
  it('mostra só os últimos 30 e mantém índices absolutos', async () => {
    const { appendStep, updateStep, hiddenStepsLine, VISIBLE_STEPS } = await import('../lib/longRun/steps');
    let v = { steps: [] as { label: string; state: 'running' | 'done' | 'error' }[], stepsHidden: 0 };
    for (let i = 0; i < 150; i++) {
      v = appendStep(v, { label: `p${i}`, state: 'running' });
      v = updateStep(v, i, (s) => ({ ...s, state: 'done' }));
    }
    expect(v.steps.length).toBe(VISIBLE_STEPS);
    expect(v.stepsHidden).toBe(120);
    expect(v.steps[0].label).toBe('p120');
    expect(updateStep(v, 5, (s) => ({ ...s, state: 'error' }))).toBe(v); // passo que saiu: nada muda
    expect(hiddenStepsLine(120, 150)).toBe('+120 passos anteriores · 150 no total');
  });
  it('não tira passo que ainda está rodando', async () => {
    const { appendStep } = await import('../lib/longRun/steps');
    let v = { steps: [{ label: 'longo', state: 'running' as const }], stepsHidden: 0 };
    for (let i = 0; i < 40; i++) v = appendStep(v as never, { label: `x${i}`, state: 'done' }) as never;
    expect(v.steps[0].label).toBe('longo');
    expect(v.stepsHidden).toBe(0);
  });
});

describe('GITMOON_REPOS · frase de recusa com a ação na rodada', () => {
  it('troca "não consigo" por aviso neutro no idioma', async () => {
    const { gitmoonReplyFix } = await import('../../supabase/functions/_shared/chatGitmoonRoute');
    const acts = [{ tool: 'github', op: 'gitmoon_create_repo', name: 'teste', private: false, readme: true }];
    expect(gitmoonReplyFix('Não consigo criar o repositório direto no GitMoon por aqui — não tenho ferramenta.', acts as never, 'pt')).toBe('Criando o repositório público **teste** no seu GitMoon (você confirma no cartão).');
    expect(gitmoonReplyFix('Vou criar o repositório teste.', acts as never, 'pt')).toBeNull();
    expect(gitmoonReplyFix('Não consigo.', [] as never, 'pt')).toBeNull();
    expect(gitmoonReplyFix("I can't do that", acts as never, 'en')).toMatch(/^Creating the public repository/);
  });
});
