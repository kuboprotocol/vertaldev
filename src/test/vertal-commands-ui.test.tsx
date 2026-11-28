// Paleta "/" e interceptação do envio (VITE_VERTAL_COMMANDS + allowlist; desligado por padrão).
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const access = { allowed: true, guide: false, lessons: false, redact: true };
vi.mock('@/lib/vertalCommands/client', () => ({
  useVertalCommandsAccess: () => access,
  saveKeyToVault: vi.fn(async () => ({ masked: 'sk_l••••ab12', rotated: false })),
  vaultEnvKeys: vi.fn(async () => []),
  connectedSlugs: vi.fn(async () => []),
  forgetMemories: vi.fn(async () => 2),
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: null } }) }, functions: { invoke: vi.fn() } },
}));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { info: vi.fn(), success: vi.fn(), error: vi.fn(), warning: vi.fn() }) }));

import { VertalCommandsPalette } from '@/components/vertal-commands/VertalCommands';
import { useVertalCommands } from '@/components/vertal-commands/useVertalCommands';

const RAND = 'Q7vX2mLp9KzR4tW8nB3cY6hJ1dF5gS0a';

function Harness({ initial = '' }: { initial?: string }) {
  const [input, setInput] = useState(initial);
  return (
    <div className="relative">
      <VertalCommandsPalette mode="inline" input={input} setInput={setInput} surface="vibe" lang="pt" />
      <textarea aria-label="caixa" value={input} onChange={(e) => setInput(e.target.value)} />
    </div>
  );
}

describe('paleta "/"', () => {
  it('abre com "/", filtra e completa com Enter (sem enviar)', () => {
    render(<Harness />);
    const box = screen.getByLabelText('caixa') as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: '/' } });
    expect(screen.getByRole('listbox')).toBeTruthy();
    expect(screen.getAllByRole('option').length).toBeGreaterThan(8);
    fireEvent.change(box, { target: { value: '/cone' } });
    expect(screen.getAllByRole('option')).toHaveLength(1);
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(box.value).toBe('/conectar ');
    fireEvent.change(box, { target: { value: '/conectar spo' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    expect(box.value).toBe('/conectar spotify');
  });

  it('Esc fecha; texto comum não abre', () => {
    render(<Harness />);
    const box = screen.getByLabelText('caixa');
    fireEvent.change(box, { target: { value: '/me' } });
    expect(screen.queryByRole('listbox')).toBeTruthy();
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.change(box, { target: { value: 'crie um app' } });
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('interceptação do envio', () => {
  beforeEach(() => {
    access.allowed = true;
  });

  it('chave colada não é enviada: vai para o cartão do cofre', () => {
    const navigate = vi.fn();
    const { result } = renderHook(() => useVertalCommands({ surface: 'chat', navigate }));
    let handled = false;
    act(() => {
      handled = result.current.intercept(`minha chave ${['sk', 'live', RAND].join('_')}`);
    });
    expect(handled).toBe(true);
  });

  it('comando novo executa aqui; texto comum e comando antigo seguem o caminho de sempre', () => {
    const navigate = vi.fn();
    const sendText = vi.fn();
    const { result } = renderHook(() => useVertalCommands({ surface: 'chat', navigate, sendText }));
    expect(result.current.intercept('/conectar spotify')).toBe(true);
    expect(navigate).toHaveBeenCalledWith('/connectors/spotify');
    expect(result.current.intercept('/chaves')).toBe(true);
    expect(navigate).toHaveBeenCalledWith('/secrets');
    expect(result.current.intercept('/busca-web clima em SP')).toBe(true);
    expect(sendText).toHaveBeenCalledWith(expect.stringContaining('clima em SP'));
    expect(result.current.intercept('crie um app de tarefas')).toBe(false);
    expect(result.current.intercept('/crm')).toBe(false);
  });

  it('desligado (conta fora da allowlist) → nada é interceptado', () => {
    access.allowed = false;
    const { result } = renderHook(() => useVertalCommands({ surface: 'vibe', navigate: vi.fn() }));
    expect(result.current.on).toBe(false);
    expect(result.current.intercept(`/conectar spotify`)).toBe(false);
    expect(result.current.intercept(`chave ${['sk', 'live', RAND].join('_')}`)).toBe(false);
    expect(result.current.ui).toBeNull();
  });
});
