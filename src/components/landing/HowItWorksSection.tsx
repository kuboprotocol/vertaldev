import { Section, SectionHeading } from './landingUi'

const steps = [
  {
    number: '1',
    title: 'Describe your idea',
    description: 'Write what the app should do. You can add colors, pages, or a screenshot as a reference.',
  },
  {
    number: '2',
    title: 'Make changes in a chat',
    description: 'Ask for changes in plain words. For example: add a page, change a color, or move a button.',
  },
  {
    number: '3',
    title: 'Publish',
    description: 'Publish with one click. You get a link to share. You can also use your own domain or export the code.',
  },
]

export default function HowItWorksSection() {
  return (
    <Section labelledBy="how-title" width="wide">
      <div className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14">
        <SectionHeading id="how-title" title="From idea to app in three steps.">
          You talk to the AI the way you would talk to a developer.
        </SectionHeading>

        {/* Hallmark Console "trail": each step is a row on one spine. */}
        <ol className="hm-trail space-y-8">
          {steps.map((step) => (
            <li key={step.number}>
              <span
                aria-hidden
                className="hm-measured absolute left-0 top-0 inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--color-rule-2)] bg-card text-sm text-[var(--color-cool)]"
              >
                {step.number}
              </span>
              <h3 className="text-xl font-medium text-foreground">{step.title}</h3>
              <p className="mt-2 max-w-[52ch] text-[17px] leading-relaxed text-muted-foreground">{step.description}</p>
            </li>
          ))}
        </ol>
      </div>
    </Section>
  )
}
