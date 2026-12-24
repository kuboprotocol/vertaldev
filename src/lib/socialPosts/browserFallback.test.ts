// @vitest-environment node
// Plano B pelo navegador quando a API do X está sem saldo (SOCIAL_BROWSER_FALLBACK): um post por vez, com o sim.
import { describe, expect, it } from 'vitest';
import {
  BROWSER_FALLBACK_RULE, X_COMPOSE_URL, browserFallbackHint, needsBrowserFallback, xBrowserAction, xBrowserTask,
} from '../../../supabase/functions/_shared/socialPosts/browserFallback';
import { handleSocialOp, socialTick, type SocialDeps, type SocialStore, type SeriesRow } from '../../../supabase/functions/_shared/socialPosts/handler';
import { socialReadiness, socialReadinessLine } from '../../../supabase/functions/_shared/socialPosts/readiness';
import { NAV_LOGIN_CARD_OWNER_IDS } from '../../../supabase/functions/_shared/navLoginCard';
import { wantsNavigator } from '../../../supabase/functions/_shared/navigatorCore';
import { runSocial } from './runSocial';

const env = (o: Record<string, string> = {}) => (k: string) => o[k];
const NO_CREDITS = 'run_failed: CreditsDepleted: Your enrolled account does not have any credits';

function deps(o: { publish?: () => { ok: false; message: string; status?: number }; charge?: () => { ok: boolean; error?: string }; env?: Record<string, string> } = {}) {
  const series: SeriesRow[] = [];
  const notes: string[] = [];
  const published: string[] = [];
  const store: SocialStore = {
    async connections() { return [{ app_key: 'twitter', status: 'connected', screen_name: '@Vertaldev' }]; },
    async insertSeries(row) { const r = { ...row, id: '00000000-0000-4000-8000-000000000001', created_at: '', updated_at: '' } as SeriesRow; series.push(r); return r; },
    async getSeries() { return series[0] ?? null; },
    async listSeries() { return series; },
    async updateSeries(id, patch) { const s = series.find((x) => x.id === id); if (s) Object.assign(s, patch); return !!s; },
    async dueSeries(nowIso) { return series.filter((s) => s.status === 'active' && s.next_run_at && s.next_run_at <= nowIso).map((s) => ({ ...s })); },
    async insertPost() {},
    async recentTexts() { return []; },
    async countPostedSince() { return 0; },
  };
  const d: SocialDeps = {
    store,
    env: env(o.env),
    now: () => new Date('2026-12-24T06:00:00Z'),
    generate: async () => 'Novidade no Vertal Dev: crie apps com IA #vertal',
    publish: async (_u, _n, p) => { published.push(p.text); return o.publish ? o.publish() : { ok: true, id: '1' }; },
    charge: async () => (o.charge ? o.charge() : { ok: true }) as { ok: true } | { ok: false; error: string },
    refund: async () => {},
    notify: async (_u, _c, t) => { notes.push(t); },
  };
  return { d, series, notes, published };
}

