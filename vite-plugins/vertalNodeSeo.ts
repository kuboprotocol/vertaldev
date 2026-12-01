/**
 * Vertal Node · página pública de SEO em HTML estático (sem o bundle do React), gerada no build a
 * partir de `src/config/vertalNodeSeo.ts`:
 *
 *   /ganhar-compartilhando-internet       → ganhar-compartilhando-internet.html       (pt-BR)
 *   /en/earn-rewards-sharing-bandwidth    → en/earn-rewards-sharing-bandwidth.html    (en)
 *
 * Canonical, hreflang recíproco + x-default (pt-BR), Open Graph/Twitter e JSON-LD (WebPage,
 * FAQPage, BreadcrumbList, SoftwareApplication com preço 0). Sem aggregateRating.
 * Só é gerada com VERTAL_NODE_SEO=true (desligado por padrão).
 */
import { BRAND, SITE_ORIGIN } from "../src/config/brand";
import { DESCRIPTION_MAX, TITLE_MAX, clampText } from "../src/config/seo";
import {
  CASHRAVEN_LINKS,
  VERTAL_NODE_SEO_COPY,
  VERTAL_NODE_SEO_PT,
  type VertalNodeSeoCopy,
} from "../src/config/vertalNodeSeo";

const esc = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const jsonLd = (data: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;

export const vertalNodeSeoFile = (c: VertalNodeSeoCopy) => `${c.path.slice(1)}.html`;

export function vertalNodeSeoUrls(origin: string = SITE_ORIGIN): string[] {
  return VERTAL_NODE_SEO_COPY.map((c) => `${origin}${c.path}`);
}

function hreflang(origin: string): string {
  return [
    ...VERTAL_NODE_SEO_COPY.map((c) => `<link rel="alternate" hreflang="${c.lang}" href="${origin}${c.path}" />`),
    `<link rel="alternate" hreflang="x-default" href="${origin}${VERTAL_NODE_SEO_PT.path}" />`,
  ].join("\n    ");
}

export function vertalNodeLd(c: VertalNodeSeoCopy, origin: string): unknown[] {
  const url = `${origin}${c.path}`;
  return [
    {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: c.title,
      description: c.description,
      url,
      inLanguage: c.lang,
      keywords: c.searches.join(", "),
      publisher: { "@type": "Organization", name: "Vertal Company", url: `${origin}/` },
    },
    {
      "@context": "https://schema.org",
      "@type": "SoftwareApplication",
      name: "Vertal Node",
      operatingSystem: "Android",
      applicationCategory: "UtilitiesApplication",
      offers: { "@type": "Offer", price: "0", priceCurrency: "BRL" },
      url,
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: c.faq.map(([q, a]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: BRAND.shortName, item: `${origin}/` },
        { "@type": "ListItem", position: 2, name: c.h1, item: url },
      ],
    },
  ];
}

const STYLE =
  "body{margin:0;background:#0b0b10;color:#f2f2f2;font:16px/1.65 Inter,system-ui,sans-serif}" +
  "header,main,footer{max-width:52rem;margin:0 auto;padding:20px}header{display:flex;justify-content:space-between;align-items:center}" +
  "a{color:#c4b5fd}h1{font-size:2rem;line-height:1.2}h2{margin-top:2rem}.muted{color:#a1a1aa}.small{font-size:13px;color:#a1a1aa}" +
  ".cta{display:inline-block;margin:16px 0;padding:14px 22px;border-radius:14px;background:linear-gradient(90deg,#7c3aed,#a855f7);color:#fff;font-weight:700;text-decoration:none}" +
  "dt{font-weight:700;margin-top:14px}dd{margin:4px 0 0;color:#d4d4d8}";

export function renderVertalNodeSeoPage(c: VertalNodeSeoCopy, origin: string = SITE_ORIGIN): string {
  const title = clampText(c.title, TITLE_MAX);
  const description = clampText(c.description, DESCRIPTION_MAX);
  const url = `${origin}${c.path}`;
  const other = VERTAL_NODE_SEO_COPY.find((o) => o.lang !== c.lang)!;
  const li = (items: string[]) => items.map((i) => `<li>${esc(i)}</li>`).join("");
  const p = (items: string[]) => items.map((i) => `<p>${esc(i)}</p>`).join("\n");
  return `<!doctype html>
<html lang="${c.lang}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#0b0b10" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <meta name="keywords" content="${esc(c.searches.join(", "))}" />
    <meta name="robots" content="index, follow, max-image-preview:large" />
    <link rel="canonical" href="${url}" />
    ${hreflang(origin)}
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Vertal" />
    <meta property="og:locale" content="${c.ogLocale}" />
    <meta property="og:url" content="${url}" />
    <meta property="og:title" content="${esc(title)}" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:image" content="${origin}/og-image.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(title)}" />
    <meta name="twitter:description" content="${esc(description)}" />
    <meta name="twitter:image" content="${origin}/og-image.png" />
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    ${vertalNodeLd(c, origin).map(jsonLd).join("\n    ")}
    <style>${STYLE}</style>
  </head>
  <body>
    <header>
      <a href="${origin}/"><strong>Vertal</strong></a>
      <a href="${origin}${other.path}" hreflang="${other.lang}">${esc(c.otherLang)}</a>
    </header>
    <main>
      <h1>${esc(c.h1)}</h1>
      <p class="muted">${esc(c.lead)}</p>
      <a class="cta" href="${origin}${c.ctaHref}">${esc(c.cta)}</a>
      <h2>${esc(c.whyTitle)}</h2>
      ${p(c.why)}
      <h2>${esc(c.howTitle)}</h2>
      <ol>${li(c.how)}</ol>
      <h2>${esc(c.privacyTitle)}</h2>
      <ul>${li(c.privacy)}</ul>
      <p class="muted">${esc(c.cashravenNote)} <a rel="nofollow noopener" href="${CASHRAVEN_LINKS.ethics}">Ethics</a> · <a rel="nofollow noopener" href="${CASHRAVEN_LINKS.privacy}">Privacy Policy</a> · <a rel="nofollow noopener" href="${CASHRAVEN_LINKS.terms}">Terms</a></p>
      <h2>${esc(c.faqTitle)}</h2>
      <dl>${c.faq.map(([q, a]) => `<dt>${esc(q)}</dt><dd>${esc(a)}</dd>`).join("")}</dl>
      <p class="small">${esc(c.alsoSearched)}: ${esc(c.searches.join(" · "))}</p>
    </main>
    <footer>
      <p class="small">© Vertal Company · <a href="${origin}/">${BRAND.domain}</a> · <a href="${origin}/privacy">Privacy</a> · <a href="${origin}/terms">Terms</a></p>
    </footer>
  </body>
</html>
`;
}

/** Arquivo de saída → HTML. A Cloudflare serve `/en/x` a partir de `en/x.html`. */
export function renderVertalNodeSeoPages(origin: string = SITE_ORIGIN): Map<string, string> {
  return new Map(VERTAL_NODE_SEO_COPY.map((c) => [vertalNodeSeoFile(c), renderVertalNodeSeoPage(c, origin)]));
}
