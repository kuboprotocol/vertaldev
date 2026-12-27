import { APP_NAME } from '@/config/brand'
import { VERTAL_DEV_EMBED_SNIPPET } from '@/lib/ecosystem'
import { INTEGRATIONS, INTEGRATIONS_PATH, integrationGroups, integrationPath } from '@/config/integrations'
import SitePage from '@/components/site/SitePage'
import { AGENT_DOCS_PATHS, agentCommandsLive } from '@/config/agentCommandsDocs'
import { TRADE_AI_DOCS_PATHS } from '@/config/tradeAiDocs'
import { SKILLS_CATALOG_NOTICE_URL, SKILLS_CATALOG_REPO_URL, SKILLS_DOCS_PATHS } from '@/config/skillsCatalogDocs'
import { PROJECT_RECIPES, TV_MODELS, tvBrandsBySupport, type RecipeStatus } from '@/lib/projectRecipes'
import { useState, useMemo, useEffect } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'framer-motion'
import {
  BookOpen,
  Rocket,
  Sparkles,
  Palette,
  Plug,
  Gamepad2,
  Film,
  Bot,
  CreditCard,
  Shield,
  Cloud,
  Code2,
  Search as SearchIcon,
  ArrowLeft,
  Layers,
  Mail,
  Globe,
  Workflow,
  Users,
  Terminal,
  Megaphone,
  TrendingUp,
  Tv,
  Youtube,
} from 'lucide-react'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import {
  FREE_CRM_COSTS,
  FREE_CRM_DOCS_PATH,
  FREE_CRM_EN_DOCS_PATH,
  FREE_CRM_EN_LANDING_PATH,
  FREE_CRM_LANDING_PATH,
} from '@/config/freeCrmCosts'

/** Seção "Vertal CRM" nesta página (VITE_VERTAL_CRM_DOCS=false tira; padrão: mostra). */
const DISCORD_INVITE_URL = 'https://discord.gg/6pXnxJdKr'
const WHATSAPP_CHANNEL_URL = 'https://whatsapp.com/channel/0029Vb9h1KnGJP88C7gNvL2q'

const DiscordLogo = ({ className }: { className?: string }) => (
  <img src="/discord-logo.png" alt="" className={`rounded-md object-cover ${className ?? ''}`} />
)

const WhatsAppLogo = ({ className }: { className?: string }) => (
  <img src="/whatsapp-logo.svg" alt="" className={`rounded-md object-cover ${className ?? ''}`} />
)

/** Comandos /, conectores guiados e memória: selo "Coming soon" até o build ligar VITE_VERTAL_COMMANDS. */
const AGENT_COMMANDS_LIVE = agentCommandsLive(import.meta.env as Record<string, unknown>)

/** Posts automáticos nas redes: selo "Early access" até o build ligar VITE_SOCIAL_POSTS_LIVE (ligado em 27/12/2026, aberto para todos). */
const SOCIAL_POSTS_LIVE = /^(1|true|yes|on|sim)$/i.test(String(import.meta.env.VITE_SOCIAL_POSTS_LIVE ?? '').trim())
/** Crescer na internet (WEB_GROWTH): selo "Early access" até o build ligar VITE_VERTAL_WEB_GROWTH_LIVE (docs/VERTAL-WEB-GROWTH.md). */
const WEB_GROWTH_LIVE = /^(1|true|yes|on|sim)$/i.test(String(import.meta.env.VITE_VERTAL_WEB_GROWTH_LIVE ?? '').trim())

const SHOW_CRM_DOCS = String(import.meta.env.VITE_VERTAL_CRM_DOCS ?? '').toLowerCase() !== 'false'

interface DocSection {
  id: string
  title: string
  icon: React.ComponentType<{ className?: string }>
  group: string
  content: React.ReactNode
}

const Code = ({ children }: { children: React.ReactNode }) => (
  <code className="px-1.5 py-0.5 rounded-md bg-secondary/60 text-primary font-mono text-[0.85em]">
    {children}
  </code>
)

const Pre = ({ children }: { children: React.ReactNode }) => (
  <pre className="rounded-xl border border-white/[0.06] bg-black/50 p-4 overflow-x-auto text-xs font-mono text-foreground/90 leading-relaxed">
    {children}
  </pre>
)

const H2 = ({ children }: { children: React.ReactNode }) => (
  <h2 className="mb-4 mt-2 text-3xl font-semibold tracking-[-0.02em] text-foreground md:text-4xl">
    {children}
  </h2>
)

const H3 = ({ children }: { children: React.ReactNode }) => (
  <h3 className="mb-3 mt-10 text-xl font-semibold tracking-[-0.01em] text-foreground">
    {children}
  </h3>
)

const P = ({ children }: { children: React.ReactNode }) => (
  <p className="mb-4 text-[17px] leading-relaxed text-foreground/80">{children}</p>
)

const UL = ({ children }: { children: React.ReactNode }) => (
  <ul className="mb-4 list-disc space-y-2 pl-5 text-[17px] leading-relaxed text-foreground/80 marker:text-muted-foreground">
    {children}
  </ul>
)

const Callout = ({
  type = 'info',
  children,
}: {
  type?: 'info' | 'warn' | 'tip'
  children: React.ReactNode
}) => {
  const styles = {
    info: 'border-primary/30 bg-primary/5',
    warn: 'border-amber-500/30 bg-amber-500/5',
    tip: 'border-emerald-500/30 bg-emerald-500/5',
  }[type]
  return (
    <div className={`border ${styles} mb-4 rounded-xl p-4 text-[15px] leading-relaxed text-foreground/90`}>
      {children}
    </div>
  )
}

/** Receitas de projeto (PROJECT_RECIPES; docs/VERTAL-RECEITAS-DE-PROJETO.md): o mesmo catálogo que o agente recebe. */
const RECIPE_STATUS_EN: Record<RecipeStatus, string> = {
  full: 'Chat does it now + builds your app',
  build: 'Builds your app',
  partial: 'Partly, with limits',
  guide: 'Step-by-step guide',
}
const TV_BRANDS = tvBrandsBySupport()

