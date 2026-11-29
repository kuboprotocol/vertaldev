import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { connectorSetupPath } from '@/lib/connectorSetupPath'
import { connectorConnectAction } from '@/lib/connectorConnectAction'
import { getConnectorBySlug } from '@/lib/connectorsConfig'

describe('conectar app do Vertal Fluxos pela página do conector', () => {
  it('leva ao painel de setup real', () => {
    const x = getConnectorBySlug('fluxos-twitter')!
    expect(x.fluxosApp).toBe('twitter')
    expect(connectorSetupPath(x)).toBe('/connectors/fluxos-twitter/setup')
  })
  it('a página do conector não simula conexão para apps do Vertal Fluxos', () => {
    // Desde 2026-11-29 não existe mais conexão simulada em nenhum conector (connectorConnectAction).
    const src = readFileSync('src/pages/ConnectorDetailPage.tsx', 'utf8')
    expect(src).toContain('connectorConnectAction(connector)')
    expect(src).not.toContain('setFakeConnecting(true)')
    const x = getConnectorBySlug('fluxos-twitter')!
    expect(connectorConnectAction(x)).toBe('setup')
  })
})
