/**
 * Vite plugin: SEO a partir de `src/config/brand.ts` e `src/config/seo.ts`.
 *
 * - `index.html`: substitui `%SITE_ORIGIN%` (canonical, og:url, JSON-LD) pela
 *   origem canônica do site e aplica o título/descrição da home.
 * - build: gera `sitemap.xml` (páginas públicas + /alternativas/* + /integracoes/*) e
 *   `robots.txt` apontando para o sitemap.
 * - build: pré-renderiza cada página pública em `<rota>.html` com título,
 *   descrição, canonical e JSON-LD próprios. As páginas de comparação também
 *   levam o conteúdo no corpo, então buscadores e crawlers que não rodam
 *   JavaScript leem a página inteira. O React substitui esse conteúdo ao
 *   carregar. A Cloudflare serve `/alternativas/lovable` a partir de
 *   `alternativas/lovable.html` (html_handling padrão, sem redirect).
 *
 * Assim a troca de domínio (`BRAND.primaryDomainLive`) muda todo o SEO de uma vez.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Plugin } from "vite";
import { APP_NAME, SITE_ORIGIN } from "../src/config/brand";
import {
  ALTERNATIVES,
  CATEGORY_LABEL,
  VERTAL_FEATURES,
  alternativeFaq,
  type Alternative,
} from "../src/config/alternatives";
import {
  DESCRIPTION_MAX,
  DOCS_FAQ,
  DOCS_OVERVIEW,
  HOME_SEO,
  ROUTE_SEO,
  TITLE_MAX,
  alternativeSeo,
  clampText,
  type RouteSeo,
} from "../src/config/seo";
import { hreflangLinks, localizedUrls, renderLocalizedPages } from "./seoLocales";
import { ROOT_LOCALE } from "../src/config/locales";
import { isEnglishRoute } from "../src/config/siteLanguage";
import { renderVibePayPages, vibePayUrls } from "./vibePay";
import { VIBE_PAY, VIBE_PAY_COPY } from "../src/config/vibePay";
// Vertal CRM grátis (landing + docs em vários idiomas). Interruptor: VERTAL_FREE_CRM_SEO=false.
import { isFreeCrmSeoEnabled } from "../src/config/freeCrm";
import { freeCrmSitemapEntries, renderFreeCrmPages } from "./freeCrm";
// Páginas de integração (/integracoes e /integracoes/<slug>), geradas do catálogo de conectores.
import { renderIntegrationPages } from "./integrations";
// Mesmas páginas em 21 idiomas + sitemaps por idioma (índice em /sitemap_index.xml).
import { renderIntegrationI18nPages, renderIntegrationSitemaps, renderSitemapIndex } from "./integrationsI18n";
// Vertal Node ("ganhe créditos compartilhando internet", pt-BR + en). Interruptor: VERTAL_NODE_SEO=true (desligado por padrão).
import { isVertalNodeSeoEnabled } from "../src/config/vertalNodeSeo";
import { renderVertalNodeSeoPages, vertalNodeSeoUrls } from "./vertalNodeSeo";
// Vigia de Mesas ("câmera com IA para restaurante", pt-BR + en + es). Interruptor: VERTAL_VIGIA_MESAS_SEO=false.
import { isVigiaMesasSeoEnabled } from "../src/config/vigiaMesasSeo";
import { renderVigiaMesasSeoPages, vigiaMesasSitemapEntries } from "./vigiaMesasSeo";
// "Comandos /, conectores guiados e memória que aprende" (en/pt-BR/es, HTML estático). Interruptor: VERTAL_AGENT_COMMANDS_SEO=false.
import { agentCommandsLive, isAgentCommandsSeoEnabled } from "../src/config/agentCommandsDocs";
import { agentDocsUrls, renderAgentDocsPages } from "./agentCommandsDocs";
import { ADVERTISING_PRIVACY } from "../src/config/advertisingPrivacy";
// Vertal Chat: landing /chat (en), /chat-ia (pt-BR), /es/chat-ia e comparações (ChatGPT, Claude, Codex,
// DeepSeek, Hermes Agent, Adaptive) em HTML estático. Interruptor: VERTAL_CHAT_SEO=false.
import { CHAT_COMPARISONS, CHAT_LANDING_PATHS, isVertalChatSeoEnabled } from "../src/config/vertalChatSeo";
import { renderVertalChatSeoPages, vertalChatSeoUrls } from "./vertalChatSeo";
// Importar memória (ChatGPT, Claude, Gemini, DeepSeek → Vertal Dev), en + pt-BR em HTML estático. Interruptor: VERTAL_MEMORY_IMPORT_SEO=false.
import { isMemoryImportSeoEnabled, memoryImportDocsLive } from "../src/config/memoryImportDocs";
import { memoryImportDocsUrls, renderMemoryImportDocsPages, setMemoryImportDocsLive } from "./memoryImportDocs";
// Vertal Trade AI (en x-default, pt-BR, es; HTML estático, selo "beta privado"). Interruptor: VERTAL_TRADE_AI_SEO=false.
import { isTradeAiSeoEnabled, TRADE_AI_DOCS_PATHS } from "../src/config/tradeAiDocs";
import { renderTradeAiDocsPages, tradeAiDocsUrls } from "./tradeAiDocs";
// Skills Vertal (catálogo vertal-skills), en + pt-BR em HTML estático. Interruptor: VERTAL_SKILLS_DOCS_SEO=false.
import { isSkillsDocsSeoEnabled, SKILLS_DOCS_PATHS } from "../src/config/skillsCatalogDocs";
import { renderSkillsDocsPages, skillsDocsUrls } from "./skillsCatalogDocs";

/** Rotas públicas indexáveis (sem login). */
const PUBLIC_ROUTES = [
  "/",
  "/pricing",
  "/alternativas",
  "/download",
  "/docs",
  "/support",
  "/anywhere",
  "/terms",
  "/privacy",
];

