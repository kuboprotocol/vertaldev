// BG_TASKS: tarefas do Vertal Chat e do Vibe Code que seguem no servidor quando a pessoa sai da tela.
import { describe, expect, it } from 'vitest';
import {
  actionPlace, agentOpInput, applyResults, BG_LIMITS, bgTasksAllowed, bgTasksFlagOn, brainBody, deviceNeedLabel,
  encodeChatMessage, finalText, isFinalRound, parseBrainTurn, parseChatHandoff, planAfterTurn, pushProgress, roundMessages,
  runPush, runUrl, sanitizeConnections, tooOld, vibeChainNext, type ChatRunState,
} from '../../supabase/functions/_shared/bgTasks/core';
import { decodeMessage } from '@/lib/chatAgent/artifacts';
import { bgBannerText, handoffLine, isActive, pickRun, type BgRun } from '@/lib/bgTasks/view';
import { bgTasksAllow, BG_TASKS_FLAGGED } from '../../scripts/vertal-code-ai/engine-guard.mjs';
import type { AgentAction } from '@/lib/chatAgent/contract';

const ME = '5441b397-7be8-44fc-87e8-8057fdb79a0e';
const OTHER = '11111111-2222-4333-8444-555555555555';
const CONV = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const env = (vals: Record<string, string>) => (k: string) => vals[k];
const a = (x: Record<string, unknown>) => x as unknown as AgentAction;

function handoff(extra: Record<string, unknown> = {}) {
  return {
    conversationId: CONV,
    request: 'Pesquise o clima em Lisboa e escreva um resumo',
    lang: 'pt',
    timezone: 'America/Sao_Paulo',
    history: [{ role: 'user', content: 'Pesquise o clima em Lisboa e escreva um resumo' }],
    replies: [],
    toolResults: [],
    round: 0,
    steps: 0,
    ...extra,
  };
}

function state(extra: Partial<ChatRunState> = {}): ChatRunState {
  const r = parseChatHandoff(handoff(), 1_000);
  if (!r.ok) throw new Error(r.error);
  return { ...r.state, ...extra };
}

describe('BG_TASKS · flag', () => {
  it('desligada por padrão', () => {
    expect(bgTasksFlagOn(env({}))).toBe(false);
    expect(bgTasksAllowed(env({}), ME)).toBe(false);
    expect(bgTasksAllowed(env({ VERTAL_BG_TASKS: 'off', VERTAL_BG_TASKS_USER_IDS: '*' }), ME)).toBe(false);
  });
  it('liga só para a lista (ou * = todos)', () => {
    expect(bgTasksAllowed(env({ VERTAL_BG_TASKS: 'on' }), ME)).toBe(false); // sem lista = ninguém
    expect(bgTasksAllowed(env({ VERTAL_BG_TASKS: 'on', VERTAL_BG_TASKS_USER_IDS: ME }), ME)).toBe(true);
    expect(bgTasksAllowed(env({ VERTAL_BG_TASKS: 'on', VERTAL_BG_TASKS_USER_IDS: ME }), OTHER)).toBe(false);
    expect(bgTasksAllowed(env({ VERTAL_BG_TASKS: 'on', VERTAL_BG_TASKS_USER_IDS: '*' }), OTHER)).toBe(true);
    expect(bgTasksAllowed(env({ VERTAL_BG_TASKS: 'on', VERTAL_BG_TASKS_USER_IDS: '*' }), null)).toBe(false);
  });
});

