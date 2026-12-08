// @vitest-environment node
// Crescer na internet (WEB_GROWTH): núcleo, rota do servidor com dublês, ponte com o Esquadrão, rota interna do
// Navigator e a guarda do motor. Nada aqui chama rede de verdade.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { functions: { invoke: vi.fn(async () => ({ data: null, error: new Error('not_found') })) } },
}));
import {
  CHANNELS, GROWTH_LIMITS, buildReport, effectiveReplyCap, forbiddenGrowthAsk, indexNowBody, learnFromMetrics, normalizeChannel,
  normalizeSignals, parseArticleIdeas, parsePastedMetrics, parsePostDrafts, parseProfile, parseReplyDraft, parseTrendsRss,
  parseWebGrowthAction, postBlocked, replyBlocked, replyIntentUrl, scoreSignals, textProblem, trendsForNiche, wantsWebGrowth,
  webGrowthAllowed, webGrowthConfig, webGrowthEnvFrom, WEB_GROWTH_DEFAULT_USER_IDS, type GrowthProfile, type MetricRow,
} from '../../supabase/functions/_shared/webGrowth/core';
import { webGrowthEdge, webGrowthSquadContext, type WebGrowthDeps } from '../../supabase/functions/_shared/webGrowth/edge';
import { capStateFrom, type GrowthStore, type NewOpp, type OppRow } from '../../supabase/functions/_shared/webGrowth/store';
import { marketingSquadEdge } from '../../supabase/functions/_shared/marketingSquad/edge';
import { buildAgentMessages, squadAgent } from '../../supabase/functions/_shared/marketingSquad/core';
import { parseGrowthInternalBody, handleInternalGrowth } from '../../worker/navigatorGrowth';
import { runWebGrowth } from '@/lib/webGrowth/runWebGrowth';
import { WEB_GROWTH_FLAGGED, WEB_GROWTH_LINE } from '../../scripts/vertal-code-ai/engine-guard.mjs';

const LAERCIO = WEB_GROWTH_DEFAULT_USER_IDS[0];
const OTHER = '11111111-2222-3333-4444-555555555555';
const ON = { VERTAL_WEB_GROWTH_ENABLED: 'true' };
const NOW = new Date('2026-12-08T18:00:00Z'); // 15:00 em Brasília

// ─────────────────────────────── núcleo ───────────────────────────────

describe('flag', () => {
  it('desligada por padrão, mesmo para o Laércio', () => {
    expect(webGrowthAllowed({}, LAERCIO)).toBe(false);
    expect(webGrowthAllowed({ VERTAL_WEB_GROWTH_ENABLED: 'false' }, LAERCIO)).toBe(false);
  });
  it('ligada sem lista = só a conta do Laércio; "*" = todos; lista explícita', () => {
    expect(webGrowthAllowed(ON, LAERCIO)).toBe(true);
    expect(webGrowthAllowed(ON, OTHER)).toBe(false);
    expect(webGrowthAllowed({ ...ON, VERTAL_WEB_GROWTH_USER_IDS: '*' }, OTHER)).toBe(true);
    expect(webGrowthAllowed({ ...ON, VERTAL_WEB_GROWTH_USER_IDS: OTHER }, OTHER)).toBe(true);
    expect(webGrowthAllowed({ ...ON, VERTAL_WEB_GROWTH_USER_IDS: OTHER }, LAERCIO)).toBe(false);
  });
  it('lê do VERTAL_GPU_CONFIG e o segredo avulso vence', () => {
    const env = webGrowthEnvFrom({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_WEB_GROWTH_ENABLED: true, VERTAL_WEB_GROWTH_USER_IDS: ['*'], OTHER_KEY: 'x' }) });
    expect(webGrowthAllowed(env, OTHER)).toBe(true);
    expect(env.OTHER_KEY).toBeUndefined();
    const env2 = webGrowthEnvFrom({ VERTAL_WEB_GROWTH_ENABLED: 'false', VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_WEB_GROWTH_ENABLED: 'true' }) });
    expect(webGrowthAllowed(env2, LAERCIO)).toBe(false);
  });
  it('config: cobrança desligada por padrão, tetos com limite rígido, API do X desligada', () => {
    const c = webGrowthConfig({});
    expect(c.charge).toBe(false);
    expect(c.radarCredits).toBe(2);
    expect(c.xReads).toBe('navigator');
    expect(c.xApiReads).toBe(false);
    expect(webGrowthConfig({ VERTAL_WEB_GROWTH_MAX_REPLIES_DAY: '999' }).maxRepliesDay).toBe(GROWTH_LIMITS.hardRepliesPerDay);
    expect(webGrowthConfig({ VERTAL_WEB_GROWTH_X_BEARER_ENV: 'bad name;' }).xBearerEnv).toBeNull();
  });
});

