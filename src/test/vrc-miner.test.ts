import { describe, expect, it } from 'vitest'
import { checkConversion, creditsFromVrc, formatVrc, presenceMinutes, type VrcSummary } from '@/lib/vrcMiner'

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
})
