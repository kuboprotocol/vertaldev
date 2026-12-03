import { MoreLink, Section, SectionHeading } from './landingUi'

const connectorCategories = [
  { title: 'AI models', items: ['VERTAL Code AI', 'Claude', 'Gemini', 'DeepSeek'] },
  { title: 'Payments', items: ['Stripe', 'Mercado Pago', 'PayPal', 'Pix'] },
  { title: 'Databases', items: ['Supabase', 'PostgreSQL', 'Firebase', 'MongoDB'] },
  { title: 'Your own APIs', items: ['REST', 'GraphQL', 'Webhooks', 'Private APIs'] },
]

export default function ConnectorSection() {
  return (
    <Section labelledBy="connectors-title" width="wide" className="border-t border-border">
      <SectionHeading id="connectors-title" title="Connect the tools you already use.">
        Add AI models, payments, databases, and your own APIs to your app.
      </SectionHeading>

      {/* One surface, four panels divided by 1px seams. */}
      <div className="hm-panels mt-12 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 md:mt-16">
        {connectorCategories.map((category) => (
          <div key={category.title} className="p-6">
            <h3 className="text-[17px] font-medium text-foreground">{category.title}</h3>
            <ul className="mt-4 space-y-2">
              {category.items.map((item) => (
                <li key={item} className="text-[15px] text-muted-foreground" translate="no">
                  {item}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div className="mt-10 flex flex-col gap-4 sm:flex-row sm:gap-8">
        <MoreLink to="/builder">Add a connector to your app</MoreLink>
        <MoreLink to="/integracoes">See all integrations</MoreLink>
      </div>
    </Section>
  )
}
