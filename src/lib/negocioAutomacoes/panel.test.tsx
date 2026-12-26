// NEGOCIO_AUTOMACOES: seção "Automações" (some fora da flag; salva; valida o token do Telegram; confirma pedido de horário).
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const invoke = vi.fn()
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }))

import { AutomacoesPanel } from '@/components/connectors/AutomacoesPanel'

const SETTINGS = { auto_reply: false, instructions: '', daily_limit: 30, sheet_spreadsheet_id: null, sheet_worksheet_id: null, booking: false, booking_minutes: 60, timezone: 'America/Sao_Paulo' }
const BOOKING = { id: '11111111-1111-1111-1111-111111111111', channel: 'whatsapp', contact_id: '5511999990000', display_name: 'Ana', starts_at: '2026-12-26T18:00:00.000Z', ends_at: '2026-12-26T19:00:00.000Z', title: 'Corte', request_text: 'sexta 15h', status: 'pending' }
const STATUS = { ok: true, settings: SETTINGS, usedToday: 0, telegram: null, connections: [], bookings: [BOOKING] }
const notFound = () => ({ data: null, error: { context: new Response(JSON.stringify({ error: 'not_enabled' }), { status: 404 }) } })
const bodyOf = (c: unknown[]) => (c[1] as { body: Record<string, unknown> }).body

describe('AutomacoesPanel', () => {
  beforeEach(() => invoke.mockReset())

  it('fora da flag não mostra nada', async () => {
    invoke.mockResolvedValue(notFound())
    const { container } = render(<AutomacoesPanel lang="pt" />)
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('whatsapp-negocio', { body: { op: 'automacoes_status' } }))
    expect(container.innerHTML).toBe('')
  })

  it('salva a resposta automática com as informações do negócio', async () => {
    invoke.mockImplementation(async (_f: string, o?: { body: Record<string, unknown> }) =>
      o?.body.op === 'automacoes_save' ? { data: { ok: true, settings: o.body.settings }, error: null } : { data: STATUS, error: null })
    render(<AutomacoesPanel lang="pt" />)
    await screen.findByTestId('automacoes-panel')
    fireEvent.click(screen.getByTestId('auto-reply-toggle'))
    fireEvent.change(screen.getByLabelText(/Informações do seu negócio/), { target: { value: 'Padaria, 7h às 19h' } })
    fireEvent.click(screen.getByTestId('automacoes-save'))
    await waitFor(() => expect(invoke.mock.calls.some((c) => bodyOf(c).op === 'automacoes_save')).toBe(true))
    const saved = invoke.mock.calls.find((c) => bodyOf(c).op === 'automacoes_save')!
    expect(bodyOf(saved).settings).toMatchObject({ auto_reply: true, instructions: 'Padaria, 7h às 19h' })
  })

  it('token do Telegram errado não vai ao servidor', async () => {
    invoke.mockResolvedValue({ data: STATUS, error: null })
    render(<AutomacoesPanel lang="pt" />)
    await screen.findByTestId('automacoes-panel')
    fireEvent.change(screen.getByLabelText('Token do bot'), { target: { value: 'abc' } })
    fireEvent.click(screen.getByRole('button', { name: 'Conectar bot' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/BotFather/)
    expect(invoke.mock.calls.some((c) => bodyOf(c).op === 'telegram_connect')).toBe(false)
  })

  it('confirma um pedido de horário', async () => {
    invoke.mockImplementation(async (_f: string, o?: { body: Record<string, unknown> }) =>
      o?.body.op === 'booking_decide' ? { data: { ok: true, notified: true, agenda: 'vertal' }, error: null } : { data: STATUS, error: null })
    render(<AutomacoesPanel lang="pt" />)
    await screen.findByTestId('bookings')
    expect(screen.getByText(/Ana · Corte/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('whatsapp-negocio', { body: { op: 'booking_decide', id: BOOKING.id, decision: 'confirmed' } }))
  })
})
