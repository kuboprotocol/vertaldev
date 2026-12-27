// @vitest-environment node
// Série de posts pelo navegador (SOCIAL_BROWSER, pedido do Laércio em 26/12/2026): o Vertal Chat publica sozinho no X com a
// sessão do próprio usuário no Vertal Navigator, com anti-bloqueio (4 h no mínimo, folga aleatória, 1 post por conta a cada
// 4 h, texto novo), login pausa a série e abre o cartão seguro, contas isentas não pagam, flags dentro de VERTAL_GPU_CONFIG.
import { describe, expect, it } from 'vitest';
import { SOCIAL_BROWSER_FLAGGED, SOCIAL_BROWSER_LINE, socialBrowserAllow } from '../../../scripts/vertal-code-ai/engine-guard.mjs';
import { handleSocialOp, socialTick, type PostRow, type PublishResult, type SeriesRow, type SocialDeps, type SocialStore } from '../../../supabase/functions/_shared/socialPosts/handler';
import {
  browserJitterMinutes, nextBrowserRunAt, normalizeSeriesSpec, SOCIAL_LIMITS, socialEnvFrom, socialPostsAllowed, socialPostsFree,
} from '../../../supabase/functions/_shared/socialPosts/core';
import { socialReadiness, socialReadinessLine } from '../../../supabase/functions/_shared/socialPosts/readiness';
import { runSocial } from './runSocial';

const U = '5441b397-7be8-44fc-87e8-8057fdb79a0e';
const H = 3600_000;
const clock = { t: 0 };

function memStore() {
  const series: SeriesRow[] = [];
  const posts: Array<PostRow & { created_at: string }> = [];
  let n = 0;
  const store: SocialStore = {
    async connections() { return []; },
    async insertSeries(row) {
      const r = { ...row, id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, created_at: '', updated_at: '' } as SeriesRow;
      series.push(r);
      return r;
    },
    async getSeries(userId, id) { return series.find((s) => s.user_id === userId && s.id === id) ?? null; },
    async listSeries(userId) { return series.filter((s) => s.user_id === userId); },
    async updateSeries(id, patch, expect) {
      const s = series.find((x) => x.id === id);
      if (!s) return false;
      if (expect !== undefined && s.next_run_at !== expect) return false;
      Object.assign(s, patch);
      return true;
    },
    async dueSeries(nowIso) { return series.filter((s) => s.status === 'active' && s.next_run_at && s.next_run_at <= nowIso).map((s) => ({ ...s })); },
    async insertPost(row) { posts.push({ ...row, created_at: new Date(clock.t).toISOString() }); },
    async recentTexts(userId, network, limit) { return posts.filter((p) => p.user_id === userId && p.network === network && p.status === 'posted').map((p) => p.text).reverse().slice(0, limit); },
    async countPostedSince(userId, network, since) { return posts.filter((p) => p.user_id === userId && p.network === network && p.status === 'posted' && p.created_at >= since).length; },
  };
  return { store, series, posts };
}

function setup(o: { signedIn?: boolean; env?: Record<string, string>; publish?: (n: number) => PublishResult } = {}) {
  clock.t = Date.parse('2026-12-26T23:00:00Z');
  const db = memStore();
  const charges: number[] = [];
  const published: Array<{ text: string; delivery?: string }> = [];
  const notes: string[] = [];
  let g = 0;
  const words = ['planilha', 'relatório', 'proposta', 'cliente', 'estoque', 'agenda', 'orçamento', 'contrato', 'reunião', 'fatura'];
  const deps: SocialDeps = {
    store: db.store, env: (k) => o.env?.[k], now: () => new Date(clock.t),
    generate: async () => { const i = g++; return `Dica ${i}: automatize ${words[i % 10]} e ${words[(i + 4) % 10]} sem programar`; },
    publish: async (_u, _n, p, delivery) => {
      published.push({ text: p.text, delivery });
      return o.publish ? o.publish(published.length) : { ok: true, id: `https://x.com/vertal/status/${published.length}` };
    },
    browserAllowed: () => true,
    browserCheck: async () => ({ ok: true, signedIn: o.signedIn !== false }),
    charge: async (_u, amount) => { charges.push(amount); return { ok: true }; },
    refund: async () => undefined,
    notify: async (_u, _c, text) => { notes.push(text); },
  };
  return { deps, db, charges, published, notes };
}

