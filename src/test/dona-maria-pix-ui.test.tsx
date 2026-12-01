import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: vi.fn() } }))
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: null }) }))

import { PaymentStrip } from '@/pages/creative/DonaMariaPixPage'
import { DonaMariaPixPromo } from '@/components/dona-maria-pix/DonaMariaPixPromo'
import { DM_UI } from '@/lib/donaMariaPix/i18n'
import { isTestHint } from '@/hooks/useDonaMariaPix'

const t = DM_UI.pt

describe('PaymentStrip (AbacatePay e Stripe lado a lado)', () => {
  it('mostra os dois; quem não está conectado ganha "Conectar"', () => {
    render(
      <MemoryRouter>
        <PaymentStrip t={t} provider="abacatepay" onChoose={() => {}} connectors={[
          { slug: 'abacatepay', connected: true, hint: 'abc_••••1234' },
          { slug: 'stripe', connected: false },
          { slug: 'cloudflare', connected: false },
        ]} />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('dmp-pay-abacatepay')).toHaveTextContent('Em uso')
    expect(screen.getByTestId('dmp-pay-stripe')).toHaveTextContent('Conectar')
    expect(screen.getByText(/Ver exemplo pronto/).closest('a')).toHaveAttribute('href', 'https://dona-maria-pix.up.railway.app')
  })
  it('com os dois conectados, a pessoa escolhe', () => {
    const onChoose = vi.fn()
    render(
      <MemoryRouter>
        <PaymentStrip t={t} provider="abacatepay" onChoose={onChoose} connectors={[
          { slug: 'abacatepay', connected: true },
          { slug: 'stripe', connected: true, hint: 'sk_t••••9999' },
          { slug: 'cloudflare', connected: true },
        ]} />
      </MemoryRouter>,
    )
    expect(screen.getByTestId('dmp-pay-stripe')).toHaveTextContent('Modo Teste')
    fireEvent.click(screen.getByRole('button', { name: 'Usar este' }))
    expect(onChoose).toHaveBeenCalledWith('stripe')
  })
  it('modo teste pela dica mascarada (só Stripe)', () => {
    expect(isTestHint('stripe', 'sk_t••••1')).toBe(true)
    expect(isTestHint('stripe', 'sk_l••••1')).toBe(false)
    expect(isTestHint('abacatepay', 'abc_••••1')).toBe(false)
  })
})

describe('Cartão no Painel Criativo', () => {
  it('não aparece com a flag desligada', () => {
    const { container } = render(<MemoryRouter><DonaMariaPixPromo env={{}} /></MemoryRouter>)
    expect(container).toBeEmptyDOMElement()
  })
  it('aparece com a flag ligada e a conta liberada pelo servidor', () => {
    render(<MemoryRouter><DonaMariaPixPromo env={{ VITE_DONA_MARIA_PIX: 'true' }} accessOverride /></MemoryRouter>)
    expect(screen.getByTestId('dona-maria-pix-promo')).toHaveTextContent('Dona Maria Pix')
  })
})
