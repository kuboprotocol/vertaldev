import { Link } from 'react-router-dom'
import { Gift } from 'lucide-react'
import { focusRing, primaryButton, surface } from '@/components/site/siteUi'
import { cn } from '@/lib/utils'

/**
 * Promotional banner on the landing page ("/") that sends visitors to the Rewards panel (/recompensas).
 * This is an internal promotion, not a third-party ad: the external ad network was removed from the site.
 * Also shown at the top of the dashboard ("/dashboard") with `embedded`, which drops the page padding
 * so the card fits the dashboard's own container.
 */
export default function RewardsBanner({ embedded = false }: { embedded?: boolean }) {
  return (
    <aside aria-labelledby="rewards-banner-title" className={embedded ? undefined : 'px-6 pt-6 md:pt-8'}>
      <div
        className={cn(
          surface.card,
          'mx-auto flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:gap-8 md:px-8',
          !embedded && 'max-w-[75rem]',
        )}
      >
        <div className="flex min-w-0 items-start gap-4">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
            <Gift className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-[0.14em] text-primary">Rewards</p>
            <h2 id="rewards-banner-title" className="mt-1 text-lg font-medium text-foreground md:text-xl">
              Earn free credits every day.
            </h2>
            <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground">
              Watch a reward video, listen to Kubo music and finish today&apos;s activities to release your credits.
            </p>
          </div>
        </div>

        <Link to="/recompensas" className={cn(primaryButton, 'shrink-0 self-start sm:self-auto', focusRing)}>
          Open Rewards
        </Link>
      </div>
    </aside>
  )
}
