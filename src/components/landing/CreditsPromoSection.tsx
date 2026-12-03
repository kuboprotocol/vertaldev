import { Link } from 'react-router-dom'
import { MoreLink, Section, SectionHeading, primaryButton } from './landingUi'

// Facts from src/lib/planConfig.ts (free: 5 credits on sign-up; Starter: US$4.99/month)
// and the referral rules in src/pages/AffiliateProgramPage.tsx.
export default function CreditsPromoSection() {
  return (
    <Section labelledBy="free-title" width="wide" className="border-t border-border">
      <div className="grid gap-12 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:gap-16">
        <div className="min-w-0">
          <SectionHeading id="free-title" title="Start for free.">
            You get 5 free credits when you create an account. You do not need a credit card. Paid plans start at
            US$4.99 per month.
          </SectionHeading>

          <div className="mt-10 flex flex-col items-start gap-5 sm:flex-row sm:items-center sm:gap-8">
            <Link to="/auth" className={primaryButton}>
              Create a free account
            </Link>
            <MoreLink to="/pricing">Compare plans</MoreLink>
          </div>
        </div>

        {/* Hallmark Console "reading": the offer, set large in the measured face. Same facts as the text. */}
        <div className="hm-panels min-w-0 self-start" aria-hidden>
          <div className="p-7">
            <p className="hm-measured text-6xl leading-none tracking-[-0.04em] text-foreground md:text-7xl">5</p>
            <p className="mt-3 text-[15px] text-muted-foreground">free credits when you sign up</p>
          </div>
          <div className="p-7">
            <p className="hm-measured text-3xl leading-none text-foreground">US$4.99</p>
            <p className="mt-3 text-[15px] text-muted-foreground">per month, the first paid plan</p>
          </div>
        </div>
      </div>

      <div className="mt-20">
        <h3 className="text-2xl font-medium text-foreground md:text-[28px]">Invite friends. Earn credits.</h3>
        <dl className="hm-panels mt-8 grid-cols-1 sm:grid-cols-3">
          {[
            { term: '50 credits', detail: 'For you, for each friend who signs up with your link.' },
            { term: '5% for life', detail: 'Of every payment your friends make. Use it as credits or withdraw it by Pix.' },
            { term: '5 credits a day', detail: 'For your friend, each day they log in.' },
          ].map((item) => (
            <div key={item.term} className="p-6">
              <dt className="hm-measured text-lg text-foreground">{item.term}</dt>
              <dd className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{item.detail}</dd>
            </div>
          ))}
        </dl>
        <div className="mt-8">
          <MoreLink to="/affiliate-program">Learn about referrals</MoreLink>
        </div>
      </div>
    </Section>
  )
}
