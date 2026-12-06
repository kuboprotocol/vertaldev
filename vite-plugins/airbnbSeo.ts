/**
 * Busca de hospedagens no Airbnb com o Vertal Chat · páginas públicas de SEO em HTML estático (sem o bundle do
 * React), geradas no build a partir de `src/config/airbnbSeo.ts`:
 *
 *   /buscar-airbnb-com-ia        → buscar-airbnb-com-ia.html          (pt-BR, x-default)
 *   /en/airbnb-search-ai         → en/airbnb-search-ai.html           (en)
 *   /es/buscar-airbnb-con-ia     → es/buscar-airbnb-con-ia.html       (es)
 *
 * Canonical, hreflang recíproco + x-default, Open Graph/Twitter, JSON-LD (WebPage, SoftwareApplication com
 * preço 0, FAQPage, BreadcrumbList). Sem aggregateRating. Sem logo nem cores do Airbnb (uso nominativo).
 * Interruptor: VERTAL_AIRBNB_SEO (ver src/config/airbnbSeo.ts). Visual no piso do Hallmark: grafite, um acento.
 */
import { BRAND, SITE_ORIGIN } from "../src/config/brand";
import { DESCRIPTION_MAX, TITLE_MAX, clampText } from "../src/config/seo";
import {
  AIRBNB_SEO_COPY,
  AIRBNB_SEO_PT,
  airbnbSeoLangName,
  airbnbSeoSignupPath,
  type AirbnbSeoCopy,
} from "../src/config/airbnbSeo";

