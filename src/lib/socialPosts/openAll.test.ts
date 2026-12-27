// Posts automáticos pelo navegador ABERTOS PARA TODOS (decisão do Laércio, 27/12/2026 02:21):
// 3 créditos por post pelo navegador, devolvidos se falhar; saldo curto = nada posta; contas dele isentas;
// a API (preço não decidido) fica só para SOCIAL_POSTS_API_USER_IDS; cartão "Permitir" nunca cria série duplicada.
import { beforeEach, describe, expect, it } from 'vitest';
import { handleSocialOp, socialTick, type PostRow, type PublishResult, type SeriesRow, type SocialDeps, type SocialStore } from '../../../supabase/functions/_shared/socialPosts/handler';
import { socialApiAllowed, socialSimulated } from '../../../supabase/functions/_shared/socialPosts/core';
import { resetSocialSeriesGuard, runSocial, type SocialApproval } from './runSocial';

const OWNER = '5441b397-7be8-44fc-87e8-8057fdb79a0e';
const USER = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const CONV = '11111111-2222-4333-8444-555555555555';
const clock = { t: Date.parse('2026-12-27T09:00:00-03:00') };
const CFG: Record<string, string> = { SOCIAL_POSTS_FREE_USER_IDS: OWNER, SOCIAL_POSTS_API_USER_IDS: OWNER };