describe('configuração e trava contra crescimento falso', () => {
  it('valida e limpa o perfil', () => {
    const p = parseProfile({ niche: 'IA para devs', topics: 'IA, vibe coding, IA', langs: ['pt_BR', 'en'], channels: ['twitter', 'reddit', 'blog', 'nada'], watch: { x: ['@levelsio', 'https://x.com/paulg'] }, handles: { x: '@LaercioBorgess1' }, siteUrl: 'vertal.dev', goals: { followers: '1000', byDate: '2027-01-31' }, repliesPerDay: 99 });
    expect(p.topics).toEqual(['IA', 'vibe coding']);
    expect(p.langs).toEqual(['pt-BR', 'en']);
    expect(p.channels).toEqual(['x', 'communities', 'web']);
    expect(p.watch.x).toEqual(['levelsio', 'paulg']);
    expect(p.handles.x).toBe('LaercioBorgess1');
    expect(p.siteUrl).toBe('https://vertal.dev');
    expect(p.goals.followers).toBe(1000);
    expect(p.repliesPerDay).toBe(GROWTH_LIMITS.hardRepliesPerDay);
  });
  it('recusa meta de crescimento falso', () => {
    expect(() => parseProfile({ niche: 'quero comprar seguidores' })).toThrow();
    expect(forbiddenGrowthAsk('usar 20 bots para curtir')).toBeTruthy();
    expect(forbiddenGrowthAsk('gerenciar várias contas e seguir/deixar de seguir')).toBeTruthy();
    expect(forbiddenGrowthAsk('follow/unfollow em massa')).toBeTruthy();
    expect(forbiddenGrowthAsk('quero crescer falando de IA')).toBeNull();
  });
  it('canal: apelidos', () => {
    expect(normalizeChannel('Twitter')).toBe('x');
    expect(normalizeChannel('fóruns')).toBe('communities');
    expect(normalizeChannel('SEO')).toBe('web');
    expect(normalizeChannel('tiktok')).toBeNull();
  });
  it('intenção na conversa', () => {
    expect(wantsWebGrowth(['quero ganhar seguidores no X'])).toBe(true);
    expect(wantsWebGrowth(['grow my followers'])).toBe(true);
    expect(wantsWebGrowth(['qual a capital da Austrália?'])).toBe(false);
  });
});

const sig = (over: Record<string, unknown>) => ({ url: `https://x.com/a/status/${Math.floor(Math.random() * 1e12) + 1e11}`, text: 'post sobre IA', author: 'a', ...over });

describe('radar: pontuação', () => {
  it('normaliza: só https público, sem duplicar, id do X do link', () => {
    const s = normalizeSignals([
      { url: 'https://x.com/a/status/123456789', text: 'oi' },
      { url: 'https://x.com/a/status/123456789?s=20', text: 'dup' },
      { url: 'http://inseguro.com', text: 'x' },
      { url: 'javascript:alert(1)', text: 'x' },
      { url: 'https://reddit.com/r/x', title: 'só título' },
    ], 'x', 'navigator');
    expect(s.map((x) => x.url)).toEqual(['https://x.com/a/status/123456789', 'https://reddit.com/r/x']);
    expect(s[0].postId).toBe('123456789');
  });
  it('fora da curva + salvamentos + recente vence; velho cai', () => {
    const created = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();
    const s = normalizeSignals([
      sig({ text: 'normal', createdAt: created(3), metrics: { likes: 20, replies: 2, views: 3000 } }),
      sig({ text: 'normal 2', createdAt: created(3), metrics: { likes: 25, replies: 3, views: 3500 } }),
      sig({ text: 'normal 3', createdAt: created(3), metrics: { likes: 18, replies: 1, views: 2800 } }),
      sig({ text: 'viral com IA', createdAt: created(2), metrics: { likes: 900, replies: 120, bookmarks: 400, views: 30000 }, authorFollowers: 20000 }),
      sig({ text: 'velho viral', createdAt: created(200), metrics: { likes: 900, replies: 120, bookmarks: 50, views: 90000 } }),
    ], 'x', 'navigator');
    const scored = scoreSignals(s, ['IA'], NOW);
    expect(scored[0].text).toBe('viral com IA');
    expect(scored[0].reasons).toEqual(expect.arrayContaining(['abnormal', 'high_bookmark_rate', 'fresh', 'on_topic', 'mid_size_author']));
    expect(scored[0].lift).toBeGreaterThan(3);
    const old = scored.find((x) => x.text === 'velho viral')!;
    expect(old.score).toBeLessThan(scored[0].score);
  });
  it('sem métricas (busca pública): relevância e pergunta', () => {
    const s = normalizeSignals([{ url: 'https://news.ycombinator.com/item?id=1', title: 'Ask HN: como usar IA no código?', text: '' }, { url: 'https://reddit.com/r/x/1', title: 'gatos', text: 'fofos' }], 'communities', 'web');
    const scored = scoreSignals(s, ['IA'], NOW);
    expect(scored[0].url).toContain('ycombinator');
    expect(scored[0].reasons).toEqual(expect.arrayContaining(['on_topic', 'question']));
  });
});

