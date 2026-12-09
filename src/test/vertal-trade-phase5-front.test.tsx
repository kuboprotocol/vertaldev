// Vertal Trade AI · Fase 5 (front): textos nos 3 idiomas, aba de beta só para admin com o flag, tutorial com faucets
// oficiais (abre em nova aba, sem referrer), avisos só-aviso, agendamento só simulado, console de beta pede confirmação
// antes de liberar e não salva sem ela, acabamento mobile só com o flag.
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const calls: Array<{ op: string; payload: unknown }> = []
vi.mock('@/lib/vertalTrade/client', async (orig) => {
  const real = await orig<typeof import('@/lib/vertalTrade/client')>()
  return {
    ...real,
    callTrade: vi.fn(async (op: string, payload: unknown) => {
      calls.push({ op, payload })
      if (op === 'onboarding_status') return { ok: true, status: 200, data: { version: 1, completed: false, steps: ['non_custody', 'approval', 'testnet_paper', 'risk', 'faucets'], faucets: [{ chain: 'solana-devnet', name: 'Solana Faucet (Solana Foundation)', url: 'https://faucet.solana.com' }] } }
      if (op === 'onboarding_complete') return { ok: true, status: 200, data: { completed: true } }
      if (op === 'notify_prefs_get') return { ok: true, status: 200, data: { prefs: { in_app: true, browser: false, email: false, email_daily_max: 3 }, emailAvailable: false, emailDailyMax: 5 } }
      if (op === 'notify_prefs_save') return { ok: true, status: 200, data: { prefs: payload } }
      if (op === 'paper_schedule_get') return { ok: true, status: 200, data: { schedule: { enabled: false, interval_min: 240, assets: ['SOL', 'ETH'], next_run_at: null, last_run_at: null, last_status: null }, intervals: [60, 240, 720, 1440] } }
      if (op === 'paper_schedule_save') return { ok: true, status: 200, data: { schedule: { enabled: true, interval_min: 60, assets: ['SOL', 'ETH'], next_run_at: '2026-12-09T16:00:00Z' } } }
      if (op === 'admin_beta_list') return { ok: true, status: 200, data: { rows: [], rootAllowlist: [{ user_id: '5441b397-7be8-44fc-87e8-8057fdb79a0e', source: 'config' }], globalLimits: { maxTradeUsd: 100, dailyUsd: 300, dailyCount: 20, maxSlippageBps: 100 } } }
      if (op === 'admin_audit_list') return { ok: true, status: 200, data: { rows: [] } }
      if (op === 'admin_beta_save') return { ok: true, status: 200, data: { row: {} } }
      return { ok: false, status: 404, error: 'feature_disabled' }
    }),
  }
})

import { TRADE_P5_UI } from '@/lib/vertalTrade/i18nPhase5'
import { p5TabOn, tabFromSearch, TRADE_P5_TABS, TRADE_TABS } from '@/lib/vertalTrade/config'
import { AdminBetaConsole, MetricsPanel, NotifySettings, PaperScheduleCard, TradeOnboarding } from '@/components/vertal-trade/Phase5Panels'
import { TRADE_MOBILE_CSS } from '@/lib/vertalTrade/mobile'

const keysOf = (o: unknown, p = ''): string[] =>
  o && typeof o === 'object' ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => (v && typeof v === 'object' ? keysOf(v, `${p}${k}.`) : [`${p}${k}`])) : []

beforeEach(() => { calls.length = 0; sessionStorage.clear() })

