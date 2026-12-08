// Regressão: /canvas/:id guardava o desenho no navegador mas abria o editor vazio ao recarregar.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

const editorProps = vi.hoisted(() => ({ last: null as null | { initialSnapshot?: unknown } }));

vi.mock('tldraw', () => ({ getSnapshot: vi.fn(() => ({})) }));
vi.mock('@/components/canvas/TLDrawEditor', () => ({
  default: (props: { initialSnapshot?: unknown }) => {
    editorProps.last = props;
    return <div data-testid="tldraw" />;
  },
}));
vi.mock('@/components/canvas/TemplateSelector', () => ({
  default: ({ onSelect }: { onSelect: (id: string) => void }) => (
    <button type="button" onClick={() => onSelect('blank')}>Em branco</button>
  ),
}));
vi.mock('@/components/canvas/CanvasInfoPanel', () => ({ default: () => null }));
vi.mock('@/components/runway/RunwayDialog', () => ({ default: () => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

import CanvasPage, { readStoredCanvas } from '../CanvasPage';

const snapshot = { document: { store: { 'shape:1': { id: 'shape:1', type: 'geo' } } } };

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/canvas" element={<CanvasPage />} />
        <Route path="/canvas/:canvasId" element={<CanvasPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('CanvasPage: reabrir um canvas guardado', () => {
  beforeEach(() => {
    localStorage.clear();
    editorProps.last = null;
  });

  it('abre o editor com o desenho guardado deste canvas', () => {
    localStorage.setItem('canvas-abc', JSON.stringify({ canvasId: 'abc', name: 'Meu canvas', snapshot }));
    renderAt('/canvas/abc');
    expect(screen.getByTestId('tldraw')).toBeInTheDocument();
    expect(editorProps.last?.initialSnapshot).toEqual(snapshot);
  });

  it('canvas novo abre vazio e, ao fechar os templates, usa o que já foi guardado', () => {
    renderAt('/canvas');
    fireEvent.click(screen.getByRole('button', { name: 'Em branco' }));
    expect(editorProps.last?.initialSnapshot).toBeUndefined();
  });

  it('readStoredCanvas ignora dado corrompido', () => {
    localStorage.setItem('canvas-bad', '{nope');
    expect(readStoredCanvas('bad')).toBeNull();
    expect(readStoredCanvas('missing')).toBeNull();
  });
});
