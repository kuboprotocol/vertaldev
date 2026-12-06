// Games card on /recompensas (white label). The game list comes from the edge function
// games-offerwall-offers (already sanitized: no partner name, no partner links); the customer's
// own numbers come from public.games_offerwall_my_summary (migration 20261206200000).
// A game only counts after the partner's server-to-server postback; clicks never count.
import { supabase } from '@/integrations/supabase/client'

/** UI flag. Off by default: the card, the Miner "Games" row and the admin view stay hidden. */
export const GAMES_OFFERWALL_UI_ENABLED = String(import.meta.env.VITE_GAMES_OFFERWALL_ENABLED ?? '').toLowerCase() === 'true'

export interface GameOffer {
  id: string
  name: string
  description: string
  requirements: string
  image: string | null
  devices: string[]
  multiStep: boolean
  featured: boolean
}

export type GameHistoryStatus = 'pending' | 'verified' | 'reversed'

export interface GameHistoryItem {
  name: string
  status: GameHistoryStatus
  at: string
  day: string
}

export interface GamesSummary {
  enabled: boolean
  day: string
  verified_today: number
  per_play: number
  max_multiplier: number
  game_multiplier: number
  history: GameHistoryItem[]
}

/** Game part of the Miner multiplier: +perPlay per verified game, at most max. */
export function gameMultiplier(verifiedGames: number, perPlay = 1, max = 10): number {
  const n = Math.max(0, Math.floor(Number.isFinite(verifiedGames) ? verifiedGames : 0))
  if (perPlay <= 0 || max <= 0) return 0
  return Math.min(n * perPlay, max)
}

/** "3x" (or "0x"). Whole numbers only. */
export function formatMultiplier(x: number): string {
  return `${Math.max(0, Math.round(Number.isFinite(x) ? x : 0))}x`
}

export const STATUS_LABEL: Record<GameHistoryStatus, string> = {
  pending: 'Waiting for confirmation',
  verified: 'Verified',
  reversed: 'Reversed',
}

/** Normalizes the server answer; unknown statuses are dropped. */
export function normalizeSummary(raw: unknown): GamesSummary | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const num = (v: unknown, d = 0) => {
    const n = Number(v)
    return Number.isFinite(n) && v !== null && v !== '' ? n : d
  }
  const history = Array.isArray(r.history) ? (r.history as Record<string, unknown>[]) : []
  return {
    enabled: r.enabled === true,
    day: String(r.day ?? ''),
    verified_today: num(r.verified_today),
    per_play: num(r.per_play, 1),
    max_multiplier: num(r.max_multiplier, 10),
    game_multiplier: num(r.game_multiplier),
    history: history
      .filter((h) => h && (h.status === 'pending' || h.status === 'verified' || h.status === 'reversed'))
      .map((h) => ({
        name: String(h.name ?? '').slice(0, 120) || 'Game',
        status: h.status as GameHistoryStatus,
        at: String(h.at ?? ''),
        day: String(h.day ?? ''),
      })),
  }
}

type RpcResult = { data: unknown; error: { message: string } | null }
const rpc = (name: string, args?: Record<string, unknown>) =>
  (supabase as unknown as { rpc: (n: string, a?: Record<string, unknown>) => Promise<RpcResult> }).rpc(name, args)

export async function fetchGamesSummary(): Promise<GamesSummary | null> {
  const { data, error } = await rpc('games_offerwall_my_summary', { _tz: 'America/Sao_Paulo' })
  if (error) throw new Error(error.message)
  return normalizeSummary(data)
}

export async function fetchGameOffers(): Promise<GameOffer[]> {
  const { data, error } = await supabase.functions.invoke('games-offerwall-offers', { body: { action: 'list' } })
  if (error) throw new Error(error.message)
  const offers = (data as { offers?: GameOffer[] } | null)?.offers
  return Array.isArray(offers) ? offers : []
}

/** Asks the server for this user's tracked link to the game. */
export async function openGameUrl(offerId: string): Promise<string> {
  const { data, error } = await supabase.functions.invoke('games-offerwall-offers', { body: { action: 'click', offerId } })
  if (error) throw new Error(error.message)
  const url = (data as { url?: string } | null)?.url
  if (!url || !/^https:\/\//.test(url)) throw new Error('unavailable')
  return url
}
