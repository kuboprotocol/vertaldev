/**
 * Vertal design system, shared by the landing page ("/"), the public pages and
 * the logged-in panels. Since the Hallmark redesign it wears the Console theme
 * from Hallmark (https://github.com/Nutlope/hallmark, MIT): a graphite ground in
 * three steps, hairline panels, Host Grotesk for reading, a mono face only for
 * measured values, and the Vertal amber as the one signal.
 *
 * Visual rules (Hallmark floor, see docs/VERTAL-HALLMARK-DESIGN.md)
 * - Colours and fonts come from tokens in src/styles/hallmark-site.css, scoped to
 *   the .vtl-hm root class. The Builder / Vibe Code screens never get that class.
 * - Heads: Host Grotesk 500, tight, sentence case. Body 16-17px.
 * - No eyebrow labels, no tracked capitals, no coloured word inside a heading,
 *   no decorative dots, no purple-to-blue gradients, no card inside a card.
 * - Surfaces: 1px rules, radius 10px on panels and 6px on controls. No glow,
 *   no shadow, no blur.
 * - Motion: none on scroll. Colour changes only, never `transition: all`.
 *
 * Copy rules
 * - English only, short plain sentences, no idioms or slang, so browser
 *   translation works well for every visitor.
 * - Same word for the same thing everywhere: "app", "credits", "plan",
 *   "connector", "publish".
 * - No numbers, logos or quotes that the product cannot back up.
 * - No hype words (unleash, seamless, supercharge, elevate, empower), no
 *   em-dash chains, no emoji in UI text.
 */
import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { cn } from '@/lib/utils'
import '@/styles/hallmark-site.css'

/* ------------------------------------------------------------------ tokens */

/** Body face of the design system (Host Grotesk, from the Hallmark Console theme). */
export const SITE_FONT: CSSProperties = {
  // Outside the .vtl-hm scope (core app screens) the old system stack applies.
  fontFamily:
    'var(--font-body, -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Inter", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif)',
}

/**
 * Root classes of every page in the design system. `vtl-hm` turns on the
 * Hallmark tokens (scoped, so the app outside the site keeps its own look).
 */
export const siteRoot = 'vtl-hm bg-background text-foreground antialiased'

/**
 * Root classes for core product screens that use the site helpers but keep
 * their own look (Vertal Chat creative panel, VERTAL Code AI). No Hallmark
 * tokens: the redesign does not touch the core builder/chat UI.
 */
export const siteRootApp =
  'bg-background text-foreground antialiased [&_:is(h1,h2,h3,h4,h5,h6)]:[font-family:inherit]'

/** Type scale. Use these class strings instead of ad-hoc sizes. */
export const type = {
  /** Page title on public pages. */
  display: 'text-4xl font-medium leading-[1.04] tracking-[-0.03em] md:text-6xl',
  /** Section title. */
  title: 'text-3xl font-medium leading-[1.06] tracking-[-0.03em] md:text-5xl',
  /** Card or panel heading. */
  heading: 'text-xl font-medium tracking-[-0.01em]',
  /** Lead paragraph under a title. */
  lead: 'text-lg leading-relaxed text-foreground/80 md:text-xl',
  /** Body text on public pages. */
  body: 'text-[17px] leading-relaxed text-muted-foreground',
  /** Small print, captions, notes. */
  caption: 'text-[13px] leading-normal text-muted-foreground',
  /** Label: body face, a step smaller, sentence case, untracked (never above a heading). */
  label: 'text-sm font-medium text-muted-foreground',
  /** @deprecated Hallmark floor: no eyebrows. Kept so old imports compile; renders as a plain label. */
  eyebrow: 'text-sm font-medium text-muted-foreground',
  /** A value an instrument wrote: price, count, id, step number. */
  measured: 'hm-measured',
} as const

/** Spacing scale for page sections and containers. */
export const space = {
  section: 'px-6 py-20 md:py-28',
  sectionTight: 'px-6 py-12 md:py-16',
  container: 'mx-auto max-w-5xl',
  containerWide: 'mx-auto max-w-6xl',
  containerText: 'mx-auto max-w-3xl',
} as const