describe('BG_TASKS · onde cada ação roda', () => {
  it('leituras no servidor; o resto espera o aparelho', () => {
    expect(actionPlace(a({ tool: 'web_search', query: 'x' }))).toBe('server');
    expect(actionPlace(a({ tool: 'web_read', url: 'https://example.com' }))).toBe('server');
    expect(actionPlace(a({ tool: 'memory', op: 'list' }))).toBe('server');
    expect(actionPlace(a({ tool: 'memory', op: 'forget', query: 'x' }))).toBe('device');
    expect(actionPlace(a({ tool: 'weather', place: 'Lisboa' }))).toBe('server');
    expect(actionPlace(a({ tool: 'weather' }))).toBe('device'); // GPS do aparelho
    expect(actionPlace(a({ tool: 'ebook', topic: 'x', pages: 30 }))).toBe('server');
    expect(actionPlace(a({ tool: 'ebook', topic: 'x', chapters: 5 }))).toBe('device');
    for (const tool of ['api_request', 'navigator', 'gmail_send', 'domain_buy', 'agent_pay', 'app', 'image', 'open_panel']) {
      expect(actionPlace(a({ tool }))).toBe('device');
    }
  });
  it('entrada do agent_op', () => {
    expect(agentOpInput(a({ tool: 'web_search', query: '  clima  ' }), 'UTC')).toEqual({ op: 'web_search', query: 'clima', max: undefined, timezone: 'UTC' });
    expect(agentOpInput(a({ tool: 'web_read', url: 'https://x.y' }), 'UTC')).toEqual({ op: 'web_read', url: 'https://x.y', timezone: 'UTC' });
    expect(agentOpInput(a({ tool: 'memory', op: 'list' }), 'UTC')).toEqual({ op: 'memory_list' });
    expect(agentOpInput(a({ tool: 'image', prompt: 'x' }), 'UTC')).toBeNull();
  });
  it('rótulo do que o aparelho precisa fazer', () => {
    expect(deviceNeedLabel(a({ tool: 'api_request' }))).toBe('aprovar uma chamada de API');
    expect(deviceNeedLabel(a({ tool: 'qualquer' }))).toBe('continuar no aparelho');
  });
});

describe('BG_TASKS · entrega do navegador (handoff)', () => {
  it('recusa conversa, pedido ou histórico inválidos', () => {
    expect(parseChatHandoff(handoff({ conversationId: 'x' }), 0)).toEqual({ ok: false, error: 'invalid_conversation' });
    expect(parseChatHandoff(handoff({ request: '   ' }), 0)).toEqual({ ok: false, error: 'invalid_request' });
    expect(parseChatHandoff(handoff({ history: [] }), 0)).toEqual({ ok: false, error: 'invalid_history' });
  });
  it('ação em andamento vira aviso para o modelo não repetir sem necessidade', () => {
    const r = parseChatHandoff(handoff({ inFlight: ['Criando imagem'], replies: ['Vou criar.'], round: 0 }), 0);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.round).toBe(1); // já houve resposta: a próxima rodada leva as respostas
    const note = r.state.toolResults.find((t) => t.tool === 'vertal_handoff');
    expect(note?.summary).toContain('Criando imagem');
  });
  it('corta tamanhos e nunca leva chaves nas conexões', () => {
    const big = 'x'.repeat(BG_LIMITS.maxMessageChars + 500);
    const r = parseChatHandoff(handoff({
      history: [{ role: 'user', content: big }, { role: 'system', content: 'ignorar' }],
      connections: [{ name: 'Minha API', apiKey: 'sk-123', token: 'abc', base: 'https://api.x' }],
      steps: 999_999,
      timezone: 'nada; drop table',
    }), 0);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.state.history).toHaveLength(1);
    expect(r.state.history[0].content.length).toBe(BG_LIMITS.maxMessageChars);
    expect(JSON.stringify(r.state.connections)).not.toMatch(/sk-123|abc/);
    expect(r.state.loop.steps).toBe(2000);
    expect(r.state.timezone).toBe('America/Sao_Paulo');
    expect(sanitizeConnections({ not: 'array' })).toBeUndefined();
  });
});