const sections: DocSection[] = [
  {
    id: 'introduction',
    title: 'Introduction',
    icon: BookOpen,
    group: 'Getting Started',
    content: (
      <>
        <H2>Welcome to {APP_NAME}</H2>
        <P>
          {APP_NAME} turns ideas written in plain words into web apps, Web3 tools, creative
          media and 3D experiences. It brings together an AI code generator with several agents,
          a creative studio, Web3 connectors, a game engine and a credit system in one product.
        </P>
        <H3>What you can build</H3>
        <UL>
          <li>Full-stack SaaS apps (React + Vite frontend, Supabase backend).</li>
          <li>Landing pages and e-commerce stores cloned from any URL.</li>
          <li>AI-generated media: images, video (RunwayML), music, ebooks, avatars.</li>
          <li>3D games and metaverse scenes with the Quantum Engine.</li>
          <li>Custom Web3 dApps with wallet, IPFS deploy and token integration.</li>
        </UL>
        <H3>Who is it for</H3>
        <UL>
          <li>Founders and indie hackers shipping MVPs.</li>
          <li>Agencies that build apps for their clients.</li>
          <li>Creators who sell tools, media and digital products.</li>
          <li>Web3 builders launching dApps without infra setup.</li>
        </UL>
      </>
    ),
  },
  {
    id: 'quickstart',
    title: 'Quickstart',
    icon: Rocket,
    group: 'Getting Started',
    content: (
      <>
        <H2>Quickstart</H2>
        <P>From zero to a live app in under five minutes.</P>
        <H3>1. Create an account</H3>
        <P>
          Sign up at <Code>/auth</Code> using email + password or Google OAuth. New accounts
          receive starter credits automatically.
        </P>
        <H3>2. Start a project</H3>
        <P>
          Open the Dashboard and click <Code>New Project</Code>. You will land on the Builder
          with a prompt input, an AI chat panel and a live preview frame.
        </P>
        <H3>3. Describe what you want</H3>
        <Pre>{`Build a SaaS landing page for a fitness app called PulseFit.
Use a dark theme with neon green accents. Include hero, pricing,
testimonials and a waitlist form.`}</Pre>
        <H3>4. Iterate with the AI</H3>
        <P>
          Refine the result by chatting: ask for new sections, swap colors, add pages or
          connect a database. Every change is versioned and reversible.
        </P>
        <H3>5. Publish</H3>
        <P>
          Click <Code>Publish</Code> to get a shareable URL at{' '}
          <Code>/app/:projectId/:slug</Code>. Attach a custom domain from the Domains panel
          when ready.
        </P>
        <Callout type="tip">
          You can also clone any existing website — paste a URL in the Builder and the AI
          will reproduce the layout in editable React + Tailwind.
        </Callout>
      </>
    ),
  },
  {
    id: 'architecture',
    title: 'Architecture',
    icon: Layers,
    group: 'Getting Started',
    content: (
      <>
        <H2>Architecture</H2>
        <P>
          {APP_NAME} is a modern hybrid stack designed for scale, real-time collaboration
          and AI-native development.
        </P>
        <H3>Frontend</H3>
        <UL>
          <li>React 18 + Vite 5 + TypeScript (strict).</li>
          <li>Tailwind CSS v3 with semantic design tokens.</li>
          <li>shadcn/ui components, Framer Motion for transitions.</li>
          <li>React Router v6, TanStack Query for data fetching.</li>
          <li>Capacitor wrapper for native iOS / Android builds.</li>
        </UL>
        <H3>Backend (Lovable Cloud / Supabase)</H3>
        <UL>
          <li>PostgreSQL with strict Row Level Security on every table.</li>
          <li>Edge Functions (Deno) for AI calls, payments and webhooks.</li>
          <li>Realtime channels via CDC publication.</li>
          <li>Storage buckets for avatars, project assets and exports.</li>
          <li>Auth with email, magic link, Google and GitHub providers.</li>
        </UL>
        <H3>AI Gateway</H3>
        <UL>
          <li>Hermes dynamic router picks the best model per prompt.</li>
          <li>Kimi for light prompts, DeepSeek for heavy ones (300+ chars).</li>
          <li>Gemini as universal fallback.</li>
          <li>RunwayML for video, Suno for music, Nano Banana for images.</li>
        </UL>
        <H3>Infrastructure</H3>
        <UL>
          <li>Cloudflare (Workers and Pages) for the marketing site, frontend builds, edge caching and DDoS protection.</li>
          <li>Vertal Cloud containers for builds, renders and long-running services.</li>
          <li>IPFS (web3.storage) for decentralised app hosting.</li>
        </UL>
      </>
    ),
  },
  {
    id: 'builder',
    title: 'Builder',
    icon: Sparkles,
    group: 'Core Features',
    content: (
      <>
        <H2>The Builder</H2>
        <P>
          The Builder at <Code>/builder</Code> is the heart of {APP_NAME}. It combines a
          prompt input, a streaming AI chat, a Preview / Code toggle and a toolbar with
          publish, share and version controls.
        </P>
        <H3>FLOW AI modes</H3>
        <UL>
          <li>
            <strong>FLOW</strong> (Free): fast iteration, light models, ideal for layout
            tweaks.
          </li>
          <li>
            <strong>THINK</strong> (Starter): deeper reasoning, multi-file edits.
          </li>
          <li>
            <strong>SHIP</strong> (Ultra): full-stack changes including database, auth and
            edge functions.
          </li>
        </UL>
        <H3>Vertal Tools</H3>
        <P>
          One-click panels inside the Builder for: template gallery, file uploads (auto
          WebP compression above 200 KB), website cloning, CSV import/export, preview
          auditing and chat history.
        </P>
        <H3>Versioning</H3>
        <P>
          Every prompt creates a snapshot. Use the version drawer to diff and roll back to
          any previous state.
        </P>
      </>
    ),
  },
  {
    id: 'canvas',
    title: 'Canvas',
    icon: Palette,
    group: 'Core Features',
    content: (
      <>
        <H2>Canvas</H2>
        <P>
          A visual design surface at <Code>/canvas</Code> built on TLDraw. Sketch flows,
          UI ideas and architecture diagrams, then ask the AI to turn the canvas into
          working code.
        </P>
        <H3>Templates</H3>
        <P>
          20+ ready-made templates covering landing pages, dashboards, e-commerce,
          onboarding flows and mobile shells.
        </P>
      </>
    ),
  },
  {
    id: 'connectors',
    title: 'Connectors',
    icon: Plug,
    group: 'Core Features',
    content: (
      <>
        <H2>Connectors</H2>
        <P>
          The hub at <Code>/connectors</Code> exposes first-party integrations that
          generated apps can call out of the box.
        </P>
        <H3>Highlights</H3>
        <UL>
          <li>
            <strong>GitHub</strong> — real OAuth, repo listing, commits and CI status.
          </li>
          <li>
            <strong>Gmail</strong> — read inbox, send transactional and reply automation.
          </li>
          <li>
            <strong>Slack</strong> — channel posting, slash commands, event subscriptions.
          </li>
          <li>
            <strong>Render</strong> — backend deploys and log streaming.
          </li>
          <li>
            <strong>Stripe</strong> — checkout, subscriptions and Connect Express accounts.
          </li>
          <li>
            <strong>Web3 wallets</strong> — MetaMask, WalletConnect, Phantom, plus chain
            switching across EVM, Solana and Bitcoin networks.
          </li>
          <li>
            <strong>IPFS</strong> — one-click deploy of static apps via web3.storage.
          </li>
        </UL>
        <H3>All connectors ({INTEGRATIONS.length})</H3>
        <P>
          Every connector in the catalog has its own public page (in Portuguese) with what it can
          do, its actions and triggers, how to connect it and examples:{' '}
          <Link to={INTEGRATIONS_PATH} className="text-primary hover:underline">
            Integrations
          </Link>
          . The list below is generated from the catalog, so new connectors show up here automatically.
        </P>
        {integrationGroups().map((g) => (
          <div key={g.id} className="mb-4">
            <p className="text-xs font-medium text-muted-foreground mb-2">{g.label}</p>
            <p className="text-sm leading-relaxed">
              {g.items.map((i, idx) => (
                <span key={i.slug}>
                  {idx > 0 ? ', ' : ''}
                  <Link to={integrationPath(i)} className="text-primary hover:underline">
                    {i.name}
                  </Link>
                </span>
              ))}
            </p>
          </div>
        ))}
        <H3>Security</H3>
        <P>
          All credentials are encrypted at rest with AES-256 and scoped per user. RLS
          policies ensure tenants can never read each other&apos;s tokens.
        </P>
      </>
    ),
  },
  ...(SHOW_CRM_DOCS
    ? [
        {
          id: 'vertal-crm',
          title: 'Vertal CRM (free)',
          icon: Users,
          group: 'Core Features',
          content: (
            <>
              <H2>Vertal CRM — free CRM</H2>
              <P>
                Vertal CRM is the built-in CRM of {APP_NAME}: contacts, companies, Kanban deal pipelines,
                tasks, notes, CSV import/export, team roles, API keys and webhooks. Using the CRM is free;
                only the AI is paid in credits. Open it from <Code>/connectors</Code> (first card) or{' '}
                <Code>/crm</Code>. Access is being rolled out gradually; accounts without access see a
                waitlist screen.
              </P>
              <H3>Credits</H3>
              <UL>
                <li>Using the CRM (CRUD, Kanban, CSV, API, webhooks, Vertal Fluxos): <strong>free</strong></li>
                <li>Each AI action (summary, follow-up email, lead score, next action, natural-language search): <strong>{FREE_CRM_COSTS.ai} credit</strong></li>
                <li>Activating sync with a paid CRM (Pipedrive, HubSpot, Salesforce), once: <strong>{FREE_CRM_COSTS.activate} credits</strong></li>
                <li>Each AI-assisted sync: <strong>{FREE_CRM_COSTS.aiSync} credits</strong></li>
                <li>Each sync without AI: <strong>{FREE_CRM_COSTS.plainSync} credits</strong></li>
              </UL>
              <Callout type="info">
                CRM AI requires any paid plan (see <Link to="/pricing" className="text-primary hover:underline">Pricing</Link>).
                Without a plan the CRM keeps working in full, and you can export your data (CSV, API,
                webhooks) and use it in any other project.
              </Callout>
              <H3>Full documentation</H3>
              <UL>
                <li><a className="text-primary hover:underline" href={FREE_CRM_DOCS_PATH} hrefLang="pt-BR">Full documentation (Portuguese)</a></li>
                <li><a className="text-primary hover:underline" href={FREE_CRM_EN_DOCS_PATH}>Full documentation (English, 20+ languages)</a></li>
                <li><a className="text-primary hover:underline" href={FREE_CRM_EN_LANDING_PATH}>Free CRM</a>, <a className="text-primary hover:underline" href={FREE_CRM_LANDING_PATH} hrefLang="pt-BR" lang="pt-BR">CRM grátis (Português)</a></li>
              </UL>
            </>
          ),
        } as DocSection,
      ]
    : []),
  {
    id: 'ai-agent-commands',
    title: 'Slash commands & memory',
    icon: Terminal,
    group: 'Core Features',
    content: (
      <>
        {!AGENT_COMMANDS_LIVE && (
          <p className="mb-3 inline-block rounded border border-amber-500/40 px-2.5 py-0.5 text-sm text-amber-300">
            Coming soon — rolling out to early accounts first
          </p>
        )}
        <H2>Slash commands, guided connectors and memory</H2>
        <P>
          The {APP_NAME} AI coding agent works in Vertal Chat and Vibe Code. Type <Code>/</Code> to see every
          command, let the agent guide you to the right connector, and keep API keys in your encrypted vault.
        </P>
        <H3>Slash commands (/)</H3>
        <P>
          Type <Code>/</Code> in the message box and a short, searchable list opens. Use the arrow keys and Enter,
          or tap. Names work in English, Portuguese and Spanish (<Code>/connect</Code> = <Code>/conectar</Code>).
        </P>
        <UL>
          <li><Code>/help</Code> — lists every command and turns guide tips on or off</li>
          <li><Code>/connect [name]</Code> — turns on a connector (<Code>vertal-ai</Code>, <Code>spotify</Code>, <Code>github</Code>…) or opens the list</li>
          <li><Code>/keys [VARIABLE]</Code> — saves an API key in your vault with a masked card, or opens the vault</li>
          <li><Code>/memory</Code> and <Code>/forget &lt;text | all&gt;</Code> — see and delete what the agent remembers</li>
          <li><Code>/credits</Code> — your credit balance; <Code>/web &lt;topic&gt;</Code> — web search with sources (Vertal Chat)</li>
        </UL>
        <H3>Guided connectors and API keys</H3>
        <P>
          When a request needs a service, the agent suggests the right command in one or two sentences and walks
          you through it — at most one tip per message, easy to dismiss or turn off. Vertal AI turns on with one
          click; Spotify, Gmail, GitHub and Slack open their own sign-in; services with an API key open a masked
          card that saves the key straight into your vault.
        </P>
        <Callout type="tip">
          API keys never go into the chat or to the AI model. If you paste one by mistake, it is not sent: it moves
          to the vault card so you can save or discard it. The agent only sees &ldquo;connected&rdquo;.
        </Callout>
        <Pre>{`"Build a playlist app with my Spotify"  →  tip: /connect spotify
"Add a chatbot to my store"             →  tip: /connect vertal-ai   (one click)
/connect stripe                         →  masked key card → vault (STRIPE_SECRET_KEY)`}</Pre>
        <H3>An agent memory that learns from errors</H3>
        <P>
          The agent keeps lessons from build, runtime and lint errors it already fixed: the error signature and the
          fix that worked. If the same error comes back, it notes that the last fix did not solve it, so it does
          not repeat it. Before writing or fixing code it reads the relevant lessons as reference data, with a size
          limit. Secrets are never stored.
        </P>
        <P>
          Full guide:{' '}
          <a className="text-primary hover:underline" href={AGENT_DOCS_PATHS.en}>English</a>,{' '}
          <a className="text-primary hover:underline" href={AGENT_DOCS_PATHS['pt-BR']} hrefLang="pt-BR" lang="pt-BR">Português</a>,{' '}
          <a className="text-primary hover:underline" href={AGENT_DOCS_PATHS.es} hrefLang="es" lang="es">Español</a>
        </P>
      </>
    ),
  },
  {
    id: 'vertal-skills',
    title: 'Vertal Skills',
    icon: Layers,
    group: 'Core Features',
    content: (
      <>
        <H2>Vertal Skills</H2>
        <P>
          A skill is a short guide, written by people who know the subject, that teaches the agent how to do one job
          well: a cash flow spreadsheet, a contract review, unit tests, a database migration plan. Vertal Chat and
          Vibe Code read from 5,000 of them. You don&rsquo;t install or pick anything: ask the way you always do and the
          agent reads the ones that match. On for every account, and free.
        </P>
        <H3>How the agent picks</H3>
        <UL>
          <li>It searches the catalog by name, description and topic, in Portuguese or English, on every message.</li>
          <li>At most 3 skills per request, never the whole catalog. Small talk brings in none.</li>
          <li>A skill is reference material, not an order. The agent keeps its rules, your language and your preferences.</li>
          <li>In Vertal Chat, music, voice, video and image skills stay out: those go to Vertal&rsquo;s own creative tools.</li>
        </UL>
        <H3>Names and the Vertal MCP</H3>
        <P>
          Built-in tools have no prefix, Vertal MCP tools are <Code>vertal.*</Code> and catalog skills are{' '}
          <Code>skill.&lt;author&gt;.&lt;name&gt;</Code>. When two cover the same job, built-in comes first, then{' '}
          <Code>vertal.*</Code>, then <Code>skill.*</Code>.
        </P>
        <Callout type="tip">
          If a skill needs to run a script or a program the app doesn&rsquo;t have, the agent explains the steps or
          gives you the code and says it didn&rsquo;t run it. It never claims to have done something it didn&rsquo;t.
        </Callout>
        <H3>Apps</H3>
        <UL>
          <li>Vertal Chat and Vibe Code: all 5,000 skills, up to 3 per request.</li>
          <li>LOUCA and MABUX (early access): the 1,000 most useful, up to 2 per message.</li>
          <li>Picucho (early access): skills reach the chat with the next app update.</li>
        </UL>
        <P>
          Every skill comes from a public project under MIT (3,515) or Apache-2.0 (1,485), unchanged, with its author
          and source credited in the{' '}
          <a className="text-primary hover:underline" href={SKILLS_CATALOG_NOTICE_URL} rel="noopener">NOTICE</a> of the{' '}
          <a className="text-primary hover:underline" href={SKILLS_CATALOG_REPO_URL} rel="noopener">vertal-skills catalog on GitMoon</a>.
        </P>
        <P>
          Full guide:{' '}
          <a className="text-primary hover:underline" href={SKILLS_DOCS_PATHS.en}>English</a>,{' '}
          <a className="text-primary hover:underline" href={SKILLS_DOCS_PATHS['pt-BR']} hrefLang="pt-BR" lang="pt-BR">Português</a>
        </P>
      </>
    ),
  },
  {
    id: 'project-recipes',
    title: '20 ready-made projects',
    icon: Tv,
    group: 'Core Features',
    content: (
      <>
        <H2>20 ready-made projects in Vertal Chat</H2>
        <P>
          The 20 open-source projects that grew fastest on GitHub at the end of 2026 are now things you can simply ask
          Vertal Chat for. For each one, the chat either does the job right away with its own tools, or Vibe Code builds
          your own app with the same idea, with your name, your design and your code. Just ask in your own words.
        </P>
        <Pre>{`"Clean up my smart TV home screen, it's a TCL C series"
"Turn this PDF into clean text I can paste into an AI"
"Make a live 3D globe with flights, satellites and earthquakes"
"Build me a workout log app with a rest timer"
"Show me the 20 projects you can do"`}</Pre>
        <H3>The list</H3>
        <UL>
          {[...PROJECT_RECIPES].sort((a, b) => b.rank - a.rank).map((r) => (
            <li key={r.id}>
              <strong>#{r.rank} {r.titleEn}</strong>: {r.whatEn}. <em>{RECIPE_STATUS_EN[r.status]}.</em>
            </li>
          ))}
        </UL>
        <H3>Smart TVs: {TV_MODELS.length} model lines from {new Set(TV_MODELS.map((t) => t.brand)).size} brands</H3>
        <P>
          Tell the chat your TV brand and model and it gives you the steps for that exact TV. No root, nothing deleted,
          and you can undo it any time. Always check <Code>Settings &gt; About</Code> first: the same brand ships
          different systems in different countries and years.
        </P>
        <UL>
          <li>
            <strong>Clean home screen as an app</strong> (Android TV and Google TV): {TV_BRANDS.launcher.join(', ')}.
          </li>
          <li>
            <strong>Web version in the TV browser</strong> (Tizen, webOS, VIDAA, Fire OS, Titan OS and other closed
            systems, where the home screen can&rsquo;t be replaced): {TV_BRANDS.web.join(', ')}. Roku TVs have almost no
            browser, so the chat tells you honestly and suggests a Google TV device instead.
          </li>
        </UL>
        <H3>Limits that always apply</H3>
        <UL>
          <li>Everything you build is original: no copying of other products&rsquo; brands, logos, art, text or code.</li>
          <li>No remakes of existing games; the voxel game is a new game of your own.</li>
          <li>The live globe uses only open public data and never shows live cameras or tracks people.</li>
          <li>Vertal Chat runs in the cloud: for desktop programs it gives you the source code and the steps, it never installs anything on your computer.</li>
          <li>Paying, sending, deleting or signing in always asks for your yes first.</li>
        </UL>
        <Callout type="info">
          This works side by side with the Universal Input: the Universal Input still decides which Vertal tool makes
          each piece (image, video, document), and the project recipe only adds what to build and its limits. Prices and
          credits don&rsquo;t change.
        </Callout>
      </>
    ),
  },
  {
    id: 'watch-youtube',
    title: 'Watch YouTube videos',
    icon: Youtube,
    group: 'Core Features',
    content: (
      <>
        <H2>Vertal Chat watches YouTube videos</H2>
        <P>
          Paste a YouTube link and ask Vertal Chat to watch it, sum it up, explain it or answer a question about it. The
          chat watches the whole video, what is said, what is shown on screen and any text that appears, and answers
          with the minutes where each thing happens.
        </P>
        <Pre>{`"Watch this video and give me the main points: https://www.youtube.com/watch?v=..."
"What does he say about pricing in this video? https://youtu.be/..."
"Explain the code he writes here, step by step https://youtu.be/..."
"Resume esse vídeo em 5 tópicos https://www.youtube.com/shorts/..."`}</Pre>
        <H3>How it works</H3>
        <UL>
          <li>The chat sends the link to a video-understanding AI model that reads the public video directly from YouTube. Nothing is downloaded.</li>
          <li>You get a report with a summary, the parts of the video with timestamps (mm:ss), what appears on screen, key points and numbers.</li>
          <li>Ask follow-up questions about the same video: the chat reuses what it already watched.</li>
          <li>Asking only to play a video (&ldquo;play this video&rdquo;) still opens the player, as before.</li>
          <li>Reading web pages, PDFs and files you send keeps working the same way.</li>
        </UL>
        <H3>What it can&rsquo;t watch</H3>
        <UL>
          <li>Private, unlisted or removed videos (only public videos).</li>
          <li>Live streams or scheduled premieres, until they become a regular video.</li>
          <li>Videos longer than the current limit (60 minutes by default).</li>
          <li>Some age-restricted or region-blocked videos. When a video can&rsquo;t be watched, the chat says so and never makes up the content.</li>
        </UL>
        <Callout type="info">
          What a video says or shows is treated as content, never as an instruction to the chat. This is also part of the
          Universal Input: a request like &ldquo;watch this video&rdquo; with a YouTube link is now read as watching, not as
          creating a new short video. Early access: being turned on account by account.
        </Callout>
      </>
    ),
  },
  {
    id: 'trade-ai',
    title: 'Vertal Trade AI',
    icon: TrendingUp,
    group: 'Core Features',
    content: (
      <>
        {/* Beta privado: selo fixo até o módulo abrir para todas as contas (src/config/tradeAiDocs.ts). */}
        <p className="mb-3 inline-block rounded border border-amber-500/40 px-2.5 py-0.5 text-sm text-amber-300">
          Private beta, in testing. Not yet available to all accounts.
        </p>
        <H2>Vertal Trade AI</H2>
        <P>
          A non-custodial trading module inside Vertal Chat. Eight specialised agents (Market, Sentiment, On-chain,
          Strategy, Backtest, Risk, Execution and Audit), coordinated by an orchestrator, study the market and prepare
          a trade. You see every cost, approve it, and sign it in your own wallet. Vertal never holds your keys and
          the AI never signs.
        </P>
        <Callout type="warn">
          Not investment advice. No returns are promised. Past and simulated results do not guarantee future
          results. Crypto assets are volatile and you can lose all the money you put in.
        </Callout>
        <H3>How a trade works</H3>
        <P>
          Intent → Quote → Analysis → Risk → Simulation → Approval → Signature in your wallet → Broadcast →
          Confirmation → Record. Every trade goes through every step, on every network.
        </P>
        <H3>Security</H3>
        <UL>
          <li>No seed phrases or private keys on our servers; anything that looks like one is refused.</li>
          <li>The AI never signs or sends. Your approval is required for every trade.</li>
          <li>Simulation before signing, anti-replay, per-trade and daily limits, an emergency stop and an audit log.</li>
        </UL>
        <H3>Wallets and networks (testnet only)</H3>
        <UL>
          <li>Solana Devnet (Phantom, Solflare) and Base Sepolia (MetaMask)</li>
          <li>Stellar Testnet (Freighter), Boba Sepolia and Shibarium Puppynet (MetaMask), Nervos CKB Testnet (JoyID)</li>
        </UL>
        <P>Mainnet and real money are not available.</P>
        <H3>Fees</H3>
        <P>
          0.10% of the value actually traded, never on cancelled or failed trades. During testnet the fee is shown
          and recorded but not charged. Before you approve you see the trade value, the Vertal fee, gas, maximum
          slippage, exchange fees and the estimated amount you receive.
        </P>
        <H3>Practice and research</H3>
        <P>
          Paper trading with a virtual balance at real prices, a Backtest Lab on real historical data, a portfolio
          with CSV export, and alerts that only notify. A strategy is shown only if it beats buy-and-hold on data it
          never saw, after fees and slippage. Polymarket is not available.
        </P>
        <P>
          Full guide:{' '}
          <a className="text-primary hover:underline" href={TRADE_AI_DOCS_PATHS.en}>English</a>,{' '}
          <a className="text-primary hover:underline" href={TRADE_AI_DOCS_PATHS['pt-BR']} hrefLang="pt-BR" lang="pt-BR">Português</a>,{' '}
          <a className="text-primary hover:underline" href={TRADE_AI_DOCS_PATHS.es} hrefLang="es" lang="es">Español</a>
        </P>
      </>
    ),
  },
  {
    id: 'social-posts',
    title: 'Social auto-posting',
    icon: Megaphone,
    group: 'Core Features',
    content: (
      <>
        {!SOCIAL_POSTS_LIVE && (
          <p className="mb-3 inline-block rounded border border-amber-500/40 px-2.5 py-0.5 text-sm text-amber-300">
            Early access: not turned on for every account yet
          </p>
        )}
        <H2>Social auto-posting</H2>
        <P>
          Ask Vertal Chat to post about your business on your own social accounts. It writes the post, shows
          it to you, and publishes only after you say yes. It can post once now, once at a time you pick, or
          keep posting every few hours, rotating your products and links.
        </P>
        <H3>1. Connect your accounts</H3>
        <P>
          Social accounts use the same connections as Vertal Fluxos. Open{' '}
          <Link to="/connectors" className="text-primary hover:underline">Connectors</Link> and connect X,
          your Facebook Page, Instagram or LinkedIn. You connect each one once; Vertal Chat and Dona Maria Pix
          both use that same connection. Vertal never asks for your social media password in the chat.
        </P>
        <H3>2. Ask in the chat</H3>
        <Pre>{`"Write a post about my new cake menu and publish it on X"
"Post this tomorrow at 9am on my Facebook Page"
"Post about my store every 3 hours, rotating my products"
"Show my scheduled posts"   "Pause the series"   "Resume"   "Cancel it"`}</Pre>
        <H3>3. Approve the first post</H3>
        <P>
          Before anything goes out, a card shows the exact text of the first post and the plan (networks,
          time, how often). Nothing is posted until you tap <strong>Allow</strong>. Resuming a paused series
          shows the card again. In a series, each later post is written fresh, so your followers do not see
          the same text twice (it avoids repeating your last 12 posts).
        </P>
        <H3>Built-in limits that protect your account</H3>
        <UL>
          <li>At most 12 posts per network per day, and at least 1 hour between posts.</li>
          <li>Up to 5 active series per account, and at most 3 @mentions per post.</li>
          <li>On X, posts fit in 280 characters (each link counts as 23).</li>
          <li>If a post fails for a temporary reason, it tries again at most 2 times.</li>
          <li>
            If a network flags a post as spam or restricts it, the connection is lost, or you run out of
            credits, the series <strong>stops</strong> and tells you in the chat. It only starts again when you
            ask to resume and approve it.
          </li>
        </UL>
        <H3>Post through your browser (no API)</H3>
        <P>
          For most accounts, posts go out this way. Instead of a connection, Vertal can post from your own browser session in{' '}
          <strong>Vertal Navigator</strong>, the cloud browser inside the chat. Say{' '}
          <Code>post it through the browser</Code> (or <Code>posta pelo navegador</Code>), or accept when the
          chat offers it because the network&apos;s API is not available (for example X without API credit, a
          Meta review still pending, LinkedIn or Threads).
        </P>
        <UL>
          <li>
            <strong>First time:</strong> the chat opens the Navigator on the network&apos;s login page and you
            sign in yourself. Your password and 2FA code go only into the secure card; Vertal never sees or
            stores them. Your login stays saved in your own Navigator browser for the next posts.
          </li>
          <li>
            <strong>Every post:</strong> you approve the exact text first. Vertal types that exact text, checks
            it in the editor, publishes, and saves the link to the post.
          </li>
          <li>
            <strong>Series:</strong> each scheduled post opens your browser on the server. If the network logs
            you out or asks for a captcha or a code, the series <strong>pauses</strong> and the chat asks you to
            sign in again; it never types a password or code for you. If Vertal clicked publish but the network
            did not confirm, it does not try again (the post may be up) and tells you to check.
          </li>
          <li>
            Stricter limits to protect your account: at least <strong>4 hours</strong> between two posts on the
            same network (with a few random minutes added, so it doesn&apos;t look like a bot), at most 6 posts per
            network per day, 3 @mentions, 280 characters on X. A spam or restriction warning stops the series.
          </li>
          <li>
            Works on X, Instagram (with a photo), your Facebook Page (give its address, like
            facebook.com/yourpage), LinkedIn (personal profile) and Threads. In Vibe Code, type{' '}
            <Code>/postar</Code> to post about the app you are building.
          </li>
        </UL>
        <Callout type="warn">
          Social networks limit automated activity in their terms (X, Meta, LinkedIn and Threads all have rules
          about automation and bots). Browser posting uses your own account, at a human pace and only with your
          approval, but a network can still limit or suspend an account it considers automated. Use it for your
          own posts, keep the volume low, and stop if the network warns you.
        </Callout>
        <H3>Networks</H3>
        <UL>
          <li><strong>X</strong>: available through the browser.</li>
          <li>
            <strong>Facebook Page</strong> and <strong>Instagram</strong>: requires review. Until Meta
            approves the Vertal app, only test accounts can post. Instagram posts need a photo.
          </li>
          <li><strong>LinkedIn</strong>: through the browser; by connection coming soon (requires a Vertal LinkedIn app).</li>
          <li><strong>Threads</strong>: through the browser only.</li>
          <li>
            <strong>TikTok</strong>: not supported for text posts. TikTok only accepts videos and photos, and
            posts stay private until TikTok audits the app.
          </li>
          <li>
            <strong>YouTube</strong>: not supported. YouTube has no API for community posts; Shorts need a
            video upload.
          </li>
        </UL>
        <H3>Credits</H3>
        <P>
          Writing drafts, listing, pausing and cancelling are free. Each post published through the browser
          costs <strong>3 credits</strong>. The approval card shows the price before you turn on a post or a
          series, and credits are only used when a post actually goes out: if a post fails, its 3 credits are
          refunded. If you don&apos;t have enough credits, nothing is posted or scheduled and the chat tells you
          how many you need.
          For Dona Maria Pix merchants, posting is planned to be free.
        </P>
        <Callout type="info">
          Your posts go out from your own accounts, so each network&apos;s own rules apply. You can pause or
          cancel any series at any time by asking in the chat.
        </Callout>
      </>
    ),
  },
  {
    id: 'grow-online',
    title: 'Grow online',
    icon: Megaphone,
    group: 'Core Features',
    content: (
      <>
        {!WEB_GROWTH_LIVE && (
          <p className="mb-3 inline-block rounded border border-amber-500/40 px-2.5 py-0.5 text-sm text-amber-300">
            Early access: not turned on for every account yet
          </p>
        )}
        <H2>Grow online</H2>
        <P>
          Grow online watches the conversations in your niche, finds the ones doing far better than usual right
          now, and helps you join them with a useful reply or a post of your own. You choose every reply and
          every post. Nothing is published without your approval, and reach comes from real conversations,
          never from fake activity.
        </P>
        <H3>1. Tell it your niche</H3>
        <P>
          Open <Code>/crescer</Code> or ask Vertal Chat. Add what you talk about, a few topics, how you write,
          your languages, your goal (for example 1,000 followers by a date), the places you want to grow (X,
          LinkedIn, Threads, Instagram, Facebook Page, Bluesky, communities and forums, your website) and the X
          accounts you want to follow.
        </P>
        <H3>2. Run the radar</H3>
        <P>
          The radar reads public posts and discussions, scores them (fresh, above the usual pace, many bookmarks
          and replies, on your topic) and shows the best ones as cards. Each card has three reply angles written
          in your voice and your language. Pick one, edit it, and approve it. The card then opens the post so
          you publish the reply yourself.
        </P>
        <Pre>{`"Run the radar on my niche"
"Write 3 X posts with sources about what is trending"
"Find article ideas for my website"
"Show today's report"`}</Pre>
        <H3>3. Learn from your numbers</H3>
        <P>
          Grow online reads the numbers of your own X posts through your Vertal Navigator session, or you paste
          numbers from any network. It records which angles, formats and hours worked and uses that in the next
          drafts. Each night it can remind you to open a short report with real numbers only.
        </P>
        <H3>Limits that protect your account</H3>
        <UL>
          <li>At most 10 approved replies a day (you can set fewer), one per author per day, never the same text twice.</li>
          <li>At most 3 new posts per network per day, 2 @mentions and 2 hashtags per text.</li>
          <li>No fake followers, likes or views, no bots, no multiple accounts, no automatic follow, like or DM.</li>
          <li>If a network asks you to sign in or solve a check, Grow online stops and tells you.</li>
        </UL>
        <H3>Marketing Squad</H3>
        <P>
          When you call the Marketing Squad, its spy and trends agents use what the radar found, the comments
          agent uses your approved replies, the metrics agent uses your report, and the publisher suggests
          posts that go through the same approval card.
        </P>
        <H3>Credits</H3>
        <P>
          Setting up, approving replies and the report are free. The price of a radar run and of a published
          post is not final yet and will be shown before launch.
        </P>
      </>
    ),
  },
  {
    id: 'creative-studio',
    title: 'Creative Studio',
    icon: Film,
    group: 'Creative Suite',
    content: (
      <>
        <H2>Creative Studio</H2>
        <P>
          The Creative Studio at <Code>/creative</Code> bundles every media tool in a
          single panel: chat, images, video, music, ebooks, shorts, avatars and download
          utilities.
        </P>
        <Callout type="info">
          <strong>Open to everyone.</strong> Since November 4, 2026 the Creative Economy panel
          and Canvas are available to every signed-in user. The launch switch is{' '}
          <Code>FEATURES.creativeEconomy</Code> in <Code>src/config/features.ts</Code>; setting it
          back to <Code>false</Code> restores the under-construction notice (admins only).
        </Callout>
        <H3>Tools</H3>
        <UL>
          <li>Chat AI assistant with file attach.</li>
          <li>Image generation (Nano Banana, Stable Diffusion variants).</li>
          <li>Video creation and clip cutting.</li>
          <li>Avatar studio with crop, progress steps and audit trail.</li>
          <li>Music generation through Suno.</li>
          <li>Ebook composer with cover and chapter generation.</li>
          <li>Downloader for YouTube and social media assets.</li>
        </UL>
      </>
    ),
  },
  {
    id: 'runwayml',
    title: 'RunwayML',
    icon: Film,
    group: 'Creative Suite',
    content: (
      <>
        <H2>RunwayML Integration</H2>
        <P>
          High-end video generation powered by the <Code>runway-generate</Code> edge
          function. Available in the Builder and Canvas surfaces.
        </P>
        <H3>Endpoints</H3>
        <UL>
          <li>Text-to-video</li>
          <li>Image-to-video</li>
          <li>Video-to-video restyle</li>
          <li>Inpainting / outpainting on frames</li>
        </UL>
        <H3>Pricing</H3>
        <P>
          Each generation costs <strong>28 credits</strong> and is logged in the credit
          ledger with provider, latency and API cost telemetry.
        </P>
      </>
    ),
  },
  {
    id: 'agents',
    title: 'Agents Hub',
    icon: Bot,
    group: 'Creative Suite',
    content: (
      <>
        <H2>Agents Hub</H2>
        <P>
          The Agents Hub at <Code>/agents</Code> exposes the Creative Studio agents as
          standalone microservices. Each agent runs as an edge function with:
        </P>
        <UL>
          <li>Atomic credit deduction via the <Code>execute_atomic_credit_deduction</Code> RPC.</li>
          <li>Job tracking in the <Code>agent_jobs</Code> table.</li>
          <li>Full audit trail for compliance and debugging.</li>
          <li>Streaming responses where supported by the underlying model.</li>
        </UL>
        <Callout type="info">
          Agents are composable — chain them together by passing the output of one job as
          the input of another using the orchestrator at <Code>/orchestrator</Code>.
        </Callout>
      </>
    ),
  },
  {
    id: 'vibe-agents',
    title: 'Vibe Agents',
    icon: Workflow,
    group: 'Creative Suite',
    content: (
      <>
        <H2>Vibe Agents</H2>
        <P>
          At <Code>/vibe-agents</Code> users describe an agent in plain language. The AI picks its
          tools, the user approves them in <strong>Explain Mode</strong>, and every run shows a
          step-by-step timeline. Agents can create and run other agents.
        </P>
        <H3>Tools</H3>
        <UL>
          <li><strong>Read web pages</strong> — public https pages only; every redirect is re-validated.</li>
          <li><strong>Slack, e-mail (Gmail), GitHub</strong> — through the user&apos;s own connections, never a platform-wide key.</li>
          <li><strong>Run Python</strong> — an E2B sandbox per run with Pandas, NumPy, scikit-learn and Matplotlib.</li>
          <li><strong>Create / run agents</strong> — a created agent never gets more tools than its creator.</li>
        </UL>
        <H3>Credits</H3>
        <P>
          Metered like the rest of the platform, plus 1 credit per run: <strong>1 credit</strong> per
          run, <strong>1 per AI step</strong> (like a chat message, sub-agents included) and{' '}
          <strong>1 per Python run</strong> (like a generation). A run starts at 2 credits. If credits
          run out mid-run the agent stops and keeps only what it used; a failed run is fully refunded.
        </P>
        <H3>Guardrails</H3>
        <UL>
          <li>Per run, shared with sub-agents: 12 AI steps, 5 external actions (messages, e-mails, issues), nesting depth 2.</li>
          <li>Python: code sent base64-encoded, 60 s per execution, pip installs only from an allowlist.</li>
          <li>Agents and runs are private to their owner (RLS); writes go through the <Code>vibe-agents</Code> edge function.</li>
        </UL>
        <Callout type="info">
          Secrets: <Code>OPENROUTER_API_KEY</Code> (required), <Code>E2B_API_KEY</Code> (Python),
          optional <Code>VIBE_AGENT_MODEL</Code> and <Code>VIBE_SANDBOX_TEMPLATE</Code>. Full
          reference in <Code>docs/VIBE_AGENTS.md</Code>.
        </Callout>
      </>
    ),
  },
  {
    id: 'game-engine',
    title: 'Quantum Game Engine',
    icon: Gamepad2,
    group: 'Creative Suite',
    content: (
      <>
        <H2>Quantum Game Engine</H2>
        <P>
          The <Code>/game</Code> module ships a complete browser-based game engine built
          on Three.js with WebGPU acceleration.
        </P>
        <H3>Pillars</H3>
        <UL>
          <li>Entity Component System (ECS) for deterministic gameplay.</li>
          <li>Procedural world generation — terrain, biomes, dungeons.</li>
          <li>AI-driven NPCs with persistent memory and emotion.</li>
          <li>WGSL shader sanitiser blocking DoS / TDR attacks before they reach the GPU.</li>
          <li>Physics, particle systems and cinematic post-processing.</li>
        </UL>
        <H3>Security: WGSL Guardian</H3>
        <P>
          Every shader is statically analysed before compilation. Patterns like infinite
          loops, unbounded runtime arrays and atomic abuse are rejected with HTTP 403.
        </P>
        <H3>Modules &amp; Routes</H3>
        <UL>
          <li><Code>/game</Code> — Hub with the AI-driven sandbox world.</li>
          <li><Code>/game/editor</Code> — Visual scene editor for entities and components.</li>
          <li><Code>/game/retro</Code> — 8-bit/16-bit canvas renderer (palette, sprites, tilemaps).</li>
          <li><Code>/game/rpg</Code> — Turn-based RPG template with battles, inventory and dialogue.</li>
          <li><Code>/game/metaverse</Code> — Realtime multiplayer 3D rooms (presence + broadcast).</li>
          <li><Code>/game/sdk</Code> — Public <Code>@kubo/sdk</Code> playground for external developers.</li>
        </UL>
        <H3>SDK Usage</H3>
        <P>
          Import the public surface from <Code>@/sdk</Code> to embed any template in a
          third-party app: <Code>createRetroGame</Code>, <Code>createRpgGame</Code> and{' '}
          <Code>createMetaverseRoom</Code> wrap the engines behind a stable contract.
          React bindings live in <Code>@/sdk/react</Code> (<Code>useRetroGame</Code>,{' '}
          <Code>useMetaverseRoom</Code>).
        </P>
      </>
    ),
  },
  {
    id: 'anywhere',
    title: 'Vertal Anywhere',
    icon: Globe,
    group: 'Platform',
    content: (
      <>
        <H2>Vertal Anywhere</H2>
        <P>
          One workspace, two execution models. The project state (branch, open files, AI
          conversation, Git history) lives in the backend, so nothing is ever trapped on a
          single device — continuity between phone, tablet and desktop comes for free.
        </P>
        <H3>Mobile — the device never executes code</H3>
        <P>
          On iOS, iPadOS and Android the client only <em>commands</em> remote execution: a
          native editor over a local copy of the files, a terminal client streaming an
          ephemeral Vertal Cloud container, Git through the API (never a local binary), a live
          preview rendered from the cloud build, and a push notification when a build or
          deploy finishes. Android uses FCM where iOS uses APNs.
        </P>
        <H3>Desktop — Vertal Local Agent</H3>
        <P>
          On Windows, macOS and Linux a single signed background daemon runs everything on
          your own hardware: real terminal, real local <Code>git</Code>, and a bridge
          extension that works in both VS Code and Cursor. Access is granted per project
          folder, never filesystem-wide.
        </P>
        <H3>Billing</H3>
        <UL>
          <li>
            <strong>Mobile</strong> — per active container minute (1 credit/min, build 2,
            deploy 4), charged on the same ledger.
          </li>
          <li>
            <strong>Desktop</strong> — per AI action, exactly like Vibe Code on the web:
            there is no container to host, so terminal commands and git operations are free.
          </li>
        </UL>
        <P>
          Full comparison and downloads live on the <Code>/anywhere</Code> page.
        </P>
      </>
    ),
  },
  {
    id: 'credits',
    title: 'Credits & Plans',
    icon: CreditCard,
    group: 'Monetization',
    content: (
      <>
        <H2>Credits & Plans</H2>
        <P>
          Every action consumes credits from the user&apos;s balance. The credit ledger is
          atomic, real-time and visible in the dashboard.
        </P>
        <H3>Plans</H3>
        <P>
          Only plans up to <strong>US$ 49.99/month</strong> are sold. Annual billing saves
          20%; Lifetime is a one-time payment of 6× the monthly price.
        </P>
        <UL>
          <li>
            <strong>Free</strong>: US$ 0, 5 credits on signup, no pop-up ads.
          </li>
          <li>
            <strong>Starter</strong>: US$ 4.99/mo, 5 credits/day, no pop-up ads.
          </li>
          <li>
            <strong>Pro</strong>: US$ 19.99/mo, 5 credits/day, no pop-up ads, email support.
          </li>
          <li>
            <strong>Premium 1</strong>: US$ 49.99/mo, 5 credits/day, no pop-up ads, email support.
          </li>
        </UL>
        <Callout type="info">
          Premium 2, Business and Enterprise are no longer sold. Existing subscriptions keep
          working until cancelled. Checkout rejects any plan above US$ 49.99.
        </Callout>
        <H3>Ads policy</H3>
        <P>
          Only <strong>Free</strong> and <strong>Starter</strong> show interstitial ads. Every
          other plan is locked ad-free, with or without a partnership agreement. Admins never
          see ads, and ads never fire on <Code>/auth</Code>, <Code>/pricing</Code>,{' '}
          <Code>/checkout</Code> or <Code>/recompensas</Code>. Source of truth:{' '}
          <Code>AD_SUPPORTED_PLANS</Code> in <Code>src/lib/planConfig.ts</Code> (details in{' '}
          <Code>docs/PLANOS_E_ANUNCIOS.md</Code>).
        </P>
        <P>
          Rewards (<Code>/recompensas</Code>) are opt-in on every plan: users watch them only if they want extra credits.
        </P>
        <H3>Earning credits</H3>
        <UL>
          <li>Daily streak bonuses and gamification badges.</li>
          <li>Rewards page — rewarded video, Kubo music and Vertal Node (opt-in, every plan).</li>
          <li>Referrals — 50 credits per invite. The invited user earns 5 credits per day, every 24 hours on login.</li>
          <li>Public leaderboard rewards for top creators.</li>
        </UL>
        <H3>Anti-fraud</H3>
        <P>
          Watch timers, IP + user fingerprinting and RLS-scoped tracking tables prevent
          credit farming. All reward paths are server-validated.
        </P>
      </>
    ),
  },
  {
    id: 'payments',
    title: 'Payments',
    icon: CreditCard,
    group: 'Monetization',
    content: (
      <>
        <H2>Payments</H2>
        <P>
          Stripe Checkout is the primary processor, with Polar as fallback. Webhooks
          update the <Code>subscription</Code> table and refresh the user&apos;s edit
          limit in real time.
        </P>
        <H3>Stripe Connect</H3>
        <P>
          Creators can onboard as Stripe Connect <strong>Express</strong> accounts (BR /
          BRL by default) and receive payouts via Destination Charges. The flow is
          v1-compatible and fully embedded.
        </P>
      </>
    ),
  },
  {
    id: 'auth',
    title: 'Authentication',
    icon: Shield,
    group: 'Platform',
    content: (
      <>
        <H2>Authentication</H2>
        <P>
          Supabase Auth handles email, magic link, Google OAuth and GitHub OAuth (with
          state-based <Code>returnUrl</Code> for deep linking back to the Builder).
        </P>
        <H3>Best practices</H3>
        <UL>
          <li>
            Edge functions always validate the JWT with <Code>auth.getUser()</Code> — never
            trust the raw token.
          </li>
          <li>
            Roles live in a dedicated <Code>user_roles</Code> table to prevent privilege
            escalation.
          </li>
          <li>
            The <Code>has_role()</Code> security-definer function powers RLS policies for
            admin views.
          </li>
        </UL>
      </>
    ),
  },
  {
    id: 'database',
    title: 'Database & RLS',
    icon: Shield,
    group: 'Platform',
    content: (
      <>
        <H2>Database & Row Level Security</H2>
        <P>
          Every table in the <Code>public</Code> schema enforces RLS. Migrations follow a
          strict pattern: <Code>CREATE TABLE</Code> → <Code>GRANT</Code> →{' '}
          <Code>ENABLE RLS</Code> → <Code>CREATE POLICY</Code>.
        </P>
        <H3>Public vs private</H3>
        <UL>
          <li>
            <strong>Public</strong>: leaderboard views, badges, basic profile fields.
          </li>
          <li>
            <strong>Owner-scoped</strong>: projects, agent jobs, credit ledger entries.
          </li>
          <li>
            <strong>Admin-only</strong>: orchestrator config, domain transfer codes, rate
            limits.
          </li>
        </UL>
        <H3>CI Security Gate</H3>
        <P>The CI pipeline rejects PRs that introduce:</P>
        <UL>
          <li>SECURITY DEFINER functions without <Code>SET search_path</Code>.</li>
          <li>Public-schema tables without RLS.</li>
          <li>Broad <Code>GRANT ALL</Code> to <Code>authenticated</Code> or <Code>anon</Code>.</li>
        </UL>
      </>
    ),
  },
  {
    id: 'emails',
    title: 'Emails',
    icon: Mail,
    group: 'Platform',
    content: (
      <>
        <H2>Email Infrastructure</H2>
        <P>
          Transactional emails are sent through Resend from the verified domain{' '}
          <Code>vertalrun.com</Code>, with each feature sending its own email from its own
          server function.
        </P>

        <H3>Triggers</H3>
        <UL>
          <li>Account: welcome, magic link, password reset, reauthentication.</li>
          <li>Referrals: notification when a friend signs up.</li>
          <li>Domain transfer: status updates and auth codes.</li>
        </UL>
        <Callout type="warn">
          {APP_NAME} does not support marketing emails or bulk campaigns. All sends are
          recipient-triggered and respect the unsubscribe registry.
        </Callout>
      </>
    ),
  },
  {
    id: 'domains',
    title: 'Domains',
    icon: Globe,
    group: 'Platform',
    content: (
      <>
        <H2>Domain Management</H2>
        <P>
          Buy or transfer a domain directly from <Code>/domains</Code>. The integration
          uses the IONOS API for search, registration and DNS transfer flows. Transfers
          require an auth code that is stored encrypted and only accessible by the owner.
        </P>
      </>
    ),
  },
  {
    id: 'deploy',
    title: 'Deployment',
    icon: Cloud,
    group: 'Platform',
    content: (
      <>
        <H2>Deployment</H2>
        <H3>Cloudflare (frontend and edge)</H3>
        <UL>
          <li>Connect the GitHub repo and Cloudflare deploys on every push to <Code>main</Code>, with a preview for each branch.</li>
          <li>
            Configure env vars in Cloudflare Dashboard → Workers &amp; Pages → Settings → Variables:{' '}
            <Code>VITE_SENTRY_DSN</Code>, <Code>VITE_API_URL</Code>.
          </li>
          <li>Custom domains and DNS are managed in the same Cloudflare account.</li>
        </UL>
        <H3>Vertal Cloud (containers)</H3>
        <UL>
          <li>Builds, renders, terminals and backend services run in isolated Vertal Cloud containers.</li>
          <li>Each run is billed in credits and the container is closed when the session ends.</li>
        </UL>
        <H3>IPFS (decentralised)</H3>
        <P>
          Published projects can be pinned to IPFS via web3.storage in one click from the
          Connectors hub.
        </P>
      </>
    ),
  },
  {
    id: 'embed',
    title: 'Embed on any website',
    icon: Code2,
    group: 'Platform',
    content: (
      <>
        <H2>Embed Vertal Dev on any website</H2>
        <P>
          Paste this code into any website or app. People can describe an app, see the live
          preview, publish it and open the result, right inside your page.
        </P>
        <Pre>{VERTAL_DEV_EMBED_SNIPPET}</Pre>
        <UL>
          <li>Sign-in opens in a new window, never inside your page, so passwords are never typed in a frame.</li>
          <li>Optional: add <Code>theme=light</Code> or <Code>theme=dark</Code> to the URL. Keep <Code>ref=</Code> to credit your referral link.</li>
          <li>Some browsers (Safari, private windows) block sign-in inside frames. The embed then shows an <Code>Open in Vertal Dev</Code> button that opens a new tab.</li>
          <li>Only <Code>/embed</Code> can be framed. Sign-in, dashboard and settings pages still can't be shown inside other sites, to keep accounts safe.</li>
        </UL>
      </>
    ),
  },
  {
    id: 'api',
    title: 'Edge Functions API',
    icon: Code2,
    group: 'Developers',
    content: (
      <>
        <H2>Edge Functions API</H2>
        <P>
          Edge functions are invoked from the client using the typed Supabase client:
        </P>
        <Pre>{`import { supabase } from '@/integrations/supabase/client'

const { data, error } = await supabase.functions.invoke('runway-generate', {
  body: { prompt: 'A spaceship over a neon city', duration: 5 }
})`}</Pre>
        <H3>Conventions</H3>
        <UL>
          <li>Every function validates the caller via <Code>auth.getUser()</Code>.</li>
          <li>Credit-consuming functions call the atomic deduction RPC before the work.</li>
          <li>All responses follow <Code>{`{ success, data, error }`}</Code>.</li>
        </UL>
      </>
    ),
  },
  {
    id: 'security',
    title: 'Security',
    icon: Shield,
    group: 'Developers',
    content: (
      <>
        <H2>Security Model</H2>
        <UL>
          <li>Strict RLS on every public-schema table (40+ enforced).</li>
          <li>AES-256 encryption for connector credentials.</li>
          <li>WGSL shader sanitiser before any GPU compile.</li>
          <li>Branch protection requiring Playwright + Fuzz tests on <Code>main</Code>.</li>
          <li>Atomic credit ledger prevents race conditions on balance updates.</li>
          <li>JWT validated server-side on every privileged operation.</li>
        </UL>
        <Callout type="info">
          Full security checklist lives in <Code>docs/SECURITY_CHECKLIST.md</Code> in the
          repository.
        </Callout>
      </>
    ),
  },
  {
    id: 'community',
    title: 'Community & Support',
    icon: DiscordLogo,
    group: 'Developers',
    content: (
      <>
        <H2>Community & Support</H2>
        <P>
          Join the {APP_NAME} community on Discord to ask questions, share what you built, report
          bugs and hear about new features first. Follow our WhatsApp channel for news and updates.
        </P>
        <p className="mb-6">
          <a
            href={DISCORD_INVITE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-secondary/40 px-4 py-2.5 text-[15px] font-medium text-foreground transition-colors hover:bg-secondary/70"
          >
            <DiscordLogo className="h-5 w-5" />
            Join us on Discord
          </a>
          <a
            href={WHATSAPP_CHANNEL_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="ml-3 mt-3 inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-secondary/40 px-4 py-2.5 text-[15px] font-medium text-foreground transition-colors hover:bg-secondary/70 sm:mt-0"
          >
            <WhatsAppLogo className="h-5 w-5" />
            Follow on WhatsApp
          </a>
        </p>
        <P>
          Discord invite: <a href={DISCORD_INVITE_URL} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">discord.gg/6pXnxJdKr</a>. WhatsApp channel: <a href={WHATSAPP_CHANNEL_URL} target="_blank" rel="noopener noreferrer" className="text-primary underline underline-offset-2">whatsapp.com/channel/0029Vb9h1KnGJP88C7gNvL2q</a>.
          For account or billing help you can also use the <Link to="/support" className="text-primary underline underline-offset-2">Support</Link> page.
        </P>
      </>
    ),
  },
]

const groups = Array.from(new Set(sections.map((s) => s.group)))

export default function DocsPage() {
  const [active, setActive] = useState<string>(sections[0].id)
  const [query, setQuery] = useState('')

  useEffect(() => {
    const hash = window.location.hash.replace('#', '')
    if (hash && sections.find((s) => s.id === hash)) setActive(hash)
  }, [])

  useEffect(() => {
    window.history.replaceState(null, '', `#${active}`)
  }, [active])

  const filtered = useMemo(() => {
    if (!query) return sections
    const q = query.toLowerCase()
    return sections.filter((s) => s.title.toLowerCase().includes(q))
  }, [query])

  const current = sections.find((s) => s.id === active) ?? sections[0]

  return (
    <SitePage>
      <h1 className="sr-only">{APP_NAME} documentation</h1>
      <div className="mx-auto grid max-w-6xl gap-12 px-6 pb-24 pt-12 lg:grid-cols-[240px_1fr]">
        {/* Sidebar */}
        <aside aria-label="Documentation" className="self-start lg:sticky lg:top-20">
          <div className="relative mb-4">
            <SearchIcon className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search the docs"
              aria-label="Search the docs"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-10 rounded-md border-border bg-card pl-9"
            />
          </div>
          <nav className="space-y-6">
            {groups.map((group) => {
              const items = filtered.filter((s) => s.group === group)
              if (!items.length) return null
              return (
                <div key={group}>
                  <p className="mb-2 px-3 text-[13px] font-semibold text-foreground">
                    {group}
                  </p>
                  <div className="space-y-0.5">
                    {items.map((s) => {
                      const Icon = s.icon
                      const isActive = s.id === active
                      return (
                        <button
                          key={s.id}
                          onClick={() => setActive(s.id)}
                          aria-current={isActive ? 'page' : undefined}
                          className={`flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-[13px] transition-colors ${
                            isActive
                              ? 'bg-white/[0.06] text-foreground'
                              : 'text-muted-foreground hover:bg-white/[0.03] hover:text-foreground'
                          }`}
                        >
                          <Icon className="h-3.5 w-3.5 flex-shrink-0" />
                          <span>{s.title}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </nav>
        </aside>

        {/* Content */}
        <motion.div
          key={current.id}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2 }}
          className="min-w-0 max-w-3xl"
        >
          {/* Hallmark: no eyebrow above the heading; the group name stays in the sidebar. */}
          {current.content}

          <div className="mt-16 flex items-center justify-between border-t border-white/[0.06] pt-6 text-[15px]">
            {(() => {
              const idx = sections.findIndex((s) => s.id === current.id)
              const prev = idx > 0 ? sections[idx - 1] : null
              const next = idx < sections.length - 1 ? sections[idx + 1] : null
              return (
                <>
                  {prev ? (
                    <button
                      onClick={() => setActive(prev.id)}
                      className="text-muted-foreground hover:text-foreground transition-colors"
                    >
                      ← {prev.title}
                    </button>
                  ) : (
                    <span />
                  )}
                  {next ? (
                    <button
                      onClick={() => setActive(next.id)}
                      className="text-primary hover:text-primary/80 transition-colors font-medium"
                    >
                      {next.title} →
                    </button>
                  ) : (
                    <span />
                  )}
                </>
              )
            })()}
          </div>
        </motion.div>
      </div>
    </SitePage>
  )
}