/** Radius scale. */
export const radius = {
  card: 'rounded-[10px]',
  panel: 'rounded-[10px]',
  control: 'rounded-md',
} as const

/*
 * Surfaces read Hallmark variables set by .vtl-hm (src/styles/hallmark-site.css).
 * Outside that scope (core screens using siteRootApp) each falls back to the
 * pre-Hallmark value, so those screens look exactly as before.
 */
const HAIR = 'border-[color:var(--hm-hair,rgb(255_255_255/0.06))]'
const CARD_BG = 'bg-[color:var(--hm-card,hsl(var(--card)/0.5))]'
const CARD_RADIUS = 'rounded-[var(--hm-radius-card,1rem)]'

/** Surfaces. */
export const surface = {
  /** Hairline used for borders and dividers. */
  hairline: HAIR,
  /** Default card: one step up from the ground, a 1px rule. */
  card: `${CARD_RADIUS} border ${HAIR} ${CARD_BG}`,
  /** Card that reacts to hover (links). */
  cardInteractive: `${CARD_RADIUS} border ${HAIR} ${CARD_BG} transition-colors hover:border-[color:var(--hm-hair-hover,rgb(255_255_255/0.14))] hover:bg-card/70`,
  /** Panel surface inside the logged-in app. */
  panel: `rounded-[var(--hm-radius-panel,0.75rem)] border ${HAIR} ${CARD_BG}`,
  /** Top bar (nav, toolbars): solid inside the Hallmark scope, translucent outside it. */
  bar: `${HAIR} bg-[color:var(--hm-bar,hsl(var(--background)/0.7))] [backdrop-filter:var(--hm-bar-filter,blur(24px)_saturate(1.5))]`,
} as const

/** Visible keyboard focus for every interactive element (appears at once). */
export const focusRing =
  'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'

/** Primary button: amber fill (one per screen). */
export const primaryButton = cn(
  'inline-flex items-center justify-center gap-2 rounded-md border border-primary bg-primary px-5 py-2.5 text-[15px] font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60',
  focusRing,
)

/** Secondary button: 1px outline on the raised step. */
export const secondaryButton = cn(
  'inline-flex items-center justify-center gap-2 rounded-md border border-foreground/25 bg-card px-5 py-2.5 text-[15px] font-medium text-foreground transition-colors hover:border-foreground/45 disabled:opacity-60',
  focusRing,
)

/** Small button for bars and cards. */
export const smallButton = cn(
  'inline-flex items-center justify-center gap-1.5 rounded-md bg-primary px-3.5 py-1.5 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60',
  focusRing,
)

/* -------------------------------------------------------------- primitives */

/** Brand names that browser translation must not change. */
export function Brand({ children }: { children: ReactNode }) {
  return <span translate="no">{children}</span>
}

/**
 * Block wrapper kept for old imports. The Console theme keeps still: no reveal on
 * scroll, so content is always visible (also with scripting off or reduced motion).
 * `delay` is accepted and ignored.
 */
export function Reveal({
  children,
  className,
  as = 'div',
}: {
  children: ReactNode
  className?: string
  delay?: number
  as?: 'div' | 'li'
}) {
  const Tag = as
  return <Tag className={className}>{children}</Tag>
}

/** Section wrapper with the site's spacing scale. */
export function Section({
  id,
  children,
  className,
  labelledBy,
  width = 'default',
}: {
  id?: string
  children: ReactNode
  className?: string
  labelledBy?: string
  width?: 'default' | 'wide' | 'text'
}) {
  const inner = width === 'wide' ? space.containerWide : width === 'text' ? space.containerText : space.container
  return (
    <section id={id} aria-labelledby={labelledBy} className={cn('px-6 py-24 md:py-32', className)}>
      <div className={inner}>{children}</div>
    </section>
  )
}

/**
 * Section headline + one short paragraph. Left-aligned by default (Hallmark:
 * never more centred heading groups than left-aligned ones).
 * `eyebrow` is accepted for old callers and not rendered (Hallmark floor: no eyebrows).
 */
