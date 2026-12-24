// WHATSAPP_NEGOCIO: seção "Receber mensagens no Vertal Chat" (some fora da flag; salva sem mostrar o segredo de volta).
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const invoke = vi.fn()
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } },
}))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

import { WhatsAppReceivePanel } from '@/components/connectors/WhatsAppReceivePanel'

const HOOK = { webhookUrl: 'https://x.supabase.co/functions/v1/whatsapp-negocio-webhook?h=' + 'a'.repeat(32), verifyToken: 'vertal_' + 'b'.repeat(32), phoneNumberId: '1234567890', lastEventAt: null }
const notFound = () => ({ data: null, error: { context: new Response(JSON.stringify({ error: 'not_enabled' }), { status: 404 }) } })

describe('WhatsAppReceivePanel', () => {
  beforeEach(() => invoke.mockReset())

  it('fora da flag não mostra nada', async () => {
    invoke.mockResolvedValue(notFound())
    const { container } = render(<WhatsAppReceivePanel lang="pt" />)
    await waitFor(() => expect(invoke).toHaveBeenCalledWith('whatsapp-negocio', { body: { op: 'status' } }))
    expect(container.innerHTML).toBe('')
  })

  it('liga o recebimento e mostra o endereço e o token para a Meta', async () => {
    invoke.mockImplementation(async (_fn: string, opts?: { body: Record<string, unknown> }) =>
      opts?.body.op === 'status' ? { data: { ok: true, token: 'connected', hook: null }, error: null } : { data: { ok: true, hook: HOOK }, error: null })
    render(<WhatsAppReceivePanel lang="pt" />)
    await screen.findByTestId('whatsapp-receive-panel')
    fireEvent.change(screen.getByLabelText(/ID do número/), { target: { value: '1234567890' } })
    fireEvent.change(screen.getByLabelText(/App Secret/), { target: { value: 'c'.repeat(32) } })
    fireEvent.click(screen.getByRole('button', { name: /Ligar recebimento/ }))
    await screen.findByDisplayValue(HOOK.webhookUrl)
    expect(screen.getByDisplayValue(HOOK.verifyToken)).toBeTruthy()
    expect(invoke).toHaveBeenCalledWith('whatsapp-negocio', { body: { op: 'save', phoneNumberId: '1234567890', appSecret: 'c'.repeat(32) } })
    expect((screen.getByLabelText(/App Secret/) as HTMLInputElement).value).toBe('')
  })

  it('valida antes de enviar', async () => {
    invoke.mockResolvedValue({ data: { ok: true, token: 'connected', hook: null }, error: null })
    render(<WhatsAppReceivePanel lang="pt" />)
    await screen.findByTestId('whatsapp-receive-panel')
    fireEvent.change(screen.getByLabelText(/ID do número/), { target: { value: '+55 11' } })
    fireEvent.click(screen.getByRole('button', { name: /Ligar recebimento/ }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/só dígitos/)
    expect(invoke).toHaveBeenCalledTimes(1)
  })
})
