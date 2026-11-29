import { MoreLink, Section, SectionHeading } from './landingUi'

const DomainSection = () => {
  return (
    <Section labelledBy="domain-title" width="wide" className="border-t border-border">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14">
        <SectionHeading id="domain-title" title="Use your own domain.">
          Buy a new domain or transfer a domain you already own. Then connect it to your app.
        </SectionHeading>

        <div className="hm-panels grid-cols-1 self-start sm:grid-cols-2">
          <div className="p-6">
            <MoreLink to="https://www.ionos.com/domains/domain-checker" external>
              Check if a domain is available
            </MoreLink>
          </div>
          <div className="p-6">
            <MoreLink to="https://www.ionos.com/domains/domain-transfer" external>
              Transfer a domain
            </MoreLink>
          </div>
          <p className="p-6 text-sm text-muted-foreground sm:col-span-2">
            Domains are provided by our partner{' '}
            <a
              href="https://www.ionos.com"
              target="_blank"
              rel="noopener noreferrer"
              translate="no"
              className="underline underline-offset-4 hover:text-foreground"
            >
              IONOS
            </a>
            . The links open in a new tab.
          </p>
        </div>
      </div>
    </Section>
  )
}

export default DomainSection