export function sitemapUrls(origin: string = SITE_ORIGIN): string[] {
  const paths = [
    ...PUBLIC_ROUTES,
    ...ALTERNATIVES.map((a) => `/alternativas/${a.slug}`),
  ];
  return [
    ...paths.map((p) => `${origin}${p === "/" ? "/" : p}`),
    ...vibePayUrls(origin),
    ...localizedUrls(origin),
    ...(isVertalNodeSeoEnabled() ? vertalNodeSeoUrls(origin) : []),
    ...(isAgentCommandsSeoEnabled() ? agentDocsUrls(origin) : []),
    ...(isVertalChatSeoEnabled() ? vertalChatSeoUrls(origin) : []),
    ...(isMemoryImportSeoEnabled() ? memoryImportDocsUrls(origin) : []), // Importar memória
    ...(isTradeAiSeoEnabled() ? tradeAiDocsUrls(origin) : []), // Vertal Trade AI
    ...(isSkillsDocsSeoEnabled() ? skillsDocsUrls(origin) : []), // Skills Vertal
  ];
}

export function renderSitemap(
  origin: string = SITE_ORIGIN,
  lastmod: string = new Date().toISOString().slice(0, 10),
  crmEnabled: boolean = isFreeCrmSeoEnabled(),
  vigiaEnabled: boolean = isVigiaMesasSeoEnabled(),
): string {
  const urls = sitemapUrls(origin)
    .map((loc) => `  <url><loc>${loc}</loc><lastmod>${lastmod}</lastmod></url>`)
    .join("\n");
  // Com as páginas do Vertal CRM grátis: entradas com <xhtml:link hreflang> de cada idioma.
  // Desligado (VERTAL_FREE_CRM_SEO=false), o sitemap sai idêntico ao de antes.
  // Vigia de Mesas (pt-BR, en, es): com o CRM ligado (produção) as entradas levam <xhtml:link hreflang>;
  // sem ele saem como <url> simples, e o sitemap não ganha o namespace xhtml.
  const vigia = (withHreflang: boolean) =>
    vigiaEnabled ? `\n${vigiaMesasSitemapEntries(origin, lastmod, withHreflang)}` : "";
  if (crmEnabled) {
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls}\n${freeCrmSitemapEntries(origin, lastmod)}${vigia(true)}\n</urlset>\n`;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}${vigia(false)}\n</urlset>\n`;
}

