/**
 * Páginas estáticas (texto inteiro no HTML, sem JavaScript) da documentação do Vertal Trade AI em inglês
 * (x-default), português e espanhol, com canonical, hreflang, Open Graph/Twitter e JSON-LD
 * (TechArticle + FAQPage + BreadcrumbList). Mesmo visual de vite-plugins/agentCommandsDocs.ts.
 * Textos: src/config/tradeAiDocs.ts. Ligado no build por padrão; VERTAL_TRADE_AI_SEO=false tira.
 */
import { APP_NAME, BRAND, SITE_ORIGIN } from "../src/config/brand";
import { TRADE_AI_DOCS, type TradeAiDocsCopy, type TradeAiDocsSection } from "../src/config/tradeAiDocs";
import { DESCRIPTION_MAX, TITLE_MAX, clampText } from "../src/config/seo";

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const jsonLd = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;

const STYLE =
  "*{box-sizing:border-box}body{margin:0;background:#0b0b10;color:#ececf1;font:17px/1.65 Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif}" +
  "header,main,footer{max-width:52rem;margin:0 auto;padding:20px}header{display:flex;justify-content:space-between;align-items:center;gap:12px}" +
  "a{color:#d5a329}.brand{display:flex;align-items:center;gap:10px;color:#fff;text-decoration:none;font-weight:600}" +
  "h1{font-size:2.1rem;line-height:1.2;margin:.4em 0}h2{font-size:1.45rem;margin:1.8em 0 .5em}p,li,dd{color:#c9c9d1}" +
  ".badge{display:inline-block;border:1px solid #6b5a2b;color:#f3d27a;border-radius:999px;padding:2px 12px;font-size:.85rem}" +
  ".note{border:1px solid #4a3d1e;background:#16130b;border-radius:12px;padding:12px 16px;margin:16px 0}.note p{margin:.3em 0;color:#e2d3a8}" +
  "table{width:100%;border-collapse:collapse}th{text-align:left;color:#8a8a96;font-weight:500;padding:8px 6px}td{border-top:1px solid #23232e;padding:8px 6px;vertical-align:top}" +
  "ol li{margin:.35em 0}footer{color:#8a8a96;font-size:.9rem}.langs a{margin-right:12px}";

export function tradeAiDocsUrls(origin: string = SITE_ORIGIN): string[] {
  return TRADE_AI_DOCS.map((c) => `${origin}${c.path}`);
}

/** Arquivo de saída: /docs/trade-ai → docs/trade-ai.html (Cloudflare serve sem .html). */
export const tradeAiDocsFile = (c: TradeAiDocsCopy) => `${c.path.slice(1)}.html`;

export function tradeAiDocsHreflang(origin: string = SITE_ORIGIN): string {
  const en = TRADE_AI_DOCS.find((c) => c.lang === "en")!;
  return [
    ...TRADE_AI_DOCS.map((c) => `<link rel="alternate" hreflang="${c.lang}" href="${origin}${c.path}" />`),
    `<link rel="alternate" hreflang="x-default" href="${origin}${en.path}" />`,
  ].join("\n    ");
}

function renderSection(s: TradeAiDocsSection, itemsFirst = false): string {
  const paras = (s.paragraphs ?? []).map((p) => `<p>${esc(p)}</p>`).join("\n");
  const items = s.items?.length ? `<ul>${s.items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>` : "";
  return `<section id="${s.id}">
<h2>${esc(s.h2)}</h2>
${itemsFirst ? `${items}\n${paras}` : `${paras}\n${items}`}
</section>`;
}

export function renderTradeAiDocsPage(c: TradeAiDocsCopy, opts: { origin?: string } = {}): string {
  const origin = opts.origin ?? SITE_ORIGIN;
  const url = `${origin}${c.path}`;
  const full = `${c.title} | ${APP_NAME}`;
  const title = clampText(full.length <= TITLE_MAX ? full : c.title, TITLE_MAX);
  const description = clampText(c.description, DESCRIPTION_MAX);
  const ld = [
    {
      "@context": "https://schema.org",
      "@type": "TechArticle",
      headline: c.h1,
      description,
      inLanguage: c.lang,
      url,
      isAccessibleForFree: true,
      keywords: c.keywords.join(", "),
      about: ["non-custodial crypto wallet", "AI trading agents", "backtesting", "paper trading", "testnet"],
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
  ];
  const flow = `<section id="${c.flow.id}">
<h2>${esc(c.flow.h2)}</h2>
<p>${esc(c.flow.intro)}</p>
<ol>${c.flow.steps.map(([k, v]) => `<li><strong>${esc(k)}.</strong> ${esc(v)}</li>`).join("")}</ol>
</section>`;
  const n = c.networks;
  const networks = `<section id="${n.id}">
<h2>${esc(n.h2)}</h2>
<p>${esc(n.intro)}</p>
<table><thead><tr>${n.head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${n.rows
    .map((r) => `<tr><td><strong>${esc(r[0])}</strong></td><td>${esc(r[1])}</td><td>${esc(r[2])}</td></tr>`)
    .join("")}</tbody></table>
<p>${esc(n.note)}</p>
</section>`;
  const disclaimer = `<section id="${c.disclaimer.id}" class="note">
<h2>${esc(c.disclaimer.h2)}</h2>
${c.disclaimer.paragraphs.map((p) => `<p>${esc(p)}</p>`).join("\n")}
</section>`;
  const faq = `<h2>${esc(c.faqTitle)}</h2><dl>${c.faq.map((f) => `<dt><strong>${esc(f.q)}</strong></dt><dd>${esc(f.a)}</dd>`).join("")}</dl>`;
  const langs = TRADE_AI_DOCS.map((o) => (o.lang === c.lang ? `<span>${o.lang}</span>` : `<a href="${origin}${o.path}" hreflang="${o.lang}">${o.lang}</a>`)).join(" ");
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
    ${tradeAiDocsHreflang(origin)}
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
<span class="badge">${esc(c.status)}</span>
<h1>${esc(c.h1)}</h1>
<p>${esc(c.lead)}</p>
<div class="note" role="note"><p>${esc(c.disclaimerShort)}</p></div>
${renderSection(c.intro)}
${flow}
${renderSection(c.security)}
${networks}
${renderSection(c.fees)}
${renderSection(c.costs, true)}
${c.sections.map((s) => renderSection(s, true)).join("\n")}
${renderSection(c.soon)}
${disclaimer}
${faq}
    </main>
    <footer>
      <nav class="langs" aria-label="${esc(c.languages)}">${esc(c.languages)}: ${langs}</nav>
      <p>© ${esc(BRAND.company)} · <a href="${origin}/">${esc(BRAND.domain)}</a> · <a href="${origin}/pricing">Pricing</a> · <a href="${origin}/privacy">Privacy</a> · <a href="${origin}/terms">Terms</a></p>
    </footer>
  </body>
</html>
`;
}

export function renderTradeAiDocsPages(opts: { origin?: string } = {}): Map<string, string> {
  return new Map(TRADE_AI_DOCS.map((c) => [tradeAiDocsFile(c), renderTradeAiDocsPage(c, opts)]));
}
