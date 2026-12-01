// Painel Miner (VRC): o simulador soma os vídeos pendentes de hoje e mostra a mineração ativa.
import { describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

const summary = {
  balance_vrc: 0,
  balance_credits_equivalent: 0,
  vrc_per_credit: 1000,
  min_credits: 5,
  conversion_enabled: false,
  today: {
    day: '2026-12-01', plan: 'free', tasks: 0, music: 0, video: 0, node: false, games: 0,
    presence_seconds: 480, violation: false, penalty: 0, base_vrc: 0, bonus: 1, multiplier: 2,
    raw_vrc: 0, user_cap_vrc: 300, amount_vrc: 0,
  },
  history: [],
}

vi.mock('@/integrations/supabase/client', () => {
  const pendingRows = { data: [{ source: 'rewarded_video' }, { source: 'kubo_music' }], error: null }
  const chain: Record<string, unknown> = {}
  for (const k of ['select', 'eq']) chain[k] = () => chain
  chain.then = (res: (v: unknown) => unknown) => Promise.resolve(pendingRows).then(res)
  return {
    supabase: {
      rpc: () => Promise.resolve({ data: summary, error: null }),
      from: () => chain,
    },
  }
})

import VrcMinerCard from '@/components/shortlinks/VrcMinerCard'

describe('VrcMinerCard (simulador ao vivo)', () => {
  it('conta as atividades pendentes de hoje e mostra o minerador ativo', async () => {
    render(<VrcMinerCard />)
    expect(await screen.findByText('Mining')).toBeTruthy()
    // 1 vídeo + 1 música pendentes = base 2, multiplicador x2 => 4 VRC no dia
    expect(screen.getByText('4 / 300')).toBeTruthy()
    expect(screen.getByText(/2 activities are waiting/)).toBeTruthy()
    expect(screen.getByText('Reward videos')).toBeTruthy()
  })
})
