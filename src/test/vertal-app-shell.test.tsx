// Layout novo do Vertal Dev (VERTAL_APP_SHELL): pílula Início · Chat · Projetos, o Vertal Chat como tela principal e o
// menu do perfil com todas as ferramentas, cada uma só quando a conta pode abrir.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

const projectsResult = { data: [
  { id: 'p1', title: 'Loja da Fabi', description: null, updated_at: new Date().toISOString(), is_published: true },
  { id: 'p2', title: 'Splittpeças', description: null, updated_at: '2026-12-01T10:00:00Z', is_published: false },
], error: null };

vi.mock('@/integrations/supabase/client', () => {
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.eq = () => chain;
  chain.single = async () => ({ data: { plan: 'pro', edits_used: 2, edits_limit: 100, is_active: true }, error: null });
  chain.order = () => Promise.resolve(projectsResult);
  return { supabase: { from: () => chain, functions: { invoke: vi.fn() }, auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) } } };
});
vi.mock('@/hooks/useAuth', () => {
  const auth = {
    user: { id: 'u1', email: 'kubo@example.com', user_metadata: { full_name: 'Laercio Borges' } },
    isAdmin: false, rolesLoading: false, loading: false, signOut: async () => {},
  };
  return { useAuth: () => auth };
});
// Liberações do servidor: só Trade e SniperPay liberados neste teste; o resto negado.
vi.mock('@/lib/sniperpay/access', () => ({ useSniperPayAccess: () => ({ state: 'enabled', connected: false }) }));
vi.mock('@/lib/vertalTrade/client', () => ({ useVertalTradeAccess: () => 'allowed' }));
vi.mock('@/lib/vertalCrm/client', () => ({ useVertalCrmAccess: () => 'denied' }));
vi.mock('@/lib/vertalProspector/client', () => ({ useVertalProspectorAccess: () => 'denied' }));
vi.mock('@/lib/vertalGrowth/client', () => ({ useVertalGrowthAccess: () => 'checking' }));
vi.mock('@/lib/vertalCodeAi/access', () => ({ useVertalCodeAiAccess: () => 'denied' }));
vi.mock('@/lib/louca/client', () => ({ useLoucaAccess: () => ({ access: 'denied', status: null }) }));
vi.mock('@/lib/picucho/client', () => ({ usePicuchoAccess: () => 'denied' }));
vi.mock('@/lib/agentKit/client', () => ({ useAgentKitAccess: () => ({ access: 'denied', status: null }) }));
vi.mock('@/config/vibePayGate', () => ({ canAccessVibePay: () => false }));
// O chat de verdade é testado nos testes dele; aqui só confere que recebe o preset do layout novo.
vi.mock('@/components/vertal-chat/VertalChat', () => ({
  VertalChat: ({ preset }: { preset?: { name: string; placeholder?: string; shellBar?: React.ReactNode } }) => (
    <div data-testid="vertal-chat-mock" data-name={preset?.name} data-placeholder={preset?.placeholder}>{preset?.shellBar}</div>
  ),
}));

import VertalHomePage from '@/pages/VertalHomePage';
import {
  CLASSIC_DASHBOARD_HREF, dashboardShouldOpenShell, SHELL_MAIN_ROUTE, SHELL_ROUTES, tabFromPath, vertalShellEnabled,
} from '@/lib/vertalShell/flags';
import { SHELL_FUNCTIONS, groupFunctions, visibleFunctions } from '@/lib/vertalShell/functions';
import { BUILDER_ASK_STORAGE_KEY } from '@/lib/builderAsk';
import { PANELS } from '@/lib/chatAgent/contract';