describe('tetos e regras do texto', () => {
  const caps = { repliesToday: 0, authorsToday: [] as string[], repliedUrls: [] as string[], recentReplyTexts: [] as string[], postsTodayByChannel: {} };
  it('teto diário, 1 por autor, nunca o mesmo post nem o mesmo texto', () => {
    expect(replyBlocked({ ...caps, repliesToday: 10 }, 10, { url: 'https://x.com/a/status/1', text: 'ok', channel: 'x' })).toBe('daily_reply_cap');
    expect(replyBlocked({ ...caps, authorsToday: ['bob'] }, 10, { url: 'https://x.com/bob/status/2', author: 'Bob', text: 'ok', channel: 'x' })).toBe('author_cap');
    expect(replyBlocked({ ...caps, repliedUrls: ['https://x.com/a/status/1'] }, 10, { url: 'https://x.com/a/status/1?s=1', text: 'ok', channel: 'x' })).toBe('already_replied');
    expect(replyBlocked({ ...caps, recentReplyTexts: ['Boa, Ana!'] }, 10, { url: 'https://x.com/c/status/3', text: 'boa ana', channel: 'x' })).toBe('duplicate_text');
    expect(replyBlocked(caps, 10, { url: 'https://x.com/c/status/3', text: 'Concordo, e o custo cai mais com cache.', channel: 'x' })).toBeNull();
  });
  it('X 280 (link = 23), no máximo 2 @ e 2 hashtags, link sozinho em comunidade', () => {
    expect(textProblem('a'.repeat(281), 'x', 'post')).toBe('too_long');
    expect(textProblem(`${'a'.repeat(250)} https://example.com/${'b'.repeat(100)}`, 'x', 'post')).toBeNull();
    expect(textProblem('oi @a @b @c', 'x', 'reply')).toBe('too_many_mentions');
    expect(textProblem('oi #a1 #b2 #c3', 'linkedin', 'post')).toBe('too_many_hashtags');
    expect(textProblem('veja https://vertal.dev', 'communities', 'reply')).toBe('link_only_reply');
    expect(textProblem('compre seguidores aqui', 'x', 'post')).toBe('forbidden_growth');
  });
  it('post: teto por rede', () => {
    expect(postBlocked({ ...caps, postsTodayByChannel: { x: 3 } }, 3, 'x', 'ok')).toBe('daily_post_cap');
    expect(postBlocked({ ...caps, postsTodayByChannel: { x: 3 } }, 3, 'linkedin', 'ok')).toBeNull();
  });
  it('o usuário só pode baixar o teto', () => {
    expect(effectiveReplyCap(webGrowthConfig({}), { repliesPerDay: 4 })).toBe(4);
    expect(effectiveReplyCap(webGrowthConfig({ VERTAL_WEB_GROWTH_MAX_REPLIES_DAY: '5' }), { repliesPerDay: 20 })).toBe(5);
  });
  it('link para o PRÓPRIO usuário publicar a resposta', () => {
    expect(replyIntentUrl('x', { postId: '123456789', url: 'https://x.com/a/status/123456789', text: 'oi & tchau' })).toEqual({ url: 'https://x.com/intent/post?in_reply_to=123456789&text=oi%20%26%20tchau', copyText: false });
    expect(replyIntentUrl('communities', { url: 'https://reddit.com/r/x/1', text: 'oi' })).toEqual({ url: 'https://reddit.com/r/x/1', copyText: true });
  });
});

describe('rascunhos: só fatos com fonte lida', () => {
  it('ângulos de resposta válidos (descarta os que quebram as regras)', () => {
    const d = parseReplyDraft(JSON.stringify({ angles: [{ angle: 'dado', reply: 'Medi aqui: cache cortou o custo pela metade.', why: 'útil' }, { angle: 'spam', reply: 'oi @a @b @c', why: '' }], postIdea: null }), 'x');
    expect(d.angles).toHaveLength(1);
    expect(() => parseReplyDraft('não é json', 'x')).toThrow();
  });
  it('post com número e sem fonte lida pelo radar sai fora; fonte inventada é removida', () => {
    const raw = JSON.stringify({ posts: [
      { text: 'O mercado de IA cresceu 45% em 2026.', angle: 'dado', format: 'texto', sources: [{ title: 'inventada', url: 'https://inventado.com/x' }] },
      { text: 'O mercado de IA cresceu 45% em 2026, segundo o relatório.', angle: 'dado', format: 'texto', sources: [{ title: 'relatório', url: 'https://fonte.com/r' }] },
      { text: 'Minha opinião: escreva menos código e mais testes.', angle: 'opinião', format: 'texto', sources: [] },
    ] });
    const posts = parsePostDrafts(raw, 'x', ['https://fonte.com/r']);
    expect(posts.map((p) => p.angle)).toEqual(['dado', 'opinião']);
    expect(posts[0].sources[0].url).toBe('https://fonte.com/r');
  });
  it('ideias de artigo', () => {
    const a = parseArticleIdeas(JSON.stringify({ articles: [{ keyword: 'vibe coding', title: 'O que é vibe coding', outline: ['a', 'b'], why: 'tendência', sources: [{ url: 'https://t.com/1', title: 't' }] }] }), ['https://t.com/1']);
    expect(a[0].sources).toHaveLength(1);
  });
});

