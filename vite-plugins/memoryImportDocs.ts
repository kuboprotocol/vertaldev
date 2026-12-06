/**
 * Páginas estáticas (texto inteiro no HTML, sem JavaScript) de "Importar memória" em inglês (x-default) e
 * português (Brasil), com canonical, hreflang, Open Graph/Twitter e JSON-LD (HowTo + FAQPage + BreadcrumbList +
 * SoftwareApplication). Textos: src/config/memoryImportDocs.ts. Ligado no build por padrão; VERTAL_MEMORY_IMPORT_SEO=false tira.
 */
import { APP_NAME, BRAND, SITE_ORIGIN } from "../src/config/brand";
import { MEMORY_IMPORT_DOCS, type MemoryImportDocsCopy } from "../src/config/memoryImportDocs";
import { DESCRIPTION_MAX, TITLE_MAX, clampText } from "../src/config/seo";

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const jsonLd = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;

/** Selo "Em breve" × "Disponível": o seoPlugin chama setMemoryImportDocsLive no configResolved. */
let liveFromBuild = false;
export function setMemoryImportDocsLive(live: boolean): void {
  liveFromBuild = !!live;
}

const STYLE =
  "*{box-sizing:border-box}body{margin:0;background:#0b0b10;color:#ececf1;font:17px/1.65 Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif}" +
  "header,main,footer{max-width:52rem;margin:0 auto;padding:20px}header{display:flex;justify-content:space-between;align-items:center;gap:12px}" +
  "a{color:#d5a329}.brand{display:flex;align-items:center;gap:10px;color:#fff;text-decoration:none;font-weight:600}" +
  "h1{font-size:2.1rem;line-height:1.2;margin:.4em 0}h2{font-size:1.45rem;margin:1.8em 0 .5em}p,li,dd{color:#c9c9d1}" +
  ".badge{display:inline-block;border:1px solid #6b5a2b;color:#f3d27a;border-radius:999px;padding:2px 12px;font-size:.85rem}" +
  "ol li,ul li{margin:.4em 0}h3{font-size:1.08rem;margin:1.3em 0 .3em;color:#fff}dd{margin:4px 0 16px}" +
  ".cta{display:inline-block;background:#d5a329;color:#111;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600}" +
  "footer{color:#8a8a96;font-size:.9rem}.langs a{margin-right:12px}";

export function memoryImportDocsUrls(origin: string = SITE_ORIGIN): string[] {
  return MEMORY_IMPORT_DOCS.map((c) => `${origin}${c.path}`);
}

/** Arquivo de saída: /docs/import-memory-from-chatgpt-claude → docs/import-memory-from-chatgpt-claude.html. */
export const memoryImportDocsFile = (c: MemoryImportDocsCopy) => `${c.path.slice(1)}.html`;

function hreflang(origin: string): string {
  const en = MEMORY_IMPORT_DOCS.find((c) => c.lang === "en")!;
  return [
    ...MEMORY_IMPORT_DOCS.map((c) => `<link rel="alternate" hreflang="${c.lang}" href="${origin}${c.path}" />`),
    `<link rel="alternate" hreflang="x-default" href="${origin}${en.path}" />`,
  ].join("\n    ");
}

export function renderMemoryImportDocsPage(c: MemoryImportDocsCopy, opts: { origin?: string; live?: boolean } = {}): string {
  const origin = opts.origin ?? SITE_ORIGIN;
  const live = opts.live ?? liveFromBuild;
  const url = `${origin}${c.path}`;
  const full = `${c.title} | ${APP_NAME}`;
  const title = clampText(full.length <= TITLE_MAX ? full : c.title, TITLE_MAX);
  const description = clampText(c.description, DESCRIPTION_MAX);
  const ld = [
    {
      "@context": "https://schema.org",
      "@type": "HowTo",
      name: c.h1,
      description,
      inLanguage: c.lang,
      url,
      totalTime: "PT2M",
      estimatedCost: { "@type": "MonetaryAmount", currency: "USD", value: "0" },
      step: c.steps.map((s, i) => ({ "@type": "HowToStep", position: i + 1, text: s })),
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
  const steps = `<h2>${esc(c.stepsTitle)}</h2><ol>${c.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ol>`;
  const canDo = `<section id="${c.canDo.id}">\n<h2>${esc(c.canDo.h2)}</h2>\n${c.canDo.groups
    .map((g) => `<h3>${esc(g.h3)}</h3><ul>${g.items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`)
    .join("\n")}\n</section>`;
  const sections = c.sections
    .map((s) => `<section id="${s.id}">\n<h2>${esc(s.h2)}</h2>\n${s.paragraphs.map((p) => `<p>${esc(p)}</p>`).join("\n")}\n</section>`)
    .join("\n");
  const faq = `<h2>${esc(c.faqTitle)}</h2><dl>${c.faq.map((f) => `<dt><strong>${esc(f.q)}</strong></dt><dd>${esc(f.a)}</dd>`).join("")}</dl>`;
  const langs = MEMORY_IMPORT_DOCS.map((o) => (o.lang === c.lang ? `<span>${o.lang}</span>` : `<a href="${origin}${o.path}" hreflang="${o.lang}">${o.lang}</a>`)).join(" ");
  const authLang = c.lang === "pt-BR" ? "pt" : "en";
  return `<!doctype html>
<html lang="${c.lang}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#0b0b10" />
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <meta name="keywords" content="${esc(c.keywords.join(", "))}" />
    <meta name="robots" content="index, follow, max-image-preview:large" />
    <link rel="canonical" href="${url}" />
    ${hreflang(origin)}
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
<span class="badge">${esc(live ? c.live : c.soon)}</span>
<h1>${esc(c.h1)}</h1>
<p>${esc(c.lead)}</p>
${steps}
${canDo}
${sections}
${faq}
<p><a class="cta" href="${origin}/auth?mode=signup&amp;lang=${authLang}">${esc(c.cta)}</a></p>
<p style="font-size:12px;color:#8a8a96">ChatGPT, Claude, Gemini and DeepSeek are trademarks of their owners. ${esc(APP_NAME)} is not affiliated with them.</p>
    </main>
    <footer>
      <nav class="langs" aria-label="${esc(c.languages)}">${esc(c.languages)}: ${langs}</nav>
      <p>© ${esc(BRAND.company)} · <a href="${origin}/">${esc(BRAND.domain)}</a> · <a href="${origin}/pricing">Pricing</a> · <a href="${origin}/privacy">Privacy</a> · <a href="${origin}/terms">Terms</a></p>
    </footer>
  </body>
</html>
`;
}

export function renderMemoryImportDocsPages(opts: { origin?: string; live?: boolean } = {}): Map<string, string> {
  return new Map(MEMORY_IMPORT_DOCS.map((c) => [memoryImportDocsFile(c), renderMemoryImportDocsPage(c, opts)]));
}
