import { describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

const OWNER = '5441b397-7be8-44fc-87e8-8057fdb79a0e'
let mockUser: { id: string } | null = { id: OWNER }
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: vi.fn() } }))
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: mockUser }) }))
// O Vertal Chat real não entra neste teste: só conferimos que o preset chega com o pedido do app.
vi.mock('@/components/vertal-chat/VertalChat', () => ({
  VertalChat: ({ preset }: { preset: { name: string; suggestions: Array<{ text: string }> } }) => (
    <div data-testid="vertal-chat">{preset.name}|{preset.suggestions[0].text.slice(0, 60)}</div>
  ),
}))

import { VigiaMesasGate } from '@/pages/creative/VigiaMesasPage'

// O jsdom diz "en-US"; os textos testados são os do pt-BR (padrão da página).
Object.defineProperty(window.navigator, 'language', { value: 'pt-BR', configurable: true })
import { VigiaMesasPromo } from '@/components/vigia-mesas/VigiaMesasPromo'

function renderAt(path: string, el: JSX.Element) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/creative" element={<div data-testid="creative-home" />} />
        <Route path="/creative/vigia-mesas" element={el} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('Vigia de Mesas: portão e cartão', () => {
  it('flag desligada (padrão): sem cartão no Painel Criativo', () => {
    mockUser = { id: OWNER }
    render(<MemoryRouter><VigiaMesasPromo env={{}} /></MemoryRouter>)
    expect(screen.queryByTestId('vigia-mesas-promo')).toBeNull()
  })
  it('flag ligada: cartão só para a conta liberada', () => {
    mockUser = { id: OWNER }
    const { unmount } = render(<MemoryRouter><VigiaMesasPromo env={{ VITE_VERTAL_VIGIA_MESAS: 'true' }} /></MemoryRouter>)
    expect(screen.getByTestId('vigia-mesas-promo')).toHaveTextContent('Vigia de Mesas')
    unmount()
    mockUser = { id: '11111111-2222-4333-8444-555555555555' }
    render(<MemoryRouter><VigiaMesasPromo env={{ VITE_VERTAL_VIGIA_MESAS: 'true' }} /></MemoryRouter>)
    expect(screen.queryByTestId('vigia-mesas-promo')).toBeNull()
  })
  it('conta não liberada volta para /creative', () => {
    renderAt('/creative/vigia-mesas', <VigiaMesasGate allowedOverride={false} />)
    expect(screen.getByTestId('creative-home')).toBeInTheDocument()
  })
  it('?chat=1 abre o Vertal Chat com o pedido do app de mesas', () => {
    renderAt('/creative/vigia-mesas?chat=1', <VigiaMesasGate allowedOverride />)
    expect(screen.getByTestId('vertal-chat')).toHaveTextContent('Vigia de Mesas|Crie um app de monitoramento de mesas para o meu restaurante')
  })
  it('?lang=en usa o inglês de reserva', () => {
    renderAt('/creative/vigia-mesas?chat=1&lang=en', <VigiaMesasGate allowedOverride />)
    expect(screen.getByTestId('vertal-chat')).toHaveTextContent('Table Watch|')
  })
})

describe('Vigia de Mesas: demonstração', () => {
  it('liga a demonstração, mostra as mesas, o aviso de privacidade e as abas', () => {
    vi.useFakeTimers()
    // jsdom não desenha canvas; o motor e a tela continuam funcionando.
    const orig = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = (() => null) as unknown as typeof orig
    try {
      mockUser = { id: OWNER }
      renderAt('/creative/vigia-mesas', <VigiaMesasGate allowedOverride />)
      expect(screen.getByTestId('vm-privacy')).toHaveTextContent('Nenhuma imagem sai daqui')
      fireEvent.click(screen.getByRole('button', { name: 'Ligar' }))
      act(() => { vi.advanceTimersByTime(20_000) }) // 20 s reais = 10 min no salão simulado
      const tables = screen.getByTestId('vm-tables')
      expect(tables.querySelectorAll('li')).toHaveLength(6)
      expect(tables.textContent).toMatch(/Ocupada/)
      fireEvent.click(screen.getByRole('tab', { name: 'Relatório' }))
      expect(screen.getByTestId('vm-report')).toHaveTextContent('Chegadas')
      fireEvent.click(screen.getByRole('tab', { name: 'Ajustes' }))
      expect(screen.getByTestId('vm-settings')).toHaveTextContent('Alerta sem garçom depois de (min)')
    } finally {
      HTMLCanvasElement.prototype.getContext = orig
      vi.useRealTimers()
    }
  })
})