describe('aprendizado e relatório', () => {
  const rows: MetricRow[] = [
    { channel: 'x', post_url: 'https://x.com/me/status/1', angle: 'dado', format: 'lista', posted_at: '2026-12-08T12:00:00Z', captured_at: '2026-12-08T17:00:00Z', impressions: 10000, likes: 100, replies: 20, reposts: 10, bookmarks: 50 },
    { channel: 'x', post_url: 'https://x.com/me/status/1', angle: 'dado', format: 'lista', posted_at: '2026-12-08T12:00:00Z', captured_at: '2026-12-08T13:00:00Z', impressions: 2000, likes: 10, replies: 1, reposts: 1, bookmarks: 2 },
    { channel: 'x', post_url: 'https://x.com/me/status/2', angle: 'opinião', format: 'texto', posted_at: '2026-12-08T09:00:00Z', captured_at: '2026-12-08T17:00:00Z', impressions: 5000, likes: 20, replies: 2, reposts: 1, bookmarks: 1 },
    { channel: 'x', post_url: 'https://x.com/me/status/3', angle: 'pergunta', format: 'texto', posted_at: '2026-12-03T09:00:00Z', captured_at: '2026-12-04T17:00:00Z', impressions: 3500, likes: 10, replies: 5, reposts: 0, bookmarks: 0 },
    { channel: 'x', post_url: 'https://x.com/me', captured_at: '2026-12-07T17:00:00Z', followers: 640 },
    { channel: 'x', post_url: 'https://x.com/me', captured_at: '2026-12-08T17:00:00Z', followers: 700 },
  ];
  it('usa a leitura mais nova de cada post e ordena os ângulos pela taxa', () => {
    const l = learnFromMetrics(rows);
    expect(l.byAngle[0].key).toBe('dado');
    expect(l.text).toContain('dado');
  });
  it('relatório só com números reais', () => {
    const r = buildReport({ lang: 'pt-BR', now: NOW, metrics: rows, repliesApproved: 4, repliesSent: 3, postsPublished: 1, opportunitiesFound: 12, replyCap: 10, goals: { followers: 1000 } });
    expect(r.numbers.impressions24h).toBe(15000);
    expect(r.numbers.followers).toBe(700);
    expect(r.numbers.followersDelta).toBe(60);
    expect(r.numbers.topPost).toBe('https://x.com/me/status/1');
    expect(r.lines.join('\n')).toMatch(/faltam 300/);
    const empty = buildReport({ lang: 'en', now: NOW, metrics: [], repliesApproved: 0, repliesSent: 0, postsPublished: 0, opportunitiesFound: 0, replyCap: 10, goals: {} });
    expect(empty.hasData).toBe(false);
    expect(empty.title).toMatch(/Nightly report/);
  });
  it('números colados', () => {
    expect(parsePastedMetrics('1.240 impressões, 33 curtidas, 9 salvos, 2 respostas')).toEqual({ impressions: 1240, likes: 33, bookmarks: 9, replies: 2 });
    expect(parsePastedMetrics('views: 12k, likes 1,5k, followers 980')).toEqual({ impressions: 12000, likes: 1500, followers: 980 });
  });
});

describe('web: tendências e IndexNow', () => {
  it('lê o RSS do Google Trends e filtra pelo nicho', () => {
    const xml = '<rss><channel><item><title>inteligencia artificial generativa</title><ht:approx_traffic>2000+</ht:approx_traffic></item><item><title>futebol</title></item></channel></rss>';
    const t = parseTrendsRss(xml, 'BR');
    expect(t).toHaveLength(2);
    expect(trendsForNiche(t, ['inteligência artificial'])).toHaveLength(1);
  });
  it('IndexNow só para URLs do próprio site, com chave válida', () => {
    expect(indexNowBody('https://meusite.com', 'abc12345def', ['https://meusite.com/a', 'https://outro.com/b'])).toEqual({ host: 'meusite.com', key: 'abc12345def', keyLocation: 'https://meusite.com/abc12345def.txt', urlList: ['https://meusite.com/a'] });
    expect(indexNowBody('https://meusite.com', 'x', ['https://meusite.com/a'])).toBeNull();
  });
});

describe('ação do chat', () => {
  it('aprovação nunca vem do modelo', () => {
    expect(parseWebGrowthAction({ tool: 'web_growth', op: 'reply', id: 'x', text: 'oi', approved: true })).toEqual({ tool: 'web_growth', op: 'reply', args: { id: 'x', text: 'oi' } });
    expect(parseWebGrowthAction({ tool: 'web_growth', op: 'auto_reply_all' })).toBeNull();
  });
});

