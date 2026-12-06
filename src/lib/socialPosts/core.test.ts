import { describe, expect, it } from 'vitest';
import {
  classifyPublishError, fitDraft, hashtagsOf, isNearDuplicate, mentionsOf, NETWORKS, nextRunAt, normalizeNetwork, normalizeSeriesSpec,
  pickItem, postCredits, socialPostsAllowed, stopsSeries, validateDraft, xApiCostUsd, xLength,
} from '../../../supabase/functions/_shared/socialPosts/core';

const NOW = new Date('2026-12-07T12:00:00Z');
const env = (o: Record<string, string>) => (k: string) => o[k];

describe('xLength', () => {
  it('conta link como 23', () => {
    expect(xLength('oi https://vertal.dev/um/caminho/bem/comprido/mesmo?x=1')).toBe(3 + 23);
    expect(xLength('a www.vertal.dev b')).toBe(4 + 23);
  });
  it('emoji e CJK valem 2', () => {
    expect(xLength('🚀')).toBe(2);
    expect(xLength('日本')).toBe(4);
    expect(xLength('ação')).toBe(4);
  });
});

describe('fitDraft / validateDraft', () => {
  const link = 'https://loja.exemplo.com.br/produto/bolo-de-pote';
  it('cabe em 280 no X com o link no fim', () => {
    const long = `Bolo de pote ${'muito gostoso '.repeat(40)} @a @b @c @d #bolo #doce #feitoamao #sp`;
    const t = fitDraft('x', { text: long, link });
    expect(xLength(t)).toBeLessThanOrEqual(280);
    expect(t.endsWith(link)).toBe(true);
    expect(mentionsOf(t).length).toBeLessThanOrEqual(3);
    expect(hashtagsOf(t).length).toBeLessThanOrEqual(3);
    expect(validateDraft('x', { text: t, link })).toEqual([]);
  });
  it('aponta texto longo, link faltando, menções demais e foto do Instagram', () => {
    expect(validateDraft('x', { text: 'a'.repeat(281) })).toContain('too_long');
    expect(validateDraft('x', { text: 'oi', link })).toContain('missing_link');
    expect(validateDraft('x', { text: 'oi @a @b @c @d' })).toContain('too_many_mentions');
    expect(validateDraft('instagram', { text: 'oi' })).toContain('needs_image');
    expect(validateDraft('instagram', { text: 'oi', imageUrl: 'https://x.com/a.jpg', link })).toEqual([]);
  });
  it('acha repetição (o X recusa duplicado)', () => {
    expect(isNearDuplicate('Bolo de pote de chocolate! https://a.com', ['bolo de pote de chocolate https://b.com'])).toBe(true);
    expect(isNearDuplicate('Brigadeiro gourmet saindo agora', ['Bolo de pote de chocolate'])).toBe(false);
    expect(validateDraft('x', { text: 'Bolo de pote hoje' }, ['bolo de pote hoje!'])).toContain('duplicate');
  });
});

describe('normalizeSeriesSpec', () => {
  it('aceita série a cada 3h com rodízio', () => {
    const r = normalizeSeriesSpec({ networks: ['twitter', 'x'], everyHours: 3, items: [{ name: 'Bolo', url: 'https://a.com/bolo' }, 'Brigadeiro'], mentions: ['@vertal'], hashtags: ['#doces'] }, NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.spec.networks).toEqual(['x']);
    expect(r.spec.items).toHaveLength(2);
    expect(r.spec.mentions).toEqual(['vertal']);
    expect(r.spec.hashtags).toEqual(['doces']);
  });
  it('recusa intervalo curto, 4 menções, TikTok, Instagram sem foto, destino inválido e texto fixo repetido', () => {
    expect(normalizeSeriesSpec({ network: 'x', everyHours: 0.5, items: ['a'] }, NOW)).toEqual({ ok: false, error: 'interval_out_of_range' });
    expect(normalizeSeriesSpec({ network: 'x', items: ['a'], mentions: ['a', 'b', 'c', 'd'] }, NOW)).toEqual({ ok: false, error: 'too_many_mentions' });
    expect(normalizeSeriesSpec({ network: 'tiktok', items: ['a'] }, NOW)).toEqual({ ok: false, error: 'network_not_supported:tiktok' });
    expect(normalizeSeriesSpec({ network: 'instagram', items: ['a'] }, NOW)).toEqual({ ok: false, error: 'instagram_needs_image' });
    expect(normalizeSeriesSpec({ network: 'facebook', items: ['a'], targets: { facebook: { pageId: 'abc' } } }, NOW)).toEqual({ ok: false, error: 'bad_target:facebook' });
    expect(normalizeSeriesSpec({ network: 'x', text: 'sempre igual', everyHours: 3 }, NOW)).toEqual({ ok: false, error: 'recurring_needs_items' });
  });
  it('apelidos de rede', () => {
    expect(normalizeNetwork('Twitter')).toBe('x');
    expect(normalizeNetwork('insta')).toBe('instagram');
    expect(normalizeNetwork('orkut')).toBeNull();
  });
});

