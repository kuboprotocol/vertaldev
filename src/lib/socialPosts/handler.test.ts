import { describe, expect, it } from 'vitest';
import { handleSocialOp, socialTick, type PostRow, type PublishResult, type SeriesRow, type SocialDeps, type SocialStore } from '../../../supabase/functions/_shared/socialPosts/handler';
import { xLength } from '../../../supabase/functions/_shared/socialPosts/core';

const U = '5441b397-7be8-44fc-87e8-8057fdb79a0e';
const CONV = '11111111-2222-4333-8444-555555555555';
const clock = { t: Date.parse('2026-12-07T12:00:00Z') };

function memStore(conns: Array<{ app_key: string; status: string }>) {
  const series: SeriesRow[] = [];
  const posts: Array<PostRow & { created_at: string }> = [];
  let n = 0;
  const store: SocialStore = {
    async connections() { return conns.map((c) => ({ ...c, screen_name: `${c.app_key} · teste` })); },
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

function setup(o: { conns?: Array<{ app_key: string; status: string }>; publish?: (text: string, network: string) => PublishResult; env?: Record<string, string>; gen?: (i: number) => string } = {}) {
  clock.t = Date.parse('2026-12-07T12:00:00Z');
  const db = memStore(o.conns ?? [{ app_key: 'twitter', status: 'connected' }]);
  const charges: Array<{ amount: number; key: string }> = [];
  const refunds: string[] = [];
  const published: Array<{ network: string; text: string; link: string | null }> = [];
  const notes: string[] = [];
  const words = ['manhã', 'tarde', 'noite', 'feriado', 'presente', 'lanche', 'festa', 'domingo', 'viagem', 'escritório', 'aniversário', 'chuva', 'sol', 'frio'];
  let g = 0;
  const deps: SocialDeps = {
    store: db.store,
    env: (k) => o.env?.[k],
    now: () => new Date(clock.t),
    generate: async () => {
      const i = g++;
      return o.gen ? o.gen(i) : `Ideia para ${words[i % words.length]} e ${words[(i + 5) % words.length]}: pedido rápido ${i} @vertal #loja`;
    },
    publish: async (_u, network, p) => {
      published.push({ network, text: p.text, link: p.link });
      return o.publish ? o.publish(p.text, network) : { ok: true, id: `id${published.length}` };
    },
    charge: async (_u, amount, key) => { charges.push({ amount, key }); return { ok: true }; },
    refund: async (_u, _a, key) => { refunds.push(key); },
    notify: async (_u, _c, text) => { notes.push(text); },
  };
  return { deps, db, charges, refunds, published, notes };
}

const user = { id: U };

describe('operações do chat', () => {
  it('compõe rascunho do X dentro de 280 com link, sem publicar e sem cobrar', async () => {
    const { deps, charges, published } = setup({ gen: () => `Bolo de pote ${'delicioso '.repeat(50)} @vertal #bolo` });
    const r = await handleSocialOp(deps, user, { op: 'compose', network: 'x', item: { name: 'Bolo de pote', url: 'https://loja.com/bolo' }, mentions: ['vertal'] });
    expect(r.status).toBe(200);
    const d = (r.body.drafts as Array<{ text: string; problems: string[] }>)[0];
    expect(xLength(d.text)).toBeLessThanOrEqual(280);
    expect(d.text).toContain('https://loja.com/bolo');
    expect(d.problems).toEqual([]);
    expect(charges).toHaveLength(0);
    expect(published).toHaveLength(0);
  });

  it('publicar exige approved:true e conexão; cobra 2 e devolve se falhar', async () => {
    const a = setup();
    expect((await handleSocialOp(a.deps, user, { op: 'publish', network: 'x', text: 'oi' })).body.error).toBe('approval_required');
    const r = await handleSocialOp(a.deps, user, { op: 'publish', network: 'x', text: 'Bolo saindo agora', approved: true });
    expect(r.status).toBe(200);
    expect(a.charges[0].amount).toBe(2);
    expect(a.db.posts[0].status).toBe('posted');

    const b = setup({ conns: [] });
    expect((await handleSocialOp(b.deps, user, { op: 'publish', network: 'x', text: 'oi', approved: true })).body.error).toBe('not_connected');

    const c = setup({ publish: () => ({ ok: false, message: 'upstream timeout', status: 504 }) });
    const f = await handleSocialOp(c.deps, user, { op: 'publish', network: 'x', text: 'Bolo saindo agora', approved: true });
    expect(f.body.error).toBe('publish_failed');
    expect(c.refunds).toHaveLength(1);
  });

  it('rede sem API (TikTok) e Bluesky sem app no motor respondem com o motivo', async () => {
    const { deps } = setup();
    expect((await handleSocialOp(deps, user, { op: 'publish', network: 'tiktok', text: 'oi', approved: true })).body.error).toBe('network_not_supported');
    expect((await handleSocialOp(deps, user, { op: 'publish', network: 'bluesky', text: 'oi', approved: true })).body.error).toBe('network_not_available');
  });

  it('série sem "sim" fica pendente; aprovar liga; pausar/retomar/cancelar', async () => {
    const { deps, db } = setup();
    const r = await handleSocialOp(deps, user, { op: 'schedule', network: 'x', everyHours: 3, items: [{ name: 'Bolo', url: 'https://loja.com/bolo' }, { name: 'Brigadeiro', url: 'https://loja.com/brig' }], conversationId: CONV });
    const id = (r.body.series as { id: string }).id;
    expect(db.series[0].status).toBe('pending_approval');
    expect((await socialTick(deps)).claimed).toBe(0);
    expect((await handleSocialOp(deps, user, { op: 'approve', id })).body.error).toBe('approval_required');
    expect((await handleSocialOp(deps, user, { op: 'approve', id, approved: true })).status).toBe(200);
    expect(db.series[0].status).toBe('active');
    expect((await handleSocialOp(deps, user, { op: 'pause', id })).status).toBe(200);
    expect((await handleSocialOp(deps, user, { op: 'resume', id, approved: true })).status).toBe(200);
    expect((await handleSocialOp(deps, user, { op: 'cancel', id })).status).toBe(200);
    expect(db.series[0].status).toBe('cancelled');
    expect((await handleSocialOp(deps, user, { op: 'list' })).body.series).toEqual([]);
  });
});

describe('rodada do cron', () => {
  async function activeSeries(t: ReturnType<typeof setup>) {
    await handleSocialOp(t.deps, user, {
      op: 'schedule', network: 'x', everyHours: 3, approved: true, conversationId: CONV,
      items: [{ name: 'Bolo', url: 'https://loja.com/bolo' }, { name: 'Brigadeiro', url: 'https://loja.com/brig' }, { name: 'Torta', url: 'https://loja.com/torta' }],
      firstTexts: { x: 'Primeiro post aprovado: bolo de pote' },
    });
    return t.db.series[0];
  }

  it('1º post usa o rascunho aprovado; depois texto novo a cada 3h girando os produtos', async () => {
    const t = setup();
    const s = await activeSeries(t);
    await socialTick(t.deps);
    expect(t.published[0].text).toContain('Primeiro post aprovado');
    expect(t.published[0].text).toContain('https://loja.com/bolo');
    expect(s.cursor).toBe(1);
    expect(s.next_run_at).toBe('2026-12-07T15:00:00.000Z');
    clock.t += 60 * 60_000;
    expect((await socialTick(t.deps)).claimed).toBe(0);
    clock.t = Date.parse('2026-12-07T15:00:30Z');
    await socialTick(t.deps);
    expect(t.published[1].link).toBe('https://loja.com/brig');
    expect(t.published[1].text).not.toEqual(t.published[0].text);
    clock.t = Date.parse('2026-12-07T18:00:30Z');
    await socialTick(t.deps);
    expect(t.published[2].link).toBe('https://loja.com/torta');
    expect(new Set(t.published.map((p) => p.text)).size).toBe(3);
    expect(new Set(t.charges.map((c) => c.key)).size).toBe(t.charges.length);
  });

  it('spam/restrição: para a série e avisa o usuário', async () => {
    const t = setup({ publish: () => ({ ok: false, message: 'This request looks like it might be automated. To protect our users from spam (226)', status: 403 }) });
    const s = await activeSeries(t);
    const rep = await socialTick(t.deps);
    expect(rep.stopped).toBe(1);
    expect(s.status).toBe('stopped');
    expect(s.next_run_at).toBeNull();
    expect(t.notes[0]).toMatch(/Parei a série/);
    expect(t.refunds).toHaveLength(1);
  });

  it('erro passageiro: no máximo 2 novas tentativas, depois avisa e segue no próximo horário', async () => {
    const t = setup({ publish: () => ({ ok: false, message: 'bad gateway', status: 502 }) });
    const s = await activeSeries(t);
    await socialTick(t.deps);
    expect(s.attempts).toBe(1);
    clock.t = Date.parse(s.next_run_at!) + 1000;
    await socialTick(t.deps);
    expect(s.attempts).toBe(2);
    clock.t = Date.parse(s.next_run_at!) + 1000;
    await socialTick(t.deps);
    expect(t.published).toHaveLength(3);
    expect(s.attempts).toBe(0);
    expect(s.status).toBe('active');
    expect(t.notes[0]).toMatch(/Tentei 3 vez/);
  });

  it('duplicado: gera outro texto na hora e publica', async () => {
    let first = true;
    const t = setup({ publish: () => (first ? ((first = false), { ok: false, message: 'Status is a duplicate.', status: 403 }) : { ok: true, id: 'ok' }) });
    const s = await activeSeries(t);
    await socialTick(t.deps);
    expect(t.published).toHaveLength(2);
    expect(t.published[1].text).not.toEqual(t.published[0].text);
    expect(s.run_count).toBe(1);
  });

  it('agendar uma vez: publica o texto fixo na hora marcada e termina', async () => {
    const t = setup();
    await handleSocialOp(t.deps, user, { op: 'schedule', network: 'x', text: 'Amanhã tem bolo novo!', startAt: '2026-12-07T13:00:00Z', approved: true });
    await socialTick(t.deps);
    expect(t.published).toHaveLength(0);
    clock.t = Date.parse('2026-12-07T13:00:10Z');
    await socialTick(t.deps);
    expect(t.published[0].text).toBe('Amanhã tem bolo novo!');
    expect(t.db.series[0].status).toBe('done');
  });

  it('respeita o teto diário por rede', async () => {
    const t = setup();
    const topics = ['bolo', 'torta', 'pudim', 'brigadeiro', 'quindim', 'cocada', 'pamonha', 'curau', 'canjica', 'paçoca', 'cuscuz', 'tapioca'];
    for (const x of topics) expect((await handleSocialOp(t.deps, user, { op: 'publish', network: 'x', text: `hoje tem ${x} fresquinho`, approved: true })).status).toBe(200);
    const r = await handleSocialOp(t.deps, user, { op: 'publish', network: 'x', text: 'mais um post: biscoito de nata', approved: true });
    expect(r.body.errorClass).toBe('rate_limited');
  });
});
