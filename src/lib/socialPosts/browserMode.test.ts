// Posts automáticos "via navegador" (Vertal Navigator): núcleo + operações + rodada do cron.
import { describe, expect, it } from 'vitest';
import { handleSocialOp, socialTick, type PostRow, type PublishResult, type SeriesRow, type SocialDeps, type SocialStore } from '../../../supabase/functions/_shared/socialPosts/handler';
import {
  BROWSER_FLOWS, browserErrorClass, classifyPublishError, cleanFacebookPageUrl, normalizeDelivery, normalizeSeriesSpec, pausesSeries, postCredits, retryable, stopsSeries,
} from '../../../supabase/functions/_shared/socialPosts/core';
import { parseSocialAction } from '../../../supabase/functions/_shared/socialPosts/chatTool';
import { browserLoginTask, runSocial } from './runSocial';

const U = '5441b397-7be8-44fc-87e8-8057fdb79a0e';
const clock = { t: Date.parse('2026-12-07T12:00:00Z') };
const env = (o: Record<string, string> = {}) => (k: string) => o[k];

describe('núcleo do modo via navegador', () => {
  it('reconhece o pedido "pelo navegador"', () => {
    expect(normalizeDelivery('navegador')).toBe('browser');
    expect(normalizeDelivery('Pelo navegador')).toBe('browser');
    expect(normalizeDelivery('browser')).toBe('browser');
    expect(normalizeDelivery(undefined)).toBe('api');
    expect(normalizeDelivery('api')).toBe('api');
  });
  it('fluxos: X, Instagram, Página do Facebook, LinkedIn e Threads; nenhum marcado como testado em conta real', () => {
    expect(Object.keys(BROWSER_FLOWS).sort()).toEqual(['facebook', 'instagram', 'linkedin', 'threads', 'x']);
    for (const f of Object.values(BROWSER_FLOWS)) expect(f!.tested).toBe('simulated');
    expect(BROWSER_FLOWS.instagram!.needsImage).toBe(true);
  });
  it('crédito proposto: 3 pelo navegador (ajustável), sem a taxa de link do X', () => {
    expect(postCredits('x', true, env(), 'browser')).toBe(3);
    expect(postCredits('x', true, env({ SOCIAL_POSTS_CREDITS_BROWSER: '5', SOCIAL_POSTS_CREDITS_X_LINK: '9' }), 'browser')).toBe(5);
    expect(postCredits('x', true, env({ SOCIAL_POSTS_CREDITS_X_LINK: '9' }))).toBe(9);
  });
  it('classes de erro do navegador: login pausa, spam para, "não confirmou" não repete', () => {
    expect(browserErrorClass('challenge')).toBe('login_required');
    expect(pausesSeries(browserErrorClass('login_required'))).toBe(true);
    expect(stopsSeries(browserErrorClass('spam_or_restricted'))).toBe(true);
    expect(retryable(browserErrorClass('unconfirmed'))).toBe(false);
    expect(stopsSeries(browserErrorClass('unconfirmed'))).toBe(false);
    expect(retryable(browserErrorClass('ui_not_found'))).toBe(true);
    expect(browserErrorClass('compose_mismatch')).toBe('invalid');
    expect(classifyPublishError('browser_login_required: x')).toBe('login_required');
  });
  it('Página do Facebook pelo navegador: só endereço do facebook.com', () => {
    expect(cleanFacebookPageUrl('https://facebook.com/minhaloja/')).toBe('https://www.facebook.com/minhaloja');
    expect(cleanFacebookPageUrl('https://evil.com/x')).toBeNull();
    expect(cleanFacebookPageUrl('https://www.facebook.com/login/?next=1')).toBeNull();
  });
  it('série via navegador aceita Threads (sem API) e guarda delivery; TikTok não', () => {
    const now = new Date(clock.t);
    const ok = normalizeSeriesSpec({ networks: ['threads', 'facebook'], via: 'navegador', items: [{ name: 'Bolo' }], everyHours: 3, targets: { facebook: { pageUrl: 'https://www.facebook.com/loja' } } }, now);
    expect(ok.ok && ok.spec.delivery).toBe('browser');
    expect(ok.ok && ok.spec.targets.facebook).toEqual({ pageUrl: 'https://www.facebook.com/loja' });
    expect(normalizeSeriesSpec({ network: 'tiktok', via: 'browser', items: ['a'] }, now)).toEqual({ ok: false, error: 'browser_not_available:tiktok' });
    expect(normalizeSeriesSpec({ network: 'facebook', via: 'browser', items: ['a'], targets: { facebook: { pageUrl: 'https://x.com/a' } } }, now)).toEqual({ ok: false, error: 'bad_target:facebook' });
    const api = normalizeSeriesSpec({ network: 'x', items: ['a'], everyHours: 2 }, now);
    expect(api.ok && api.spec.delivery).toBeUndefined();
  });
  it('o parser do chat aceita browser_login/browser_check e nunca approved do modelo', () => {
    expect(parseSocialAction({ tool: 'social', op: 'browser_login', network: 'x' })?.op).toBe('browser_login');
    expect((parseSocialAction({ tool: 'social', op: 'publish', network: 'x', text: 'a', via: 'browser', approved: true })?.args as Record<string, unknown>).approved).toBeUndefined();
  });
});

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