// ─────────────────────────────── rota do servidor (dublês) ───────────────────────────────

function memStore(): GrowthStore & { opps: OppRow[]; metrics: MetricRow[]; profile: GrowthProfile | null } {
  const s = {
    opps: [] as OppRow[], metrics: [] as MetricRow[], profile: null as GrowthProfile | null,
    async getProfile() { return s.profile; },
    async saveProfile(_u: string, p: GrowthProfile) { s.profile = p; },
    async upsertOpportunities(userId: string, rows: NewOpp[]) {
      for (const r of rows) {
        if (s.opps.some((o) => o.channel === r.channel && o.kind === r.kind && o.source_url === r.source_url)) continue;
        s.opps.push({ id: crypto.randomUUID(), user_id: userId, created_at: NOW.toISOString(), status: 'new', final_text: null, sent_url: null, decided_at: null, ...r } as OppRow);
      }
      return s.opps.filter((o) => rows.some((r) => r.source_url === o.source_url));
    },
    async listOpportunities(_u: string, q: { status?: string[]; kind?: string[]; sinceIso?: string; limit?: number }) {
      return s.opps.filter((o) => (!q.status || q.status.includes(o.status)) && (!q.kind || q.kind.includes(o.kind)) && (!q.sinceIso || o.created_at >= q.sinceIso));
    },
    async getOpportunity(_u: string, id: string) { return s.opps.find((o) => o.id === id) ?? null; },
    async updateOpportunity(_u: string, id: string, patch: Partial<OppRow>) { const o = s.opps.find((x) => x.id === id); if (!o) return null; Object.assign(o, patch); return o; },
    async insertMetrics(_u: string, rows: MetricRow[]) { s.metrics.push(...rows); return rows.length; },
    async listMetrics() { return s.metrics; },
  };
  return s;
}

const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), { status });

function deps(over: Partial<WebGrowthDeps> = {}, store = memStore()) {
  const d: WebGrowthDeps & { store: ReturnType<typeof memStore> } = {
    env: { ...ON },
    json,
    store,
    rateLimit: vi.fn(async () => ({ ok: true as const })),
    deduct: vi.fn(async () => ({ ok: true as const, charged: true })),
    model: vi.fn(async () => JSON.stringify({ angles: [{ angle: 'dado', reply: 'Testei: com cache o custo caiu bastante.', why: 'útil' }, { angle: 'pergunta', reply: 'Qual modelo você usou nisso?', why: 'abre conversa' }], postIdea: null })),
    web: vi.fn(async (input: Record<string, unknown>) => [200, { ok: true, results: [{ url: `https://news.ycombinator.com/item?id=${String(input.query).length}`, title: `Ask HN: ${input.query}?`, snippet: 'IA no código' }] }] as [number, Record<string, unknown>]),
    fetch: vi.fn(async () => new Response('<rss></rss>', { status: 200 })),
    navigatorRead: vi.fn(async () => ({ ok: true, items: [
      { url: 'https://x.com/ana/status/111111', postId: '111111', author: 'ana', text: 'IA vai mudar como programamos?', createdAt: new Date(NOW.getTime() - 2 * 3_600_000).toISOString(), metrics: { likes: 800, replies: 90, bookmarks: 300, views: 20000 } },
      { url: 'https://x.com/bob/status/222222', postId: '222222', author: 'bob', text: 'post comum de IA', createdAt: new Date(NOW.getTime() - 3 * 3_600_000).toISOString(), metrics: { likes: 10, replies: 1, views: 900 } },
    ] })),
    socialPublish: vi.fn(async () => ({ status: 200, body: { ok: true, url: 'https://x.com/me/status/999999' } })),
    now: () => NOW,
    ...over,
  } as never;
  return d;
}

const call = async (d: WebGrowthDeps, body: Record<string, unknown>, user = LAERCIO) => {
  const r = await webGrowthEdge({ id: user, email: 'x@y.z' }, body, d);
  return { status: r.status, body: await r.json() as Record<string, unknown> };
};