const xmlEsc = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

/**
 * Feed RSS 2.0 (`/rss.xml`) com a home, o índice e cada página de
 * comparação em pt-BR. O Naver Search Advisor e leitores de feed usam
 * para descobrir páginas novas.
 */
export function renderRss(origin: string = SITE_ORIGIN, date: Date = new Date()): string {
  const pubDate = date.toUTCString();
  const items: { title: string; link: string; description: string }[] = [
    { title: HOME_SEO.title, link: `${origin}/`, description: HOME_SEO.description },
    { title: VIBE_PAY_COPY[0].title, link: `${origin}${VIBE_PAY.landingPath}`, description: VIBE_PAY_COPY[0].description },
    { title: ROUTE_SEO["/alternativas"].title, link: `${origin}/alternativas`, description: ROUTE_SEO["/alternativas"].description },
    ...ALTERNATIVES.map((a) => {
      const seo = alternativeSeo(a);
      return { title: seo.title, link: `${origin}/alternativas/${a.slug}`, description: seo.description };
    }),
  ];
  const body = items
    .map(
      (i) => `    <item>
      <title>${xmlEsc(i.title)}</title>
      <link>${i.link}</link>
      <guid isPermaLink="true">${i.link}</guid>
      <description>${xmlEsc(i.description)}</description>
      <pubDate>${pubDate}</pubDate>
    </item>`,
    )
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${xmlEsc(APP_NAME)}</title>
    <link>${origin}/</link>
    <description>${xmlEsc(HOME_SEO.description)}</description>
    <language>pt-BR</language>
    <lastBuildDate>${pubDate}</lastBuildDate>
    <atom:link href="${origin}/rss.xml" rel="self" type="application/rss+xml" />
${body}
  </channel>
</rss>
`;
}

export function renderRobots(origin: string = SITE_ORIGIN): string {
  // Allow explícito das landings do Vertal Vibe Pay (todas as línguas).
  // Allow explícito das páginas de integração (uma por conector).
  return `User-agent: *\nAllow: /\nAllow: /vibe-pay\nAllow: /*/vibe-pay\nAllow: /integracoes\nAllow: /integracoes/\nDisallow: /admin/\n\nSitemap: ${origin}/sitemap.xml\nSitemap: ${origin}/sitemap_index.xml\n`;
}

const esc = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** JSON dentro de <script>: impede que "</script>" no texto feche a tag. */
const jsonLd = (data: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;

function setTag(html: string, re: RegExp, value: string): string {
  return html.replace(re, (_m, before: string, _old: string, after: string) => `${before}${esc(value)}${after}`);
}

/** Troca título, descrição, canonical e Open Graph/Twitter do `index.html`. */
export function applyHead(html: string, page: RouteSeo, url: string, extraHead = ""): string {
  const seo = { title: clampText(page.title, TITLE_MAX), description: clampText(page.description, DESCRIPTION_MAX) };
  let out = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(seo.title)}</title>`);
  const metas: [string, string][] = [
    ['name="description"', seo.description],
    ['property="og:title"', seo.title],
    ['property="og:description"', seo.description],
    ['property="og:url"', url],
    ['name="twitter:title"', seo.title],
    ['name="twitter:description"', seo.description],
  ];
  for (const [key, value] of metas) {
    out = setTag(out, new RegExp(`(<meta ${key} content=")([^"]*)(")`), value);
  }
  out = setTag(out, /(<link rel="canonical" href=")([^"]*)(")/, url);
  return extraHead ? out.replace("</head>", `    ${extraHead}\n</head>`) : out;
}

function breadcrumb(origin: string, items: [string, string][]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map(([name, path], i) => ({
      "@type": "ListItem",
      position: i + 1,
      name,
      item: `${origin}${path}`,
    })),
  };
}