describe('rodízio e horários', () => {
  it('gira os itens e o Instagram pula item sem foto', () => {
    const items = [{ name: 'a' }, { name: 'b', imageUrl: 'https://x/b.jpg' }, { name: 'c' }];
    expect(pickItem(items, 0).item?.name).toBe('a');
    expect(pickItem(items, 4).item?.name).toBe('b');
    expect(pickItem(items, 2, 'instagram').item?.name).toBe('b');
  });
  it('próxima execução sem rajada depois de uma pausa longa', () => {
    const last = new Date('2026-12-07T00:00:00Z');
    expect(nextRunAt(last, 3, new Date('2026-12-07T01:00:00Z')).toISOString()).toBe('2026-12-07T03:00:00.000Z');
    expect(nextRunAt(last, 3, new Date('2026-12-07T10:00:00Z')).toISOString()).toBe('2026-12-07T12:00:00.000Z');
  });
});

describe('erros', () => {
  it('classifica e decide parar', () => {
    expect(classifyPublishError('You are not allowed to create a Tweet with duplicate content.', 403)).toBe('duplicate');
    expect(classifyPublishError('This request looks like it might be automated. To protect our users from spam (226)', 403)).toBe('spam_or_restricted');
    expect(classifyPublishError('Too Many Requests', 429)).toBe('rate_limited');
    expect(classifyPublishError('CreditsDepleted: Your enrolled account does not have any credits', 402)).toBe('payment');
    expect(classifyPublishError('Error validating access token: Session has expired (#190)')).toBe('auth');
    expect(classifyPublishError('upstream timeout', 504)).toBe('transient');
    expect(stopsSeries('spam_or_restricted')).toBe(true);
    expect(stopsSeries('transient')).toBe(false);
  });
});

describe('créditos (proposta) e flag', () => {
  it('2 créditos por post como o Vertal Fluxos; X com link pode custar mais por env', () => {
    expect(postCredits('x', false, env({}))).toBe(2);
    expect(postCredits('x', true, env({ SOCIAL_POSTS_CREDITS_X_LINK: '12' }))).toBe(12);
    expect(postCredits('linkedin', true, env({ SOCIAL_POSTS_CREDITS_X_LINK: '12' }))).toBe(2);
    expect(xApiCostUsd('oi https://a.com')).toBe(0.2);
    expect(xApiCostUsd('oi')).toBe(0.015);
  });
  it('desligado por padrão; allowlist por id/e-mail', () => {
    const u = { id: 'U1', email: 'a@b.com' };
    expect(socialPostsAllowed(env({}), u)).toBe(false);
    expect(socialPostsAllowed(env({ SOCIAL_POSTS_ENABLED: 'true' }), u)).toBe(false);
    expect(socialPostsAllowed(env({ SOCIAL_POSTS_ENABLED: 'true', SOCIAL_POSTS_USER_IDS: 'a@b.com' }), u)).toBe(true);
    expect(socialPostsAllowed(env({ SOCIAL_POSTS_ENABLED: 'true', SOCIAL_POSTS_USER_IDS: '*' }), u)).toBe(true);
  });
  it('catálogo: X pronto; TikTok/YouTube sem API de texto', () => {
    expect(NETWORKS.x.status).toBe('ready');
    expect(NETWORKS.tiktok.status).toBe('not_supported');
    expect(NETWORKS.youtube.status).toBe('not_supported');
  });
});