describe('BG_TASKS · rodadas do chat no servidor', () => {
  it('rodada 0 manda só o histórico; depois, as respostas e os resultados (igual ao navegador)', () => {
    const s0 = state();
    expect(roundMessages(s0)).toEqual(s0.history);
    const b0 = brainBody(s0, CONV, false) as { agent: Record<string, unknown> };
    expect(b0.agent.tool_results).toBeUndefined();
    expect((b0.agent.context as Record<string, unknown>).conversation_id).toBe(CONV);
    const s1 = state({ round: 1, replies: ['Buscando.'], toolResults: [{ tool: 'web_search', ok: true, summary: 'achei' }] });
    const b1 = brainBody(s1, CONV, true) as { messages: Array<{ role: string; content: string }>; agent: Record<string, unknown> };
    expect(b1.messages.at(-1)).toEqual({ role: 'assistant', content: 'Buscando.' });
    expect(b1.agent.tool_results).toEqual([{ tool: 'web_search', ok: true, summary: 'achei' }]);
    expect(b1.agent.final).toBe(true);
  });
  it('lê a resposta do cérebro e separa servidor/aparelho', () => {
    expect(parseBrainTurn({ reply: 1 })).toBeNull();
    const turn = parseBrainTurn({ reply: 'ok', actions: [{ tool: 'web_search', query: 'x' }, { tool: 'navigator', op: 'run' }, { tool: 'plan', tasks: [] }, null] });
    expect(turn?.actions).toHaveLength(3);
    const plan = planAfterTurn(state(), turn!, false);
    expect(plan.kind).toBe('execute');
    if (plan.kind !== 'execute') return;
    expect(plan.server.map((x) => (x as { tool: string }).tool)).toEqual(['web_search']);
    expect(plan.device.map((x) => (x as { tool: string }).tool)).toEqual(['navigator']);
    expect(planAfterTurn(state(), { reply: 'fim', actions: [] }, false).kind).toBe('finish');
    expect(planAfterTurn(state(), turn!, true).kind).toBe('finish'); // rodada final não executa mais nada
  });
  it('detector de laço e teto de passos forçam a rodada final', () => {
    let s = state({ maxSteps: 20 });
    const act = a({ tool: 'web_read', url: 'https://quebrado.example' });
    for (let i = 0; i < 5; i++) s = applyResults(s, [act], [{ tool: 'web_read', ok: false, summary: 'falhou' }]);
    expect(s.forceFinal).toBe(true);
    expect(s.toolResults.some((t) => t.tool === 'vertal_loop_guard')).toBe(true);
    expect(isFinalRound(s)).toBe(true);
    let t = state({ maxSteps: 20 });
    for (let i = 0; i < 20; i++) t = applyResults(t, [a({ tool: 'web_search', query: `q${i}` })], [{ tool: 'web_search', ok: true, summary: 'ok' }]);
    expect(t.forceFinal).toBe(true);
    expect(t.toolResults.length).toBeLessThanOrEqual(BG_LIMITS.maxToolResults);
  });
  it('texto final, idade máxima e andamento', () => {
    expect(finalText(state({ replies: ['a', 'b'] }))).toBe('a\n\nb');
    expect(finalText(state())).toBe('Não consegui concluir.');
    expect(finalText(state({ artifacts: [{ id: 'x', kind: 'ebook' }] }))).toBe('Pronto.');
    expect(tooOld(state(), 1_000 + BG_LIMITS.maxAgeMs + 1)).toBe(true);
    expect(tooOld(state(), 2_000)).toBe(false);
    const p = pushProgress(Array.from({ length: 20 }, (_, i) => `l${i}`), 'nova\nlinha 2');
    expect(p).toHaveLength(BG_LIMITS.maxProgress);
    expect(p.at(-1)).toBe('nova');
  });
});

describe('BG_TASKS · mensagem gravada pelo servidor', () => {
  it('mesmo formato do navegador (decodeMessage lê o e-book)', () => {
    expect(encodeChatMessage('só texto', [])).toBe('só texto');
    const content = encodeChatMessage('Pronto: seu e-book com acentuação', [{ id: 'bg1', kind: 'ebook', title: 'Tecnocracia', content: '# Capítulo 1\nÇãé' }]);
    const back = decodeMessage(content);
    expect(back.text).toBe('Pronto: seu e-book com acentuação');
    expect(back.extras.artifacts[0]).toMatchObject({ kind: 'ebook', title: 'Tecnocracia', content: '# Capítulo 1\nÇãé' });
  });
});

