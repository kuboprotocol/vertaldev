/**
 * Páginas estáticas do Vertal Chat (texto inteiro no HTML, sem JavaScript): landing /chat (en, x-default),
 * /chat-ia (pt-BR), /es/chat-ia (es) e as comparações (ChatGPT, Claude, Codex, DeepSeek, Hermes Agent,
 * Adaptive) em inglês e pt-BR. Cada página tem canonical, hreflang do próprio grupo, Open Graph/Twitter e
 * JSON-LD (SoftwareApplication + FAQPage + BreadcrumbList).
 *
 * /chat era um atalho do app para /builder (VITE_VERTAL_CHAT_ALIASES). Para não quebrar quem usa esse
 * atalho, a landing /chat leva um script curto: quem já está logado (sessão do Supabase no
 * localStorage) ou abriu /chat com parâmetros do app (ex.: ?tool=…) vai para /builder com a mesma
 * query. Buscadores e visitantes deslogados veem a landing.
 *
 * Textos: src/config/vertalChatSeo.ts. Interruptor: VERTAL_CHAT_SEO=false.
 */
import { APP_NAME, BRAND, SITE_ORIGIN } from "../src/config/brand";
import {
  CHAT_COMPARISONS,
  CHAT_LANDINGS,
  CHAT_LANDING_PATHS,
  CHAT_MARKETING_PARAMS,
  CHAT_SEO_OG_LOCALE,
  COMPARISON_UI,
  comparisonFaq,
  type ChatComparison,
  type ChatFaq,
  type ChatLandingCopy,
  type ChatSeoLang,
  type ComparisonLang,
} from "../src/config/vertalChatSeo";
import { DESCRIPTION_MAX, TITLE_MAX, clampText } from "../src/config/seo";

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const jsonLd = (data: unknown) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, "\\u003c")}</script>`;

export const CHAT_PRODUCT_NAME = "Vertal Chat";

const STYLE =
  "*{box-sizing:border-box}body{margin:0;background:#0b0b10;color:#ececf1;font:17px/1.65 Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif}" +
  "header,main,footer{max-width:52rem;margin:0 auto;padding:20px}header{display:flex;justify-content:space-between;align-items:center;gap:12px}" +
  "a{color:#d5a329}.brand{display:flex;align-items:center;gap:10px;color:#fff;text-decoration:none;font-weight:600}" +
  "h1{font-size:2.3rem;line-height:1.15;margin:.4em 0}h2{font-size:1.4rem;margin:1.8em 0 .5em}p,li,dd{color:#c9c9d1}" +
  ".lead{font-size:1.15rem;color:#dcdce3}.muted{color:#8a8a96;font-size:.92rem}" +
  ".cta{display:inline-block;background:#d5a329;color:#111;padding:11px 20px;border-radius:10px;text-decoration:none;font-weight:600;margin-right:14px}" +
  ".cols{display:grid;gap:8px 32px}@media(min-width:720px){.cols{grid-template-columns:1fr 1fr}}" +
  "ol li,ul li{margin:.3em 0}dd{margin:4px 0 16px}nav.crumbs{font-size:.9rem;color:#8a8a96}" +
  "footer{color:#8a8a96;font-size:.9rem}.langs a{margin-right:12px}";

/** Arquivo de saída: /chat → chat.html, /es/chat-ia → es/chat-ia.html (a Cloudflare serve sem .html). */
export const chatSeoFile = (path: string) => `${path.slice(1)}.html`;

export function vertalChatSeoUrls(origin: string = SITE_ORIGIN): string[] {
  return [
    ...CHAT_LANDINGS.map((l) => `${origin}${l.path}`),
    ...CHAT_COMPARISONS.flatMap((c) => [`${origin}${c.paths.en}`, `${origin}${c.paths["pt-BR"]}`]),
  ];
}

function hreflang(origin: string, alts: Array<[string, string]>, xDefault: string): string {
  return [
    ...alts.map(([lang, path]) => `<link rel="alternate" hreflang="${lang}" href="${origin}${path}" />`),
    `<link rel="alternate" hreflang="x-default" href="${origin}${xDefault}" />`,
  ].join("\n    ");
}

const landingAlts = (): Array<[string, string]> => CHAT_LANDINGS.map((l) => [l.lang, l.path]);
const comparisonAlts = (c: ChatComparison): Array<[string, string]> => [
  ["en", c.paths.en],
  ["pt-BR", c.paths["pt-BR"]],
];

/** Redireciona para /builder quem já está logado ou abriu /chat com parâmetros do app. */
export function chatLegacyRedirectScript(): string {
  const allowed = JSON.stringify(CHAT_MARKETING_PARAMS);
  return `<script>(function(){try{var q=location.search,h=location.hash,go=false,p=new URLSearchParams(q),ok=${allowed};p.forEach(function(_v,k){if(ok.indexOf(k)<0)go=true});if(!go){for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i)||"";if(/^sb-.+-auth-token$/.test(k)&&localStorage.getItem(k)){go=true;break}}}if(go)location.replace("/builder"+q+h)}catch(e){}})();</script>`;
}

/** Botões: deslogado → cadastro e volta para o Vertal Chat (/builder); logado → direto ao /builder. */
function ctaLinks(lang: ChatSeoLang, cta: string, signIn?: string): string {
  const authLang = lang === "pt-BR" ? "pt" : lang;
  const signup = `/auth?mode=signup&amp;lang=${authLang}&amp;redirect=%2Fbuilder`;
  const login = `/auth?lang=${authLang}&amp;redirect=%2Fbuilder`;
  return `<p><a class="cta" data-chat-cta href="${signup}">${esc(cta)}</a>${signIn ? `<a href="${login}">${esc(signIn)}</a>` : ""}</p>`;
}

/** Troca o destino dos botões para /builder quando já há sessão (sem passar pela tela de login). */
const CTA_SESSION_SCRIPT =
  '<script>(function(){try{for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i)||"";if(/^sb-.+-auth-token$/.test(k)&&localStorage.getItem(k)){document.querySelectorAll("a[data-chat-cta]").forEach(function(a){a.setAttribute("href","/builder")});break}}}catch(e){}})();</script>';

function faqLd(faq: ChatFaq[], lang: string) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    inLanguage: lang,
    mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
  };
}

function appLd(origin: string, description: string, lang: string) {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: CHAT_PRODUCT_NAME,
    url: `${origin}${CHAT_LANDING_PATHS.en}`,
    applicationCategory: "DeveloperApplication",
    applicationSubCategory: "AI chat and AI app builder",
    operatingSystem: "Web",
    inLanguage: lang,
    description,
    isPartOf: { "@type": "SoftwareApplication", name: APP_NAME, url: `${origin}/` },
    publisher: { "@type": "Organization", name: BRAND.company, url: `${origin}/` },
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD", description: "Free plan to get started" },
  };
}

function breadcrumbLd(origin: string, items: Array<[string, string]>) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: `${origin}${path}` })),
  };
}

interface Shell {
  lang: ChatSeoLang;
  path: string;
  title: string;
  description: string;
  hreflang: string;
  ld: unknown[];
  headScripts?: string;
  body: string;
  langLinks: string;
  languagesLabel: string;
}

const PRICING_LABEL: Record<ChatSeoLang, string> = { en: "Pricing", "pt-BR": "Planos", es: "Planes" };

function shell(s: Shell, origin: string): string {
  const url = `${origin}${s.path}`;
  const title = clampText(s.title, TITLE_MAX);
  const description = clampText(s.description, DESCRIPTION_MAX);
  const home = `${origin}${CHAT_LANDING_PATHS[s.lang]}`;
  return `<!doctype html>
