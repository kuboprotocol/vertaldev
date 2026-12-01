/**
 * Landing-only summary of the Vertal ecosystem, in English.
 * Links and colors come from `src/lib/ecosystem.ts`; the full Portuguese
 * showcase (with the iframe and MCP dialogs) stays on /ecossistema.
 */
import { ECOSYSTEM, type EcosystemProductId } from '@/lib/ecosystem'
import { ecosystemLink } from '@/components/ecosystem/EcosystemDialogs'
import { MoreLink, Section, SectionHeading } from './landingUi'

const COPY: Record<EcosystemProductId, { role: string; text: string }> = {
  'vertal-dev': {
    role: 'Create',
    text: 'Build apps, websites, games, and Web3 apps from a written description.',
  },
  'vertal-run': {
    role: 'Run',
    text: 'Run code from AI agents in isolated sandboxes, away from your own servers.',
  },
  'vertal-app': {
    role: 'Publish',
    text: 'Connect a GitHub repository. The AI finds the build settings and puts the app online, with live logs.',
  },
}

export default function EcosystemSection() {
  return (
    <Section labelledBy="ecosystem-title" width="wide" className="border-t border-border">
      <SectionHeading id="ecosystem-title" title="Create, run, and publish.">
        Three products from the same team that work together. You can also connect all three to your AI agent
        with MCP.
      </SectionHeading>

      <ul className="hm-panels mt-12 grid-cols-1 md:mt-16 md:grid-cols-3">
        {ECOSYSTEM.map((p) => {
          const copy = COPY[p.id]
          const isHere = p.id === 'vertal-dev'
          return (
            <li key={p.id} className="flex flex-col p-7">
              <p className="text-sm font-medium text-muted-foreground">{copy.role}</p>
              <h3 className="mt-1 text-2xl font-medium text-foreground" translate="no">
                {p.name}
              </h3>
              <p className="mt-3 flex-1 text-[17px] leading-relaxed text-muted-foreground">{copy.text}</p>
              <div className="mt-6">
                {isHere ? (
                  <MoreLink to="/builder">Start building</MoreLink>
                ) : (
                  <MoreLink to={ecosystemLink(p)} external>
                    Visit {p.domain}
                  </MoreLink>
                )}
              </div>
            </li>
          )
        })}
      </ul>

      <div className="mt-10">
        <MoreLink to="/ecossistema">Learn more about the ecosystem</MoreLink>
      </div>
    </Section>
  )
}