describe('Fase 5 · front', () => {
  it('pt/en/es com as mesmas chaves', () => {
    const pt = keysOf(TRADE_P5_UI.pt).sort()
    expect(keysOf(TRADE_P5_UI.en).sort()).toEqual(pt)
    expect(keysOf(TRADE_P5_UI.es).sort()).toEqual(pt)
  })
  it('abas de antes intactas; "beta" só com flag + admin', () => {
    expect(TRADE_TABS).toEqual(['wallet', 'dashboard', 'chat', 'agents', 'approvals', 'history', 'fees', 'networks', 'security'])
    expect(TRADE_P5_TABS).toEqual(['beta'])
    expect(p5TabOn('beta', null)).toBe(false)
    expect(p5TabOn('beta', { phase5: { adminConsole: true }, isAdmin: false })).toBe(false)
    expect(p5TabOn('beta', { phase5: { adminConsole: false }, isAdmin: true })).toBe(false)
    expect(p5TabOn('beta', { phase5: { adminConsole: true }, isAdmin: true })).toBe(true)
    expect(tabFromSearch('?tab=beta')).toBe('beta')
  })
  it('tutorial: 5 passos, faucets oficiais em nova aba sem referrer, concluir grava', async () => {
    render(<TradeOnboarding lang="pt" />)
    await screen.findByTestId('trade-onboarding')
    expect(screen.getByText(TRADE_P5_UI.pt.onboarding.steps.non_custody.h)).toBeTruthy()
    for (let i = 0; i < 4; i++) fireEvent.click(screen.getByText(TRADE_P5_UI.pt.onboarding.next))
    const link = screen.getByText('Solana Faucet (Solana Foundation)').closest('a')!
    expect(link.getAttribute('href')).toBe('https://faucet.solana.com')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toContain('noopener')
    fireEvent.click(screen.getByText(TRADE_P5_UI.pt.onboarding.done))
    await waitFor(() => expect(calls.some((c) => c.op === 'onboarding_complete')).toBe(true))
    await waitFor(() => expect(screen.queryByTestId('trade-onboarding')).toBeNull())
  })
  it('tutorial: "Agora não" fecha sem gravar', async () => {
    render(<TradeOnboarding lang="en" />)
    await screen.findByTestId('trade-onboarding')
    fireEvent.click(screen.getByText(TRADE_P5_UI.en.onboarding.later))
    expect(screen.queryByTestId('trade-onboarding')).toBeNull()
    expect(calls.some((c) => c.op === 'onboarding_complete')).toBe(false)
  })
  it('avisos: só aviso; e-mail desabilitado quando o servidor não libera', async () => {
    render(<NotifySettings lang="pt" />)
    await screen.findByTestId('trade-notify')
    expect(screen.getByText(TRADE_P5_UI.pt.notify.note)).toBeTruthy()
    expect((screen.getByTestId('notify-email') as HTMLInputElement).disabled).toBe(true)
    fireEvent.click(screen.getByText(TRADE_P5_UI.pt.notify.save))
    await waitFor(() => expect(calls.find((c) => c.op === 'notify_prefs_save')?.payload).toMatchObject({ email: false, inApp: true }))
  })
  it('agendamento: só simulado; salvar manda intervalo e ativos', async () => {
    render(<PaperScheduleCard lang="es" />)
    await screen.findByTestId('trade-schedule')
    expect(screen.getByText(TRADE_P5_UI.es.schedule.note)).toBeTruthy()
    fireEvent.click(screen.getByTestId('schedule-enabled'))
    fireEvent.click(screen.getByText(TRADE_P5_UI.es.schedule.save))
    await waitFor(() => expect(calls.find((c) => c.op === 'paper_schedule_save')?.payload).toMatchObject({ enabled: true, intervalMin: 240, assets: ['SOL', 'ETH'] }))
  })
  it('console de beta: liberar pede confirmação; sem confirmar, nada é salvo', async () => {
    const confirmFn = vi.fn(() => false)
    render(<AdminBetaConsole lang="pt" confirmFn={confirmFn} />)
    await screen.findByTestId('trade-admin')
    fireEvent.change(screen.getByPlaceholderText('00000000-0000-0000-0000-000000000000'), { target: { value: '11111111-2222-3333-4444-555555555555' } })
    fireEvent.change(screen.getByDisplayValue(TRADE_P5_UI.pt.admin.revoked), { target: { value: 'allowed' } })
    fireEvent.click(screen.getByText(TRADE_P5_UI.pt.admin.save))
    expect(confirmFn).toHaveBeenCalledWith(TRADE_P5_UI.pt.admin.confirmAllow)
    expect(calls.some((c) => c.op === 'admin_beta_save')).toBe(false)
    confirmFn.mockReturnValue(true)
    fireEvent.click(screen.getByText(TRADE_P5_UI.pt.admin.save))
    await waitFor(() => expect(calls.find((c) => c.op === 'admin_beta_save')?.payload).toMatchObject({ userId: '11111111-2222-3333-4444-555555555555', status: 'allowed' }))
  })
  it('métricas: tabela por op e fontes que falharam', () => {
    render(<MetricsPanel lang="en" metrics={{ requests: 3, errorRate: 0.1, approvals: { last24h: 1, last7d: 2 }, byOp: { market: { count: 3, p50: 120, p95: 900, errors: 0, rateLimited: 1 } }, sourceFailures: [{ source: 'www.reddit.com:403', count: 2 }] }} />)
    expect(screen.getByTestId('trade-metrics').textContent).toContain('www.reddit.com:403 · 2')
    expect(screen.getByText('market')).toBeTruthy()
  })
  it('CSS mobile: alvos de 44 px, campos de 16 px, área segura, tudo escopado no data-vt-mobile', () => {
    expect(TRADE_MOBILE_CSS).toContain('min-height: 44px')
    expect(TRADE_MOBILE_CSS).toContain('font-size: 16px')
    expect(TRADE_MOBILE_CSS).toContain('env(safe-area-inset-bottom)')
    const selectors = TRADE_MOBILE_CSS.split('\n').filter((l) => /\{\s*$/.test(l) && !l.trim().startsWith('@media'))
    expect(selectors.every((l) => l.trim().startsWith('[data-vt-mobile]'))).toBe(true)
  })
})