<html lang="${s.lang}">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="#0b0b10" />
    ${s.headScripts ?? ""}
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}" />
    <meta name="robots" content="index, follow, max-image-preview:large" />
    <link rel="canonical" href="${url}" />
    ${s.hreflang}
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${esc(APP_NAME)}" />
    <meta property="og:locale" content="${CHAT_SEO_OG_LOCALE[s.lang]}" />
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
    ${s.ld.map(jsonLd).join("\n    ")}
    <style>${STYLE}</style>
  </head>
  <body>
    <header>
      <a class="brand" href="${home}"><img src="/pwa-any-192x192.png" alt="" width="32" height="32" />${esc(CHAT_PRODUCT_NAME)}</a>
      <a href="${origin}/pricing">${PRICING_LABEL[s.lang]}</a>
    </header>
    <main>
${s.body}
    </main>
    <footer>
      <nav class="langs" aria-label="${esc(s.languagesLabel)}">${esc(s.languagesLabel)}: ${s.langLinks}</nav>
      <p>© ${esc(BRAND.company)} · <a href="${origin}/">${esc(BRAND.domain)}</a> · <a href="${origin}/alternativas">${s.lang === "en" ? "Alternatives" : "Alternativas"}</a> · <a href="${origin}/pricing">Pricing</a> · <a href="${origin}/privacy">Privacy</a> · <a href="${origin}/terms">Terms</a></p>
    </footer>
    ${CTA_SESSION_SCRIPT}
  </body>