function setup(o: { allowed?: boolean; publish?: (n: number) => PublishResult } = {}) {
  clock.t = Date.parse('2026-12-07T12:00:00Z');
  const db = memStore();
  const charges: Array<{ amount: number; key: string }> = [];
  const refunds: string[] = [];
  const published: Array<{ network: string; text: string; delivery?: string; target: Record<string, string> }> = [];
  const notes: string[] = [];
  let g = 0;
  const words = ['manhã', 'tarde', 'noite', 'feriado', 'presente', 'lanche', 'festa', 'domingo'];
  const deps: SocialDeps = {
    store: db.store, env: () => undefined, now: () => new Date(clock.t),
    generate: async () => { const i = g++; return `Novidade de ${words[i % 8]} com ${words[(i + 3) % 8]} número ${i}`; },
    publish: async (_u, network, p, delivery) => {
      published.push({ network, text: p.text, delivery, target: p.target });
      return o.publish ? o.publish(published.length) : { ok: true, id: `https://x.com/u/status/${published.length}` };
    },
    browserAllowed: () => o.allowed !== false,
    browserCheck: async () => ({ ok: true, signedIn: false, errorClass: 'login_required' }),
    charge: async (_u, amount, key) => { charges.push({ amount, key }); return { ok: true }; },
    refund: async (_u, _a, key) => { refunds.push(key); },
    notify: async (_u, _c, text) => { notes.push(text); },
  };
  return { deps, db, charges, refunds, published, notes };
}