export function SectionHeading({
  id,
  title,
  children,
  align = 'left',
}: {
  id: string
  /** @deprecated not rendered */
  eyebrow?: ReactNode
  title: ReactNode
  children?: ReactNode
  align?: 'left' | 'center'
}) {
  return (
    <div className={cn('max-w-2xl', align === 'center' && 'mx-auto text-center')}>
      <h2 id={id} className={cn(type.title, 'text-foreground')}>
        {title}
      </h2>
      {children && <p className={cn('mt-5 max-w-xl', align === 'center' && 'mx-auto', type.lead)}>{children}</p>}
    </div>
  )
}

/**
 * Title block at the top of an inner public page (one h1 per page). Left-aligned
 * by default. `eyebrow` is accepted for old callers and not rendered.
 */
export function PageHeader({
  title,
  children,
  actions,
  align = 'left',
  id = 'page-title',
  width = 'default',
}: {
  /** @deprecated not rendered */
  eyebrow?: ReactNode
  title: ReactNode
  children?: ReactNode
  actions?: ReactNode
  align?: 'center' | 'left'
  id?: string
  /** Match the width of the page body below the header. */
  width?: 'default' | 'wide' | 'text'
}) {
  const inner = width === 'wide' ? space.containerWide : width === 'text' ? space.containerText : space.container
  return (
    <header
      className={cn(
        'border-b border-border px-6 pb-12 pt-16 md:pb-16 md:pt-24',
        align === 'center' ? 'text-center' : 'text-left',
      )}
    >
      <div className={cn(align === 'center' ? 'mx-auto max-w-3xl' : inner)}>
        <h1 id={id} className={cn(type.display, 'max-w-[20ch] text-foreground', align === 'center' && 'mx-auto')}>
          {title}
        </h1>
        {children && (
          <p className={cn('mt-5', type.lead, align === 'center' ? 'mx-auto max-w-2xl' : 'max-w-2xl')}>{children}</p>
        )}
        {actions && (
          <div
            className={cn(
              'mt-8 flex flex-wrap items-center gap-x-6 gap-y-3',
              align === 'center' && 'justify-center',
            )}
          >
            {actions}
          </div>
        )}
      </div>
    </header>
  )
}

/** Flat card with the site's surface. */
export function Card({
  children,
  className,
  as = 'div',
}: {
  children: ReactNode
  className?: string
  as?: 'div' | 'li' | 'article' | 'section'
}) {
  const Tag = as
  return <Tag className={cn(surface.card, 'p-6', className)}>{children}</Tag>
}

/**
 * Secondary action as a plain underlined text link (Hallmark floor: no arrow
 * glued to link text). Internal paths use the router.
 */
export function MoreLink({
  to,
  children,
  className,
  external = false,
}: {
  to: string
  children: ReactNode
  className?: string
  external?: boolean
}) {
  const cls = cn(
    'inline-flex items-center rounded-sm text-[17px] font-medium text-foreground underline decoration-foreground/30 underline-offset-[0.22em] transition-colors hover:text-primary hover:decoration-primary',
    focusRing,
    className,
  )
  if (external) {
    return (
      <a href={to} target="_blank" rel="noopener noreferrer" className={cls}>
        {children}
      </a>
    )
  }
  return (
    <Link to={to} className={cls}>
      {children}
    </Link>
  )
}

/** Long-form text (legal pages, docs). Styles headings, lists and links inside. */
export function Prose({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'max-w-[68ch] text-[17px] leading-relaxed text-foreground/85',
        '[&_h2]:mt-12 [&_h2]:mb-4 [&_h2]:text-2xl [&_h2]:font-medium [&_h2]:tracking-[-0.01em] [&_h2]:text-foreground',
        '[&_h3]:mt-8 [&_h3]:mb-3 [&_h3]:text-lg [&_h3]:font-medium [&_h3]:text-foreground',
        '[&_p]:mt-4 [&_ul]:mt-4 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-6 [&_ol]:mt-4 [&_ol]:list-decimal [&_ol]:space-y-2 [&_ol]:pl-6',
        '[&_a]:text-primary [&_a]:underline-offset-4 hover:[&_a]:underline [&_strong]:text-foreground',
        className,
      )}
    >
      {children}
    </div>
  )
}