describe('plano B pelo navegador (SOCIAL_BROWSER_FALLBACK)', () => {
  it('só no X, só por falta de saldo da API (não por falta de créditos do Vertal), com kill switch', () => {
    expect(needsBrowserFallback('x', 'payment', 'api', env())).toBe(true);
    expect(needsBrowserFallback('x', 'payment', 'charge', env())).toBe(false);
    expect(needsBrowserFallback('x', 'auth', 'api', env())).toBe(false);
    expect(needsBrowserFallback('facebook', 'payment', 'api', env())).toBe(false);
    expect(needsBrowserFallback('x', 'payment', 'api', env({ VERTAL_SOCIAL_BROWSER_FALLBACK: 'off' }))).toBe(false);
  });

  it('a ação do navegador é UM post no editor do X, sem curtir/seguir/responder', () => {
    const a = xBrowserAction('Oi X https://vertal.dev');
    expect(a).toEqual({ tool: 'navigator', op: 'run', url: X_COMPOSE_URL, task: xBrowserTask('Oi X https://vertal.dev') });
    expect(a.task).toContain('«Oi X https://vertal.dev»');
    expect(a.task).toMatch(/uma vez só/);
    expect(a.task).toMatch(/Não curta, não siga, não responda/);
    expect(a.task).toMatch(/se estiver diferente, não publique/);
  });

  it('a dica pede o sim do usuário para ESTE post e proíbe série pelo navegador', () => {
    const h = browserFallbackHint('Post de teste');
    expect(h).toMatch(/PLANO B/);
    expect(h).toMatch(/Só depois do sim/);
    expect(h).toMatch(/Nunca use o navegador para série, agendamento/);
    expect(h).toContain(JSON.stringify(xBrowserAction('Post de teste')));
  });

  it('publicar sem saldo na API do X devolve o plano B; sem créditos do Vertal, não', async () => {
    const a = deps({ publish: () => ({ ok: false, message: NO_CREDITS, status: 402 }) });
    const r = await handleSocialOp(a.d, { id: 'u' }, { op: 'publish', approved: true, network: 'x', text: 'Novidade no Vertal Dev' });
    expect(r.status).toBe(502);
    expect(r.body.errorClass).toBe('payment');
    expect(String(r.body.fallback)).toMatch(/PLANO B/);
    expect(String(r.body.fallback)).toContain('Novidade no Vertal Dev');

    const b = deps({ charge: () => ({ ok: false, error: 'insufficient_credits' }) });
    const r2 = await handleSocialOp(b.d, { id: 'u' }, { op: 'publish', approved: true, network: 'x', text: 'Novidade no Vertal Dev' });
    expect(r2.body.fallback).toBeUndefined();
    expect(b.published).toHaveLength(0);
  });

  it('a série NUNCA cai no navegador: para, avisa e só oferece o plano B com o usuário presente', async () => {
    const a = deps({ publish: () => ({ ok: false, message: NO_CREDITS, status: 402 }) });
    await handleSocialOp(a.d, { id: 'u' }, { op: 'schedule', approved: true, networks: ['x'], items: [{ name: 'Vertal Dev', url: 'https://vertal.dev' }], everyHours: 3, startAt: '2026-12-24T06:00:00Z' });
    const rep = await socialTick(a.d);
    expect(rep.stopped).toBe(1);
    expect(a.series[0].status).toBe('stopped');
    expect(a.published).toHaveLength(1); // só a tentativa pela API; nada pelo navegador
    expect(a.notes[0]).toMatch(/um post por vez pelo navegador, com a sua confirmação/);
    expect(a.notes[0]).toMatch(/série automática pelo navegador não é permitida/);
  });

  it('a regra do chat (estado real) traz o plano B, com e sem o X pronto', () => {
    const owner = { id: NAV_LOGIN_CARD_OWNER_IDS[0] };
    const on = env({ SOCIAL_POSTS_ENABLED: 'true', SOCIAL_POSTS_USER_IDS: owner.id });
    const ready = socialReadinessLine(socialReadiness(on, owner, [{ app_key: 'twitter', status: 'connected' }]), on)!;
    const notReady = socialReadinessLine(socialReadiness(env(), owner, []), env())!;
    for (const l of [ready, notReady]) expect(l).toContain(BROWSER_FALLBACK_RULE);
    const off = env({ VERTAL_SOCIAL_BROWSER_FALLBACK: 'off' });
    expect(socialReadinessLine(socialReadiness(off, owner, []), off)).not.toContain(BROWSER_FALLBACK_RULE);
  });

  it('o chat recebe o plano B no resultado e isso liga a ferramenta do navegador na próxima rodada', async () => {
    const fallback = browserFallbackHint('Post de teste');
    const out = await runSocial({ tool: 'social', op: 'publish', args: { network: 'x', text: 'Post de teste' } }, {
      approveApi: async () => true,
      call: async () => ({ ok: false, status: 502, data: { error: 'publish_failed', errorClass: 'payment', message: 'sem saldo', fallback } }),
    });
    expect(out.ok).toBe(false);
    expect(out.summary).toContain('PLANO B');
    expect(wantsNavigator([{ tool: 'social', summary: out.summary }])).toBe(true);
  });
});
