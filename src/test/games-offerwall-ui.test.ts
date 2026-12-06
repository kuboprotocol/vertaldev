import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { formatMultiplier, gameMultiplier, GAMES_OFFERWALL_UI_ENABLED, normalizeSummary } from '@/lib/gamesOfferwall'
import { minerBoosts, type VrcToday } from '@/lib/vrcMiner'

const ROOT = join(__dirname, '..')

const today: VrcToday = {
  day: '2026-12-06', plan: 'free', tasks: 1, music: 5, video: 3, node: false, games: 4, presence_seconds: 0, violation: false, penalty: 0,
  base_vrc: 9, bonus: 4, multiplier: 5, raw_vrc: 45, user_cap_vrc: 300, amount_vrc: 45,
}

describe('games card helpers', () => {
  it('is off unless VITE_GAMES_OFFERWALL_ENABLED is "true"', () => {
    expect(GAMES_OFFERWALL_UI_ENABLED).toBe(false)
  })

  it('computes the games multiplier 1x to 10x', () => {
    expect(gameMultiplier(0)).toBe(0)
    expect(gameMultiplier(1)).toBe(1)
    expect(gameMultiplier(7)).toBe(7)
    expect(gameMultiplier(12)).toBe(10)
    expect(formatMultiplier(3)).toBe('3x')
  })

  it('normalizes the server summary and drops unknown statuses', () => {
    const s = normalizeSummary({
      enabled: true, day: '2026-12-06', verified_today: 2, per_play: 1, max_multiplier: 10, game_multiplier: 2,
      history: [
        { name: 'Sea Battle', status: 'verified', at: '2026-12-06T12:00:00Z', day: '2026-12-06' },
        { name: 'Farm', status: 'pending', at: '2026-12-06T11:00:00Z', day: '2026-12-06' },
        { name: 'Bad', status: 'weird', at: '', day: '' },
      ],
    })
    expect(s?.verified_today).toBe(2)
    expect(s?.history.map((h) => h.status)).toEqual(['verified', 'pending'])
    expect(normalizeSummary(null)).toBeNull()
  })
})

describe('Miner boosts with games', () => {
  it('keeps the usual list when games are off (default)', () => {
    const ids = minerBoosts(today).map((b) => b.id)
    expect(ids).toEqual(['task', 'music', 'video', 'presence', 'node'])
  })

  it('adds a Games row when the flag is on', () => {
    const boosts = minerBoosts(today, { games: true })
    const games = boosts.find((b) => b.id === 'game')
    expect(games).toMatchObject({ label: 'Games', done: 4, goal: 10, active: true })
    expect(minerBoosts({ ...today, games: 30 }, { games: true }).find((b) => b.id === 'game')?.done).toBe(10)
  })
})

/** Visible strings only (JSX text and string literals with spaces), comments removed. */
function visibleText(file: string): string {
  const src = readFileSync(join(ROOT, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
  const jsxText = [...src.matchAll(/>([^<>{}]+)</g)].map((m) => m[1])
  const strings = [...src.matchAll(/(['"`])((?:(?!\1)[^\\\n]|\\.)*)\1/g)].map((m) => m[2]).filter((s) => /\s/.test(s))
  return [...jsxText, ...strings].join('\n')
}

describe('no network branding on customer pages', () => {
  const CUSTOMER_FILES = ['components/shortlinks/GamesCard.tsx', 'pages/RewardsPage.tsx', 'lib/gamesOfferwall.ts', 'lib/vrcMiner.ts']
  for (const file of CUSTOMER_FILES) {
    it(`${file} never names the network`, () => {
      expect(visibleText(file)).not.toMatch(/offerwall|offer wall|lootably|adgem|zerads|powered by/i)
    })
  }

  it('the customer card has no iframe of the network wall', () => {
    const src = readFileSync(join(ROOT, 'components/shortlinks/GamesCard.tsx'), 'utf8')
    expect(src).not.toMatch(/<iframe/i)
    expect(src).not.toMatch(/offerwall\.gg/i)
  })
})
