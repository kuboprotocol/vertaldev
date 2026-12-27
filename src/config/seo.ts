/**
 * Títulos e descrições das páginas públicas. Usados no navegador
 * (`usePageSeo`) e no HTML pré-renderizado do build (`vite-plugins/seo.ts`),
 * para que buscadores e redes sociais vejam o mesmo texto sem rodar JavaScript.
 */
import { APP_NAME, BRAND } from './brand'
import { ALTERNATIVES, type Alternative } from './alternatives'

/** Limites que Bing e Google mostram sem cortar (o Bing aponta como problema acima disso). */
export const TITLE_MAX = 65
export const DESCRIPTION_MAX = 155

/** Corta no último espaço antes do limite e fecha com "…". */
export function clampText(text: string, max: number): string {
  const t = text.trim()
  if (t.length <= max) return t
  const cut = t.slice(0, max - 1)
  const space = cut.lastIndexOf(' ')
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:—–-]+$/, '')}…`
}

export interface RouteSeo {
  title: string
  description: string
}

const searchedNames = ALTERNATIVES.filter((a) => a.category !== 'concept')
  .map((a) => a.name)
  .join(', ')

/** Home ("/") is written in English (see src/pages/Index.tsx). */
export const HOME_SEO: RouteSeo = {
  title: `${APP_NAME}: build apps with AI | Vibe coding and Web3`,
  description: `Describe your idea and ${APP_NAME}'s AI coding agent builds the app: backend, connectors, Web3 and your own domain. Free plan available.`,
}

export const ALTERNATIVES_INDEX_SEO: RouteSeo = {
  title: `Alternativas a Lovable, Replit e Cursor — ${APP_NAME}`,
  description: `Compare o ${APP_NAME} com ${searchedNames}. Crie apps com IA, backend, Web3 e domínio em um só lugar.`,
}

/** Demais páginas públicas (as do sitemap). */
export const ROUTE_SEO: Record<string, RouteSeo> = {
  '/': HOME_SEO,
  '/alternativas': ALTERNATIVES_INDEX_SEO,
  // English pages (see src/config/siteLanguage.ts).
  '/pricing': {
    title: `Pricing and plans | ${APP_NAME}`,
    description: `${APP_NAME} plans: start for free and pay with clear credits to build apps with AI, a backend and Web3.`,
  },
  '/download': {
    title: `Download the app and the local agent | ${APP_NAME}`,
    description: `Download ${APP_NAME} for Windows, macOS, Linux and mobile, and the extension for VS Code.`,
  },
  '/docs': {
    title: `Docs: AI app builder and AI coding agent | ${APP_NAME}`,
    description: `How to build apps with AI on ${APP_NAME}: vibe coding, the AI coding agent, connectors and API keys, backend, Web3, domains and deploys.`,
  },
  '/support': {
    title: `Support | ${APP_NAME}`,
    description: `Contact the ${APP_NAME} team and get help to build and publish your apps.`,
  },
  '/anywhere': {
    title: `Vertal Anywhere | ${APP_NAME}`,
    description: `Use the ${APP_NAME} agent on your computer and on your phone, from anywhere.`,
  },
  '/terms': {
    title: `Terms of Service | ${APP_NAME}`,
    description: `Terms of Service of ${APP_NAME}, a product of ${BRAND.company}.`,
  },
  '/privacy': {
    title: `Privacy Policy | ${APP_NAME}`,
    description: `How ${APP_NAME}, a product of ${BRAND.company}, handles your data.`,
  },
}

export function alternativeSeo(alt: Alternative): RouteSeo & { heading: string } {
  if (alt.category === 'concept') {
    return {
      heading: `${alt.name}: crie apps com IA no ${APP_NAME}`,
      title: `${alt.name}: a plataforma para criar apps com IA — ${APP_NAME}`,
      description: `${alt.summary} No ${APP_NAME} (${BRAND.domain}) você vai da ideia ao app publicado com backend, Web3 e domínio.`,
    }
  }
  return {
    heading: `Alternativa ao ${alt.name}: ${APP_NAME} vs ${alt.name}`,
    title: `Alternativa ao ${alt.name} — ${APP_NAME} vs ${alt.name}`,
    description: `${alt.summary} Veja quando o ${APP_NAME} (${BRAND.domain}) é a melhor escolha: IA, backend, Web3 e domínio em um só lugar.`,
  }
}

