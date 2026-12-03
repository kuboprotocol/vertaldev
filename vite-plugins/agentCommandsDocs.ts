/**
 * Páginas estáticas (texto inteiro no HTML, sem JavaScript) de "Comandos /, conectores guiados e
 * memória que aprende" em inglês (x-default), português e espanhol, com canonical, hreflang,
 * Open Graph/Twitter e JSON-LD (TechArticle + FAQPage + BreadcrumbList + SoftwareApplication).
 * Textos: src/config/agentCommandsDocs.ts. Ligado no build por padrão; VERTAL_AGENT_COMMANDS_SEO=false tira.
 */
import { APP_NAME, BRAND, SITE_ORIGIN } from "../src/config/brand";
import { AGENT_DOCS, type AgentDocsCopy } from "../src/config/agentCommandsDocs";
import { DESCRIPTION_MAX, TITLE_MAX, clampText } from "../src/config/seo";

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const jsonLd = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;

const STYLE =
  "*{box-sizing:border-box}body{margin:0;background:#0b0b10;color:#ececf1;font:17px/1.65 Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif}" +
  "header,main,footer{max-width:52rem;margin:0 auto;padding:20px}header{display:flex;justify-content:space-between;align-items:center;gap:12px}" +
  "a{color:#d5a329}.brand{display:flex;align-items:center;gap:10px;color:#fff;text-decoration:none;font-weight:600}" +
  "h1{font-size:2.1rem;line-height:1.2;margin:.4em 0}h2{font-size:1.45rem;margin:1.8em 0 .5em}p,li,dd{color:#c9c9d1}" +
  "code{background:#1b1b24;border-radius:6px;padding:2px 6px;color:#f3d27a;font-size:.92em}" +
  ".badge{display:inline-block;border:1px solid #6b5a2b;color:#f3d27a;border-radius:999px;padding:2px 12px;font-size:.85rem}" +
  "table{width:100%;border-collapse:collapse}td{border-top:1px solid #23232e;padding:8px 6px;vertical-align:top}" +
  ".cta{display:inline-block;background:#d5a329;color:#111;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600}" +
  "footer{color:#8a8a96;font-size:.9rem}.langs a{margin-right:12px}";

export function agentDocsUrls(origin: string = SITE_ORIGIN): string[] {
  return AGENT_DOCS.map((c) => `${origin}${c.path}`);
}

/** Arquivo de saída: /docs/ai-agent-commands → docs/ai-agent-commands.html (Cloudflare serve sem .html). */
export const agentDocsFile = (c: AgentDocsCopy) => `${c.path.slice(1)}.html`;

export function agentDocsHreflang(origin: string = SITE_ORIGIN): string {
  const en = AGENT_DOCS.find((c) => c.lang === "en")!;
  return [
    ...AGENT_DOCS.map((c) => `<link rel="alternate" hreflang="${c.lang}" href="${origin}${c.path}" />`),
    `<link rel="alternate" hreflang="x-default" href="${origin}${en.path}" />`,
  ].join("\n    ");
}

export function agentDocsSitemapEntries(origin: string = SITE_ORIGIN, lastmod: string): string {
  const alts = AGENT_DOCS.map((c) => `<xhtml:link rel="alternate" hreflang="${c.lang}" href="${origin}${c.path}" />`).join("");
  return AGENT_DOCS.map((c) => `  <url><loc>${origin}${c.path}</loc><lastmod>${lastmod}</lastmod>${alts}</url>`).join("\n");
}

