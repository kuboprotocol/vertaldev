/**
 * Public /affiliate-program for logged-out visitors. ProtectedRoute shows this
 * instead of redirecting to /auth, so the link can be shared. English only
 * (site-copy.test.ts). Facts match the live program (Afiliados v2).
 */
import { Link } from 'react-router-dom'
import SitePage from '@/components/site/SitePage'
import { PageHeader, Reveal, SectionHeading, primaryButton, secondaryButton, surface } from '@/components/site/siteUi'
import { cn } from '@/lib/utils'

const STEPS = [
  {
    title: 'Create your free account',
    body: 'Sign up on Vertal Dev. Your account gets one personal invite link that works across vertal.dev, gitmoon.dev, vertal.app and vertalrun.com.',
  },
  {
    title: 'Share your link',
    body: 'Send it to friends, post it, or add our widget to your blog or website. We remember the first link a person used for 90 days.',
  },
  {
    title: 'Earn while they pay',
    body: 'You get 5% of everything the people you invite pay, for as long as they keep paying. Plus 50 credits for each sign-up.',
  },
]

const FACTS = [
  ['Commission', '5% of every payment, recurring'],
  ['Sign-up bonus', '50 credits per new account'],
  ['Cookie window', '90 days, first link wins'],
  ['Payouts in Brazil', 'Stripe, minimum R$ 50, after a 30-day hold'],
  ['Outside Brazil', 'Paid as Vertal Dev credits'],
  ['Security', 'Two-step sign-in with an authenticator app is required before payouts'],
]

export default function AffiliatePublicLanding() {
  const next = encodeURIComponent('/affiliate-program')
  return (
    <SitePage>
      <PageHeader
        title="Affiliate program"
        actions={
          <div className="flex flex-wrap gap-3">
            <Link to={`/auth?mode=signup&redirect=${next}`} className={primaryButton} data-testid="affiliate-public-signup">
              Join for free
            </Link>
            <Link to={`/auth?redirect=${next}`} className={secondaryButton}>
              Sign in
            </Link>
          </div>
        }
      >
        Invite people to Vertal Dev and earn 5% of what they pay, every month they stay.
      </PageHeader>

      <section aria-labelledby="aff-how" className="px-6 py-16">
        <div className="mx-auto max-w-6xl">
          <SectionHeading id="aff-how" title="How it works" />
          <div className="mt-10 grid gap-4 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <Reveal key={s.title} className={cn(surface.card, 'p-6')}>
                <p className="text-sm text-muted-foreground">Step {i + 1}</p>
                <h3 className="mt-2 text-lg font-semibold">{s.title}</h3>
                <p className="mt-2 text-muted-foreground">{s.body}</p>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="aff-terms" className="border-t border-white/[0.06] px-6 py-16">
        <div className="mx-auto max-w-6xl">
          <SectionHeading id="aff-terms" title="The terms in short" />
          <Reveal className={cn(surface.card, 'mt-10 p-0')}>
            <dl className="divide-y divide-white/[0.06]">
              {FACTS.map(([k, v]) => (
                <div key={k} className="grid gap-1 p-4 sm:grid-cols-[220px_1fr]">
                  <dt className="font-medium">{k}</dt>
                  <dd className="text-muted-foreground">{v}</dd>
                </div>
              ))}
            </dl>
          </Reveal>
          <p className="mt-6 text-sm text-muted-foreground">
            Commission stops when the customer cancels. Refunds and chargebacks are deducted. You cannot refer yourself.
          </p>
        </div>
      </section>
    </SitePage>
  )
}