/**
 * Resumo estático da documentação (/docs) para o HTML pré-renderizado: buscadores leem o conteúdo
 * sem rodar JavaScript. Espelha as seções de src/pages/DocsPage.tsx (só títulos e uma linha cada).
 */
export const DOCS_OVERVIEW: Array<{ id: string; title: string; summary: string }> = [
  { id: 'introduction', title: 'Introduction', summary: `${APP_NAME} is an AI app builder: describe your idea and the AI coding agent builds a working app with a backend.` },
  { id: 'quickstart', title: 'Quickstart', summary: 'Create an account, describe the app in plain words, preview it live and publish it.' },
  { id: 'builder', title: 'Builder and Vibe Code', summary: 'Vibe coding with an AI agent that plans, writes, reviews and fixes code, with checkpoints.' },
  { id: 'connectors', title: 'Connectors', summary: 'Connect GitHub, Stripe, Gmail, Spotify, Slack, Supabase and more; API keys stay in an encrypted vault.' },
  { id: 'ai-agent-commands', title: 'Slash commands, guided connectors and memory', summary: 'Type / for commands, let the agent guide you to the right connector, and an agent memory that learns from fixed errors.' },
  { id: 'vertal-skills', title: 'Vertal Skills', summary: '5,000 open-source Agent Skills (SKILL.md) in Vertal Chat and Vibe Code. The agent picks the 1 to 3 that fit your request. Free, on for every account.' },
  { id: 'trade-ai', title: 'Vertal Trade AI', summary: 'Private beta, testnet only: non-custodial crypto trading in Vertal Chat. Eight AI agents analyse; you approve and sign every trade in your own wallet. Not investment advice.' },
  { id: 'social-posts', title: 'Social auto-posting', summary: 'Vertal Chat writes, schedules and publishes posts on your own social accounts through your browser, only after you approve: 3 credits per post, refunded if it fails, at least 4 hours between posts.' },
  { id: 'creative-studio', title: 'Creative Studio', summary: 'Images, video, music and design generated with AI inside the same workspace.' },
  { id: 'vibe-agents', title: 'Agents and automations', summary: 'AI agents and workflows that run tasks for your app and your business.' },
  { id: 'payments', title: 'Payments and credits', summary: 'Clear credits per AI request, a free plan and payments for the apps you build.' },
  { id: 'auth', title: 'Auth, database and emails', summary: 'Sign-in, a Postgres database with row-level security and transactional emails.' },
  { id: 'domains', title: 'Domains and deploy', summary: 'Publish to your own domain with one click.' },
  { id: 'api', title: 'API and MCP', summary: 'Call the Vertal AI API from your own code or connect your AI tools over MCP.' },
  { id: 'security', title: 'Security', summary: 'Row-level security, encrypted credentials and server-side checks on every privileged action.' },
]

/** Perguntas reais (FAQPage) da documentação. */
export const DOCS_FAQ: Array<{ q: string; a: string }> = [
  { q: `What is ${APP_NAME}?`, a: `${APP_NAME} is an AI app builder for vibe coding. You describe the app and its AI coding agent builds it with a backend, connectors, Web3 options and your own domain.` },
  { q: 'Do I need to know how to code?', a: 'No. You can build by describing what you want. Developers can also open the code, use slash commands, connect GitHub and call the API.' },
  { q: 'Where do my API keys go?', a: 'Into an encrypted vault. Connectors read them on the server; they are not shown in the chat.' },
  { q: 'Is there a free plan?', a: 'Yes. You can start for free and pay with credits when you need more.' },
]