const PAGE_STYLE =
  "max-width:56rem;margin:0 auto;padding:48px 20px;font:16px/1.6 Inter,system-ui,sans-serif;color:#f2f2f2";
const MUTED = "color:#a1a1aa";
const LINK = "color:#d5a329";

/** Link para a comparação de chat (Vertal Chat vs Claude/Codex) a partir de /alternativas/<slug>. */
function chatLinkFor(slug: string): string {
  if (!isVertalChatSeoEnabled()) return "";
  const c = CHAT_COMPARISONS.find((o) => o.id === slug);
  return c ? `<p style="${MUTED}">Comparando como chat de IA? <a style="${LINK}" href="${c.paths["pt-BR"]}">Vertal Chat vs ${esc(c.name)}</a></p>` : "";
}

function renderAlternativeBody(alt: Alternative): string {
  const seo = alternativeSeo(alt);
  const faq = alternativeFaq(alt, APP_NAME);
  const li = (items: string[]) => items.map((i) => `<li>${esc(i)}</li>`).join("");
  const others = ALTERNATIVES.filter((a) => a.slug !== alt.slug)
    .map((a) => `<a style="${LINK}" href="/alternativas/${a.slug}">${esc(APP_NAME)} vs ${esc(a.name)}</a>`)
    .join(" · ");
  return `<main style="${PAGE_STYLE}">
<nav><a style="${LINK}" href="/">${esc(APP_NAME)}</a> › <a style="${LINK}" href="/alternativas">Alternativas</a></nav>
<h1>${esc(seo.heading)}</h1>
${alt.aliases?.length ? `<p style="${MUTED}">Também pesquisado como: ${esc(alt.aliases.join(", "))}</p>` : ""}
<h2>O que é ${alt.category === "concept" ? "" : "o "}${esc(alt.name)}</h2>
<p style="${MUTED}">${esc(alt.summary)}</p>
<h2>Quando escolher o ${esc(APP_NAME)}</h2>
<ul>${li(alt.whyVertal)}</ul>
${chatLinkFor(alt.slug)}
${alt.together ? `<h2>Usando os dois juntos</h2><p style="${MUTED}">${esc(alt.together)}</p>` : ""}
<h2>O que vem no ${esc(APP_NAME)}</h2>
<ul>${li(VERTAL_FEATURES)}</ul>
<p><a style="${LINK}" href="/auth">Começar grátis no ${esc(APP_NAME)}</a></p>
<h2>Perguntas frequentes</h2>
<dl>${faq.map((f) => `<dt><strong>${esc(f.q)}</strong></dt><dd style="${MUTED};margin:4px 0 16px">${esc(f.a)}</dd>`).join("")}</dl>
<h2>Outras comparações</h2>
<p>${others}</p>
<p style="${MUTED};font-size:12px">Todas as marcas citadas pertencem aos respectivos donos. O ${esc(APP_NAME)} não tem afiliação com essas empresas.</p>
</main>`;
}

/** Bloco "Vertal Chat vs ChatGPT, Claude…" no índice /alternativas (páginas estáticas do Vertal Chat). */
function renderChatComparisonsBlock(): string {
  if (!isVertalChatSeoEnabled()) return "";
  const links = CHAT_COMPARISONS.map(
    (c) =>
      `<li><a style="${LINK}" href="${c.paths["pt-BR"]}">Vertal Chat vs ${esc(c.name)}</a> · <a style="${LINK}" href="${c.paths.en}" hreflang="en">English</a></li>`,
  ).join("");
  return `<h2>Vertal Chat e outros chats de IA</h2><p style="${MUTED}">Para quem procura ChatGPT, Claude, Codex, DeepSeek, Hermes ou Adaptive: o <a style="${LINK}" href="${CHAT_LANDING_PATHS["pt-BR"]}">Vertal Chat</a> conversa e cria o app.</p><ul>${links}</ul>`;
}