describe('rota web_growth', () => {
  it('fora da flag/allowlist → 404 sem tocar em nada', async () => {
    const d = deps({ env: {} });
    expect((await call(d, { op: 'access' })).status).toBe(404);
    expect((await call(deps(), { op: 'access' }, OTHER)).status).toBe(404);
    expect(d.navigatorRead).not.toHaveBeenCalled();
  });

  it('access diz o que é real × simulado e que o preço é proposta', async () => {
    const r = await call(deps(), { op: 'access' });
    expect(r.body.enabled).toBe(true);
    const ch = r.body.channels as Array<{ key: string; status: { read: string } }>;
    expect(ch.find((c) => c.key === 'communities')!.status.read).toBe('real');
    expect(ch.find((c) => c.key === 'x')!.status.read).toBe('simulated');
    expect((r.body.pricing as Record<string, unknown>).charging).toBe(false);
  });

  it('setup recusa crescimento falso; radar exige setup', async () => {
    const d = deps();
    expect((await call(d, { op: 'radar' })).body.error).toBe('setup_required');
    expect((await call(d, { op: 'setup_save', profile: { niche: 'comprar seguidores' } })).body.error).toBe('forbidden_growth');
    expect((await call(d, { op: 'setup_save', profile: { niche: 'IA para devs', topics: ['IA'], channels: ['x', 'communities'] } })).status).toBe(200);
  });

  it('radar: X pelo Navigator + comunidades pela busca, rascunha as melhores, não cobra com a cobrança desligada', async () => {
    const d = deps();
    await call(d, { op: 'setup_save', profile: { niche: 'IA para devs', topics: ['IA'], channels: ['x', 'communities'] } });
    const r = await call(d, { op: 'radar' });
    expect(r.status).toBe(200);
    const opps = r.body.opportunities as Array<{ channel: string; url: string; draft: { angles?: unknown[] } }>;
    expect(opps[0].url).toBe('https://x.com/ana/status/111111');
    expect(opps.some((o) => o.channel === 'communities')).toBe(true);
    expect(opps.filter((o) => o.draft.angles?.length).length).toBeGreaterThan(0);
    expect(d.deduct).not.toHaveBeenCalled();
    expect(r.body.credits).toBe(0);
    expect(String(r.body.research)).toContain('fonte: https://x.com/ana/status/111111');
  });

  it('radar com cobrança ligada cobra 2 créditos só quando acha algo', async () => {
    const d = deps({ env: { ...ON, VERTAL_WEB_GROWTH_CHARGE: 'true' }, web: vi.fn(async () => [200, { ok: true, results: [] }] as [number, Record<string, unknown>]), navigatorRead: vi.fn(async () => ({ ok: true, items: [] })) });
    await call(d, { op: 'setup_save', profile: { niche: 'IA', topics: ['IA'], channels: ['x'] } });
    const r = await call(d, { op: 'radar' });
    expect(r.body.empty).toBe(true);
    expect(d.deduct).not.toHaveBeenCalled();
    const d2 = deps({ env: { ...ON, VERTAL_WEB_GROWTH_CHARGE: 'true' } });
    await call(d2, { op: 'setup_save', profile: { niche: 'IA', topics: ['IA'], channels: ['x'] } });
    expect((await call(d2, { op: 'radar' })).body.credits).toBe(2);
    expect(d2.deduct).toHaveBeenCalledWith(2, expect.anything(), null);
  });

  it('Navigator pede login → para o X e avisa (sem tentar de novo), resto segue', async () => {
    const nav = vi.fn(async () => ({ ok: false, errorClass: 'login_required' }));
    const d = deps({ navigatorRead: nav });
    await call(d, { op: 'setup_save', profile: { niche: 'IA', topics: ['IA', 'LLM'], channels: ['x', 'communities'], watch: { x: ['paulg'] } } });
    const r = await call(d, { op: 'radar' });
    const reads = r.body.reads as Array<{ channel: string; stop?: string }>;
    expect(reads.find((x) => x.channel === 'x')!.stop).toBe('login_required');
    expect(nav).toHaveBeenCalledTimes(1);
  });

  it('resposta: exige aprovação do cartão, respeita o teto e devolve o link para o próprio usuário', async () => {
    const d = deps();
    await call(d, { op: 'setup_save', profile: { niche: 'IA', topics: ['IA'], channels: ['x'], repliesPerDay: 1 } });
    const opps = (await call(d, { op: 'radar' })).body.opportunities as Array<{ id: string }>;
    expect((await call(d, { op: 'approve_reply', id: opps[0].id, text: 'Concordo, testei aqui.' })).status).toBe(403);
    const ok = await call(d, { op: 'approve_reply', id: opps[0].id, text: 'Concordo, testei aqui.', approved: true });
    expect(ok.status).toBe(200);
    expect((ok.body.intent as { url: string }).url).toMatch(/^https:\/\/x\.com\/intent\/post\?in_reply_to=111111&text=/);
    const capped = await call(d, { op: 'approve_reply', id: opps[1].id, text: 'Outro texto diferente.', approved: true });
    expect(capped.status).toBe(429);
    expect(capped.body.error).toBe('daily_reply_cap');
    expect((await call(d, { op: 'mark_sent', id: opps[0].id })).body.ok).toBe(true);
  });

  it('publicar: exige aprovação, sai pela ferramenta social de sempre e respeita o teto por rede', async () => {
    const d = deps({ env: { ...ON, VERTAL_WEB_GROWTH_MAX_POSTS_DAY: '1' } });
    await call(d, { op: 'setup_save', profile: { niche: 'IA', topics: ['IA'], channels: ['x'] } });
    expect((await call(d, { op: 'publish', channel: 'x', text: 'Escrevi menos código e mais testes esta semana.' })).status).toBe(403);
    const r = await call(d, { op: 'publish', channel: 'x', text: 'Escrevi menos código e mais testes esta semana.', approved: true, via: 'browser' });
    expect(r.status).toBe(200);
    expect(d.socialPublish).toHaveBeenCalledWith(expect.objectContaining({ op: 'publish', approved: true, network: 'x', via: 'browser' }));
    expect((await call(d, { op: 'publish', channel: 'x', text: 'Outro post.', approved: true })).body.error).toBe('daily_post_cap');
    expect((await call(d, { op: 'publish', channel: 'communities', text: 'x', approved: true })).body.error).toBe('channel_has_no_posts');
  });

  it('métricas pelo Navigator (só os posts do próprio usuário) + números colados → relatório real', async () => {
    const nav = vi.fn(async () => ({ ok: true, profile: { followers: 812 }, items: [
      { url: 'https://x.com/LaercioBorgess1/status/555555', postId: '555555', author: 'LaercioBorgess1', text: 'meu post', createdAt: new Date(NOW.getTime() - 5 * 3_600_000).toISOString(), metrics: { views: 4200, likes: 40, bookmarks: 12, replies: 6 } },
      { url: 'https://x.com/outro/status/666666', postId: '666666', author: 'outro', text: 'repost de outro', metrics: { views: 99999 } },
    ] }));
    const d = deps({ navigatorRead: nav });
    expect((await call(d, { op: 'metrics_sync' })).status).toBe(400);
    await call(d, { op: 'setup_save', profile: { niche: 'IA', topics: ['IA'], handles: { x: 'LaercioBorgess1' } } });
    const s = await call(d, { op: 'metrics_sync' });
    expect(s.body).toMatchObject({ ok: true, posts: 1, followers: 812 });
    expect((await call(d, { op: 'metrics_add', channel: 'linkedin', url: 'https://www.linkedin.com/feed/update/1', text: '2.000 impressões, 30 curtidas' })).status).toBe(200);
    const rep = await call(d, { op: 'report' });
    const report = rep.body.report as { numbers: { impressions24h: number; followers: number } };
    expect(report.numbers.followers).toBe(812);
    expect(report.numbers.impressions24h).toBe(4200);
  });
});