const schedule = (a: ReturnType<typeof setup>, extra: Record<string, unknown> = {}) =>
  handleSocialOp(a.deps, { id: U }, { op: 'schedule', network: 'x', via: 'browser', items: [{ name: 'Vertal Chat' }, { name: 'Vibe Code' }], approved: true, ...extra });

describe('série pelo navegador · anti-bloqueio do X', () => {
  it('intervalo: padrão 4 h pelo navegador, pedido menor vira 4 h; pela API nada muda', () => {
    const now = new Date('2026-12-26T23:00:00Z');
    const def = normalizeSeriesSpec({ network: 'x', via: 'browser', items: ['a'] }, now);
    expect(def.ok && def.spec.everyHours).toBe(4);
    const low = normalizeSeriesSpec({ network: 'x', via: 'browser', items: ['a'], everyHours: 3 }, now);
    expect(low.ok && low.spec.everyHours).toBe(4);
    const six = normalizeSeriesSpec({ network: 'x', via: 'browser', items: ['a'], everyHours: 6 }, now);
    expect(six.ok && six.spec.everyHours).toBe(6);
    const api = normalizeSeriesSpec({ network: 'x', items: ['a'], everyHours: 3 }, now);
    expect(api.ok && api.spec.everyHours).toBe(3);
    const once = normalizeSeriesSpec({ network: 'x', via: 'browser', text: 'Post único' }, now);
    expect(once.ok && once.spec.everyHours).toBeNull();
  });

  it('folga aleatória de alguns minutos, sempre dentro da faixa e variando entre execuções', () => {
    const vals = Array.from({ length: 40 }, (_, i) => browserJitterMinutes(`serie:${i}`));
    for (const v of vals) {
      expect(v).toBeGreaterThanOrEqual(SOCIAL_LIMITS.browserJitterMinMinutes);
      expect(v).toBeLessThanOrEqual(SOCIAL_LIMITS.browserJitterMaxMinutes);
    }
    expect(new Set(vals).size).toBeGreaterThan(5);
    const now = new Date('2026-12-26T23:00:00Z');
    const next = nextBrowserRunAt(now, 3, now, 'x');
    expect(next.getTime() - now.getTime()).toBeGreaterThanOrEqual(4 * H + 3 * 60_000);
  });

  it('cron: posta pelo navegador e marca o próximo para 4 h + alguns minutos depois do post real', async () => {
    const a = setup();
    expect((await schedule(a)).status).toBe(200);
    const s = a.db.series[0];
    await socialTick(a.deps);
    expect(a.published).toHaveLength(1);
    expect(a.published[0].delivery).toBe('browser');
    const gap = Date.parse(s.next_run_at!) - clock.t;
    expect(gap).toBeGreaterThanOrEqual(4 * H + 3 * 60_000);
    expect(gap).toBeLessThanOrEqual(4 * H + 17 * 60_000);
    clock.t = Date.parse(s.next_run_at!) + 1000;
    await socialTick(a.deps);
    expect(a.published).toHaveLength(2);
    expect(a.published[1].text).not.toBe(a.published[0].text);
  });

  it('no máximo 1 post a cada 4 h por conta: a 2ª série espera, sem gastar tentativa', async () => {
    const a = setup();
    await schedule(a);
    await schedule(a, { items: [{ name: 'Automações' }] });
    await socialTick(a.deps);
    expect(a.published).toHaveLength(1);
    const waiting = a.db.series[1];
    expect(waiting.status).toBe('active');
    expect(waiting.attempts).toBe(0);
    expect(Date.parse(waiting.next_run_at!) - clock.t).toBeGreaterThanOrEqual(30 * 60_000);
    clock.t += 2 * H;
    await socialTick(a.deps);
    expect(a.published).toHaveLength(1);
    clock.t += 2 * H + 60_000;
    await socialTick(a.deps);
    expect(a.published).toHaveLength(2);
  });

  it('"publicar agora" pelo navegador logo depois de um post da série: recusa com min_gap, sem publicar nem cobrar', async () => {
    const a = setup();
    await schedule(a);
    await socialTick(a.deps);
    const charged = a.charges.length;
    const r = await handleSocialOp(a.deps, { id: U }, { op: 'publish', network: 'x', text: 'Outro post agora', via: 'browser', approved: true });
    expect(r.status).toBe(429);
    expect(r.body.error).toBe('min_gap');
    expect(a.published).toHaveLength(1);
    expect(a.charges.length).toBe(charged);
  });

  it('X deslogado no navegador ao criar: a série nasce PAUSADA esperando o login (cartão seguro) e retoma com o Permitir', async () => {
    const a = setup({ signedIn: false });
    const r = await schedule(a);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ loginRequired: 'x', loginUrl: 'https://x.com/i/flow/login' });
    const s = a.db.series[0];
    expect(s.status).toBe('paused');
    expect(s.next_run_at).toBeNull();
    await socialTick(a.deps);
    expect(a.published).toHaveLength(0);
    expect((await handleSocialOp(a.deps, { id: U }, { op: 'resume', id: s.id, approved: true })).status).toBe(200);
    expect(s.status).toBe('active');
    await socialTick(a.deps);
    expect(a.published).toHaveLength(1);
  });

  it('login/captcha/2FA no meio da série: pausa e o aviso fala do cartão seguro de login', async () => {
    const a = setup({ publish: () => ({ ok: false, errorClass: 'login_required', message: 'challenge' }) });
    await schedule(a);
    await socialTick(a.deps);
    expect(a.db.series[0].status).toBe('paused');
    expect(a.notes[0]).toMatch(/cartão seguro de login/);
  });

  it('aviso de spam/restrição do X: PARA a série', async () => {
    const a = setup({ publish: () => ({ ok: false, errorClass: 'spam_or_restricted', message: 'automated' }) });
    await schedule(a);
    await socialTick(a.deps);
    expect(a.db.series[0].status).toBe('stopped');
  });

  it('contas isentas (SOCIAL_POSTS_FREE_USER_IDS) não pagam; as outras pagam o preço do navegador', async () => {
    expect(socialPostsFree((k) => ({ SOCIAL_POSTS_FREE_USER_IDS: `${U},fb901d2a-26fb-43be-bcf0-01e5d8156afc` } as Record<string, string>)[k], U)).toBe(true);
    const free = setup({ env: { SOCIAL_POSTS_FREE_USER_IDS: U } });
    const r = await schedule(free);
    expect((r.body.credits as Array<{ perPost: number }>)[0].perPost).toBe(0);
    await socialTick(free.deps);
    expect(free.published).toHaveLength(1);
    expect(free.charges).toEqual([]);
    const paid = setup();
    await schedule(paid);
    await socialTick(paid.deps);
    expect(paid.charges).toEqual([3]);
  });
});

