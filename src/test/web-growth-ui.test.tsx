// Crescer na internet (WEB_GROWTH): a tela /crescer desenha o setup, os canais com o status honesto e os cartões;
// aprovar abre o link para o próprio usuário postar e só chama o servidor depois da confirmação.
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const calls: Array<Record<string, unknown>> = [];
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: vi.fn() } } }));
vi.mock('@/lib/chatScheduler/client', () => ({ callScheduler: vi.fn(async () => ({ ok: true, data: {} })) }));
vi.mock('@/lib/webGrowth/client', async (orig) => {
  const real = await orig<typeof import('@/lib/webGrowth/client')>();
  const respond = async (body: Record<string, unknown>) => {
    calls.push(body);
    if (body.op === 'access') return { ok: true, status: 200, data: {
      enabled: true, configured: true, profile: { niche: 'IA', topics: ['IA'], langs: ['pt-BR'], channels: ['x', 'communities'], watch: {}, handles: {}, goals: {} },
      channels: [{ key: 'x', name: 'X (Twitter)', status: { read: 'simulated', publish: 'planned', measure: 'simulated' }, note: '' }, { key: 'communities', name: 'Comunidades', status: { read: 'real', publish: 'real', measure: 'planned' }, note: '' }],
      caps: { repliesPerDay: 10, postsPerDay: 3, radarPerHour: 6, hardRepliesPerDay: 30 }, reads: { x: 'navigator', xApi: false, navigator: true }, pricing: { radarCredits: 2, charging: false, proposal: true },
    } };
    if (body.op === 'list') return { ok: true, status: 200, data: { opportunities: [{ id: 'o1', channel: 'x', kind: 'reply', url: 'https://x.com/ana/status/111111', author: 'ana', text: 'IA vai mudar o código?', score: 88, signal: { reasons: ['abnormal', 'fresh'], metrics: { views: 20000, bookmarks: 300 } }, draft: { angles: [{ angle: 'dado', reply: 'Testei aqui: com cache o custo caiu.', why: 'útil' }] }, finalText: null, status: 'new' }], today: { replies: 0, replyCap: 10 } } };
    if (body.op === 'report') return { ok: true, status: 200, data: { report: { title: 'Relatório', lines: ['Impressões (24 h): 4.200'] } } };
    if (body.op === 'approve_reply') return { ok: true, status: 200, data: { ok: true, intent: { url: 'https://x.com/intent/post?in_reply_to=111111&text=x', copyText: false }, today: 1, cap: 10 } };
    return { ok: true, status: 200, data: {} };
  };
  return { ...real, callGrowth: vi.fn(respond), growthUiLang: () => 'pt' as const };
});

import WebGrowthPage from '@/pages/WebGrowthPage';

beforeEach(() => { calls.length = 0; });

describe('tela Crescer na internet', () => {
  it('mostra canais com status real/simulado, o cartão e o teto; aprovar pede confirmação e abre o link', async () => {
    const open = vi.fn(() => null);
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    Object.defineProperty(window, 'open', { value: open, configurable: true, writable: true });
    Object.defineProperty(window, 'confirm', { value: confirm, configurable: true, writable: true });
    render(<MemoryRouter><WebGrowthPage /></MemoryRouter>);
    expect(await screen.findByText('IA vai mudar o código?')).toBeTruthy();
    expect(screen.getAllByText('Simulado').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Real').length).toBeGreaterThan(0);
    expect(screen.getByText(/muito acima do normal/)).toBeTruthy();
    // Busca o botão de novo antes de cada clique: com o CI carregado, a lista pode re-renderizar depois do
    // primeiro carregamento e um clique num nó antigo (desmontado) não chega ao handler (falha intermitente).
    const approveBtn = () => screen.getByRole('button', { name: 'Aprovar e abrir para postar' }) as HTMLButtonElement;
    await waitFor(() => expect(approveBtn().disabled).toBe(false));
    await waitFor(() => { fireEvent.click(approveBtn()); expect(confirm).toHaveBeenCalledTimes(1); });
    expect(calls.some((c) => c.op === 'approve_reply')).toBe(false);
    await waitFor(() => expect(approveBtn().disabled).toBe(false));
    fireEvent.click(approveBtn());
    await waitFor(() => expect(open).toHaveBeenCalledWith('https://x.com/intent/post?in_reply_to=111111&text=x', '_blank', 'noopener,noreferrer'));
    expect(calls.find((c) => c.op === 'approve_reply')).toMatchObject({ id: 'o1', approved: true, text: 'Testei aqui: com cache o custo caiu.' });
  });
});
