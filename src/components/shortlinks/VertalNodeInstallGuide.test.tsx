import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { render, screen } from '@testing-library/react'

const invoke = vi.fn()
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { functions: { invoke: (...args: unknown[]) => invoke(...args) } },
}))

import VertalNodeCard from './VertalNodeCard'
import VertalNodeInstallGuide from './VertalNodeInstallGuide'
import { DEFAULT_VERTAL_NODE_ANDROID_URL } from '@/lib/vertalNode'
import type { EmbeddedNodeBridge } from '@/lib/vertalNodeEmbedded'
import {
  INSTALL_GUIDE_FORBIDDEN,
  installGuideCopy,
  installGuideEnabled,
  installGuidePlainText,
} from '@/lib/vertalNodeInstallGuide'

beforeEach(() => {
  invoke.mockReset()
  invoke.mockResolvedValue({
    data: { daily_credits: 2, total_credits: 6, active_days: 3, credited_today: false, devices: [] },
    error: null,
  })
})
afterEach(() => vi.unstubAllEnvs())

describe('VITE_VERTAL_NODE_INSTALL_GUIDE', () => {
  it('desligado por padrão; só "true" liga', () => {
    expect(installGuideEnabled(undefined)).toBe(false)
    expect(installGuideEnabled('')).toBe(false)
    expect(installGuideEnabled('1')).toBe(false)
    expect(installGuideEnabled('false')).toBe(false)
    expect(installGuideEnabled(' TRUE ')).toBe(true)
  })

  it('flag desligada: o card fica igual ao de antes (sem guia)', async () => {
    vi.stubEnv('VITE_VERTAL_NODE_INSTALL_GUIDE', '')
    render(<VertalNodeCard desktopUrl={null} platform="android" />)
    await screen.findByText('6')
    expect(screen.queryByTestId('vertal-node-install-guide')).toBeNull()
    expect(screen.getByTestId('vertal-node-android')).toHaveAttribute('href', DEFAULT_VERTAL_NODE_ANDROID_URL)
    expect(screen.getByTestId('vertal-node-accept')).toHaveTextContent('Accept & activate')
    expect(screen.getByTestId('vertal-node-card').textContent).not.toMatch(/Como instalar|Play Protect/)
  })

  it('flag ligada: mostra o guia abaixo do download para Android', async () => {
    vi.stubEnv('VITE_VERTAL_NODE_INSTALL_GUIDE', 'true')
    render(<VertalNodeCard desktopUrl={null} platform="android" />)
    await screen.findByText('6')
    const guide = screen.getByTestId('vertal-node-install-guide')
    expect(guide).toHaveTextContent('Como instalar no Android')
    expect(guide).toHaveTextContent('App nocivo bloqueado')
    expect(guide).toHaveTextContent('Instalar mesmo assim')
    expect(guide).toHaveTextContent('Não toque em "Entendi"')
    expect(guide).toHaveTextContent('Mantenha o Play Protect ligado')
    expect(guide).toHaveTextContent('Desinstale o Vertal Node antigo primeiro')
    expect(screen.getByTestId('vertal-node-android')).toBeInTheDocument()
  })

  it('sem link de Android, no iPhone ou no app com SDK embutido, o guia não aparece', async () => {
    const { unmount } = render(<VertalNodeCard desktopUrl={null} androidUrl={null} installGuide />)
    await screen.findByText('6')
    expect(screen.queryByTestId('vertal-node-install-guide')).toBeNull()
    unmount()
    const r2 = render(<VertalNodeCard desktopUrl={null} platform="ios" installGuide />)
    await screen.findByText('6')
    expect(screen.queryByTestId('vertal-node-install-guide')).toBeNull()
    r2.unmount()
    const bridge: EmbeddedNodeBridge = {
      kind: 'capacitor',
      status: vi.fn().mockResolvedValue({ available: true, optedIn: false, running: false, paused: false }),
      activate: vi.fn(),
      pause: vi.fn(),
      optOut: vi.fn(),
    }
    render(<VertalNodeCard desktopUrl={null} platform="android" installGuide embedded={bridge} />)
    await screen.findByText('6')
    expect(screen.queryByTestId('vertal-node-install-guide')).toBeNull()
  })

  it('nome do parceiro só aparece quando VITE_VERTAL_NODE_PARTNER está definido', () => {
    expect(installGuidePlainText(installGuideCopy(null))).not.toMatch(/Cash Raven/)
    expect(installGuidePlainText(installGuideCopy('Cash Raven'))).toMatch(/SDK de um parceiro \(Cash Raven\)/)
  })
})

describe('linguagem do guia', () => {
  it.each([null, 'Cash Raven'])('não contém frases proibidas (parceiro: %s)', (partner) => {
    const text = installGuidePlainText(installGuideCopy(partner)).toLowerCase()
    for (const phrase of INSTALL_GUIDE_FORBIDDEN) expect(text).not.toContain(phrase.toLowerCase())
    for (const phrase of ['o aviso é falso', 'o google está errado', 'falso-positivo']) expect(text).not.toContain(phrase)
  })

  it('o texto renderizado também não contém frases proibidas', () => {
    render(<VertalNodeInstallGuide partner="Cash Raven" />)
    const text = (screen.getByTestId('vertal-node-install-guide').textContent ?? '').toLowerCase()
    for (const phrase of INSTALL_GUIDE_FORBIDDEN) expect(text).not.toContain(phrase.toLowerCase())
  })
})
