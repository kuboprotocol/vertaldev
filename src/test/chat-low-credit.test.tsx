// Persona Kit no Vertal Chat · aviso de crédito baixo com recarga em um toque (desligado; lista vazia = só o Laércio).
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { getSession: vi.fn(async () => ({ data: { session: null } })) }, functions: { invoke: vi.fn() } } }))

import { chatCreditNotice, CHAT_LOW_CREDIT_DEFAULT_USER_IDS, expandChatCreditEnv, handleChatCredit, isChatLowCreditEnabled } from '../../supabase/functions/_shared/personaKit/chatCredit'
import { lowCreditLevel } from '../../supabase/functions/_shared/personaKit/lowCredit'
import { ChatLowCreditSlot, chatLowCreditBuildOn } from '@/components/persona-kit/ChatLowCreditSlot'

const OWNER = CHAT_LOW_CREDIT_DEFAULT_USER_IDS[0]
const ON = expandChatCreditEnv({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_CHAT_LOW_CREDIT_ENABLED: 'true' }) })

describe('servidor', () => {
  it('desligado por padrão; lista vazia = só o Laércio; "*" = todos', () => {
    expect(isChatLowCreditEnabled({}, OWNER)).toBe(false)
    expect(isChatLowCreditEnabled(ON, OWNER)).toBe(true)
    expect(isChatLowCreditEnabled(ON, 'outra')).toBe(false)
    const all = expandChatCreditEnv({ VERTAL_GPU_CONFIG: JSON.stringify({ VERTAL_CHAT_LOW_CREDIT_ENABLED: 'true', VERTAL_CHAT_LOW_CREDIT_USER_IDS: '*' }) })
    expect(isChatLowCreditEnabled(all, 'outra')).toBe(true)
  })
  it('404 para quem não está liberado; aviso só abaixo de 20%', () => {
    expect(handleChatCredit(ON, 'outra', { balance: 1, reference: 100 }, 'pt').status).toBe(404)
    expect(handleChatCredit(ON, OWNER, { balance: 90, reference: 100 }, 'pt').body).toEqual({ enabled: true, credit: null })
    const low = handleChatCredit(ON, OWNER, { balance: 10, reference: 100 }, 'pt-BR').body as { credit: { level: string; text: string; cta: string } }
    expect(low.credit.level).toBe('low')
    expect(low.credit.text).toMatch(/restam 10 \(cerca de 10% da sua recarga\)/)
    expect(low.credit.cta).toBe('Recarregar')
  })
  it('texto neutro em inglês e zerado', () => {
    expect(chatCreditNotice(lowCreditLevel(3, 100), 'en')!.text).toMatch(/running low/)
    expect(chatCreditNotice(lowCreditLevel(0, 100), 'pt')!.text).toMatch(/acabaram/)
  })
})

describe('front', () => {
  it('desligado = nada', () => {
    expect(chatLowCreditBuildOn({})).toBe(false)
    expect(render(<MemoryRouter><ChatLowCreditSlot turns={1} enabledOverride={false} initial={{ level: 'low', text: 'x', cta: 'y' }} /></MemoryRouter>).container.innerHTML).toBe('')
  })
  it('ligado: aviso + um toque para /pricing', () => {
    const r = render(<MemoryRouter><ChatLowCreditSlot turns={1} enabledOverride initial={{ level: 'critical', text: 'Seus créditos estão acabando', cta: 'Recarregar' }} /></MemoryRouter>)
    expect(r.getByTestId('chat-low-credit-topup').getAttribute('href')).toBe('/pricing')
  })
  it('build: nunca "*" no .env.production', () => {
    const env = readFileSync('.env.production', 'utf8')
    expect(env).toMatch(/^VITE_VERTAL_CHAT_LOW_CREDIT=(true|false)$/m)
    expect(env).not.toMatch(/^VITE_VERTAL_CHAT_LOW_CREDIT[A-Z_]*=\s*"?\*/m)
  })
})
