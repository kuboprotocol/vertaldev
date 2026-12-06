// Conectores > Airbnb. Nada para conectar: a busca roda no Vertal Chat. Esta página explica o que acontece,
// mostra o modo (read/link) e o custo que o servidor informa, e leva ao chat com exemplos prontos.
// Só para contas que o servidor libera (VERTAL_AIRBNB_*); flag de build VITE_VERTAL_AIRBNB. Doc: docs/AIRBNB-CONECTOR.md
import { Link } from 'react-router-dom'
import { ArrowUpRight, BedDouble } from 'lucide-react'
import AppShell, { AppTopBar, PanelHeader } from '@/components/site/AppShell'
import { primaryButton, secondaryButton, surface, type as siteType } from '@/components/site/siteUi'
import { cn } from '@/lib/utils'
import { useAirbnbAccess } from '@/lib/airbnb/access'
import { AIRBNB_CHAT_ROUTE } from '@/lib/airbnb/flags'

export const AIRBNB_EXAMPLES = [
  'Find a whole place in Florianópolis for 2 adults, Dec 20 to 27, under R$600 a night, with a pool.',
  'Acha hospedagem barata em Gramado para 4 pessoas no próximo fim de semana, com estacionamento.',
  'Busca un departamento en Ciudad de México para 2 personas del 10 al 14 de enero, con wifi y espacio de trabajo.',
]

export default function ConnectorAirbnbPage() {
  const info = useAirbnbAccess()
  const topBar = <AppTopBar back={{ to: '/connectors', label: 'Connectors' }} />

  if (info.access === 'checking') {
    return (
      <AppShell topBar={topBar} width="narrow">
        <div className="py-16 text-sm text-muted-foreground" role="status">Loading…</div>
      </AppShell>
    )
  }

  if (info.access === 'hidden') {
    return (
      <AppShell topBar={topBar} width="narrow">
        <PanelHeader title="Airbnb" description="Searching Airbnb stays from Vertal Chat is not available for this account yet." />
        <Link to="/connectors" className={secondaryButton}>Back to Connectors</Link>
      </AppShell>
    )
  }

  const linkOnly = info.mode === 'link'
  const credits = info.credits ?? 0

  return (
    <AppShell topBar={topBar} width="narrow">
      <PanelHeader
        icon={
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-muted text-foreground/80">
            <BedDouble className="h-5 w-5" aria-hidden="true" />
          </span>
        }
        title="Airbnb"
        description="Ask Vertal Chat for a place to stay. It builds the Airbnb search with your dates, guests and budget."
        actions={
          <Link to={AIRBNB_CHAT_ROUTE} className={primaryButton} data-testid="airbnb-open-chat">
            Try it in Vertal Chat
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        }
      />

      <div className="space-y-6 pb-16">
        <section aria-label="Status" className={cn(surface.panel, 'divide-y divide-[color:var(--hm-hair,rgb(255_255_255/0.06))]')}>
          <div className="p-5">
            <p className="text-[15px] font-medium">
              On for your account
              <span className="ml-2 text-muted-foreground">· nothing to connect</span>
            </p>
            <p className={cn(siteType.caption, 'mt-1')} data-testid="airbnb-mode">
              {linkOnly
                ? 'Link mode. Vertal Chat prepares the search with your filters and you open it on Airbnb. No pages are read.'
                : 'Vertal Chat shows up to six stays when it can, then gives you the full search to open on Airbnb.'}
            </p>
          </div>
          <div className="p-5">
            <p className="text-[15px] font-medium">Cost</p>
            <p className={cn(siteType.caption, 'mt-1')} data-testid="airbnb-cost">
              {linkOnly || credits === 0
                ? 'Free. Your chat message counts like any other message.'
                : `${credits} credit${credits === 1 ? '' : 's'} when stays are shown in the chat. Returned if nothing shows up. A search that only gives you the link is free.`}
            </p>
          </div>
        </section>

        <section aria-labelledby="airbnb-how">
          <h2 id="airbnb-how" className={cn(siteType.heading, 'mb-3')}>How it works</h2>
          <ol className={cn(surface.panel, 'list-decimal space-y-2 p-5 pl-10 text-[15px]')}>
            <li>Say where, when, how many people, your budget and anything you need, in your own words.</li>
            <li>Vertal Chat turns it into the Airbnb search: dates, guests, price range, type of place and amenities.</li>
            <li>You see the options and open the search on Airbnb, where you check the final price and book.</li>
          </ol>
          <p className={cn(siteType.caption, 'mt-3')}>
            Vertal never signs in to Airbnb, never books for you and never shows a price Airbnb did not show.
          </p>
        </section>

        <section aria-labelledby="airbnb-examples">
          <h2 id="airbnb-examples" className={cn(siteType.heading, 'mb-3')}>Try asking</h2>
          <ul className={cn(surface.panel, 'divide-y divide-[color:var(--hm-hair,rgb(255_255_255/0.06))]')}>
            {AIRBNB_EXAMPLES.map((e) => (
              <li key={e} className="p-4 text-[15px]">{e}</li>
            ))}
          </ul>
        </section>

        <p className={siteType.caption}>
          Airbnb is a trademark of Airbnb, Inc. Vertal is not affiliated with, sponsored by or endorsed by Airbnb, Inc.
        </p>
      </div>
    </AppShell>
  )
}
