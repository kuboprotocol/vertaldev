import { describe, expect, it } from 'vitest';
import { parseSocialAction, wantsSocial } from '../../../supabase/functions/_shared/socialPosts/chatTool';
import { runSocial, type SocialApproval } from './runSocial';

describe('ferramenta social', () => {
  it('parser aceita as operações e NUNCA aceita approved vindo do modelo', () => {
    const a = parseSocialAction({ tool: 'social', op: 'publish', network: 'x', text: 'oi', approved: true });
    expect(a?.op).toBe('publish');
    expect((a?.args as Record<string, unknown>).approved).toBe(undefined);
    expect(parseSocialAction({ tool: 'social', op: 'hack' })).toBeNull();
  });
  it('só entra no prompt quando a conversa fala de postar', () => {
    expect(wantsSocial(['poste sobre a minha loja a cada 3 horas no X'])).toBe(true);
    expect(wantsSocial(['agende posts no instagram com meus produtos'])).toBe(true);
    expect(wantsSocial(['qual o clima amanhã?'])).toBe(false);
  });
});

describe('runSocial (cartão de aprovação)', () => {
  function fake(approve: boolean) {
    const calls: Array<Record<string, unknown>> = [];
    const cards: SocialApproval[] = [];
    const ctx = {
      chatConversationId: '11111111-2222-4333-8444-555555555555',
      approveApi: async (r: SocialApproval) => { cards.push(r); return approve; },
      call: async (body: Record<string, unknown>) => {
        calls.push(body);
        if (body.op === 'compose') return { ok: true, status: 200, data: { ok: true, drafts: [{ network: 'x', text: 'Rascunho do bolo https://loja.com/bolo' }] } };
        return { ok: true, status: 200, data: { ok: true, series: { id: 's1' } } };
      },
    };
    return { ctx, calls, cards };
  }

  it('série: mostra o 1º rascunho e o plano; sem "sim" nada é ligado', async () => {
    const f = fake(false);
    const r = await runSocial({ tool: 'social', op: 'schedule', args: { network: 'x', everyHours: 3, items: [{ name: 'Bolo', url: 'https://loja.com/bolo' }, 'Torta'] } }, f.ctx);
    expect(r.ok).toBe(false);
    expect(f.cards[0].reason).toMatch(/Rascunho do bolo/);
    expect(f.cards[0].reason).toMatch(/a cada 3h/);
    expect(f.calls.map((c) => c.op).filter((op) => op !== 'quote')).toEqual(['compose']); // quote = preço (grátis)
  });

  it('série aprovada: manda approved:true e o rascunho aprovado como 1º post', async () => {
    const f = fake(true);
    const r = await runSocial({ tool: 'social', op: 'schedule', args: { network: 'x', everyHours: 3, items: [{ name: 'Bolo', url: 'https://loja.com/bolo' }] } }, f.ctx);
    expect(r.ok).toBe(true);
    const sched = f.calls.find((c) => c.op === 'schedule')!;
    expect(sched.approved).toBe(true);
    expect(sched.firstTexts).toEqual({ x: 'Rascunho do bolo https://loja.com/bolo' });
    expect(sched.conversationId).toBe('11111111-2222-4333-8444-555555555555');
  });

  it('publicar: cartão com o texto exato; recusa = nenhuma chamada de publicação', async () => {
    const f = fake(false);
    await runSocial({ tool: 'social', op: 'publish', args: { network: 'x', text: 'Bolo saindo agora!' } }, f.ctx);
    expect(f.cards[0].reason).toMatch(/Bolo saindo agora!/);
    expect(f.calls.filter((c) => c.op !== 'quote')).toHaveLength(0); // só a consulta de preço
  });

  it('pausar e listar não pedem cartão', async () => {
    const f = fake(false);
    expect((await runSocial({ tool: 'social', op: 'pause', args: { id: 's1' } }, f.ctx)).ok).toBe(true);
    expect((await runSocial({ tool: 'social', op: 'list', args: {} }, f.ctx)).ok).toBe(true);
    expect(f.cards).toHaveLength(0);
  });
});