describe('flags dos posts dentro de VERTAL_GPU_CONFIG', () => {
  const cfg = JSON.stringify({ SOCIAL_POSTS_ENABLED: 'true', SOCIAL_POSTS_USER_IDS: `${U},fb901d2a-26fb-43be-bcf0-01e5d8156afc`, OUTRA: 'x' });
  it('lê SOCIAL_POSTS_* do VERTAL_GPU_CONFIG; o segredo avulso vence; outras chaves não vazam', () => {
    const env = socialEnvFrom((k) => ({ VERTAL_GPU_CONFIG: cfg } as Record<string, string>)[k]);
    expect(env('SOCIAL_POSTS_ENABLED')).toBe('true');
    expect(env('OUTRA')).toBeUndefined();
    const own = socialEnvFrom((k) => ({ VERTAL_GPU_CONFIG: cfg, SOCIAL_POSTS_ENABLED: 'false' } as Record<string, string>)[k]);
    expect(own('SOCIAL_POSTS_ENABLED')).toBe('false');
    expect(socialEnvFrom(() => '{quebrado')('SOCIAL_POSTS_ENABLED')).toBe('{quebrado');
  });
  it('socialPostsAllowed enxerga a flag no config (só as contas da lista)', () => {
    const get = (k: string) => ({ VERTAL_GPU_CONFIG: cfg } as Record<string, string>)[k];
    expect(socialPostsAllowed(get, { id: U })).toBe(true);
    expect(socialPostsAllowed(get, { id: '11111111-2222-3333-4444-555555555555' })).toBe(false);
  });
});

