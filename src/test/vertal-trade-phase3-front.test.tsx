// Vertal Trade AI · Fase 3 (front): textos nos 3 idiomas, CSV seguro, abas só com flag do servidor,
// avisos do chat SÓ AVISAM (nenhuma chamada de execução), rótulo "Simulado" visível.
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const calls: Array<{ op: string; payload: unknown }> = []
vi.mock('@/lib/vertalTrade/client', async (orig) => {
  const real = await orig<typeof import('@/lib/vertalTrade/client')>()
  return {
    ...real,
    callTrade: vi.fn(async (op: string, payload: unknown) => {
      calls.push({ op, payload })
      if (op === 'paper_status') return { ok: true, status: 200, data: { account: { label: 'simulado', equityUsd: 10010, cashUsd: 9950, pnlUsd: 10, pnlPct: 0.001, realizedPnlUsd: 0, feesPaidUsd: 0.05, gasPaidUsd: 0.0025, positions: [{ asset: 'SOL', qty: 0.497, avgCostUsd: 100.6, markUsd: 101, unrealizedPnlUsd: 0.2 }] }, fills: [{ id: 'pf_1', created_at: '2026-12-09T05:00:00.000Z', side: 'buy', asset: 'SOL', notional_usd: 50, fill_price_usd: 100.5, slippage_bps: 50, slippage_model: 'jupiter', fee_usd: 0.05, source: 'manual' }], assets: ['SOL', 'ETH'] } }
      if (op === 'security_overview') return { ok: true, status: 200, data: { killSwitch: false, limits: { maxTradeUsd: 100, dailyUsd: 300, dailyCount: 20 }, usageToday: { usd: 0, count: 0 }, securityEvents: [], counts: { last24h: {}, critical24h: 0 }, agentAudit: [], mainnet: { items: [{ id: 'VASP_CLASSIFICATION', requirement: 'Parecer', basis: 'Lei 14.478/2022', approved: false }], executionAllowed: false } } }
      return { ok: false, status: 404, error: 'feature_disabled' }
    }),
  }
})

import { TRADE_P3_UI } from '@/lib/vertalTrade/i18nPhase3'
import { csvCell, HISTORY_COLUMNS, toCsv } from '@/lib/vertalTrade/csv'
import { tabFromSearch, TRADE_P3_TABS, TRADE_TABS } from '@/lib/vertalTrade/config'
import { ALERTS_CLIENT_OPS } from '@/lib/vertalTrade/alertsClient'
import { MonitorTab, PaperTab } from '@/components/vertal-trade/Phase3Panels'
import { VertalTradeEntryButton } from '@/components/vertal-trade/VertalTradeEntryButton'

const keysOf = (o: unknown, p = ''): string[] =>
  o && typeof o === 'object' ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => (v && typeof v === 'object' ? keysOf(v, `${p}${k}.`) : [`${p}${k}`])) : []

describe('Fase 3 · front', () => {
  it('pt/en/es com as mesmas chaves', () => {
    const pt = keysOf(TRADE_P3_UI.pt).sort()
    expect(keysOf(TRADE_P3_UI.en).sort()).toEqual(pt)
    expect(keysOf(TRADE_P3_UI.es).sort()).toEqual(pt)
  })
  it('abas: as da Fase 1/2 não mudam; as novas só por URL + flag do servidor', () => {
    expect(TRADE_TABS).toEqual(['wallet', 'dashboard', 'chat', 'agents', 'approvals', 'history', 'fees', 'networks', 'security'])
    expect(TRADE_P3_TABS.map((x) => x.tab)).toEqual(['paper', 'lab', 'portfolio', 'alerts', 'monitor'])
    expect(tabFromSearch('?tab=lab')).toBe('lab')
    expect(tabFromSearch('?tab=hack')).toBe('wallet')
  })
  it('CSV: aspas, vírgulas, quebras e injeção de fórmula', () => {
    expect(csvCell('a,b')).toBe('"a,b"')
    expect(csvCell('diz "oi"')).toBe('"diz ""oi"""')
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`)
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)")
    expect(csvCell('+5511')).toBe("'+5511")
    expect(csvCell(-12.5)).toBe('-12.5')
    expect(csvCell('-12.5')).toBe('-12.5')
    expect(csvCell(null)).toBe('')
    const csv = toCsv([{ id: 'pf_1', at: '2026-12-09T05:00:00.000Z', account: 'paper', chain: 'paper', side: 'buy', asset: 'SOL', amount: '0.5', valueUsd: 50, feeUsd: 0.05, gasUsd: 0.0025, state: 'filled_simulated', tx: null, source: 'manual', label: 'simulado' }], HISTORY_COLUMNS)
    const lines = csv.trim().split('\r\n')
    expect(lines[0]).toBe('datetime_utc,account,label,network,side,asset,amount,value_usd,vertal_fee_usd,gas_usd,state,tx_hash,source,id')
    expect(lines[1]).toBe('2026-12-09T05:00:00.000Z,paper,simulado,paper,buy,SOL,0.5,50,0.05,0.0025,filled_simulated,,manual,pf_1')
  })
  it('avisos do chat: só "status" e "alerts_check" — nenhuma op de execução no cliente nem nas telas', () => {
    expect([...ALERTS_CLIENT_OPS]).toEqual(['status', 'alerts_check'])
    const src = ['src/lib/vertalTrade/alertsClient.ts', 'src/components/vertal-trade/Phase3Panels.tsx', 'src/components/vertal-trade/VertalTradeEntryButton.tsx'].map((f) => readFileSync(f, 'utf8')).join('\n')
    for (const op of ["'propose'", "'approve'", "'report'", "'confirm'", 'signAndSend', 'eth_sendTransaction', 'freighterSign']) expect(src).not.toContain(op)
  })
  it('Simulado: mostra o rótulo, a taxa e o modelo de deslizamento', async () => {
    render(<MemoryRouter><PaperTab lang="pt" /></MemoryRouter>)
    await waitFor(() => expect(screen.getAllByTestId('sim-badge').length).toBeGreaterThan(0))
    expect(screen.getByText('Simulado')).toBeTruthy()
    expect(screen.getByText(/rota Jupiter/)).toBeTruthy()
    expect(calls.some((c) => c.op === 'paper_status')).toBe(true)
    expect(calls.some((c) => c.op === 'propose')).toBe(false)
  })
  it('Monitoramento: mainnet bloqueada e checklist jurídico', async () => {
    render(<MemoryRouter><MonitorTab lang="en" /></MemoryRouter>)
    await waitFor(() => expect(screen.getByText('Blocked in this phase')).toBeTruthy())
    expect(screen.getByText('Lei 14.478/2022')).toBeTruthy()
  })
  it('botão do chat com o front desligado não renderiza nada', () => {
    const { container } = render(<MemoryRouter><VertalTradeEntryButton enabledOverride={false} /></MemoryRouter>)
    expect(container.innerHTML).toBe('')
  })
})