function renderAlternativesIndexBody(): string {
  const groups = (Object.keys(CATEGORY_LABEL) as (keyof typeof CATEGORY_LABEL)[])
    .map((cat) => {
      const items = ALTERNATIVES.filter((a) => a.category === cat);
      if (!items.length) return "";
      const links = items
        .map((a) => `<li><a style="${LINK}" href="/alternativas/${a.slug}">${esc(alternativeSeo(a).heading)}</a> — <span style="${MUTED}">${esc(a.summary)}</span></li>`)
        .join("");
      return `<h2>${esc(CATEGORY_LABEL[cat])}</h2><ul>${links}</ul>`;
    })
    .join("\n");
  return `<main style="${PAGE_STYLE}">
<nav><a style="${LINK}" href="/">${esc(APP_NAME)}</a> › Alternativas</nav>
<h1>${esc(APP_NAME)} e as outras ferramentas</h1>
<p style="${MUTED}">${esc(ROUTE_SEO["/alternativas"].description)}</p>
${groups}
${renderChatComparisonsBlock()}
<p><a style="${LINK}" href="/auth">Começar grátis no ${esc(APP_NAME)}</a></p>
</main>`;
}

/** Conteúdo estático de /docs (o React troca ao carregar): buscadores leem sem JavaScript. */
function renderDocsBody(origin: string): string {
  const items = DOCS_OVERVIEW.map((d) => {
    const href =
      d.id === "ai-agent-commands" && isAgentCommandsSeoEnabled()
        ? `${origin}/docs/ai-agent-commands`
        : d.id === "trade-ai" && isTradeAiSeoEnabled()
          ? `${origin}${TRADE_AI_DOCS_PATHS.en}`
          : d.id === "vertal-skills" && isSkillsDocsSeoEnabled()
            ? `${origin}${SKILLS_DOCS_PATHS.en}`
            : `/docs#${d.id}`;
    return `<li><a style="${LINK}" href="${href}">${esc(d.title)}</a> — <span style="${MUTED}">${esc(d.summary)}</span></li>`;
  }).join("");
  return `<main style="${PAGE_STYLE}">
<nav><a style="${LINK}" href="/">${esc(APP_NAME)}</a> › Docs</nav>
<h1>${esc(APP_NAME)} documentation</h1>
<p style="${MUTED}">${esc(ROUTE_SEO["/docs"].description)}</p>
<ul>${items}</ul>
<h2>Questions</h2>
<dl>${DOCS_FAQ.map((f) => `<dt><strong>${esc(f.q)}</strong></dt><dd style="${MUTED};margin:4px 0 16px">${esc(f.a)}</dd>`).join("")}</dl>
<p><a style="${LINK}" href="/auth">Start building for free</a></p>
</main>`;
}

/**
 * Conteúdo estático de /privacy (o React troca ao carregar): a seção de cookies
 * e publicidade vem de src/config/advertisingPrivacy.ts, o mesmo texto da página.
 */
function renderPrivacyBody(): string {
  const ads = ADVERTISING_PRIVACY;
  return `<main style="${PAGE_STYLE}">
<nav><a style="${LINK}" href="/">${esc(APP_NAME)}</a> › Privacy Policy</nav>
<h1>Privacy Policy</h1>
<p style="${MUTED}">${esc(ROUTE_SEO["/privacy"].description)}</p>
<h2>${esc(ads.heading)}</h2>
${ads.paragraphs.map((p) => `<p style="${MUTED}">${esc(p)}</p>`).join("\n")}
<ul>${ads.links.map((l) => `<li><a style="${LINK}" href="${esc(l.href)}" rel="noopener noreferrer">${esc(l.label)}</a></li>`).join("")}</ul>
<p><a style="${LINK}" href="/terms">Terms of Service</a> · <a style="${LINK}" href="/support">Support</a> · <a style="${LINK}" href="/docs">Docs</a></p>
</main>`;
}