describe('Vertal Chat · regra "Postagem automática no X" com a série pelo navegador', () => {
  const env = (k: string) => ({ SOCIAL_POSTS_ENABLED: 'true', SOCIAL_POSTS_USER_IDS: U } as Record<string, string>)[k];
  it('conta com navegador liberado: PRONTA PELO NAVEGADOR, schedule via:"browser" a cada 4 h, sem lembrete, sem proibir a série', () => {
    const r = socialReadiness(env, { id: U }, [], { browser: true });
    expect(r.browser).toBe(true);
    const line = socialReadinessLine(r, env)!;
    expect(line).toMatch(/PRONTA PELO NAVEGADOR/);
    expect(line).toMatch(/"via":"browser"/);
    expect(line).toMatch(/"everyHours":4/);
    expect(line).toMatch(/NÃO crie lembrete/);
    expect(line).toMatch(/cartão seguro de login/);
    expect(line).not.toMatch(/Nunca prometa postar SOZINHO/);
  });
  it('sem navegador liberado ou com o kill switch: volta à regra da API', () => {
    expect(socialReadiness(env, { id: U }, []).browser).toBeUndefined();
    const off = (k: string) => (k === 'VERTAL_SOCIAL_BROWSER_SERIES' ? 'off' : env(k));
    expect(socialReadiness(off, { id: U }, [], { browser: true }).browser).toBeUndefined();
    expect(socialReadinessLine(socialReadiness(env, { id: U }, []), env)).toMatch(/AINDA NÃO PRONTA/);
  });
});

describe('runSocial · série pelo navegador', () => {
  it('cartão: a cada 4 h com variação, preço da conta (0 = sem custo); X deslogado → abre o cartão seguro de login', async () => {
    const cards: string[] = [];
    const sent: Array<Record<string, unknown>> = [];
    const ctx = {
      approveApi: async (r: { reason: string }) => { cards.push(r.reason); return true; },
      call: async (body: Record<string, unknown>) => {
        sent.push(body);
        if (body.op === 'compose') return { ok: true, status: 200, data: { ok: true, drafts: [{ network: 'x', text: 'Dica do dia: automatize o relatório', credits: 0 }] } };
        return { ok: true, status: 200, data: { ok: true, series: { id: 's1', status: 'paused' }, loginRequired: 'x', loginUrl: 'https://x.com/i/flow/login' } };
      },
    };
    const r = await runSocial({ tool: 'social', op: 'schedule', args: { networks: ['x'], via: 'browser', items: [{ name: 'Vertal Chat' }], everyHours: 3 } }, ctx as never);
    expect(cards[0]).toMatch(/a cada 4h/);
    expect(cards[0]).toMatch(/variação/);
    expect(cards[0]).toMatch(/Sem custo de créditos/);
    expect(sent.find((b) => b.op === 'compose')?.via).toBe('browser');
    expect(sent.find((b) => b.op === 'schedule')?.everyHours).toBe(4);
    expect(r.ok).toBe(true);
    expect(r.navigatorTask?.url).toBe('https://x.com/i/flow/login');
    expect(r.summary).toMatch(/PAUSADA/);
  });
});

describe('engine guard', () => {
  it('no runAction só entram linhas marcadas SOCIAL_BROWSER', () => {
    expect(SOCIAL_BROWSER_FLAGGED).toEqual(['src/lib/chatAgent/runAction.ts']);
    const v = [
      'src/lib/chatAgent/runAction.ts: linha nova fora do motor: if (r.ok && r.navigatorTask) return await runSocialLogin(r, ctx); // SOCIAL_BROWSER',
      'src/lib/chatAgent/runAction.ts: linha nova fora do motor: const x = 1;',
    ];
    socialBrowserAllow(v);
    expect(v).toHaveLength(1);
    expect(SOCIAL_BROWSER_LINE.test('const x = 1;')).toBe(false);
  });
});