describe('operações via navegador', () => {
  it('publicar pelo navegador: sem conexão do Fluxos, cobra 3, entrega delivery=browser e devolve o link', async () => {
    const a = setup();
    const r = await handleSocialOp(a.deps, { id: U }, { op: 'publish', network: 'x', text: 'Lancei o app', via: 'browser', approved: true });
    expect(r.status).toBe(200);
    expect(r.body.url).toBe('https://x.com/u/status/1');
    expect(a.published[0].delivery).toBe('browser');
    expect(a.charges[0].amount).toBe(3);
  });
  it('sem a flag do Navigator: recusa (403) e não publica', async () => {
    const a = setup({ allowed: false });
    const r = await handleSocialOp(a.deps, { id: U }, { op: 'publish', network: 'x', text: 'oi', via: 'browser', approved: true });
    expect(r.status).toBe(403);
    expect(r.body.error).toBe('browser_not_allowed');
    expect(a.published).toHaveLength(0);
  });
  it('API indisponível (sem conexão) oferece o navegador; Threads só existe pelo navegador', async () => {
    const a = setup();
    const r = await handleSocialOp(a.deps, { id: U }, { op: 'publish', network: 'x', text: 'oi', approved: true });
    expect(r.body.error).toBe('not_connected');
    expect(r.body.browserAlternative).toBe(true);
    const t = await handleSocialOp(a.deps, { id: U }, { op: 'publish', network: 'threads', text: 'Oi Threads', via: 'browser', approved: true });
    expect(t.status).toBe(200);
  });
  it('Página do Facebook pelo navegador pede o endereço; Instagram pede foto', async () => {
    const a = setup();
    expect((await handleSocialOp(a.deps, { id: U }, { op: 'publish', network: 'facebook', text: 'oi', via: 'browser', approved: true })).body.error).toBe('target_required');
    const ok = await handleSocialOp(a.deps, { id: U }, { op: 'publish', network: 'facebook', text: 'Abrimos às 9h', via: 'browser', approved: true, target: { pageUrl: 'https://www.facebook.com/loja' } });
    expect(ok.status).toBe(200);
    expect(a.published[0].target).toEqual({ pageUrl: 'https://www.facebook.com/loja' });
    const ig = await handleSocialOp(a.deps, { id: U }, { op: 'publish', network: 'instagram', text: 'Bolo', via: 'browser', approved: true });
    expect(ig.body.error).toBe('draft_invalid');
  });
  it('browser_login devolve a página de login; browser_check diz se está logado (sem publicar)', async () => {
    const a = setup();
    const l = await handleSocialOp(a.deps, { id: U }, { op: 'browser_login', network: 'instagram' });
    expect(l.body.loginUrl).toBe('https://www.instagram.com/accounts/login/');
    const c = await handleSocialOp(a.deps, { id: U }, { op: 'browser_check', network: 'x' });
    expect(c.body).toMatchObject({ ok: true, signedIn: false, loginUrl: 'https://x.com/i/flow/login' });
    expect(a.published).toHaveLength(0);
    expect(a.charges).toHaveLength(0);
  });
  it('publicar agora e o navegador pede login: falha sem repetir, devolve o crédito e aponta o login', async () => {
    const a = setup({ publish: () => ({ ok: false, errorClass: 'login_required', code: 'browser_login_required', message: 'login_required: entre' }) });
    const r = await handleSocialOp(a.deps, { id: U }, { op: 'publish', network: 'x', text: 'oi', via: 'browser', approved: true });
    expect(r.body).toMatchObject({ error: 'publish_failed', errorClass: 'login_required', loginUrl: 'https://x.com/i/flow/login' });
    expect(a.refunds).toHaveLength(1);
  });
});

async function liveSeries(a: ReturnType<typeof setup>, extra: Record<string, unknown> = {}) {
  const r = await handleSocialOp(a.deps, { id: String(extra.user ?? U) }, { op: 'schedule', network: 'x', via: 'browser', items: [{ name: 'Bolo' }, { name: 'Torta' }], everyHours: 4, approved: true, checkLogin: false, ...extra });
  expect(r.status).toBe(200);
  return a.db.series[a.db.series.length - 1];
}

