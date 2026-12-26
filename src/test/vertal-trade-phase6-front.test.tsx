// Vertal Trade AI · Fase 6 no front: abas só com o flag do servidor; textos pt/en/es; texto automático rotulado.
import { describe, expect, it, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { p6TabOn, tabFromSearch, TRADE_P6_TABS } from '@/lib/vertalTrade/config'
import { TRADE_P6_UI } from '@/lib/vertalTrade/i18nPhase6'
import { ResearchTab } from '@/components/vertal-trade/Phase6Panels'

vi.mock('@/lib/vertalTrade/client', async (orig) => {
  const m = await orig<typeof import('@/lib/vertalTrade/client')>()
  return { ...m, callTrade: vi.fn(async (op: string) => (op === 'analyst_v2'
    ? { ok: true, status: 200, data: { text: 'Texto automático dos agentes.', fallback: true, fallbackLabel: 'Texto automático: a IA não respondeu agora.', sources: [{ id: 1, name: 'kraken', url: 'https://www.kraken.com', what: 'price' }] } }
    : { ok: true, status: 200, data: { verdict: 'no_signal', cells: [] } })) }
})
afterEach(() => cleanup())

describe('Fase 6 · front', () => {
  it('abas só aparecem com o flag', () => {
    for (const { tab } of TRADE_P6_TABS) expect(p6TabOn(tab, null)).toBe(false)
    expect(p6TabOn('research', { labV2: true })).toBe(true)
    expect(p6TabOn('devswap', { labV2: true })).toBe(false)
    expect(tabFromSearch('?tab=risk')).toBe('risk')
  })
  it('textos nas 3 línguas, sem promessa', () => {
    for (const l of ['pt', 'en', 'es'] as const) {
      const s = JSON.stringify(TRADE_P6_UI[l])
      expect(s).not.toMatch(/garantid|guarantee|garantiz|sem risco|risk-free|sin riesgo/i)
      expect(Object.keys(TRADE_P6_UI[l].tabs)).toEqual(['research', 'risk', 'leaders', 'devswap'])
    }
  })
  it('texto automático aparece rotulado (não disfarçado de IA) e "sem sinal" é dito', async () => {
    render(<ResearchTab lang="pt" flags={{ aiAnalystV2: true, labV2: true }} />)
    fireEvent.click(screen.getByText(TRADE_P6_UI.pt.analyst.run))
    await waitFor(() => expect(screen.getByTestId('vt-p6-fallback')).toBeTruthy())
    expect(screen.getByText(TRADE_P6_UI.pt.analyst.fallback)).toBeTruthy()
    fireEvent.click(screen.getByText(TRADE_P6_UI.pt.lab.run))
    await waitFor(() => expect(screen.getByText(TRADE_P6_UI.pt.lab.noSignal)).toBeTruthy())
  })
})