function memStore() {
  const series: SeriesRow[] = [];
  const posts: Array<PostRow & { created_at: string }> = [];
  let n = 0;
  const store: SocialStore = {
    async connections() { return [{ app_key: 'twitter', status: 'connected', screen_name: 'loja' }]; },
    async insertSeries(row) {
      const at = new Date(clock.t).toISOString();
      const r = { ...row, id: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`, created_at: at, updated_at: at } as SeriesRow;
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

function setup(o: { balance?: number | null; publish?: () => PublishResult; chargeFails?: boolean } = {}) {
  clock.t = Date.parse('2026-12-27T09:00:00-03:00');
  const db = memStore();
  let bal = o.balance === undefined ? 100 : o.balance;
  const charges: Array<{ user: string; amount: number; key: string }> = [];
  const refunds: Array<{ user: string; amount: number; key: string }> = [];
  const published: Array<{ network: string; delivery?: string }> = [];
  const notes: string[] = [];
  let g = 0;
  const env = (k: string) => CFG[k];
  const deps: SocialDeps = {
    store: db.store, env, now: () => new Date(clock.t),
    generate: async () => `Texto novo número ${g++} sobre automação com IA para empresas`,
    publish: async (_u, network, _p, delivery) => { published.push({ network, delivery }); return o.publish ? o.publish() : { ok: true, id: 'https://x.com/loja/status/1' }; },
    browserAllowed: () => true,
    browserCheck: async () => ({ ok: true, signedIn: true }),
    apiAllowed: (u) => socialApiAllowed(env, u),
    balance: async () => bal,
    charge: async (user, amount, key) => {
      if (o.chargeFails || (bal !== null && bal < amount)) return { ok: false, error: 'deduction_failed' };
      if (bal !== null) bal -= amount;
      charges.push({ user, amount, key });
      return { ok: true };
    },
    refund: async (user, amount, key) => { if (bal !== null) bal += amount; refunds.push({ user, amount, key }); },
    notify: async (_u, _c, text) => { notes.push(text); },
  };
  return { deps, db, charges, refunds, published, notes, balance: () => bal };
}

describe('flags', () => {
  it('API: lista vazia = todos (como antes); com lista, só ela e as contas isentas', () => {
    expect(socialApiAllowed(() => undefined, USER)).toBe(true);
    expect(socialApiAllowed((k) => CFG[k], USER)).toBe(false);
    expect(socialApiAllowed((k) => CFG[k], OWNER)).toBe(true);
    expect(socialApiAllowed((k) => ({ SOCIAL_POSTS_API_USER_IDS: '*' } as Record<string, string>)[k], USER)).toBe(true);
  });
  it('simulação só para contas listadas (nunca "*")', () => {
    expect(socialSimulated((k) => ({ SOCIAL_POSTS_SIMULATE_USER_IDS: USER } as Record<string, string>)[k], USER)).toBe(true);
    expect(socialSimulated((k) => ({ SOCIAL_POSTS_SIMULATE_USER_IDS: '*' } as Record<string, string>)[k], USER)).toBe(false);
  });
});

describe('cobrança: 3 créditos por post pelo navegador', () => {
  it('quem não tem a API publica pelo navegador e o preço do cartão é 3', async () => {
    const a = setup();
    const q = await handleSocialOp(a.deps, { id: USER }, { op: 'quote', networks: ['x'] });
    expect(q.body).toMatchObject({ via: 'browser', perRun: 3, enough: true });
    const c = await handleSocialOp(a.deps, { id: USER }, { op: 'compose', network: 'x', topic: 'automação' });
    expect((c.body.drafts as Array<Record<string, unknown>>)[0]).toMatchObject({ via: 'browser', credits: 3 });
  });
  it('publicar: cobra 3 com chave idempotente e registra o post', async () => {
    const a = setup({ balance: 10 });
    const r = await handleSocialOp(a.deps, { id: USER }, { op: 'publish', network: 'x', text: 'Automação com IA para empresas', approved: true });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ via: 'browser', credits: 3 });
    expect(a.published[0].delivery).toBe('browser');
    expect(a.charges).toEqual([expect.objectContaining({ user: USER, amount: 3 })]);
    expect(a.balance()).toBe(7);
  });
  it('falhou ao publicar: devolve os 3 créditos com a mesma chave', async () => {
    const a = setup({ balance: 10, publish: () => ({ ok: false, message: 'ui_not_found: botão', errorClass: 'transient' }) });
    const r = await handleSocialOp(a.deps, { id: USER }, { op: 'publish', network: 'x', text: 'Automação com IA para empresas', approved: true });
    expect(r.status).toBe(502);
    expect(a.refunds).toEqual([{ user: USER, amount: 3, key: a.charges[0].key }]);
    expect(a.balance()).toBe(10);
  });
  it('saldo insuficiente: 402 com mensagem clara, nada cobrado, nada publicado', async () => {
    const a = setup({ balance: 2 });
    const r = await handleSocialOp(a.deps, { id: USER }, { op: 'publish', network: 'x', text: 'Automação com IA para empresas', approved: true });
    expect(r.status).toBe(402);
    expect(r.body.error).toBe('insufficient_credits');
    expect(String(r.body.message)).toMatch(/custa 3 créditos e você tem 2/);
    expect(a.published).toHaveLength(0);
    expect(a.charges).toHaveLength(0);
    const q = await handleSocialOp(a.deps, { id: USER }, { op: 'quote', networks: ['x'] });
    expect(q.body.enough).toBe(false);
  });
  it('débito recusado na hora (saldo mudou): 402 e nada publicado', async () => {
    const a = setup({ balance: 10, chargeFails: true });
    const r = await handleSocialOp(a.deps, { id: USER }, { op: 'publish', network: 'x', text: 'Automação com IA para empresas', approved: true });
    expect(r.status).toBe(402);
    expect(a.published).toHaveLength(0);
  });
  it('contas do Laércio seguem isentas (0 créditos, sem débito)', async () => {
    const a = setup({ balance: 0 });
    const r = await handleSocialOp(a.deps, { id: OWNER }, { op: 'publish', network: 'x', text: 'Automação com IA para empresas', via: 'browser', approved: true });
    expect(r.status).toBe(200);
    expect(r.body.credits).toBe(0);
    expect(a.charges).toHaveLength(0);
  });
  it('série sem saldo para o 1º post: 402 e nenhuma série criada', async () => {
    const a = setup({ balance: 1 });
    const r = await handleSocialOp(a.deps, { id: USER }, { op: 'schedule', network: 'x', items: ['Vibe Code', 'Automação'], approved: true, conversationId: CONV });
    expect(r.status).toBe(402);
    expect(a.db.series).toHaveLength(0);
  });
  it('série pelo navegador cobra 3 por post na rodada e para avisando quando faltam créditos', async () => {
    const a = setup({ balance: 3 });
    const r = await handleSocialOp(a.deps, { id: USER }, { op: 'schedule', network: 'x', items: ['Vibe Code', 'Automação'], approved: true, conversationId: CONV });
    expect(r.status).toBe(200);
    expect(r.body.via).toBe('browser');
    expect(a.db.series[0].spec.delivery).toBe('browser');
    expect(a.db.series[0].spec.everyHours).toBeGreaterThanOrEqual(4);
    clock.t = Date.parse(a.db.series[0].next_run_at!) + 1000;
    await socialTick(a.deps);
    expect(a.charges).toHaveLength(1);
    expect(a.charges[0].amount).toBe(3);
    clock.t = Date.parse(a.db.series[0].next_run_at!) + 1000;
    await socialTick(a.deps);
    expect(a.db.series[0].status).toBe('stopped');
    expect(a.notes.at(-1)).toMatch(/faltaram créditos/);
    expect(a.published).toHaveLength(1);
  });
});

describe('cartão "Permitir" sem série duplicada', () => {
  beforeEach(() => resetSocialSeriesGuard());

  it('servidor: o mesmo pedido aprovado de novo na mesma conversa devolve a série existente (409), não cria outra', async () => {
    const a = setup();
    const r1 = await handleSocialOp(a.deps, { id: USER }, { op: 'schedule', network: 'x', items: ['A', 'B', 'C', 'D', 'E', 'F'], approved: true, conversationId: CONV });
    const r2 = await handleSocialOp(a.deps, { id: USER }, { op: 'schedule', network: 'x', items: ['A'], approved: true, conversationId: CONV });
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(409);
    expect(r2.body.error).toBe('duplicate_series');
    expect(a.db.series).toHaveLength(1);
  });

  it('cliente: duas ações iguais seguidas mostram UM cartão e criam UMA série', async () => {
    const a = setup();
    const cards: SocialApproval[] = [];
    let release!: () => void;
    const gate = new Promise<void>((res) => { release = res; });
    const ctx = {
      chatConversationId: CONV,
      approveApi: async (r: SocialApproval) => { cards.push(r); await gate; return true; },
      call: async (body: Record<string, unknown>) => {
        const r = await handleSocialOp(a.deps, { id: USER }, body);
        return { ok: r.status < 400, status: r.status, data: r.body };
      },
    };
    const p1 = runSocial({ tool: 'social', op: 'schedule', args: { network: 'x', items: ['A', 'B'] } }, ctx);
    await new Promise((res) => setTimeout(res, 10));
    const second = await runSocial({ tool: 'social', op: 'schedule', args: { network: 'x', items: ['A'] } }, ctx);
    expect(second.ok).toBe(false);
    expect(second.summary).toMatch(/cartão de aprovação aberto/);
    release();
    expect((await p1).ok).toBe(true);
    const third = await runSocial({ tool: 'social', op: 'schedule', args: { network: 'x', items: ['A'] } }, ctx);
    expect(third.ok).toBe(true);
    expect(third.summary).toMatch(/não criei outra/);
    expect(cards).toHaveLength(1);
    expect(cards[0].reason).toMatch(/Custa 3 créditos \(navegador\)/);
    expect(cards[0].url).toMatch(/pelo navegador/);
    expect(a.db.series).toHaveLength(1);
  });

  it('cliente: saldo curto não abre cartão', async () => {
    const a = setup({ balance: 1 });
    const cards: SocialApproval[] = [];
    const ctx = {
      chatConversationId: CONV,
      approveApi: async (r: SocialApproval) => { cards.push(r); return true; },
      call: async (body: Record<string, unknown>) => {
        const r = await handleSocialOp(a.deps, { id: USER }, body);
        return { ok: r.status < 400, status: r.status, data: r.body };
      },
    };
    const r = await runSocial({ tool: 'social', op: 'publish', args: { network: 'x', text: 'Automação com IA' } }, ctx);
    expect(r.ok).toBe(false);
    expect(r.summary).toMatch(/Créditos insuficientes/);
    expect(cards).toHaveLength(0);
  });
});
