// Vertal Trade AI · Fase 4 (front): textos nos 3 idiomas, abas antigas intactas e as novas só com flag do servidor,
// Trade Chat só cria proposta depois do clique de confirmação (pelo op "propose" de sempre), histórico verificável
// mostra a integridade e exporta CSV seguro.
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

const calls: Array<{ op: string; payload: unknown }> = []
vi.mock('@/lib/vertalTrade/client', async (orig) => {
  const real = await orig<typeof import('@/lib/vertalTrade/client')>()
  return {
    ...real,
    callTrade: vi.fn(async (op: string, payload: unknown) => {
      calls.push({ op, payload })
      if (op === 'chat_intent') return { ok: true, status: 200, data: { intent: { chain: 'solana-devnet', side: 'buy', asset: 'USDC', amount: '0.1', slippageBps: 50 }, summary: 'Comprar USDC pagando 0.1 SOL na solana-devnet', source: 'ai', model: 'Vertal Livre', proposalCreated: false } }
      if (op === 'propose') return { ok: true, status: 200, data: { proposal: { id: 'tp_1', state: 'awaiting_approval' } } }
      if (op === 'track_record') return { ok: true, status: 200, data: { rows: [{ seq: 1, kind: 'paper_fill', ref_id: 'pf_1', at: '2026-12-09T12:00:00Z', payload: { label: 'simulado', side: 'buy', asset: 'SOL', notionalUsd: 50 }, prev_hash: '0'.repeat(64), hash: 'a'.repeat(64) }], verify: { ok: true, checked: 1, brokenAt: null, head: 'a'.repeat(64) }, stats: { paper: { fills: 1, closedTrades: 0, realizedPnlUsd: 0, wins: 0, feesUsd: 0.05, gasUsd: 0 }, testnet: { trades: 0, confirmed: 0, failed: 0 } } } }
      return { ok: false, status: 404, error: 'feature_disabled' }
    }),
  }
})

import { TRADE_P4_UI } from '@/lib/vertalTrade/i18nPhase4'
import { p4TabOn, tabFromSearch, TRADE_P3_TABS, TRADE_P4_TABS, TRADE_TABS } from '@/lib/vertalTrade/config'
import { toCsv } from '@/lib/vertalTrade/csv'
import { TRACK_COLUMNS, TrackRecordTab, TradeChatAi } from '@/components/vertal-trade/Phase4Panels'

const keysOf = (o: unknown, p = ''): string[] =>
  o && typeof o === 'object' ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => (v && typeof v === 'object' ? keysOf(v, `${p}${k}.`) : [`${p}${k}`])) : []

beforeEach(() => { calls.length = 0 })

describe('Fase 4 · front', () => {
  it('pt/en/es com as mesmas chaves', () => {
    const pt = keysOf(TRADE_P4_UI.pt).sort()
    expect(keysOf(TRADE_P4_UI.en).sort()).toEqual(pt)
    expect(keysOf(TRADE_P4_UI.es).sort()).toEqual(pt)
  })
  it('abas antigas iguais; novas só com flag do servidor', () => {
    expect(TRADE_TABS).toEqual(['wallet', 'dashboard', 'chat', 'agents', 'approvals', 'history', 'fees', 'networks', 'security'])
    expect(TRADE_P3_TABS.map((x) => x.tab)).toEqual(['paper', 'lab', 'portfolio', 'alerts', 'monitor'])
    expect(TRADE_P4_TABS.map((x) => x.tab)).toEqual(['robust', 'intel', 'record'])
    expect(tabFromSearch('?tab=record')).toBe('record')
    expect(p4TabOn('intel', null)).toBe(false)
    expect(p4TabOn('intel', { sentiment: true })).toBe(true)
    expect(p4TabOn('robust', { sentiment: true })).toBe(false)
    expect(p4TabOn('record', { trackRecord: false })).toBe(false)
  })
  it('Trade Chat: entender NÃO cria proposta; só o clique em "Criar proposta" chama propose', async () => {
    const onProposal = vi.fn()
    render(<TradeChatAi lang="pt" onProposal={onProposal} />)
    fireEvent.change(screen.getByLabelText('Trade Chat'), { target: { value: 'compra USDC com 0,1 SOL na devnet' } })
    fireEvent.click(screen.getByText(TRADE_P4_UI.pt.chat.understand))
    await screen.findByTestId('chat-draft')
    expect(calls.map((c) => c.op)).toEqual(['chat_intent'])
    expect(onProposal).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText(TRADE_P4_UI.pt.chat.confirm))
    await waitFor(() => expect(onProposal).toHaveBeenCalledWith({ id: 'tp_1', state: 'awaiting_approval' }))
    const p = calls.find((c) => c.op === 'propose')?.payload as Record<string, unknown>
    expect(p).toMatchObject({ chain: 'solana-devnet', asset: 'USDC', amount: '0.1' })
    expect(String(p.idempotencyKey)).toMatch(/^vt-/)
    expect(calls.some((c) => /approve|report|sign/.test(c.op))).toBe(false)
  })
  it('Histórico verificável: integridade visível e CSV com hash', async () => {
    render(<TrackRecordTab lang="en" />)
    await screen.findByTestId('record-verify')
    expect(screen.getByText(TRADE_P4_UI.en.record.verify)).toBeTruthy()
    const csv = toCsv([{ seq: 1, kind: 'paper_fill', ref_id: '=cmd', at: 't', payload: { label: 'simulado', side: 'buy', asset: 'SOL', notionalUsd: 50 }, prev_hash: '0', hash: 'h' }], TRACK_COLUMNS)
    expect(csv.split('\r\n')[0]).toContain('prev_hash,hash')
    expect(csv).toContain("'=cmd")
  })
})