</html>
`;
}

const LANG_LABEL: Record<ChatSeoLang, string> = { en: "English", "pt-BR": "Português", es: "Español" };
const LANGUAGES_LABEL: Record<ChatSeoLang, string> = { en: "Languages", "pt-BR": "Idiomas", es: "Idiomas" };

function langLinks(origin: string, current: ChatSeoLang, alts: Array<[string, string]>): string {
  return alts
    .map(([lang, path]) =>
      lang === current
        ? `<span>${LANG_LABEL[lang as ChatSeoLang]}</span>`
        : `<a href="${origin}${path}" hreflang="${lang}">${LANG_LABEL[lang as ChatSeoLang]}</a>`,
    )
    .join(" ");
}

/** Comparações mostradas a partir de uma página no idioma `lang` (espanhol aponta para as em inglês). */
const comparisonLangFor = (lang: ChatSeoLang): ComparisonLang => (lang === "pt-BR" ? "pt-BR" : "en");

export function renderChatLanding(l: ChatLandingCopy, origin: string = SITE_ORIGIN): string {
  const cl = comparisonLangFor(l.lang);
  const sections = l.sections
    .map(
      (s) => `<section>
<h2>${esc(s.h2)}</h2>
${(s.paragraphs ?? []).map((p) => `<p>${esc(p)}</p>`).join("\n")}
${s.bullets?.length ? `<ul>${s.bullets.map((b) => `<li>${esc(b)}</li>`).join("")}</ul>` : ""}
${s.steps?.length ? `<ol>${s.steps.map((b) => `<li>${esc(b)}</li>`).join("")}</ol>` : ""}
</section>`,
    )
    .join("\n");
  const compare = `<section>
<h2>${esc(l.compareTitle)}</h2>
<p>${esc(l.compareIntro)}</p>
<ul>${CHAT_COMPARISONS.map((c) => `<li><a href="${origin}${c.paths[cl]}">${esc(c.copy[cl].h1.replace(/^Vertal Chat: /, ""))}</a></li>`).join("")}</ul>
</section>`;
  const faq = `<section><h2>${esc(l.faqTitle)}</h2><dl>${l.faq.map((f) => `<dt><strong>${esc(f.q)}</strong></dt><dd>${esc(f.a)}</dd>`).join("")}</dl></section>`;
  const body = `<h1>${esc(l.h1)}</h1>