describe('série via navegador (cron)', () => {
  it('posta texto novo a cada vez pelo navegador', async () => {
    const a = setup();
    const s = await liveSeries(a);
    expect(s.spec.delivery).toBe('browser');
    await socialTick(a.deps);
    clock.t += 4 * 3600_000 + 18 * 60_000;
    await socialTick(a.deps);
    expect(a.published.map((p) => p.delivery)).toEqual(['browser', 'browser']);
    expect(a.published[0].text).not.toBe(a.published[1].text);
  });
  it('deslogado/captcha/2FA: PAUSA a série, avisa para entrar de novo e não tenta outra vez', async () => {
    const a = setup({ publish: () => ({ ok: false, errorClass: 'login_required', message: 'challenge' }) });
    const s = await liveSeries(a);
    await socialTick(a.deps);
    expect(s.status).toBe('paused');
    expect(s.next_run_at).toBeNull();
    expect(a.notes[0]).toMatch(/entrar no X \(Twitter\) pelo navegador/);
    expect(a.notes[0]).toMatch(/Nada foi publicado/);
    clock.t += 3600_000;
    await socialTick(a.deps);
    expect(a.published).toHaveLength(1);
    // Retomar pede o cartão e volta a rodar.
    expect((await handleSocialOp(a.deps, { id: U }, { op: 'resume', id: s.id })).body.error).toBe('approval_required');
    expect((await handleSocialOp(a.deps, { id: U }, { op: 'resume', id: s.id, approved: true })).status).toBe(200);
    expect(s.status).toBe('active');
  });
  it('aviso de spam/restrição: PARA a série', async () => {
    const a = setup({ publish: () => ({ ok: false, errorClass: 'spam_or_restricted', message: 'automated' }) });
    const s = await liveSeries(a);
    await socialTick(a.deps);
    expect(s.status).toBe('stopped');
  });
  it('clicou em publicar e a rede não confirmou: não repete (pode ter saído), avisa e segue no próximo horário', async () => {
    const a = setup({ publish: () => ({ ok: false, errorClass: 'uncertain', message: 'unconfirmed' }) });
    const s = await liveSeries(a);
    await socialTick(a.deps);
    expect(a.published).toHaveLength(1);
    expect(s.status).toBe('active');
    expect(s.attempts).toBe(0);
    expect(a.notes[0]).toMatch(/não vou repetir/i);
  });
  it('erro passageiro (navegador ocupado): no máximo 2 novas tentativas', async () => {
    const a = setup({ publish: () => ({ ok: false, errorClass: 'transient', message: 'busy' }) });
    const s = await liveSeries(a, { items: [{ name: 'Bolo' }] });
    for (let i = 0; i < 4; i++) {
      await socialTick(a.deps);
      clock.t += 21 * 60_000;
    }
    expect(a.published).toHaveLength(3); // 1ª + 2 novas tentativas; depois só no próximo horário
    expect(s.attempts).toBe(0);
  });
  it('no máximo 2 séries pelo navegador por rodada (as outras ficam para a próxima)', async () => {
    const a = setup();
    // Contas diferentes (na mesma conta o intervalo mínimo de 4 h entre posts seguraria as outras séries).
    for (let i = 0; i < 4; i++) await liveSeries(a, { items: [{ name: `Produto ${i}` }], user: `00000000-0000-4000-8000-00000000000${i}` });
    await socialTick(a.deps);
    expect(a.published).toHaveLength(2);
    await socialTick(a.deps);
    expect(a.published).toHaveLength(4);
  });
});

describe('runSocial (chat) via navegador', () => {
  it('cartão diz "pelo navegador" e o preço do navegador; browser_login vira tarefa do Navigator', async () => {
    const cards: string[] = [];
    const ctx = {
      approveApi: async (r: { reason: string; url: string }) => { cards.push(`${r.url}\n${r.reason}`); return true; },
      call: async (body: Record<string, unknown>) => body.op === 'browser_login'
        ? { ok: true, status: 200, data: { ok: true, network: 'x', loginUrl: 'https://x.com/i/flow/login' } }
        : { ok: true, status: 200, data: { ok: true, url: 'https://x.com/u/status/9' } },
    };
    const p = await runSocial({ tool: 'social', op: 'publish', args: { network: 'x', text: 'Oi', via: 'browser' } }, ctx as never);
    expect(p.ok).toBe(true);
    expect(cards[0]).toMatch(/pelo navegador/);
    expect(cards[0]).toMatch(/Custa 3 créditos/);
    const l = await runSocial({ tool: 'social', op: 'browser_login', args: { network: 'x' } }, ctx as never);
    expect(l.navigatorTask?.url).toBe('https://x.com/i/flow/login');
    expect(l.navigatorTask?.task).toMatch(/request_login/);
    expect(browserLoginTask('x', 'https://x.com/i/flow/login')).toMatch(/Não publique/);
  });
  it('falha com login_required orienta o modelo a chamar browser_login', async () => {
    const ctx = {
      approveApi: async () => true,
      call: async () => ({ ok: false, status: 502, data: { ok: false, error: 'publish_failed', errorClass: 'login_required', message: 'entre de novo' } }),
    };
    const r = await runSocial({ tool: 'social', op: 'publish', args: { network: 'x', text: 'Oi', via: 'browser' } }, ctx as never);
    expect(r.ok).toBe(false);
    expect(r.summary).toMatch(/browser_login/);
  });
});
