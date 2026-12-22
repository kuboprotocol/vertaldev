// Banner de Recompensas no dashboard: o mesmo da página inicial, levando ao painel /recompensas.
import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: null, signOut: vi.fn(), isAdmin: false, rolesLoading: false }) }))
vi.mock('@/hooks/useSubscription', () => ({ useSubscription: () => ({ subscription: null, loading: false, editsRemaining: 0 }) }))
vi.mock('@/components/dashboard/PromoCards', () => ({ PromoCards: () => null }))
vi.mock('@/components/CreditLedger', () => ({ default: () => null }))
vi.mock('@/integrations/supabase/client', () => {
  const chain: Record<string, unknown> = {}
  const result = Promise.resolve({ data: [], error: null })
  for (const k of ['select', 'order', 'eq', 'delete', 'update']) chain[k] = () => chain
  chain.then = result.then.bind(result)
  return { supabase: { from: () => chain } }
})

import DashboardPage from '@/pages/DashboardPage'

describe('banner de Recompensas no dashboard', () => {
  it('mostra o banner da página inicial e abre o painel de recompensas', () => {
    render(
      <MemoryRouter initialEntries={['/dashboard?classico=1']}>
        <Routes>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/recompensas" element={<p>recompensas aberto</p>} />
        </Routes>
      </MemoryRouter>,
    )
    expect(screen.getByRole('heading', { name: 'Earn free credits every day.' })).toBeTruthy()
    fireEvent.click(screen.getByRole('link', { name: 'Open Rewards' }))
    expect(screen.getByText('recompensas aberto')).toBeTruthy()
  })
})
