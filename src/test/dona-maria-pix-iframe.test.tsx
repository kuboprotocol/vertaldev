// Dona Maria Pix no Painel Criativo = o app de verdade (https://donamariapix.app) num iframe,
// não mais o Vertal Chat com preset. Aviso "só Brasil" e "Abrir em nova aba" sempre visíveis.
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: vi.fn(), auth: { getSession: vi.fn(async () => ({ data: { session: { access_token: 'tok' } } })) } } }))
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: null }) }))

import { DonaMariaPixFrame, answerDonaMariaMessage } from '@/pages/creative/DonaMariaPixPage'
import { DonaMariaPixPromo } from '@/components/dona-maria-pix/DonaMariaPixPromo'
import { DM_UI } from '@/lib/donaMariaPix/i18n'

describe('subpágina com o app real', () => {
  it('pt-BR: iframe em tela cheia, aviso do Brasil e "Abrir em nova aba"', () => {
    render(<MemoryRouter initialEntries={['/creative/dona-maria-pix?lang=pt']}><DonaMariaPixFrame /></MemoryRouter>)
    const f = screen.getByTestId('dona-maria-pix-iframe')
    expect(f).toHaveAttribute('src', 'https://donamariapix.app/')
    expect(f.getAttribute('allow')).toContain('microphone')
    expect(f.getAttribute('allow')).toContain('clipboard-write')
    expect(f.className).toContain('flex-1')
    expect(screen.getByTestId('dona-maria-pix-frame-page').className).toContain('h-[100dvh]')
    expect(screen.getByTestId('dona-maria-pix-brazil-only')).toHaveTextContent('Por enquanto, disponível apenas para quem mora no Brasil.')
    const link = screen.getByTestId('dona-maria-pix-new-tab')
    expect(link).toHaveTextContent('Abrir em nova aba')
    expect(link).toHaveAttribute('href', 'https://donamariapix.app/')
    expect(link).toHaveAttribute('target', '_blank')
  })
  it('en: textos em inglês', () => {
    render(<MemoryRouter initialEntries={['/creative/dona-maria-pix?lang=en']}><DonaMariaPixFrame /></MemoryRouter>)
    expect(screen.getByTestId('dona-maria-pix-brazil-only')).toHaveTextContent('For now, available only to people living in Brazil.')
    expect(screen.getByTestId('dona-maria-pix-new-tab')).toHaveTextContent('Open in a new tab')
  })
  it('cartão do Painel Criativo fala do app e do Brasil', () => {
    render(<MemoryRouter><DonaMariaPixPromo env={{ VITE_DONA_MARIA_PIX: 'true' }} accessOverride /></MemoryRouter>)
    const text = screen.getByTestId('dona-maria-pix-promo').textContent ?? ''
    expect([DM_UI.pt.promoText, DM_UI.en.promoText, DM_UI.es.promoText].some((p) => text.includes(p))).toBe(true)
    expect(DM_UI.pt.promoText).toMatch(/Brasil/)
    expect(DM_UI.en.promoText).toMatch(/Brazil/)
  })
})

describe('ponte de login (postMessage)', () => {
  const frame = { postMessage: vi.fn() } as unknown as Window
  it('manda o token só para o próprio iframe e só para https://donamariapix.app', async () => {
    const get = vi.fn(async () => 'tok')
    expect(await answerDonaMariaMessage({ origin: 'https://evil.example', source: frame, data: { type: 'dona-maria:ready', needsSession: true } }, frame, get)).toBeNull()
    expect(await answerDonaMariaMessage({ origin: 'https://donamariapix.app', source: {} as Window, data: { type: 'dona-maria:ready', needsSession: true } }, frame, get)).toBeNull()
    expect(get).not.toHaveBeenCalled()
    expect(await answerDonaMariaMessage({ origin: 'https://donamariapix.app', source: frame, data: { type: 'dona-maria:ready', needsSession: true } }, frame, get)).toBe('sent')
    expect(frame.postMessage).toHaveBeenCalledWith({ type: 'vertal:session', access_token: 'tok' }, 'https://donamariapix.app')
  })
  it('sem pedir sessão não manda nada; cookie bloqueado vira aviso', async () => {
    const get = vi.fn(async () => 'tok')
    expect(await answerDonaMariaMessage({ origin: 'https://donamariapix.app', source: frame, data: { type: 'dona-maria:ready', needsSession: false } }, frame, get)).toBeNull()
    expect(await answerDonaMariaMessage({ origin: 'https://donamariapix.app', source: frame, data: { type: 'dona-maria:cookies-blocked' } }, frame, get)).toBe('blocked')
    expect(get).not.toHaveBeenCalled()
  })
})

describe('Permissions-Policy delega o microfone só para o app da Dona Maria', () => {
  it('worker e public/_headers', () => {
    for (const f of ['worker/index.ts', 'public/_headers']) {
      const src = readFileSync(join(__dirname, '..', '..', f), 'utf8')
      expect(src).toContain('microphone=(self "https://donamariapix.app")')
      expect(src).not.toContain('microphone=(self),')
    }
  })
})
