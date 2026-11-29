/**
 * Landing-only, English summary of Vertal Vibe Pay. The shared `VibePayPromo`
 * (dashboard, profile, creative panel) is not changed.
 *
 * Compliance (docs/VERTAL_BANK.md §10/§12.4): never call it a bank. Accounts and
 * payments are provided by Stripe and ASAAS.
 */
import { VIBE_PAY } from '@/config/vibePay'
import { MoreLink, Section } from './landingUi'

export default function VibePaySection() {
  return (
    <Section labelledBy="vibepay-title" width="wide" className="border-t border-border">
      <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:gap-16">
        <div className="min-w-0">
          <h2 id="vibepay-title" className="text-3xl font-medium leading-[1.06] tracking-[-0.03em] text-foreground md:text-5xl">
            Get paid in one place.
          </h2>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-foreground/80">
            <span translate="no">{VIBE_PAY.name}</span> is the digital account inside Vertal Dev. In Brazil,
            receive payments by Pix, boleto, card, and payment links. With the global account, receive money from other
            countries in 16 currencies.
          </p>
          <div className="mt-8">
            <MoreLink to={VIBE_PAY.landingPath}>Learn about Vibe Pay</MoreLink>
          </div>
          <p className="mt-8 max-w-xl text-xs leading-relaxed text-muted-foreground">
            Accounts and payments are provided by Stripe and ASAAS. Vertal is not a financial institution.
          </p>
        </div>

        <div className="hm-well min-w-0 overflow-hidden p-4">
          <img
            src={VIBE_PAY.logo}
            alt={`${VIBE_PAY.name} logo`}
            width={VIBE_PAY.logoSize.width}
            height={VIBE_PAY.logoSize.height}
            loading="lazy"
            decoding="async"
            className="mx-auto w-full max-w-md rounded-md object-contain"
          />
        </div>
      </div>
    </Section>
  )
}