<p class="lead">${esc(l.lead)}</p>
${ctaLinks(l.lang, l.cta, l.signIn)}
${sections}
${compare}
${faq}
${ctaLinks(l.lang, l.cta)}
<p class="muted">${esc(l.trademark)}</p>`;
  return shell(
    {
      lang: l.lang,
      path: l.path,
      title: l.title,
      description: l.description,
      hreflang: hreflang(origin, landingAlts(), CHAT_LANDING_PATHS.en),
      ld: [
        appLd(origin, clampText(l.description, DESCRIPTION_MAX), l.lang),
        faqLd(l.faq, l.lang),
        breadcrumbLd(origin, [
          [APP_NAME, "/"],
          [CHAT_PRODUCT_NAME, l.path],
        ]),
      ],
      // Só /chat era atalho do app: as outras landings não redirecionam.
      headScripts: l.path === CHAT_LANDING_PATHS.en ? chatLegacyRedirectScript() : "",
      body,
      langLinks: langLinks(origin, l.lang, landingAlts()),
      languagesLabel: LANGUAGES_LABEL[l.lang],
    },
    origin,
  );
}

export function renderChatComparison(c: ChatComparison, lang: ComparisonLang, origin: string = SITE_ORIGIN): string {
  const copy = c.copy[lang];
  const ui = COMPARISON_UI[lang];
  const faq = comparisonFaq(c, lang);
  const landing = CHAT_LANDING_PATHS[lang];
  const path = c.paths[lang];
  const li = (items: string[]) => items.map((i) => `<li>${esc(i)}</li>`).join("");
  const others = CHAT_COMPARISONS.filter((o) => o.id !== c.id)
    .map((o) => `<a href="${origin}${o.paths[lang]}">Vertal Chat vs ${esc(o.name)}</a>`)
    .join(" · ");
  const body = `<nav class="crumbs"><a href="${origin}/">${esc(APP_NAME)}</a> › <a href="${origin}${landing}">${esc(CHAT_PRODUCT_NAME)}</a> › Vertal Chat vs ${esc(c.name)}</nav>
<h1>${esc(copy.h1)}</h1>
<p class="lead">${esc(copy.lead)}</p>
<p class="muted">${esc(ui.searchedAs)}: ${esc(c.searchedAs.join(", "))}</p>
<h2>${esc(ui.whatIsTitle(c.name))}</h2>
<p>${esc(copy.whatIs)} <a href="${c.officialUrl}" rel="nofollow noopener noreferrer">${esc(ui.officialSite(c.name))}</a></p>
<h2>${esc(ui.aboutVertalTitle)}</h2>
<p>${esc(ui.aboutVertal)}</p>
<h2>Vertal Chat vs ${esc(c.name)}</h2>
<div class="cols">
<section><h3>${esc(ui.chooseVertalTitle)}</h3><ul>${li(copy.chooseVertal)}</ul></section>
<section><h3>${esc(ui.chooseOtherTitle(c.name))}</h3><ul>${li(copy.chooseOther)}</ul></section>
</div>
${ctaLinks(lang, ui.cta)}
<h2>${esc(ui.faqTitle)}</h2>
<dl>${faq.map((f) => `<dt><strong>${esc(f.q)}</strong></dt><dd>${esc(f.a)}</dd>`).join("")}</dl>
<h2>${esc(ui.otherComparisons)}</h2>
<p>${others}</p>
<p><a href="${origin}${landing}">${esc(ui.backToChat)}</a> · <a href="${origin}/alternativas">${esc(ui.breadcrumbAlternatives)}</a></p>
<p class="muted">${esc(ui.reviewed)}</p>
<p class="muted">${esc(ui.trademark(c.name, c.maker))}</p>`;
  return shell(
    {
      lang,
      path,
      title: copy.title,
      description: copy.description,
      hreflang: hreflang(origin, comparisonAlts(c), c.paths.en),
      ld: [
        appLd(origin, ui.aboutVertal, lang),
        faqLd(faq, lang),
        breadcrumbLd(origin, [
          [APP_NAME, "/"],
          [CHAT_PRODUCT_NAME, landing],
          [`Vertal Chat vs ${c.name}`, path],
        ]),
      ],
      body,
      langLinks: langLinks(origin, lang, comparisonAlts(c)),
      languagesLabel: LANGUAGES_LABEL[lang],
    },
    origin,
  );
}

export function renderVertalChatSeoPages(origin: string = SITE_ORIGIN): Map<string, string> {
  const pages = new Map<string, string>();
  for (const l of CHAT_LANDINGS) pages.set(chatSeoFile(l.path), renderChatLanding(l, origin));
  for (const c of CHAT_COMPARISONS) {
    for (const lang of ["en", "pt-BR"] as const) pages.set(chatSeoFile(c.paths[lang]), renderChatComparison(c, lang, origin));
  }
  return pages;
}
