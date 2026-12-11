// VCA_OPEN (VERTAL Code AI aberto a todos com cobrança) + VIDEO_PER_SECOND (15 créditos por vídeo de 10 s).
import { describe, expect, it } from 'vitest';
import {
  creditsForCost,
  imageCredits,
  isVcaOpenFor,
  sensesCredits,
  textCredits,
  VCA_OPEN_ACTIONS,
  VCA_OPEN_DEFAULT_PRICES as P,
  vcaOpenInsufficient,
  vcaOpenPrices,
} from '../../supabase/functions/_shared/vertalCodeAi/openAccess';
import { quoteVideoFree, videoPriceFor, videoPricePerSecond, videoSeconds } from '../../supabase/functions/_shared/media/videoFree';

const U = '11111111-2222-3333-4444-555555555555';
const cfg = (o: Record<string, unknown>) => ({ VERTAL_GPU_CONFIG: JSON.stringify(o) });

describe('VCA_OPEN · quem entra', () => {
  it('desligado por padrão; "all" abre; lista de teste abre só ela', () => {
    expect(isVcaOpenFor({}, U)).toBe(false);
    expect(isVcaOpenFor(cfg({ VERTAL_CODE_AI_OPEN: 'all' }), U)).toBe(true);
    expect(isVcaOpenFor(cfg({ VERTAL_CODE_AI_OPEN: '*' }), U)).toBe(true);
    expect(isVcaOpenFor(cfg({ VERTAL_CODE_AI_OPEN: '', VERTAL_CODE_AI_OPEN_TEST_IDS: U }), U)).toBe(true);
    expect(isVcaOpenFor(cfg({ VERTAL_CODE_AI_OPEN_TEST_IDS: U }), 'outro')).toBe(false);
    expect(isVcaOpenFor(cfg({ VERTAL_CODE_AI_OPEN: 'all' }), null)).toBe(false);
  });
  it('só ações da tela; recursos com lista própria seguem fechados', () => {
    for (const a of ['run', 'image', 'video', 'video_quote', 'senses', 'novela', 'status']) expect(VCA_OPEN_ACTIONS.has(a)).toBe(true);
    for (const a of ['prospector', 'growth', 'wallet', 'trade_ai', 'louca', 'picucho', 'mailbox', 'dns', 'domain_buy', 'team_run', 'agent_kit', 'free_quota']) expect(VCA_OPEN_ACTIONS.has(a)).toBe(false);
  });
});

describe('VCA_OPEN · preços (nunca abaixo do custo × 1,69)', () => {
  it('texto: grátis/VM = 0; GPU ou pago = mín. 1 ou custo × margem', () => {
    expect(textCredits(P, { paidCalls: 0, paidUsd: 0, gpuCalls: 0 })).toBe(0);
    expect(textCredits(P, { paidCalls: 0, paidUsd: 0, gpuCalls: 1 })).toBe(1);
    expect(textCredits(P, { paidCalls: 1, paidUsd: 0.002, gpuCalls: 0 })).toBe(1);
    expect(textCredits(P, { paidCalls: 3, paidUsd: 0.15, gpuCalls: 0 })).toBe(9); // 0,15 × 1,69 / 0,03 = 8,45 → 9
  });
  it('imagem: própria 1, reserva paga 3 (US$0,04 × 1,69 / 0,03 = 2,25 → 3)', () => {
    expect(imageCredits(P, 'own', 0.003)).toBe(1);
    expect(imageCredits(P, 'paid', 0.04)).toBe(3);
    expect(creditsForCost(0)).toBe(0);
  });
  it('sentidos / novela / decide', () => {
    expect(sensesCredits(P, 'novela', 'submit')).toBe(4);
    expect(sensesCredits(P, 'novela', 'status')).toBe(0);
    expect(sensesCredits(P, 'senses', 'photo')).toBe(2);
    expect(sensesCredits(P, 'senses', 'status')).toBe(0);
    expect(sensesCredits(P, 'decide', undefined)).toBe(1);
  });
  it('sobrescrita por config; zero não entra', () => {
    const p = vcaOpenPrices(cfg({ VERTAL_CODE_AI_OPEN_PRICES: { imageOwn: 2, novela: 0 } }));
    expect(p.imageOwn).toBe(2);
    expect(p.novela).toBe(4);
  });
  it('402 com recarga', () => {
    const e = vcaOpenInsufficient(3, 1);
    expect(e).toMatchObject({ error: 'insufficient_credits', needed: 3, balance: 1, missing: 2 });
    expect(e.recharge_url).toMatch(/^https:\/\/vertal\.dev\/pricing/);
  });
});

describe('VIDEO_PER_SECOND · 1,5 crédito por segundo', () => {
  const env = cfg({ VERTAL_VIDEO_PRICE_CREDITS_PER_SECOND: '1.5', VERTAL_VIDEO_PRICE_CREDITS: '6' });
  it('4 s = 6, 10 s = 15, 5 s = 8; vence o preço fixo', () => {
    expect(videoPricePerSecond(env)).toBe(1.5);
    expect(videoPriceFor(env, 4, 5)).toBe(6);
    expect(videoPriceFor(env, 10, 5)).toBe(15);
    expect(videoPriceFor(env, 5, 5)).toBe(8);
    expect(videoPriceFor(cfg({ VERTAL_VIDEO_PRICE_CREDITS: '6' }), 10, 5)).toBe(6);
  });
  it('duração entre 2 e 10 s (padrão 4)', () => {
    expect(videoSeconds(undefined)).toBe(4);
    expect(videoSeconds(10)).toBe(10);
    expect(videoSeconds(30)).toBe(10);
    expect(videoSeconds(1)).toBe(2);
  });
  it('cotação de 10 s no plano grátis: 15 créditos; saldo 5 → falta', () => {
    const q = quoteVideoFree({ requestedSeconds: 10, modelSeconds: 10, cost: videoPriceFor(env, 10, 5), balance: 5, paidUser: false, freeUsedToday: false, rechargeUrl: 'https://vertal.dev/pricing', resetAt: 'x' });
    expect(q).toMatchObject({ cost: 15, seconds: 10, daily: true, enough: false, missing: 10, reason: 'insufficient_credits' });
  });
});
