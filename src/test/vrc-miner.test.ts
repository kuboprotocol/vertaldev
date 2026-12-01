import { describe, expect, it } from 'vitest'
import { checkConversion, creditsFromVrc, dayFraction, formatVrc, minedSoFar, minerBoosts, presenceMinutes, ratePerHour, withPending, type VrcSummary } from '@/lib/vrcMiner'

const base: VrcSummary = {
  balance_vrc: 144,
  balance_credits_equivalent: 0.144,
  vrc_per_credit: 1000,
  min_credits: 5,
  conversion_enabled: false,
  today: {
    day: '2026-12-01', plan: 'free', tasks: 0, music: 0, video: 0, node: false, games: 0, presence_seconds: 0, violation: false, penalty: 0,
    base_vrc: 0, bonus: 0, multiplier: 1, raw_vrc: 0, user_cap_vrc: 300, amount_vrc: 0,
  },
  history: [],
}

describe('vrcMiner', () => {
  it('converte 1.000 VRC em 1 crédito, sem fração', () => {
    expect(creditsFromVrc(999, 1000)).toBe(0)
    expect(creditsFromVrc(1000, 1000)).toBe(1)
    expect(creditsFromVrc(5999, 1000)).toBe(5)
    expect(creditsFromVrc(-5, 1000)).toBe(0)
    expect(creditsFromVrc(10, 0)).toBe(0)
  })

  it('formata VRC como inteiro', () => {
    expect(formatVrc(1234.4)).toBe('1,234')
    expect(formatVrc(-3)).toBe('0')
  })

  it('converte segundos de permanência em minutos inteiros', () => {
    expect(presenceMinutes(179)).toBe(2)
    expect(presenceMinutes(180)).toBe(3)
    expect(presenceMinutes(-5)).toBe(0)
  })

  it('troca desligada por padrão', () => {
    expect(checkConversion(base, 5)).toEqual({ ok: false, reason: 'disabled' })
  })

  it('respeita o mínimo de 5 créditos e o saldo', () => {
    const on = { ...base, conversion_enabled: true, balance_vrc: 10_000 }
    expect(checkConversion(on, 4)).toEqual({ ok: false, reason: 'below_minimum' })
    expect(checkConversion(on, 5)).toEqual({ ok: true })
    expect(checkConversion(on, 11)).toEqual({ ok: false, reason: 'insufficient' })
    expect(checkConversion(on, 5.5)).toEqual({ ok: false, reason: 'below_minimum' })
  })

  it('soma eventos pendentes de hoje à prévia (com tetos) sem mudar o multiplicador', () => {
    const t = withPending({ ...base.today, multiplier: 2, bonus: 1 }, { music: 7, video: 1 })
    expect(t.music).toBe(7)
    expect(t.video).toBe(1)
    expect(t.pending).toBe(8)
    expect(t.base_vrc).toBe(6) // 5 músicas (teto) + 1 vídeo
    expect(t.amount_vrc).toBe(12)
  })

  it('respeita o teto diário do plano na prévia', () => {
    const t = withPending({ ...base.today, multiplier: 100, user_cap_vrc: 300 }, { music: 5, video: 10 })
    expect(t.amount_vrc).toBe(300)
  })

  it('sem pendentes, mantém o dia como veio do servidor', () => {
    const t = withPending({ ...base.today, base_vrc: 3, amount_vrc: 6, multiplier: 2 }, { music: 0, video: 0 })
    expect(t.amount_vrc).toBe(6)
    expect(t.pending).toBe(0)
  })

  it('contador ao vivo: fração do dia em São Paulo e VRC/h', () => {
    // 15:00 UTC = 12:00 em São Paulo (UTC-3)
    expect(dayFraction(new Date('2026-12-01T15:00:00.000Z'))).toBeCloseTo(0.5, 5)
    expect(minedSoFar(24, 0.5)).toBe(12)
    expect(minedSoFar(0, 0.9)).toBe(0)
    expect(ratePerHour(48)).toBe(2)
  })

  it('lista os impulsos do dia com progresso', () => {
    const boosts = minerBoosts({ ...base.today, music: 3, video: 12, presence_seconds: 200, node: true })
    const by = Object.fromEntries(boosts.map((b) => [b.id, b]))
    expect(by.music.done).toBe(3)
    expect(by.video.done).toBe(10)
    expect(by.presence.active).toBe(true)
    expect(by.node.active).toBe(true)
    expect(by.task.active).toBe(false)
  })
})
