/**
 * Vigia de Mesas · páginas públicas de SEO em HTML estático (sem o bundle do React), geradas no build a
 * partir de `src/config/vigiaMesasSeo.ts`:
 *
 *   /monitoramento-de-mesas-restaurante    → monitoramento-de-mesas-restaurante.html     (pt-BR, x-default)
 *   /en/ai-restaurant-table-monitoring     → en/ai-restaurant-table-monitoring.html      (en)
 *   /es/monitoreo-de-mesas-restaurante     → es/monitoreo-de-mesas-restaurante.html      (es)
 *
 * Canonical, hreflang recíproco + x-default, Open Graph/Twitter, JSON-LD (WebPage, SoftwareApplication
 * com preço 0, FAQPage, BreadcrumbList). Sem aggregateRating. Interruptor: VERTAL_VIGIA_MESAS_SEO=false.
 * Visual no piso do Hallmark (docs/VERTAL-HALLMARK-SITE.md): grafite, um acento âmbar, sem gradiente.
 */
import { BRAND, SITE_ORIGIN } from "../src/config/brand";
import { DESCRIPTION_MAX, TITLE_MAX, clampText } from "../src/config/seo";
import {
  VIGIA_MESAS_SEO_COPY,
  VIGIA_MESAS_SEO_PT,
  vigiaMesasLangName,
  vigiaMesasSignupPath,
  type VigiaMesasSeoCopy,
} from "../src/config/vigiaMesasSeo";

const esc = (v: string) =>
  v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const jsonLd = (data: unknown) =>
  `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;

export const vigiaMesasSeoFile = (c: VigiaMesasSeoCopy) => `${c.path.slice(1)}.html`;

export function vigiaMesasSeoUrls(origin: string = SITE_ORIGIN): string[] {
  return VIGIA_MESAS_SEO_COPY.map((c) => `${origin}${c.path}`);
}

function hreflangTags(origin: string): string {
  return [
    ...VIGIA_MESAS_SEO_COPY.map((c) => `<link rel="alternate" hreflang="${c.lang}" href="${origin}${c.path}" />`),
    `<link rel="alternate" hreflang="x-default" href="${origin}${VIGIA_MESAS_SEO_PT.path}" />`,
  ].join("\n    ");
}

/**
 * Entradas do sitemap. Com `withHreflang` (sitemap que declara o namespace xhtml, como o de produção com o
 * CRM grátis ligado) cada URL leva <xhtml:link hreflang>; sem ele, saem como <url> simples.
 */
export function vigiaMesasSitemapEntries(origin: string = SITE_ORIGIN, lastmod: string, withHreflang = true): string {
  const alts = [
    ...VIGIA_MESAS_SEO_COPY.map((c) => `<xhtml:link rel="alternate" hreflang="${c.lang}" href="${origin}${c.path}"/>`),
    `<xhtml:link rel="alternate" hreflang="x-default" href="${origin}${VIGIA_MESAS_SEO_PT.path}"/>`,
  ].join("");
  return VIGIA_MESAS_SEO_COPY.map(
    (c) => `  <url><loc>${origin}${c.path}</loc><lastmod>${lastmod}</lastmod>${withHreflang ? alts : ""}</url>`,
  ).join("\n");
}

export function vigiaMesasLd(c: VigiaMesasSeoCopy, origin: string): unknown[] {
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
      name: "Vigia de Mesas · Vertal Dev",
      description: c.description,
      operatingSystem: "Web browser",
      applicationCategory: "BusinessApplication",
      browserRequirements: "Requires a modern browser with camera access (getUserMedia).",
      inLanguage: ["pt-BR", "en"],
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
.colors{display:grid;gap:10px;margin:0;padding:0;list-style:none}
.colors li{display:flex;gap:12px;align-items:baseline;padding:12px 14px;border:1px solid var(--line);border-radius:10px;background:var(--paper-2)}
.dot{flex:none;width:12px;height:12px;border-radius:50%;transform:translateY(1px)}
dl.features{display:grid;gap:0;margin:0;border-top:1px solid var(--line)}
dl.features div{padding:14px 0;border-bottom:1px solid var(--line)}
dl.features dt,dl.faq dt{font-weight:600}
dl.features dd,dl.faq dd{margin:4px 0 0;color:var(--ink-2)}
dl.faq dt{margin-top:18px}
ol,ul{padding-inline-start:22px}li{margin:8px 0}
.small{font-size:14px;color:var(--ink-2)}
footer{border-top:1px solid var(--line);margin-top:56px;padding-top:22px;padding-bottom:40px}
footer nav{display:flex;flex-wrap:wrap;gap:6px 16px;margin:6px 0 14px}
`;

const DOT_COLORS = ["#3fb950", "#f85149", "#d29922"];

export function renderVigiaMesasSeoPage(c: VigiaMesasSeoCopy, origin: string = SITE_ORIGIN): string {
  const title = clampText(c.title, TITLE_MAX);
  const description = clampText(c.description, DESCRIPTION_MAX);
  const url = `${origin}${c.path}`;
  const signup = esc(`${origin}${vigiaMesasSignupPath(c)}`);
  const li = (items: string[]) => items.map((i) => `<li>${esc(i)}</li>`).join("");
  const langs = VIGIA_MESAS_SEO_COPY.map((o) =>
    o.lang === c.lang
      ? `<span aria-current="page">${vigiaMesasLangName(o.lang)}</span>`
      : `<a href="${origin}${o.path}" hreflang="${o.lang}" lang="${o.lang}">${vigiaMesasLangName(o.lang)}</a>`,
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
    ${vigiaMesasLd(c, origin).map(jsonLd).join("\n    ")}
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
      <h2>${esc(c.colorsTitle)}</h2>
      <ul class="colors">${c.colors.map(([n, d], i) => `<li><span class="dot" style="background:${DOT_COLORS[i]}" aria-hidden="true"></span><span><strong>${esc(n)}</strong>: ${esc(d)}</span></li>`).join("")}</ul>
      <h2>${esc(c.featuresTitle)}</h2>
      <dl class="features">${c.features.map(([t, d]) => `<div><dt>${esc(t)}</dt><dd>${esc(d)}</dd></div>`).join("")}</dl>
      <h2>${esc(c.howTitle)}</h2>
      <ol>${li(c.how)}</ol>
      <a class="cta" href="${signup}">${esc(c.cta)}</a>
      <h2>${esc(c.privacyTitle)}</h2>
      <ul>${li(c.privacy)}</ul>
      <h2>${esc(c.limitsTitle)}</h2>
      <ul>${li(c.limits)}</ul>
      <h2>${esc(c.faqTitle)}</h2>
      <dl class="faq">${c.faq.map(([q, a]) => `<dt>${esc(q)}</dt><dd>${esc(a)}</dd>`).join("")}</dl>
      <p class="small">${esc(c.alsoSearched)}: ${esc(c.searches.join(", "))}.</p>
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
export function renderVigiaMesasSeoPages(origin: string = SITE_ORIGIN): Map<string, string> {
  return new Map(VIGIA_MESAS_SEO_COPY.map((c) => [vigiaMesasSeoFile(c), renderVigiaMesasSeoPage(c, origin)]));
}