/** Troca o "Loading…" de dentro de #root pelo conteúdo estático da página. */
function withBody(html: string, body: string): string {
  return html.replace(/<div id="root">[\s\S]*?<\/div>\s*<\/div>\s*<\/div>/, `<div id="root">${body}</div>`);
}

/** HTML de cada página pública (inglês ou pt-BR, conforme siteLanguage), indexado pelo arquivo de saída. */
export function prerenderPages(html: string, origin: string = SITE_ORIGIN): Map<string, string> {
  // O index.html traz o hreflang da home; cada página põe o seu.
  // A home ("/") é em inglês; as páginas pré-renderizadas aqui são em pt-BR.
  // Páginas já convertidas para inglês (src/config/siteLanguage.ts) mantêm lang="en".
  const englishHtml = html.replace(/\s*<link rel="alternate" hreflang="[^"]*" href="[^"]*" \/>/g, "");
  const indexHtml = html
    .replace(/\s*<link rel="alternate" hreflang="[^"]*" href="[^"]*" \/>/g, "")
    .replace('<html lang="en">', `<html lang="${ROOT_LOCALE}">`)
    .replace('<meta property="og:locale" content="en_US" />', '<meta property="og:locale" content="pt_BR" />')
    .replace(/\s*<meta property="og:locale:alternate" content="pt_BR" \/>/, "");
  const pages = new Map<string, string>();
  const home = [APP_NAME, "/"] as [string, string];

  for (const [path, seo] of Object.entries(ROUTE_SEO)) {
    if (path === "/") continue;
    const extra = [jsonLd(breadcrumb(origin, [home, [seo.title, path]]))];
    if (path === "/alternativas") extra.push(hreflangLinks(origin, path));
    if (path === "/docs") {
      extra.push(
        jsonLd({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: DOCS_FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
        }),
      );
    }
    const base = isEnglishRoute(path) ? englishHtml : indexHtml;
    let html = applyHead(base, seo, `${origin}${path}`, extra.join("\n    "));
    if (path === "/alternativas") html = withBody(html, renderAlternativesIndexBody());
    if (path === "/docs") html = withBody(html, renderDocsBody(origin));
    if (path === "/privacy") html = withBody(html, renderPrivacyBody());
    pages.set(`${path.slice(1)}.html`, html);
  }

  for (const alt of ALTERNATIVES) {
    const path = `/alternativas/${alt.slug}`;
    const seo = alternativeSeo(alt);
    const faq = alternativeFaq(alt, APP_NAME);
    const head = [
      hreflangLinks(origin, path),
      jsonLd(breadcrumb(origin, [home, ["Alternativas", "/alternativas"], [seo.heading, path]])),
      jsonLd({
        "@context": "https://schema.org",
        "@type": "FAQPage",
        mainEntity: faq.map((f) => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: { "@type": "Answer", text: f.a },
        })),
      }),
    ].join("\n    ");
    pages.set(`alternativas/${alt.slug}.html`, withBody(applyHead(indexHtml, seo, `${origin}${path}`, head), renderAlternativeBody(alt)));
  }
  for (const [file, page] of renderIntegrationPages(indexHtml, applyHead, origin)) pages.set(file, page);
  return pages;
}

/**
 * Todas as páginas de HTML estático que o build grava em `dist/`, indexadas pelo arquivo de saída
 * (`crm-gratis.html`, `alternativas/lovable.html`, `es/vibe-pay.html`…). Fonte única: o `writeBundle`
 * grava estas páginas e o service worker (vite.config.ts) tira os mesmos endereços do fallback do SPA.
 */
