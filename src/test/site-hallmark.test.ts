/**
 * Guards the Hallmark redesign of the shared site design system
 * (https://github.com/Nutlope/hallmark, MIT, theme Console):
 * - the theme is scoped to `.vtl-hm`, so the Builder / Vibe Code screens never get it;
 * - the stylesheet starts with the Hallmark stamp;
 * - the design-system files keep the Hallmark floor (no eyebrows rendered, no tracked
 *   capitals, no `transition: all`, no purple-to-blue gradients, no glow blobs,
 *   no middle-dot meta strings, no height animation).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { siteRoot, siteRootApp } from '@/components/site/siteUi'

const ROOT = join(__dirname, '..')
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8')

const DESIGN_SYSTEM = [
  'components/site/siteUi.tsx',
  'components/site/SiteNav.tsx',
  'components/site/SiteFooter.tsx',
  'components/site/SitePage.tsx',
  'components/site/AppShell.tsx',
  'pages/Index.tsx',
  'components/landing/HeroSection.tsx',
  'components/landing/HowItWorksSection.tsx',
  'components/landing/ConnectorSection.tsx',
  'components/landing/DomainSection.tsx',
  'components/landing/EcosystemSection.tsx',
  'components/landing/VibePaySection.tsx',
  'components/landing/CreditsPromoSection.tsx',
  'components/landing/FAQSection.tsx',
  'components/ecosystem/EcosystemShowcase.tsx',
  'pages/PricingPage.tsx',
  'pages/DocsPage.tsx',
  'pages/DownloadPage.tsx',
  'pages/SupportPage.tsx',
  'pages/DocsMcpPage.tsx',
]

/** Core product screens the redesign must not restyle. */
const CORE = ['pages/BuilderPage.tsx', 'pages/VibeCodePage.tsx', 'pages/CreativePage.tsx', 'pages/VertalCodeAIPage.tsx']

describe('Hallmark site theme (Console)', () => {
  it('stylesheet starts with the Hallmark stamp and credits the MIT source', () => {
    const css = read('styles/hallmark-site.css')
    expect(css.trimStart().startsWith('/* Hallmark ·')).toBe(true)
    expect(css).toContain('https://github.com/Nutlope/hallmark')
    expect(css).toContain('MIT')
  })

  it('every rule is scoped to .vtl-hm (only the token block sits at :root)', () => {
    const css = read('styles/hallmark-site.css').replace(/\/\*[\s\S]*?\*\//g, '')
    const selectors = [...css.matchAll(/(^|\})\s*([^{}@]+)\{/g)].map((m) => m[2].trim())
    expect(selectors.length).toBeGreaterThan(5)
    for (const sel of selectors) if (sel !== ':root') expect(sel, sel).toMatch(/\.vtl-hm/)
  })

  it('siteRoot turns the theme on; siteRootApp (core screens) does not', () => {
    expect(siteRoot.split(/\s+/)).toContain('vtl-hm')
    expect(siteRootApp.split(/\s+/)).not.toContain('vtl-hm')
  })

  it('core builder / chat screens never carry the theme class', () => {
    for (const f of CORE) {
      let src = ''
      try {
        src = read(f)
      } catch {
        continue
      }
      expect(src, f).not.toMatch(/vtl-hm|\bsiteRoot\b(?!App)/)
    }
  })

  for (const file of DESIGN_SYSTEM) {
    it(`${file} keeps the Hallmark floor`, () => {
      const src = read(file)
      expect(src, `${file}: tracked capitals`).not.toMatch(/\buppercase\b[^'"`\n]*\btracking-(wide|wider|widest)\b|\btracking-(wide|wider|widest)\b[^'"`\n]*\buppercase\b/)
      expect(src, `${file}: transition-all`).not.toMatch(/\btransition-all\b/)
      expect(src, `${file}: purple-to-blue gradient`).not.toMatch(/from-(purple|violet|indigo)-\d+[^'"`\n]*to-(blue|sky|cyan|fuchsia|pink)-\d+/)
      expect(src, `${file}: glow blob`).not.toMatch(/\bblur-3xl\b/)
      expect(src, `${file}: eyebrow prop`).not.toMatch(/\beyebrow=/)
      expect(src, `${file}: height animation`).not.toMatch(/height:\s*['"]?auto['"]?\s*,\s*opacity/)
      expect(src, `${file}: middle-dot meta`).not.toMatch(/>\s*·\s*\{|\}\s*·\s*</)
    })
  }
})

/** Auth, reset password and the logged-in panels: every screen state (loading included) wears the theme. */
const THEMED_SCREENS = [
  'pages/AuthPage.tsx',
  'pages/ResetPasswordPage.tsx',
  'pages/OAuthConsent.tsx',
  'pages/NotFound.tsx',
  'pages/DashboardPage.tsx',
  'pages/ProfilePage.tsx',
  'pages/RewardsPage.tsx',
  'pages/AgentDetailPage.tsx',
  'pages/AdminPage.tsx',
  'pages/AdminAgentPage.tsx',
  'pages/AdminAnywherePage.tsx',
  'pages/AdminBillingPage.tsx',
  'pages/AdminBuildsPage.tsx',
  'pages/AdminCloudPage.tsx',
  'pages/AdminDeployPage.tsx',
  'pages/AdminIosBuildPage.tsx',
  'pages/AdminProjectsPage.tsx',
  'pages/AdminSkillsPage.tsx',
  'pages/AdminTeamsPage.tsx',
  'pages/AdminUsersPage.tsx',
]

describe('Hallmark theme on auth and panels', () => {
  for (const file of THEMED_SCREENS) {
    it(`${file}: every full-screen root carries the theme`, () => {
      const src = read(file)
      const roots = [...src.matchAll(/className=(?:"|\{`)(min-h-screen[^"`]*)/g)].map((m) => m[1])
      for (const cls of roots) expect(cls, `${file}: ${cls}`).toMatch(/vtl-hm|\$\{siteRoot\}/)
    })
  }
})

describe('Hallmark token block', () => {
  it('declares only theme-unique custom properties at :root', () => {
    const css = read('styles/hallmark-site.css').replace(/\/\*[\s\S]*?\*\//g, '')
    const root = css.match(/:root\s*\{([^}]*)\}/)
    expect(root).not.toBeNull()
    const names = [...root![1].matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1])
    expect(names.length).toBeGreaterThan(10)
    // The app's own tokens are re-pointed inside .vtl-hm only, never globally.
    const appTokens = ['--background', '--foreground', '--primary', '--card', '--border', '--radius', '--muted', '--accent']
    for (const n of names) expect(appTokens, n).not.toContain(n)
    expect(root![1]).not.toMatch(/^\s*[a-z][a-z-]*\s*:/m)
  })
})