export function renderAgentDocsPage(c: AgentDocsCopy, opts: { origin?: string; live?: boolean } = {}): string {
  const origin = opts.origin ?? SITE_ORIGIN;
  const url = `${origin}${c.path}`;
  const title = clampText(`${c.title} | ${APP_NAME}`.length <= TITLE_MAX ? `${c.title} | ${APP_NAME}` : c.title, TITLE_MAX);
  const description = clampText(c.description, DESCRIPTION_MAX);
  const badge = opts.live ? c.live : c.soon;
  const ld = [
    {
      "@context": "https://schema.org",
      "@type": "TechArticle",
      headline: c.h1,
      description,
      inLanguage: c.lang,
      url,
      isAccessibleForFree: true,
      about: ["AI coding agent", "slash commands", "AI agent memory", "API keys vault", "vibe coding", "AI app builder"],
      publisher: { "@type": "Organization", name: BRAND.company, url: `${origin}/` },
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      inLanguage: c.lang,
      mainEntity: c.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: APP_NAME, item: `${origin}/` },
        { "@type": "ListItem", position: 2, name: "Docs", item: `${origin}/docs` },
        { "@type": "ListItem", position: 3, name: c.h1, item: url },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: APP_NAME,
      url: `${origin}/`,
      applicationCategory: "DeveloperApplication",
      operatingSystem: "Web",
      description: c.lead,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    },
  ];
  const sections = c.sections
    .map(
      (s) => `<section id="${s.id}">
<h2>${esc(s.h2)}</h2>
${s.paragraphs.map((p) => `<p>${esc(p)}</p>`).join("\n")}
${s.examples?.length ? `<ul>${s.examples.map((e) => `<li><code>${esc(e)}</code></li>`).join("")}</ul>` : ""}
</section>`,
    )
    .join("\n");
  const commands = `<h2>${esc(c.commandsTitle)}</h2><table>${c.commands.map(([k, v]) => `<tr><td><code>${esc(k)}</code></td><td>${esc(v)}</td></tr>`).join("")}</table>`;
  const faq = `<h2>${esc(c.faqTitle)}</h2><dl>${c.faq.map((f) => `<dt><strong>${esc(f.q)}</strong></dt><dd>${esc(f.a)}</dd>`).join("")}</dl>`;
  const langs = AGENT_DOCS.map((o) => (o.lang === c.lang ? `<span>${o.lang}</span>` : `<a href="${origin}${o.path}" hreflang="${o.lang}">${o.lang}</a>`)).join(" ");
  return `<!doctype html>
<html lang="${c.lang}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#0b0b10" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <meta name="robots" content="index, follow, max-image-preview:large" />
    <link rel="canonical" href="${url}" />
    ${agentDocsHreflang(origin)}
    <meta property="og:type" content="article" />
    <meta property="og:site_name" content="${esc(APP_NAME)}" />
    <meta property="og:locale" content="${c.ogLocale}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:image" content="${origin}/og-image.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(title)}" />
    <meta name="twitter:description" content="${esc(description)}" />
    <meta name="twitter:image" content="${origin}/og-image.png" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    ${ld.map(jsonLd).join("\n    ")}
    <style>${STYLE}</style>
  </head>
  <body>
    <header>
      <a class="brand" href="${origin}/"><img src="/pwa-any-192x192.png" alt="" width="32" height="32" />${esc(APP_NAME)}</a>
      <a href="${origin}/docs">${esc(c.docsLink)}</a>
    </header>
    <main>
<span class="badge">${esc(badge)}</span>
<h1>${esc(c.h1)}</h1>
<p>${esc(c.lead)}</p>
${sections}
${commands}
${faq}
<p><a class="cta" href="${origin}/auth">${esc(c.cta)}</a></p>
    </main>
    <footer>
      <nav class="langs" aria-label="${esc(c.languages)}">${esc(c.languages)}: ${langs}</nav>
      <p>© ${esc(BRAND.company)} · <a href="${origin}/">${esc(BRAND.domain)}</a> · <a href="${origin}/pricing">Pricing</a> · <a href="${origin}/privacy">Privacy</a> · <a href="${origin}/terms">Terms</a></p>
    </footer>
  </body>
</html>
`;
}

export function renderAgentDocsPages(opts: { origin?: string; live?: boolean } = {}): Map<string, string> {
  return new Map(AGENT_DOCS.map((c) => [agentDocsFile(c), renderAgentDocsPage(c, opts)]));
}
