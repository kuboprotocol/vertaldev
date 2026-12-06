import { useCallback, useEffect, useState } from 'react'
import { Gamepad2, Loader2, RefreshCw, Check, Clock, Undo2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  fetchGameOffers,
  fetchGamesSummary,
  formatMultiplier,
  gameMultiplier,
  openGameUrl,
  STATUS_LABEL,
  type GameHistoryStatus,
  type GameOffer,
  type GamesSummary,
} from '@/lib/gamesOfferwall'
import { cn } from '@/lib/utils'

const STATUS_ICON: Record<GameHistoryStatus, typeof Check> = {
  pending: Clock,
  verified: Check,
  reversed: Undo2,
}

const DEVICE_LABEL: Record<string, string> = {
  android: 'Android',
  iphone: 'iPhone',
  ipad: 'iPad',
  macos: 'Mac',
  windows: 'Windows',
  desktop: 'Computer',
}

/**
 * Games (Vertal's own section): play a game, and once the game confirms you reached the goal,
 * your Miner gets +1x for the day, up to 10x. Shown only with VITE_GAMES_OFFERWALL_ENABLED.
 * Offers come sanitized from the server; nothing here names the partner.
 */
export default function GamesCard() {
  const [offers, setOffers] = useState<GameOffer[]>([])
  const [summary, setSummary] = useState<GamesSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [opening, setOpening] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const [o, s] = await Promise.allSettled([fetchGameOffers(), fetchGamesSummary()])
    if (o.status === 'fulfilled') setOffers(o.value)
    if (s.status === 'fulfilled') setSummary(s.value)
    setFailed(o.status === 'rejected')
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const onPlay = async (offer: GameOffer) => {
    // Open the tab inside the click so the browser does not block it, then send it to the game.
    const tab = window.open('about:blank', '_blank')
    setOpening(offer.id)
    try {
      const url = await openGameUrl(offer.id)
      if (tab) {
        tab.opener = null
        tab.location.href = url
      } else {
        window.location.assign(url)
      }
      toast.success('Game opened', {
        description: 'Your boost starts once the game confirms you reached the goal. This can take a few minutes, sometimes longer.',
      })
      void fetchGamesSummary().then(setSummary).catch(() => undefined)
    } catch {
      tab?.close()
      toast.error('We could not open this game right now. Please try again in a moment.')
    } finally {
      setOpening(null)
    }
  }

  const verified = summary?.verified_today ?? 0
  const perPlay = summary?.per_play ?? 1
  const max = summary?.max_multiplier ?? 10
  // The server says whether games boost the Miner yet (vrc_rules game.enabled).
  const multiplier = summary?.enabled ? gameMultiplier(verified, perPlay, max) : 0

  return (
    <Card className="rounded-2xl border-white/[0.06] bg-card/50">
      <CardHeader className="pb-3">
        <div className="flex items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-sm font-medium">
            <Gamepad2 className="h-4 w-4 text-primary" aria-hidden />
            Games
          </CardTitle>
          <Button size="sm" variant="ghost" onClick={() => void load()} aria-label="Refresh games" disabled={loading}>
            <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} aria-hidden />
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Play a game and reach its goal. Each verified game adds +{perPlay}x to today's Miner, up to {max}x.
          The boost applies to what you mine from tasks, songs and videos.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
            <p className="text-xs text-muted-foreground">Verified games today</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{verified}</p>
          </div>
          <div className="rounded-xl border border-primary/25 bg-primary/[0.06] p-3">
            <p className="text-xs text-muted-foreground">Games boost</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">
              {formatMultiplier(multiplier)}
              <span className="ml-1 text-xs font-normal text-muted-foreground">of {formatMultiplier(max)}</span>
            </p>
          </div>
        </div>

        {loading && offers.length === 0 ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-primary" aria-label="Loading games" />
          </div>
        ) : failed && offers.length === 0 ? (
          <p className="text-sm text-muted-foreground">Games are not available right now. Please check back later.</p>
        ) : offers.length === 0 ? (
          <p className="text-sm text-muted-foreground">No games are available on this device right now.</p>
        ) : (
          <ul className="space-y-2" aria-label="Available games">
            {offers.map((offer) => (
              <li key={offer.id} className="flex items-start gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                {offer.image ? (
                  <img src={offer.image} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-12 w-12 shrink-0 rounded-lg object-cover" />
                ) : (
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-white/[0.04]">
                    <Gamepad2 className="h-5 w-5 text-muted-foreground" aria-hidden />
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-foreground">{offer.name}</p>
                  {offer.requirements && <p className="mt-0.5 text-xs text-muted-foreground">Goal: {offer.requirements}</p>}
                  {offer.devices.length > 0 && (
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {offer.devices.map((d) => DEVICE_LABEL[d] ?? d).join(', ')}
                    </p>
                  )}
                </div>
                <Button size="sm" onClick={() => void onPlay(offer)} disabled={opening !== null}>
                  {opening === offer.id ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : 'Play'}
                </Button>
              </li>
            ))}
          </ul>
        )}

        {summary && summary.history.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">Your games</p>
            <ul className="space-y-1.5">
              {summary.history.slice(0, 10).map((h, i) => {
                const Icon = STATUS_ICON[h.status]
                return (
                  <li key={`${h.status}-${h.at}-${i}`} className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate text-foreground">{h.name}</span>
                    <span
                      className={cn(
                        'flex shrink-0 items-center gap-1',
                        h.status === 'verified' && 'text-primary',
                        h.status === 'reversed' && 'text-destructive',
                        h.status === 'pending' && 'text-muted-foreground',
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden />
                      {STATUS_LABEL[h.status]}
                    </span>
                  </li>
                )
              })}
            </ul>
          </div>
        )}

        <p className="text-[11px] text-muted-foreground">
          A game counts only after it confirms you reached its goal. Opening or installing a game does not count.
          If a game cancels a result, its boost is removed.
        </p>
      </CardContent>
    </Card>
  )
}