function Where() {
  const l = useLocation();
  return <div data-testid="where">{l.pathname + l.search}</div>;
}
function renderAt(pathname: string, tab: 'inicio' | 'chat' | 'projetos') {
  return render(
    <MemoryRouter initialEntries={[pathname]}>
      <Routes>
        <Route path="*" element={<><VertalHomePage tab={tab} /><Where /></>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('interruptor e rotas', () => {
  it('ligado por padrão; false/0/off desliga', () => {
    expect(vertalShellEnabled({})).toBe(true);
    expect(vertalShellEnabled({ VITE_VERTAL_APP_SHELL: 'true' })).toBe(true);
    for (const v of ['false', '0', 'off', 'OFF', ' false ']) expect(vertalShellEnabled({ VITE_VERTAL_APP_SHELL: v })).toBe(false);
  });
  it('a tela principal é o chat', () => {
    expect(SHELL_MAIN_ROUTE).toBe('/inicio/chat');
    expect(tabFromPath('/inicio/chat/')).toBe('chat');
    expect(tabFromPath('/inicio/projetos')).toBe('projetos');
    expect(tabFromPath('/inicio')).toBe('inicio');
  });
  it('/dashboard simples abre o chat; com query (checkout, clássico) fica o painel antigo; desligado nunca muda', () => {
    expect(dashboardShouldOpenShell('', '', {})).toBe(true);
    expect(dashboardShouldOpenShell('?checkout=success&plan=pro', '', {})).toBe(false);
    expect(dashboardShouldOpenShell(CLASSIC_DASHBOARD_HREF.split('?')[1], '', {})).toBe(false);
    expect(dashboardShouldOpenShell('', '#x', {})).toBe(false);
    expect(dashboardShouldOpenShell('', '', { VITE_VERTAL_APP_SHELL: 'false' })).toBe(false);
  });
});

describe('catálogo de ferramentas', () => {
  it('tem as ferramentas pedidas e ids únicos', () => {
    const ids = SHELL_FUNCTIONS.map((f) => f.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ['creative', 'canvas', 'vibe-code', 'wallet', 'sniperpay', 'trade', 'notebook']) expect(ids).toContain(id);
  });
  it('o nome da Louca vai sem cedilha (pedido do Laércio)', () => {
    expect(SHELL_FUNCTIONS.find((f) => f.id === 'louca')?.label).toBe('Louca');
    expect(SHELL_FUNCTIONS.some((f) => /ç/i.test(f.label) && /lou/i.test(f.label))).toBe(false);
  });
  it('todo painel aberto no chat existe no contrato do chat', () => {
    for (const f of SHELL_FUNCTIONS) {
      const m = /\?tool=([^&]+)/.exec(f.href);
      if (m) expect(PANELS as readonly string[]).toContain(decodeURIComponent(m[1]));
    }
  });
  it('rotas apontam para telas que já existem no App.tsx', () => {
    const app = readFileSync(path.resolve(__dirname, '../App.tsx'), 'utf8');
    const known = ['/creative', '/canvas', '/vibe-code', '/builder', '/games', '/agents', '/pay', '/connectors', '/secrets', '/connectors/web3'];
    for (const f of SHELL_FUNCTIONS.filter((x) => !x.href.includes('?tool=') && known.includes(x.href))) {
      expect(app).toContain(`path="${f.href}"`);
    }
  });
  it('falha fechada: gate negado, carregando ou desconhecido esconde o item', () => {
    const vis = visibleFunctions(SHELL_FUNCTIONS, { trade: true, crm: false });
    const ids = vis.map((f) => f.id);
    expect(ids).toContain('trade');
    expect(ids).not.toContain('crm');
    expect(ids).not.toContain('sniperpay');
    expect(ids).toContain('creative');
    expect(groupFunctions(vis).map((g) => g.group)).toEqual(['criar', 'dinheiro', 'crescer']);
  });
});

describe('tela', () => {
  beforeEach(() => sessionStorage.clear());

  it('Início: pílula, saudação, ferramentas liberadas e projetos recentes', async () => {
    renderAt('/inicio', 'inicio');
    expect(screen.getByTestId('vertal-shell-tab-inicio').getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('heading', { name: 'Olá, Laercio.' })).toBeTruthy();
    expect(screen.getByTestId('vertal-home-fn-creative')).toBeTruthy();
    expect(screen.getByTestId('vertal-home-fn-trade')).toBeTruthy();
    expect(screen.getByTestId('vertal-home-fn-sniperpay')).toBeTruthy();
    expect(screen.queryByTestId('vertal-home-fn-wallet')).toBeNull(); // Vertal Pay fechado para esta conta
    await waitFor(() => expect(screen.getAllByTestId('vertal-shell-project')).toHaveLength(2));
  });

  it('Início: o pedido vai para o chat pela aba (nunca pelo endereço)', () => {
    renderAt('/inicio', 'inicio');
    fireEvent.change(screen.getByTestId('vertal-shell-input'), { target: { value: 'Crie uma logo para a Splittpeças' } });
    fireEvent.click(screen.getByRole('button', { name: 'Enviar para o chat' }));
    expect(screen.getByTestId('where').textContent).toBe('/inicio/chat?from=builder');
    expect(JSON.parse(sessionStorage.getItem(BUILDER_ASK_STORAGE_KEY) ?? '{}').text).toBe('Crie uma logo para a Splittpeças');
  });

  it('Chat: o Vertal Chat de sempre com a marca Vertal Dev, o Input Universal e a barra do layout', () => {
    renderAt('/inicio/chat', 'chat');
    const chat = screen.getByTestId('vertal-chat-mock');
    expect(chat.getAttribute('data-name')).toBe('Vertal Dev');
    expect(chat.getAttribute('data-placeholder')).toMatch(/texto, imagem, vídeo, arquivo ou voz/);
    expect(within(chat).getByTestId('vertal-shell-tab-chat').getAttribute('aria-current')).toBe('page');
  });

  it('avatar abre o perfil com nome, e-mail, plano e as ferramentas', async () => {
    renderAt('/inicio/chat', 'chat');
    fireEvent.click(screen.getByTestId('vertal-shell-avatar'));
    const sheet = await screen.findByTestId('vertal-profile-sheet');
    expect(within(sheet).getByText('Laercio Borges')).toBeTruthy();
    expect(within(sheet).getByText('kubo@example.com')).toBeTruthy();
    for (const id of ['creative', 'canvas', 'vibe-code', 'trade', 'sniperpay', 'notebook']) expect(within(sheet).getByTestId(`vertal-fn-${id}`)).toBeTruthy();
    expect(within(sheet).queryByTestId('vertal-fn-crm')).toBeNull();
    expect(within(sheet).getByTestId('vertal-profile-classic').getAttribute('href')).toBe(CLASSIC_DASHBOARD_HREF);
    fireEvent.click(within(sheet).getByTestId('vertal-fn-creative'));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/creative'));
    await waitFor(() => expect(screen.queryByTestId('vertal-profile-sheet')).toBeNull());
  });

  it('Projetos: lista e busca', async () => {
    renderAt(SHELL_ROUTES.projetos, 'projetos');
    await waitFor(() => expect(screen.getAllByTestId('vertal-shell-project')).toHaveLength(2));
    fireEvent.change(screen.getByPlaceholderText('Buscar projetos'), { target: { value: 'splitt' } });
    expect(screen.getAllByTestId('vertal-shell-project')).toHaveLength(1);
  });
});