const esc = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const jsonLd = (data: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;

export const airbnbSeoFile = (c: AirbnbSeoCopy) => `${c.path.slice(1)}.html`;

export function airbnbSeoUrls(origin: string = SITE_ORIGIN): string[] {
  return AIRBNB_SEO_COPY.map((c) => `${origin}${c.path}`);
}

function hreflangTags(origin: string): string {
  return [
    ...AIRBNB_SEO_COPY.map((c) => `<link rel="alternate" hreflang="${c.lang}" href="${origin}${c.path}" />`),
    `<link rel="alternate" hreflang="x-default" href="${origin}${AIRBNB_SEO_PT.path}" />`,
  ].join("\n    ");
}

/** Entradas do sitemap; com `withHreflang` (sitemap com o namespace xhtml) cada URL leva <xhtml:link hreflang>. */
export function airbnbSitemapEntries(origin: string = SITE_ORIGIN, lastmod: string, withHreflang = true): string {
  const alts = [
    ...AIRBNB_SEO_COPY.map((c) => `<xhtml:link rel="alternate" hreflang="${c.lang}" href="${origin}${c.path}"/>`),
    `<xhtml:link rel="alternate" hreflang="x-default" href="${origin}${AIRBNB_SEO_PT.path}"/>`,
  ].join("");
  return AIRBNB_SEO_COPY.map(
    (c) => `  <url><loc>${origin}${c.path}</loc><lastmod>${lastmod}</lastmod>${withHreflang ? alts : ""}</url>`,
  ).join("\n");
}

export function airbnbSeoLd(c: AirbnbSeoCopy, origin: string): unknown[] {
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
      name: "Vertal Chat",
      description: c.description,
      operatingSystem: "Web browser",
      applicationCategory: "TravelApplication",
      inLanguage: ["pt-BR", "en", "es"],
      featureList: c.features.map(([t]) => t).join(", "),
      offers: { "@type": "Offer", price: "0", priceCurrency: "BRL" },
      url,
      publisher: { "@type": "Organization", name: "Vertal Company", url: `${origin}/` },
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

// Piso do Hallmark: tokens de cor, sem gradiente, sem transition: all, sem palavra colorida em título.
const STYLE = `
:root{color-scheme:dark;--paper:#121314;--paper-2:#18191b;--line:#2a2b2e;--ink:#ecebe8;--ink-2:#a9a8a4;--accent:hsl(43 80% 55%)}
*{box-sizing:border-box}
html,body{overflow-x:clip}
body{margin:0;background:var(--paper);color:var(--ink);font:17px/1.65 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
a{color:var(--accent);text-underline-offset:3px}
header,main,footer{max-width:46rem;margin:0 auto;padding:0 20px}
header{display:flex;justify-content:space-between;align-items:center;gap:12px;padding-top:20px;padding-bottom:20px}
.brand{display:flex;align-items:center;gap:10px;color:var(--ink);font-weight:600;text-decoration:none}
.brand img{width:28px;height:28px;border-radius:7px}
h1{font-size:clamp(30px,5vw,44px);line-height:1.12;letter-spacing:-.015em;margin:28px 0 14px}
h2{font-size:22px;margin:44px 0 12px}
.lead{font-size:19px;color:var(--ink-2)}
.cta{display:inline-block;margin-top:20px;padding:13px 20px;border-radius:10px;background:var(--accent);color:#16130a;font-weight:600;text-decoration:none}
.cta:hover{background:hsl(43 80% 62%)}
.note{color:var(--ink-2);font-size:15px;margin-top:10px}
.ask{margin:0;padding:14px 16px;border:1px solid var(--line);border-radius:12px;background:var(--paper-2);font-size:17px}
.got{margin:10px 0 0;padding:0;list-style:none;border-left:2px solid var(--line)}
.got li{margin:6px 0;padding-left:14px;color:var(--ink-2)}
dl.features{display:grid;gap:0;margin:0;border-top:1px solid var(--line)}
dl.features div{padding:14px 0;border-bottom:1px solid var(--line)}
dl.features dt,dl.faq dt{font-weight:600}
dl.features dd,dl.faq dd{margin:4px 0 0;color:var(--ink-2)}
dl.faq dt{margin-top:18px}
ol,ul{padding-inline-start:22px}li{margin:8px 0}
.small{font-size:14px;color:var(--ink-2)}
.tm{margin-top:28px;padding-top:16px;border-top:1px solid var(--line)}
footer{border-top:1px solid var(--line);margin-top:56px;padding-top:22px;padding-bottom:40px}
footer nav{display:flex;flex-wrap:wrap;gap:6px 16px;margin:6px 0 14px}
`;

export function renderAirbnbSeoPage(c: AirbnbSeoCopy, origin: string = SITE_ORIGIN): string {
  const title = clampText(c.title, TITLE_MAX);
  const description = clampText(c.description, DESCRIPTION_MAX);
  const url = `${origin}${c.path}`;
  const signup = esc(`${origin}${airbnbSeoSignupPath(c)}`);
  const li = (items: string[]) => items.map((i) => `<li>${esc(i)}</li>`).join("");
  const langs = AIRBNB_SEO_COPY.map((o) =>
    o.lang === c.lang
      ? `<span aria-current="page">${airbnbSeoLangName(o.lang)}</span>`
      : `<a href="${origin}${o.path}" hreflang="${o.lang}" lang="${o.lang}">${airbnbSeoLangName(o.lang)}</a>`,
  ).join("");
  return `<!doctype html>
<html lang="${c.lang}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#121314" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <meta name="keywords" content="${esc(c.searches.join(", "))}" />
    <meta name="robots" content="index, follow, max-image-preview:large" />
    <link rel="canonical" href="${url}" />
    ${hreflangTags(origin)}
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Vertal Dev" />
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
    <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
    ${airbnbSeoLd(c, origin).map(jsonLd).join("\n    ")}
    <style>${STYLE}</style>
  </head>
  <body>
    <header>
      <a class="brand" href="${origin}/"><img src="/pwa-any-192x192.png" alt="" width="28" height="28" />${esc(c.home)}</a>
      <nav aria-label="${esc(c.langLabel)}" class="small">${langs.replace(/<\/(a|span)><(a|span)/g, "</$1> · <$2")}</nav>
    </header>
    <main>
      <h1>${esc(c.h1)}</h1>
      <p class="lead">${esc(c.lead)}</p>
      <a class="cta" href="${signup}">${esc(c.cta)}</a>
      <p class="note">${esc(c.ctaNote)}</p>
      <h2>${esc(c.exampleTitle)}</h2>
      <p class="ask">${esc(c.example)}</p>
      <ul class="got">${li(c.exampleResult)}</ul>
      <h2>${esc(c.featuresTitle)}</h2>
      <dl class="features">${c.features.map(([t, d]) => `<div><dt>${esc(t)}</dt><dd>${esc(d)}</dd></div>`).join("")}</dl>
      <h2>${esc(c.howTitle)}</h2>
      <ol>${li(c.how)}</ol>
      <a class="cta" href="${signup}">${esc(c.cta)}</a>
      <h2>${esc(c.limitsTitle)}</h2>
      <ul>${li(c.limits)}</ul>
      <h2>${esc(c.faqTitle)}</h2>
      <dl class="faq">${c.faq.map(([q, a]) => `<dt>${esc(q)}</dt><dd>${esc(a)}</dd>`).join("")}</dl>
      <p class="small">${esc(c.alsoSearched)}: ${esc(c.searches.join(", "))}.</p>
      <p class="small tm">${esc(c.trademark)}</p>
    </main>
    <footer>
      <nav aria-label="${esc(c.langLabel)}" class="small">${langs}</nav>
      <p class="small">© Vertal Company · <a href="${origin}/">${BRAND.domain}</a> · <a href="${origin}/pricing">Pricing</a> · <a href="${origin}/privacy">Privacy</a> · <a href="${origin}/terms">Terms</a></p>
    </footer>
  </body>
</html>
`;
}

/** Arquivo de saída → HTML. A Cloudflare serve `/en/x` a partir de `en/x.html`. */
export function renderAirbnbSeoPages(origin: string = SITE_ORIGIN): Map<string, string> {
  return new Map(AIRBNB_SEO_COPY.map((c) => [airbnbSeoFile(c), renderAirbnbSeoPage(c, origin)]));
}
