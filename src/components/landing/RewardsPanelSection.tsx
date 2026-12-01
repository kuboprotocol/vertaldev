import { Link } from 'react-router-dom'
import { Download, Gift, ListChecks, Music, PlayCircle, Wifi } from 'lucide-react'
import { Section, SectionHeading, focusRing, primaryButton, secondaryButton, surface } from '@/components/site/siteUi'
import { cn } from '@/lib/utils'

// The four activities of the Rewards panel (/recompensas). Same facts as RewardsPage.tsx and
// DailyChecklistCard.tsx: the daily credits release only after the required activities are done.
const ACTIVITIES = [
  {
    icon: PlayCircle,
    step: '01',
    title: 'Watch a reward video',
    detail: 'Watch a short video and the credits go to your balance.',
  },
  {
    icon: Music,
    step: '02',
    title: 'Listen to Kubo music',
    detail: 'Play the Kubo tracks on Spotify to earn your daily credits.',
  },
  {
    icon: ListChecks,
    step: '03',
    title: 'Finish today\'s checklist',
    detail: 'Complete the required activities of the day to release all of the credits.',
  },
  {
    icon: Wifi,
    step: '04',
    title: 'Turn on Vertal Node',
    detail: 'Share the internet you do not use and earn extra credits. Optional, on desktop and Android.',
  },
] as const

/**
 * Landing section right after the hero: the Rewards panel in brief, with a call to action.
 * The interactive panel needs a signed-in account and loads video and music SDKs,
 * so the landing only shows what it offers and opens /recompensas.
 */
export default function RewardsPanelSection() {
  return (
    <Section labelledBy="rewards-panel-title" width="wide" className="border-t border-border">
      <div className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16">
        <div className="min-w-0">
          <SectionHeading id="rewards-panel-title" title="Earn credits with Rewards.">
            Do a few activities every day, turn on Vertal Node if you want, and watch your credits grow.
          </SectionHeading>

          <div className="mt-10 flex flex-col items-start gap-5 sm:flex-row sm:items-center sm:gap-6">
            <Link to="/recompensas" className={cn(primaryButton, focusRing)}>
              <Gift className="h-4 w-4" aria-hidden />
              Open Rewards
            </Link>
            <Link to="/auth" className={cn(secondaryButton, focusRing)}>
              Sign in to start
            </Link>
          </div>

          {/* Vertal Node: a clear, separate call to action for the optional bonus */}
          <div className={cn(surface.card, 'mt-10 flex items-start gap-4 p-5')}>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
              <Download className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-[15px] font-medium text-foreground">Vertal Node: optional bonus</p>
              <p className="mt-1 text-[14px] leading-relaxed text-muted-foreground">
                Install the Vertal Node app on your computer or Android phone, accept the terms once, and it earns
                credits in the background.
              </p>
              <Link
                to="/recompensas"
                className={cn('mt-3 inline-flex text-[14px] font-medium text-primary underline-offset-4 hover:underline rounded-sm', focusRing)}
              >
                Activate Vertal Node in Rewards
              </Link>
            </div>
          </div>
        </div>

        <ol className="grid gap-4 sm:grid-cols-2" aria-label="Rewards activities">
          {ACTIVITIES.map(({ icon: Icon, step, title, detail }) => (
            <li key={step} className={cn(surface.cardInteractive, 'relative flex flex-col gap-4 p-6')}>
              <div className="flex items-center justify-between">
                <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-primary/15 text-primary">
                  <Icon className="h-5 w-5" aria-hidden />
                </span>
                <span className="hm-measured text-sm text-muted-foreground">{step}</span>
              </div>
              <div>
                <h3 className="text-[17px] font-medium text-foreground">{title}</h3>
                <p className="mt-2 text-[14px] leading-relaxed text-muted-foreground">{detail}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </Section>
  )
}