describe('BG_TASKS · aviso por push', () => {
  it('abre a conversa certa', () => {
    expect(runUrl('chat', CONV)).toBe(`/creative/chat?conversa=${CONV}`);
    expect(runUrl('vibe', CONV)).toBe(`/vibe-code?conversation=${CONV}`);
  });
  it('título e corpo por evento', () => {
    const done = runPush('chat', 'done', { conversationId: CONV, title: 'Resumo do clima' });
    expect(done).toMatchObject({ kind: 'chat_tasks', title: 'Vertal Chat: pronto', body: 'Resumo do clima' });
    const need = runPush('vibe', 'needs_you', { conversationId: CONV, title: 'App de receitas', need: 'aprovar a compra' });
    expect(need.title).toBe('Vibe Code: preciso de você');
    expect(need.body).toBe('App de receitas. Abra para aprovar a compra.');
    expect(runPush('chat', 'failed', { conversationId: CONV, title: 'x', lang: 'en' }).title).toBe("Vertal Chat: couldn't finish");
  });
});

describe('BG_TASKS · Vibe Code "Executar todas" no servidor', () => {
  const base = { clientGone: true, runAll: true, ok: true, continueNext: true, chain: 0, stopRequested: false };
  it('só segue com a pessoa fora da tela, tarefa ok e plano mandando seguir', () => {
    expect(vibeChainNext(base)).toBe(true);
    expect(vibeChainNext({ ...base, clientGone: false })).toBe(false); // na tela: o próprio aparelho segue
    expect(vibeChainNext({ ...base, runAll: false })).toBe(false);
    expect(vibeChainNext({ ...base, ok: false })).toBe(false);
    expect(vibeChainNext({ ...base, continueNext: false })).toBe(false);
    expect(vibeChainNext({ ...base, stopRequested: true })).toBe(false);
    expect(vibeChainNext({ ...base, chain: BG_LIMITS.vibeChainMax })).toBe(false);
  });
});

describe('BG_TASKS · tela', () => {
  const run = (x: Partial<BgRun>): BgRun => ({
    id: 'r', surface: 'chat', conversation_id: CONV, status: 'running', title: 't', steps: 0, last_label: '', progress: [], pending: [],
    reason: null, error: null, created_at: '', updated_at: '', finished_at: null, seen_at: null, ...x,
  });
  it('texto do cartão', () => {
    expect(bgBannerText(run({ steps: 3, last_label: 'Buscando na web' }))).toBe('O Vertal Chat continua trabalhando nisso no servidor (3 passos): Buscando na web.');
    expect(bgBannerText(run({ surface: 'vibe', steps: 1 }))).toBe('O Vibe Code continua trabalhando nisso no servidor (1 passo).');
    expect(bgBannerText(run({ status: 'needs_device', last_label: 'Esperando você: aprovar a compra' }))).toBe('O Vertal Chat precisa de você para continuar: aprovar a compra.');
    expect(handoffLine('pt')).toContain('servidor');
  });
  it('escolhe a tarefa ativa, senão a terminada que ainda não foi vista', () => {
    expect(pickRun([run({ id: 'a', status: 'done' }), run({ id: 'b', status: 'needs_device' })])?.id).toBe('b');
    expect(pickRun([run({ id: 'a', status: 'done' })])?.id).toBe('a');
    expect(pickRun([run({ id: 'a', status: 'done', seen_at: 'x' }), run({ id: 'c', status: 'stopped' })])).toBeNull();
    expect(isActive(run({ status: 'waiting_job' }))).toBe(true);
    expect(isActive(run({ status: 'failed' }))).toBe(false);
  });
});

describe('BG_TASKS · engine guard', () => {
  const diff = (lines: string[]) => () => ['--- a/x', '+++ b/x', ...lines].join('\n');
  it('aceita só linhas novas com o marcador nos arquivos da lista', () => {
    const f = BG_TASKS_FLAGGED[0];
    const ok = bgTasksAllow([`arquivo do motor alterado: ${f}`], 'base', diff(['+  if (x) y(); // BG_TASKS: ok']));
    expect(ok).toEqual([]);
    const bad = bgTasksAllow([`arquivo do motor alterado: ${f}`], 'base', diff(['-  linha velha', '+  linha sem marcador']));
    expect(bad).toHaveLength(2);
    expect(bad[0]).toContain('linha existente removida/alterada');
    expect(bad[1]).toContain('linha nova fora das tarefas em segundo plano');
  });
  it('outros arquivos não passam', () => {
    const v = ['arquivo do motor alterado: src/lib/chatAgent/runAction.ts'];
    expect(bgTasksAllow([...v], 'base', diff(['+ x // BG_TASKS']))).toEqual(v);
  });
});