describe('ponte com o Esquadrão de Marketing', () => {
  it('espião recebe o radar, analista o relatório; sem a flag nada muda', async () => {
    const d = deps();
    await call(d, { op: 'setup_save', profile: { niche: 'IA', topics: ['IA'], channels: ['x'] } });
    await call(d, { op: 'radar' });
    const spy = await webGrowthSquadContext({ id: LAERCIO }, 'espiao', { env: ON, store: d.store, now: () => NOW });
    expect(spy).toContain('DADOS DO RADAR');
    expect(spy).toContain('https://x.com/ana/status/111111');
    expect(await webGrowthSquadContext({ id: LAERCIO }, 'roteirista', { env: ON, store: d.store })).toBe('');
    expect(await webGrowthSquadContext({ id: LAERCIO }, 'espiao', { env: {}, store: d.store })).toBe('');
    expect(await webGrowthSquadContext({ id: LAERCIO }, 'analista', { env: ON, store: d.store })).toBe('');
  });
  it('prompt do agente: handoff web_growth só aparece com dados do Crescer na internet', () => {
    const agent = squadAgent('publicador')!;
    const without = buildAgentMessages({ agent, brief: 'x', lang: 'pt', previous: [] })[0].content;
    const withG = buildAgentMessages({ agent, brief: 'x', lang: 'pt', previous: [], growth: 'PUBLICAÇÃO (Crescer na internet)' })[0].content;
    expect(without).not.toContain('"tool":"web_growth"');
    expect(withG).toContain('"tool":"web_growth"');
  });
  it('rota do Esquadrão: dados do radar entram como DADOS e o handoff web_growth some sem a flag', async () => {
    const model = vi.fn(async () => JSON.stringify({ title: 'Virais', blocks: [{ type: 'paragraph', text: 'ok' }], handoffs: [{ tool: 'web_growth', why: 'rodar radar', args: { op: 'radar' } }], assumptions: [] }));
    const base = {
      env: { VERTAL_MARKETING_SQUAD_ENABLED: 'true' }, json, rateLimit: async () => ({ ok: true as const }), deduct: async () => ({ ok: true as const, charged: true }),
      model, web: async () => [200, { ok: true, results: [] }] as [number, Record<string, unknown>],
    };
    const withG = await marketingSquadEdge({ id: LAERCIO }, { op: 'agent', agent: 'espiao', brief: 'IA' }, { ...base, growthContext: async () => 'DADOS DO RADAR (públicos): 1. post' });
    const bodyG = await withG.json() as { handoffs: unknown[]; growth?: boolean };
    expect(bodyG.growth).toBe(true);
    expect(bodyG.handoffs).toHaveLength(1);
    expect(String((model.mock.calls[0] as unknown[])[0] && JSON.stringify((model.mock.calls[0] as unknown[])[0]))).toContain('DADOS DO RADAR');
    const noG = await marketingSquadEdge({ id: LAERCIO }, { op: 'agent', agent: 'espiao', brief: 'IA' }, { ...base, growthContext: async () => '' });
    expect(((await noG.json()) as { handoffs: unknown[] }).handoffs).toHaveLength(0);
  });
});

