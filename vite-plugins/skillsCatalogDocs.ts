/**
 * Páginas estáticas (texto inteiro no HTML, sem JavaScript) de "Skills Vertal" em inglês (x-default) e português
 * (Brasil), com canonical, hreflang, Open Graph/Twitter e JSON-LD (TechArticle + FAQPage + BreadcrumbList).
 * Mesmo visual das outras páginas da documentação (vite-plugins/memoryImportDocs.ts, tradeAiDocs.ts).
 * Textos: src/config/skillsCatalogDocs.ts. Ligado no build por padrão; VERTAL_SKILLS_DOCS_SEO=false tira.
 */
import { APP_NAME, BRAND, SITE_ORIGIN } from "../src/config/brand";
import {
  SKILLS_CATALOG_INDEX_URL,
  SKILLS_CATALOG_NOTICE_URL,
  SKILLS_CATALOG_REPO_URL,
  SKILLS_DOCS,
  type SkillsDocsCopy,
  type SkillsDocsSection,
} from "../src/config/skillsCatalogDocs";
import { DESCRIPTION_MAX, TITLE_MAX, clampText } from "../src/config/seo";

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const jsonLd = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;

const STYLE =
  "*{box-sizing:border-box}body{margin:0;background:#0b0b10;color:#ececf1;font:17px/1.65 Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif}" +
  "header,main,footer{max-width:52rem;margin:0 auto;padding:20px}header{display:flex;justify-content:space-between;align-items:center;gap:12px}" +
  "a{color:#d5a329}.brand{display:flex;align-items:center;gap:10px;color:#fff;text-decoration:none;font-weight:600}" +
  "h1{font-size:2.1rem;line-height:1.2;margin:.4em 0}h2{font-size:1.45rem;margin:1.8em 0 .5em}p,li,dd{color:#c9c9d1}" +
  ".badge{display:inline-block;border:1px solid #6b5a2b;color:#f3d27a;border-radius:999px;padding:2px 12px;font-size:.85rem}" +
  "ul li{margin:.4em 0}dd{margin:4px 0 16px}code{background:#17171f;border-radius:6px;padding:1px 6px;font-size:.92em}" +
  "table{width:100%;border-collapse:collapse}th{text-align:left;color:#8a8a96;font-weight:500;padding:8px 6px}td{border-top:1px solid #23232e;padding:8px 6px;vertical-align:top}" +
  ".cta{display:inline-block;background:#d5a329;color:#111;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:600}" +
  "footer{color:#8a8a96;font-size:.9rem}.langs a{margin-right:12px}";

/** Nomes `skill.x.y` e `vertal.*` aparecem em <code>. */
const withCode = (t: string) => esc(t).replace(/\b(skill\.[a-z0-9.&;<>_-]+|vertal\.\*|skill\.\*)/g, (m) => `<code>${m}</code>`);

export function skillsDocsUrls(origin: string = SITE_ORIGIN): string[] {
  return SKILLS_DOCS.map((c) => `${origin}${c.path}`);
}

/** Arquivo de saída: /docs/skills-vertal → docs/skills-vertal.html (Cloudflare serve sem .html). */
export const skillsDocsFile = (c: SkillsDocsCopy) => `${c.path.slice(1)}.html`;

function hreflang(origin: string): string {
  const en = SKILLS_DOCS.find((c) => c.lang === "en")!;
  return [
    ...SKILLS_DOCS.map((c) => `<link rel="alternate" hreflang="${c.lang}" href="${origin}${c.path}" />`),
    `<link rel="alternate" hreflang="x-default" href="${origin}${en.path}" />`,
  ].join("\n    ");
}

function renderSection(s: SkillsDocsSection): string {
  const paras = (s.paragraphs ?? []).map((p) => `<p>${withCode(p)}</p>`).join("\n");
  const items = s.items?.length ? `<ul>${s.items.map((i) => `<li>${withCode(i)}</li>`).join("")}</ul>` : "";
  return `<section id="${s.id}">\n<h2>${esc(s.h2)}</h2>\n${paras}\n${items}\n</section>`;
}

export function renderSkillsDocsPage(c: SkillsDocsCopy, opts: { origin?: string } = {}): string {
  const origin = opts.origin ?? SITE_ORIGIN;
  const url = `${origin}${c.path}`;
  const full = `${c.title} | ${APP_NAME}`;
  const title = clampText(full.length <= TITLE_MAX ? full : c.title, TITLE_MAX);
  const description = clampText(c.description, DESCRIPTION_MAX);
  const pt = c.lang === "pt-BR";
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
  const a = c.apps;
  const apps = `<section id="${a.id}">
<h2>${esc(a.h2)}</h2>
<p>${esc(a.intro)}</p>
<table><thead><tr>${a.head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${a.rows
    .map((r) => `<tr><td><strong>${esc(r[0])}</strong></td><td>${esc(r[1])}</td><td>${esc(r[2])}</td></tr>`)
    .join("")}</tbody></table>
<p>${esc(a.note)}</p>
</section>`;
  const links = `<p>${pt ? "Catálogo" : "Catalog"}: <a href="${SKILLS_CATALOG_REPO_URL}" rel="noopener">GitMoon · kuboprotocol/vertal-skills</a> · <a href="${SKILLS_CATALOG_NOTICE_URL}" rel="noopener">NOTICE</a> · <a href="${SKILLS_CATALOG_INDEX_URL}" rel="noopener">${pt ? "índice" : "index"} (JSON)</a></p>`;
  const sections = c.sections.map((s) => (s.id === "licenses" || s.id === "licencas" ? renderSection(s).replace("</section>", `${links}\n</section>`) : renderSection(s)));
  // a tabela dos apps entra logo depois de "como o agente escolhe"
  const body = [...sections.slice(0, 2), apps, ...sections.slice(2)].join("\n");
  const examples = `<h2>${esc(c.examples.h2)}</h2><ul>${c.examples.items.map((i) => `<li>${esc(i)}</li>`).join("")}</ul>`;
  const faq = `<h2>${esc(c.faqTitle)}</h2><dl>${c.faq.map((f) => `<dt><strong>${esc(f.q)}</strong></dt><dd>${esc(f.a)}</dd>`).join("")}</dl>`;
  const langs = SKILLS_DOCS.map((o) => (o.lang === c.lang ? `<span>${o.lang}</span>` : `<a href="${origin}${o.path}" hreflang="${o.lang}">${o.lang}</a>`)).join(" ");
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
<span class="badge">${esc(c.status)}</span>
<h1>${esc(c.h1)}</h1>
<p>${esc(c.lead)}</p>
${body}
${examples}
${faq}
<p><a class="cta" href="${origin}/auth?mode=signup&amp;lang=${pt ? "pt" : "en"}">${esc(c.cta)}</a></p>
    </main>
    <footer>
      <nav class="langs" aria-label="${esc(c.languages)}">${esc(c.languages)}: ${langs}</nav>
      <p>© ${esc(BRAND.company)} · <a href="${origin}/">${esc(BRAND.domain)}</a> · <a href="${origin}/pricing">Pricing</a> · <a href="${origin}/privacy">Privacy</a> · <a href="${origin}/terms">Terms</a></p>
    </footer>
  </body>
</html>
`;
}

export function renderSkillsDocsPages(opts: { origin?: string } = {}): Map<string, string> {
  return new Map(SKILLS_DOCS.map((c) => [skillsDocsFile(c), renderSkillsDocsPage(c, opts)]));
}
