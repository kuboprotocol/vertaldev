// Input Universal (UNIVERSAL_INPUT): tela do cliente sem tecnologia exposta, plano antes de cobrar, entrega unificada;
// área administrativa.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: vi.fn() }, from: vi.fn() } }));

import { UniversalInput } from '@/components/universal/UniversalInput';
import { connectorStats, type InvokeFn, type TableClient } from '@/lib/universalInput';

const TECH = /openrouter|suno|fal\.ai|flux|gemini|deepseek|groq|cobalt|creative-router|creative-design|creative-music|agent-route|api key|_API_KEY|edge function|supabase/i;

type Body = Record<string, unknown>;
function setup(invokeImpl?: (fn: string, body: Body) => unknown) {
  const calls: Array<[string, Body]> = [];
  const invoke = vi.fn(async (fn: string, opts: { body: Body }) => {
    calls.push([fn, opts.body]);
    const data = invokeImpl?.(fn, opts.body);
    return { data: data ?? null, error: data ? null : new Error('x') };
  }) as unknown as InvokeFn;
  const insert = vi.fn(() => ({ select: () => ({ single: async () => ({ data: null, error: { code: '42P01' } }) }) }));
  const table = { from: () => ({ select: async () => ({ data: null, error: { code: 'PGRST205' } }), insert, update: vi.fn(), upsert: vi.fn() }) } as unknown as TableClient;
  const onOpenTool = vi.fn();
  render(<UniversalInput invoke={invoke} table={table} onOpenTool={onOpenTool} creditsAvailable={50} />);
  return { calls, onOpenTool };
}

describe('Input Universal (tela do cliente)', () => {
  beforeEach(() => {
    document.documentElement.lang = 'pt-BR';
  });
  it('mostra o plano com estimativa antes de cobrar e não expõe tecnologia', async () => {
    const { calls } = setup((fn, body) => (fn === 'creative-music' && body.action === 'config' ? { ok: true, available: true, provider: 'suno' } : fn === 'creative-video' ? { video_ai: false, avatar: false } : null));
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'Crie uma campanha para divulgar minha empresa, com identidade visual, três imagens, um vídeo curto e uma música.' },
    });
    await waitFor(() => expect(calls.some(([f]) => f === 'creative-music')).toBe(true));
    fireEvent.click(screen.getByRole('button', { name: /Planejar/ }));
    const plan = await screen.findByTestId('universal-plan');
    expect(screen.getAllByTestId('universal-step')).toHaveLength(7);
    expect(plan.textContent).toContain('Agente de Marketing');
    expect(plan.textContent).toContain('Conector de Áudio');
    expect(plan.textContent).toMatch(/Estimativa: até 11 créditos/);
    expect(document.body.textContent).not.toMatch(TECH);
    // Só as verificações grátis rodaram: nada foi gerado nem cobrado antes do "Criar".
    expect(calls.map(([f, b]) => `${f}:${b.action}`).sort()).toEqual(['creative-music:config', 'creative-video:capabilities']);
  });

  it('executa, entrega na mesma tela e mostra parte pendente sem cobrar', async () => {
    const { calls } = setup((fn, body) => {
      if (fn === 'creative-music') return { ok: true, available: false };
      if (fn === 'creative-video') return { video_ai: false, avatar: false };
      if (fn === 'creative-router' && body.tool === 'image') return { ok: true, image_url: 'https://a.supabase.co/storage/v1/object/public/gato.png', engine: 'openrouter', model: 'x' };
      return null;
    });
    await waitFor(() => expect(calls.length).toBe(2));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Uma imagem de um gato e uma música' } });
    fireEvent.click(screen.getByRole('button', { name: /Planejar/ }));
    expect(await screen.findByTestId('universal-pending')).toHaveTextContent('Conector de Áudio');
    fireEvent.click(screen.getByRole('button', { name: /Criar/ }));
    await screen.findByText('Pronto');
    expect(document.querySelector('img[src="https://a.supabase.co/storage/v1/object/public/gato.png"]')).not.toBeNull();
    expect(calls.filter(([f]) => f === 'creative-music').map(([, b]) => b.action)).toEqual(['config']);
    expect(document.body.textContent).not.toMatch(TECH);
  });

  it('ferramenta existente abre pela camada de compatibilidade', async () => {
    const { onOpenTool } = setup();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Uma apresentação sobre meu produto' } });
    fireEvent.click(screen.getByRole('button', { name: /Planejar/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir' }));
    await waitFor(() => expect(onOpenTool).toHaveBeenCalledWith(expect.objectContaining({ target: 'slides', prompt: 'Uma apresentação sobre meu produto' })));
    expect(screen.queryByRole('button', { name: /Criar/ })).toBeNull();
  });
});

describe('área administrativa', () => {
  it('conta sucessos e falhas por conector', () => {
    const runs = [{ results: [{ stepId: 'a', state: 'done', attempts: [{ connectorId: 'image_studio', ok: false, ms: 1 }, { connectorId: 'image_via_design', ok: true, ms: 1 }] }] }] as never;
    expect(connectorStats(runs)).toEqual({ image_studio: { ok: 0, fail: 1 }, image_via_design: { ok: 1, fail: 0 } });
  });
});
