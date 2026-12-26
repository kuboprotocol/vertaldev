// Regressão: ligar a Dona Maria Pix só para a conta liberada (DONA_MARIA_PIX_USER_IDS),
// lendo a flag de dentro do VERTAL_GPU_CONFIG (o projeto está no limite de segredos avulsos).
// Antes: lista vazia liberava TODO mundo, e a flag só era lida como segredo avulso.
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'

vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: vi.fn(), auth: { getSession: vi.fn(async () => ({ data: { session: null } })) } } }))
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: null }) }))
vi.mock('@/components/vertal-chat/VertalChat', () => ({ VertalChat: () => <div data-testid="vertal-chat" /> }))

import {
  DONA_MARIA_PIX_DEFAULT_USER_IDS,
  donaMariaPixAllowed,
  donaMariaPixEnvFrom,
  donaMariaPixServerOn,
} from '../../supabase/functions/_shared/donaMariaPix'
import { fetchDonaMariaPixAccess, withDonaMariaPixConnectors } from '@/lib/donaMariaPix/access'
import { connectors, getConnectorBySlug } from '@/lib/connectorsConfig'
import { DonaMariaPixGate } from '@/pages/creative/DonaMariaPixPage'
import { DonaMariaPixPromo } from '@/components/dona-maria-pix/DonaMariaPixPromo'

const LAERCIO = DONA_MARIA_PIX_DEFAULT_USER_IDS[0]
const OTHER = '00000000-0000-4000-8000-000000000001'
const gpu = (cfg: Record<string, unknown>) => ({ VERTAL_GPU_CONFIG: JSON.stringify(cfg) })

describe('servidor: flag dentro do VERTAL_GPU_CONFIG + lista de contas', () => {
  it('lê DONA_MARIA_PIX_* do JSON; segredo avulso vence; ignora outras chaves', () => {
    const env = donaMariaPixEnvFrom({ ...gpu({ DONA_MARIA_PIX_ENABLED: true, DONA_MARIA_PIX_USER_IDS: [LAERCIO], OTHER_KEY: 'x' }) })
    expect(env.DONA_MARIA_PIX_ENABLED).toBe('true')
    expect(env.DONA_MARIA_PIX_USER_IDS).toBe(LAERCIO)
    expect(env.OTHER_KEY).toBeUndefined()
    expect(donaMariaPixEnvFrom({ DONA_MARIA_PIX_ENABLED: 'false', ...gpu({ DONA_MARIA_PIX_ENABLED: 'true' }) }).DONA_MARIA_PIX_ENABLED).toBe('false')
    expect(donaMariaPixEnvFrom({ VERTAL_GPU_CONFIG: '{quebrado' }).DONA_MARIA_PIX_ENABLED).toBeUndefined()
  })
  it('só a conta liberada; outra conta e anônimo ficam de fora', () => {
    const env = gpu({ DONA_MARIA_PIX_ENABLED: 'true', DONA_MARIA_PIX_USER_IDS: LAERCIO })
    expect(donaMariaPixServerOn(env)).toBe(true)
    expect(donaMariaPixAllowed(env, LAERCIO)).toBe(true)
    expect(donaMariaPixAllowed(env, OTHER)).toBe(false)
    expect(donaMariaPixAllowed(env, null)).toBe(false)
  })
  it('lista vazia = só o Laércio (falha fechada), "*" = todos', () => {
    expect(donaMariaPixAllowed(gpu({ DONA_MARIA_PIX_ENABLED: 'true' }), LAERCIO)).toBe(true)
    expect(donaMariaPixAllowed(gpu({ DONA_MARIA_PIX_ENABLED: 'true' }), OTHER)).toBe(false)
    expect(donaMariaPixAllowed(gpu({ DONA_MARIA_PIX_ENABLED: 'true', DONA_MARIA_PIX_USER_IDS: '*' }), OTHER)).toBe(true)
  })
  it('rollback: ENABLED=false desliga até para o Laércio', () => {
    const env = gpu({ DONA_MARIA_PIX_ENABLED: 'false', DONA_MARIA_PIX_USER_IDS: LAERCIO })
    expect(donaMariaPixServerOn(env)).toBe(false)
    expect(donaMariaPixAllowed(env, LAERCIO)).toBe(false)
  })
})

describe('front: nada aparece sem o servidor liberar', () => {
  it('AbacatePay fora do catálogo público, mas a página de setup acha pelo slug', () => {
    expect(connectors.some((c) => c.slug === 'abacatepay')).toBe(false)
    const extra = [{ slug: 'abacatepay' }]
    expect(withDonaMariaPixConnectors([{ slug: 'stripe' }], extra, 'denied').map((c) => c.slug)).toEqual(['stripe'])
    expect(withDonaMariaPixConnectors([{ slug: 'stripe' }], extra, 'checking').map((c) => c.slug)).toEqual(['stripe'])
    expect(withDonaMariaPixConnectors([{ slug: 'stripe' }], extra, 'allowed').map((c) => c.slug)).toEqual(['stripe', 'abacatepay'])
    // sem VITE_DONA_MARIA_PIX (testes) o slug não existe; com o build ligado, getConnectorBySlug acha.
    expect(getConnectorBySlug('stripe')?.slug).toBe('stripe')
  })
  it('sem sessão, o acesso é negado sem chamar o servidor', async () => {
    const f = vi.fn()
    expect(await fetchDonaMariaPixAccess(f as unknown as typeof fetch)).toBe(false)
    expect(f).not.toHaveBeenCalled()
  })
  it('subpágina: negado volta para /creative; liberado abre o app real (iframe)', () => {
    const tree = (allowed: boolean) => (
      <MemoryRouter initialEntries={['/creative/dona-maria-pix']}>
        <Routes>
          <Route path="/creative/dona-maria-pix" element={<DonaMariaPixGate accessOverride={allowed} />} />
          <Route path="/creative" element={<div data-testid="creative-home" />} />
        </Routes>
      </MemoryRouter>
    )
    const a = render(tree(false))
    expect(screen.getByTestId('creative-home')).toBeInTheDocument()
    a.unmount()
    render(tree(true))
    expect(screen.getByTestId('dona-maria-pix-iframe')).toHaveAttribute('src', 'https://donamariapix.app/')
    expect(screen.queryByTestId('vertal-chat')).not.toBeInTheDocument()
  })
  it('cartão do Painel Criativo: build ligado mas conta negada = nada', () => {
    const { container } = render(<MemoryRouter><DonaMariaPixPromo env={{ VITE_DONA_MARIA_PIX: 'true' }} accessOverride={false} /></MemoryRouter>)
    expect(container).toBeEmptyDOMElement()
  })
})
