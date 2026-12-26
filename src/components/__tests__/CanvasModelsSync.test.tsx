// Regressão (ao vivo, 2026-12-08): no Design Premium, excluir/despublicar no Canvas deixava o design em
// "Meus publicados" da Galeria (os mundos ficam montados e só carregavam uma vez), e a página
// Modelos do Canvas era só um aviso, embora houvesse designs publicados para usar.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act, fireEvent } from '@testing-library/react';

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { auth: { getUser: vi.fn(async () => ({ data: { user: { id: 'me' } } })) }, from, rpc },
}));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import { MyPublishedDesigns, notifyDesignLibraryChanged } from '../creative/DesignGallery';
import { CanvasWorld } from '../creative/DesignWorlds';

let published: Array<{ id: string; name: string; preview_data: null; reuse_count: number }> = [];
function query() {
  const b: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'neq', 'order', 'limit', 'update']) b[m] = vi.fn(() => b);
  b.then = (res: (v: unknown) => unknown) => Promise.resolve({ data: published, error: null }).then(res);
  return b;
}

describe('Design Premium: Canvas e Galeria em sincronia', () => {
  beforeEach(() => {
    from.mockReset();
    from.mockImplementation(() => query());
    published = [{ id: 'd1', name: 'Capa', preview_data: null, reuse_count: 0 }];
  });

  it('Meus publicados recarrega quando a biblioteca muda em outro mundo', async () => {
    render(<MyPublishedDesigns />);
    expect(await screen.findByText('Capa')).toBeInTheDocument();
    published = [];
    act(() => notifyDesignLibraryChanged());
    await waitFor(() => expect(screen.queryByText('Capa')).not.toBeInTheDocument());
  });

  it('Modelos do Canvas mostra os designs publicados e abre uma cópia', async () => {
    rpc.mockResolvedValue({ data: { success: true, rewarded: true, name: 'Capa', snapshot: { s: 1 } }, error: null });
    const onOpenCopy = vi.fn();
    render(<CanvasWorld onExit={() => {}} onOpenCopy={onOpenCopy} />);
    fireEvent.click(screen.getByRole('button', { name: 'Modelos' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Usar como modelo' }));
    await waitFor(() => expect(onOpenCopy).toHaveBeenCalledWith({ name: 'Capa (cópia)', snapshot: { s: 1 } }));
  });
});