export function renderAllStaticPages(
  indexHtml: string,
  { agentLive = false }: { agentLive?: boolean } = {},
): Map<string, string> {
  return new Map([
    ...prerenderPages(indexHtml),
    ...renderLocalizedPages(),
    ...renderVibePayPages(),
    ...renderIntegrationI18nPages(),
    ...(isFreeCrmSeoEnabled() ? renderFreeCrmPages() : []),
    ...(isVertalNodeSeoEnabled() ? renderVertalNodeSeoPages() : []),
    ...(isVigiaMesasSeoEnabled() ? renderVigiaMesasSeoPages() : []),
    ...(isAgentCommandsSeoEnabled() ? renderAgentDocsPages({ live: agentLive }) : []),
    ...(isVertalChatSeoEnabled() ? renderVertalChatSeoPages() : []),
    ...(isMemoryImportSeoEnabled() ? renderMemoryImportDocsPages() : []), // Importar memória
    ...(isTradeAiSeoEnabled() ? renderTradeAiDocsPages() : []), // Vertal Trade AI
    ...(isSkillsDocsSeoEnabled() ? renderSkillsDocsPages() : []), // Skills Vertal
  ]);
}

/** Arquivo de saída → endereço público: `alternativas/lovable.html` → `/alternativas/lovable`. */
export const staticFileToPath = (file: string): string => `/${file.replace(/\.html$/, "")}`;

/** HTML mínimo só para listar os endereços (o conteúdo das páginas não importa aqui). */
const STUB_INDEX_HTML = '<!doctype html><html lang="en"><head><title>x</title></head><body><div id="root"></div></body></html>';

/**
 * Endereços de todas as páginas estáticas do build (`/crm-gratis`, `/monitoramento-de-mesas-restaurante`,
 * `/en/free-crm`…), com os mesmos interruptores de ambiente do build. Sem a home (`/`).
 */
export function staticSeoPagePaths(): string[] {
  return [...renderAllStaticPages(STUB_INDEX_HTML).keys()]
    .map(staticFileToPath)
    .filter((p) => p !== "/" && p !== "/index")
    .sort();
}

export function seoPlugin(): Plugin {
  // Selo "Coming soon" da página de comandos some quando o build liga VITE_VERTAL_COMMANDS.
  let agentLive = false;
  return {
    name: "vertal-seo",
    configResolved(cfg) {
      agentLive = agentCommandsLive(cfg.env);
      setMemoryImportDocsLive(memoryImportDocsLive(cfg.env)); // Importar memória: selo "Em breve" até VITE_VERTAL_MEMORY_IMPORT_PUBLIC
    },
    // "pre" roda antes da substituição de %ENV% do próprio Vite, que avisaria
    // sobre %SITE_ORIGIN% por não ser variável de ambiente.
    transformIndexHtml: {
      order: "pre",
      handler: (html) =>
        applyHead(
          html.split("%SITE_ORIGIN%").join(SITE_ORIGIN),
          HOME_SEO,
          `${SITE_ORIGIN}/`,
          hreflangLinks(SITE_ORIGIN, "/"),
        ),
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: "sitemap.xml", source: renderSitemap() });
      this.emitFile({ type: "asset", fileName: "robots.txt", source: renderRobots() });
      this.emitFile({ type: "asset", fileName: "rss.xml", source: renderRss() });
      this.emitFile({ type: "asset", fileName: "sitemap_index.xml", source: renderSitemapIndex() });
      for (const [fileName, source] of renderIntegrationSitemaps()) this.emitFile({ type: "asset", fileName, source });
    },
    // Depois que o Vite gravou o index.html final (com os scripts com hash).
    writeBundle(options) {
      const dir = options.dir;
      if (!dir) return;
      let indexHtml: string;
      try {
        indexHtml = readFileSync(join(dir, "index.html"), "utf8");
      } catch {
        return; // build sem index.html (ex.: bibliotecas, testes)
      }
      const pages = renderAllStaticPages(indexHtml, { agentLive });
      for (const [file, html] of pages) {
        const out = join(dir, file);
        mkdirSync(dirname(out), { recursive: true });
        writeFileSync(out, html);
      }
    },
  };
}