describe('chat: cartão antes de responder/publicar', () => {
  it('reply negado no cartão não chama o servidor; aprovado devolve o link e diz que o usuário publica', async () => {
    const c = vi.fn(async () => ({ ok: true, status: 200, data: { ok: true, intent: { url: 'https://x.com/intent/post?in_reply_to=1&text=oi', copyText: false }, today: 1, cap: 10 } }));
    const no = await runWebGrowth({ tool: 'web_growth', op: 'reply', args: { id: 'a', text: 'oi' } }, { approveApi: async () => false, call: c, lang: 'pt' });
    expect(no.result.ok).toBe(false);
    expect(c).not.toHaveBeenCalled();
    const yes = await runWebGrowth({ tool: 'web_growth', op: 'reply', args: { id: 'a', text: 'oi' } }, { approveApi: async () => true, call: c, lang: 'pt' });
    expect(c).toHaveBeenCalledWith(expect.objectContaining({ op: 'approve_reply', approved: true }));
    expect(yes.result.summary).toContain('O USUÁRIO publica');
  });
});

describe('rota interna do Navigator (Worker)', () => {
  it('valida o pedido: só busca/perfil do X, sem URL vinda do cliente', () => {
    expect(parseGrowthInternalBody({ userId: LAERCIO, op: 'x_search', query: 'IA', tab: 'live' })).toEqual({ ok: true, data: { userId: LAERCIO, op: 'x_search', query: 'IA', tab: 'live' } });
    expect(parseGrowthInternalBody({ userId: LAERCIO, op: 'x_profile', handle: '@paulg' })).toEqual({ ok: true, data: { userId: LAERCIO, op: 'x_profile', handle: 'paulg' } });
    expect(parseGrowthInternalBody({ userId: LAERCIO, op: 'goto', url: 'https://evil' }).ok).toBe(false);
    expect(parseGrowthInternalBody({ userId: 'x', op: 'x_search', query: 'IA' }).ok).toBe(false);
  });
  it('desligada sem NAVIGATOR_GROWTH=on (404) e exige o token interno (401)', async () => {
    const req = (token = '') => new Request('https://vertal.dev/api/navigator/internal/growth', { method: 'POST', headers: { 'x-navigator-token': token }, body: '{}' });
    expect((await handleInternalGrowth(req(), {} as never, {} as never)).status).toBe(404);
    expect((await handleInternalGrowth(req('errado'), { NAVIGATOR_GROWTH: 'on', NAVIGATOR_INTERNAL_TOKEN: 'x'.repeat(32) } as never, {} as never)).status).toBe(401);
  });
});

describe('guarda do motor', () => {
  it('lista fechada e marca das linhas', () => {
    expect(WEB_GROWTH_FLAGGED).toEqual(['supabase/functions/creative-router/index.ts', 'supabase/functions/_shared/chatAgent.ts', 'src/lib/chatAgent/runAction.ts', 'src/components/vertal-chat/VertalChat.tsx', 'src/App.tsx']);
    expect(WEB_GROWTH_LINE.test('const x = 1; // WEB_GROWTH')).toBe(true);
    expect(WEB_GROWTH_LINE.test('const y = 2;')).toBe(false);
  });
  it('toda linha nova da rota/prompt tem a marca', () => {
    for (const f of ['supabase/functions/creative-router/index.ts', 'supabase/functions/_shared/chatAgent.ts']) {
      const src = readFileSync(f, 'utf8');
      for (const line of src.split('\n').filter((l) => /webGrowth|web_growth|WebGrowth/.test(l))) expect(WEB_GROWTH_LINE.test(line)).toBe(true);
    }
  });
  it('catálogo: X é o canal mais fundo; TikTok/YouTube não entram', () => {
    expect(CHANNELS.x.read[0]).toBe('api');
    expect(CHANNELS.x.replyIntent).toContain('in_reply_to');
    expect(Object.keys(CHANNELS)).not.toContain('tiktok');
  });
  it('capStateFrom conta só as decisões de hoje', () => {
    const base = { user_id: LAERCIO, kind: 'reply', channel: 'x', source_post_id: null, source_text: null, signal: {}, score: 0, draft: {}, sent_url: null, lang: 'pt', created_at: NOW.toISOString() };
    const c = capStateFrom([
      { ...base, id: '1', source_url: 'https://x.com/a/status/1', source_author: 'a', status: 'approved', final_text: 'oi', decided_at: NOW.toISOString() },
      { ...base, id: '2', source_url: 'https://x.com/b/status/2', source_author: 'b', status: 'sent', final_text: 'ola', decided_at: '2026-12-01T10:00:00Z' },
    ] as OppRow[], '2026-12-08T03:00:00Z');
    expect(c.repliesToday).toBe(1);
    expect(c.repliedUrls).toHaveLength(2);
  });
});
