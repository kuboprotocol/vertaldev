// Regressão: o painel Design Premium (/creative/design) dava 403/406/409 ao abrir:
// gravava a trilha de auditoria pelo cliente (só o servidor pode), lia preferências com .single() sem linha
// e salvava preferências com upsert sem onConflict (a chave única é user_id, não id).
import { describe, it, expect, vi } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import CreativePage from './CreativePage';

const { STABLE_USER, calls } = vi.hoisted(() => ({
  STABLE_USER: { id: 'u1', email: 'u@vertal.dev' },
  calls: [] as Array<{ table: string; method: string; args: unknown[] }>,
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: STABLE_USER }) }));
vi.mock('@/components/ChatWidget', () => ({ default: () => null }));
vi.mock('heic2any', () => ({ default: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => {
  const result = { data: [], error: null, count: 0 };
  const makeChain = (table: string): any => {
    const chain: any = new Proxy(function () {}, {
      get: (_t, prop) => {
        if (prop === 'then') return (res: any) => res(result);
        return (...args: unknown[]) => {
          calls.push({ table, method: String(prop), args });
          return chain;
        };
      },
    });
    return chain;
  };
  return {
    supabase: {
      from: (table: string) => makeChain(table),
      rpc: () => Promise.resolve({ data: null, error: null }),
      functions: { invoke: () => Promise.resolve({ data: null, error: null }) },
      auth: {
        getSession: () => Promise.resolve({ data: { session: null } }),
        getUser: () => Promise.resolve({ data: { user: null }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      },
      channel: () => ({ on: () => ({ subscribe: () => ({}) }) }),
      removeChannel: () => {},
    },
  };
});
vi.mock('@/hooks/useSubscription', () => ({ useSubscription: () => ({ subscription: null, editsRemaining: 5, refetch: () => {} }) }));

describe('CreativePage · preferências do painel sem erros de rede', () => {
  it('não grava auditoria pelo cliente, lê com maybeSingle e salva com onConflict user_id', async () => {
    render(
      <MemoryRouter initialEntries={['/creative/design']}>
        <Routes><Route path="/creative/:tool" element={<CreativePage />} /></Routes>
      </MemoryRouter>,
    );

    await waitFor(
      () => expect(calls.some((c) => c.table === 'creative_user_settings' && c.method === 'upsert')).toBe(true),
      { timeout: 4000 },
    );

    expect(calls.some((c) => c.table === 'creative_audit_trail' && c.method === 'insert')).toBe(false);

    for (const table of ['creative_user_settings', 'creative_audit_schedules', 'creative_notification_preferences']) {
      const reads = calls.filter((c) => c.table === table);
      expect(reads.some((c) => c.method === 'single')).toBe(false);
    }
    expect(calls.some((c) => c.table === 'creative_notification_preferences' && c.method === 'maybeSingle')).toBe(true);

    const upsert = calls.find((c) => c.table === 'creative_user_settings' && c.method === 'upsert');
    expect(upsert?.args[1]).toEqual({ onConflict: 'user_id' });
  });
});
