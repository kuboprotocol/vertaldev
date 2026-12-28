/**
 * Vertal cookie consent by category (shared across Vertal products). No dependencies, no framework.
 * Plain-JS build of this file lives in the gateway (vertal-ai-grid: gateway/public/sdk/v1/consent.js) — keep in sync.
 *
 * Categories (LGPD art. 7º I / art. 8º: free, informed, specific consent; refusing is always possible):
 *   - essential      always on (login, security, remembering this choice). Not a choice.
 *   - analytics      Vertal measurement pixel (vertal.js) and server events.
 *   - ads            advertising (e.g. Google AdSense) and ad measurement.
 *   - data_partners  aggregated, anonymised usage statistics sold to partner companies. Never sensitive data
 *                    (LGPD art. 5º II / art. 11), content, precise location, documents or children's data.
 *
 * - Compact banner (2026-12-28): one short line, "Ver detalhes", "Não" and "Aceitar". Inside "Ver detalhes" every
 *   optional category starts ticked and the visitor unticks what they don't want. Nothing is saved or turned on before
 *   the click on "Aceitar" (it saves what is ticked); "Não" refuses everything optional in one click; ignoring the
 *   banner saves nothing and turns nothing on. The banner never blocks the site.
 * - The choice is stored with the text version and the date (cookie vertal_prefs, 12 months, renewed on each
 *   visit). It is not asked again until CONSENT_TEXT_VERSION changes; then the old choice stops counting and the
 *   banner shows once more.
 * - Compatibility: vertal_consent=granted|denied is still written and mirrors the analytics category, so server
 *   checks that read it (Worker /vt proxy, checkout metadata) keep working.
 * - Global Privacy Control (navigator.globalPrivacyControl / Sec-GPC: 1) = every optional category off, no banner.
 * - Banner text follows the visitor's language (navigator.languages, then <html lang>): pt, es, or plain English.
 * - Accepting cookies NEVER turns on internet (bandwidth) sharing. That is a separate opt-in inside the native
 *   Vertal Node / Dephin app only.
 */
export type Consent = "granted" | "denied";
export type Category = "analytics" | "ads" | "data_partners";
export const CATEGORIES: readonly Category[] = ["analytics", "ads", "data_partners"];

/** Version of the banner + cookie policy text. Changed the text or the categories? Bump it (everyone is asked again). */
export const CONSENT_TEXT_VERSION = "2026-12-28";

export interface ConsentPrefs {
  version: string;
  analytics: boolean;
  ads: boolean;
  data_partners: boolean;
  /** When the choice was made (ISO 8601, UTC). */
  at: string;
}

export const CONSENT_COOKIE = "vertal_consent";
export const PREFS_COOKIE = "vertal_prefs";
const MAX_AGE = 60 * 60 * 24 * 365; // 12 months
const EVENT = "vertal:consent";

function cookieValue(cookieHeader: string | null | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() !== name) continue;
    return part.slice(i + 1).trim();
  }
  return null;
}

/** Legacy cookie (mirrors analytics). */
export function readConsentCookie(cookieHeader?: string | null): Consent | null {
  const v = cookieValue(cookieHeader, CONSENT_COOKIE);
  return v === "granted" || v === "denied" ? v : null;
}

/** Cookie format: <version>~a<0|1>~p<0|1>~d<0|1>~<unix seconds>. */
export function encodePrefs(p: ConsentPrefs): string {
  const s = Math.floor(Date.parse(p.at) / 1000) || 0;
  return `${p.version}~a${p.analytics ? 1 : 0}~p${p.ads ? 1 : 0}~d${p.data_partners ? 1 : 0}~${s}`;
}

/** Parses vertal_prefs. Returns null when absent, malformed, or from another text version (= ask again). */
export function readPrefsCookie(cookieHeader?: string | null, version: string = CONSENT_TEXT_VERSION): ConsentPrefs | null {
  const raw = cookieValue(cookieHeader, PREFS_COOKIE);
  if (!raw) return null;
  const m = /^([0-9A-Za-z._-]{1,32})~a([01])~p([01])~d([01])~(\d{1,12})$/.exec(raw);
  if (!m || m[1] !== version) return null;
  return {
    version: m[1],
    analytics: m[2] === "1",
    ads: m[3] === "1",
    data_partners: m[4] === "1",
    at: new Date(Number(m[5]) * 1000).toISOString(),
  };
}

/** Server helper: one category, from the request headers. Sec-GPC: 1 = false. */
export function categoryGrantedFromHeaders(get: (name: string) => string | null | undefined, cat: Category): boolean {
  if ((get("sec-gpc") || "").trim() === "1") return false;
  const p = readPrefsCookie(get("cookie"));
  return Boolean(p && p[cat]);
}

/** Server helper kept for old callers: analytics granted (current-version choice) and no Sec-GPC: 1. */
export function consentGrantedFromHeaders(get: (name: string) => string | null | undefined): boolean {
  return categoryGrantedFromHeaders(get, "analytics");
}

function gpc(): boolean {
  try {
    return (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
  } catch {
    return false;
  }
}

function writeRawCookie(name: string, value: string, maxAge: number): void {
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${name}=${value}; Max-Age=${maxAge}; Path=/; SameSite=Lax${secure}`;
}

function writePrefs(p: ConsentPrefs): void {
  writeRawCookie(PREFS_COOKIE, encodePrefs(p), MAX_AGE);
  writeRawCookie(CONSENT_COOKIE, p.analytics ? "granted" : "denied", MAX_AGE);
}

let checked = false;
/**
 * Once per page load: renews a current choice for 12 more months, and clears an old-version choice (and the legacy
 * cookie) so nothing optional keeps running on consent given to an older text.
 */
function housekeeping(): void {
  if (checked || typeof document === "undefined") return;
  checked = true;
  const p = readPrefsCookie(document.cookie);
  if (p) {
    writePrefs(p);
    return;
  }
  if (cookieValue(document.cookie, PREFS_COOKIE) !== null) writeRawCookie(PREFS_COOKIE, "", 0);
  if (readConsentCookie(document.cookie) !== null) writeRawCookie(CONSENT_COOKIE, "", 0);
}

/** The visitor's current choice for this text version, or null (not chosen yet). GPC = everything off. */
export function getPrefs(): ConsentPrefs | null {
  if (typeof document === "undefined") return null;
  if (gpc()) return { version: CONSENT_TEXT_VERSION, analytics: false, ads: false, data_partners: false, at: "" };
  housekeeping();
  return readPrefsCookie(document.cookie);
}

/** true only when the visitor turned this category on (current text version, no GPC). */
export function hasConsent(cat: Category): boolean {
  const p = getPrefs();
  return Boolean(p && p[cat]);
}

/** Legacy view (analytics): "granted" | "denied" | null. */
export function getConsent(): Consent | null {
  const p = getPrefs();
  if (!p) return null;
  return p.analytics ? "granted" : "denied";
}

/** Saves a choice (with version and date) and tells listeners. Missing categories = off. */
export function setPrefs(choice: Partial<Record<Category, boolean>>, now: Date = new Date()): ConsentPrefs | null {
  if (typeof document === "undefined") return null;
  const p: ConsentPrefs = {
    version: CONSENT_TEXT_VERSION,
    analytics: choice.analytics === true,
    ads: choice.ads === true,
    data_partners: choice.data_partners === true,
    at: new Date(Math.floor(now.getTime() / 1000) * 1000).toISOString(),
  };
  writePrefs(p);
  try {
    window.dispatchEvent(new CustomEvent(EVENT, { detail: p }));
  } catch {
    /* old browsers */
  }
  return p;
}

export const acceptAll = () => setPrefs({ analytics: true, ads: true, data_partners: true });
export const essentialsOnly = () => setPrefs({});

/** Legacy setter: "granted" = accept all, "denied" = essentials only. */
export function setConsent(c: Consent): void {
  if (c === "granted") acceptAll();
  else essentialsOnly();
}

/** Runs cb once, as soon as this category is on (now, or later when the visitor turns it on). */
export function onConsent(cat: Category, cb: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  if (hasConsent(cat)) {
    cb();
    return () => {};
  }
  const h = (e: Event) => {
    const p = (e as CustomEvent).detail as ConsentPrefs | undefined;
    if (p && p[cat] === true && !gpc()) {
      window.removeEventListener(EVENT, h);
      cb();
    }
  };
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}

/** Old name: analytics (vertal.js pixel). */
export const onConsentGranted = (cb: () => void) => onConsent("analytics", cb);

/** Every saved change (including turning things off), e.g. to stop ad slots. */
export function onConsentChange(cb: (p: ConsentPrefs) => void): () => void {
  if (typeof window === "undefined") return () => {};
  const h = (e: Event) => {
    const p = (e as CustomEvent).detail as ConsentPrefs | undefined;
    if (p) cb(p);
  };
  window.addEventListener(EVENT, h);
  return () => window.removeEventListener(EVENT, h);
}

// Compact banner (2026-12-28): one short line + "Ver detalhes" + "Não" / "Aceitar". Details ("rolo") open in place.
const CSS = `
.vtc{position:fixed;z-index:2147483000;left:8px;right:8px;bottom:8px;max-width:600px;margin:0 auto;max-height:calc(100vh - 16px);overflow:auto;
box-sizing:border-box;padding:7px 8px 7px 12px;border-radius:12px;background:rgba(255,255,255,.97);color:#1d1d1f;
border:1px solid rgba(0,0,0,.08);box-shadow:0 4px 18px rgba(0,0,0,.12);
-webkit-backdrop-filter:saturate(180%) blur(20px);backdrop-filter:saturate(180%) blur(20px);
font:12px/1.35 -apple-system,BlinkMacSystemFont,"SF Pro Text","Helvetica Neue",Helvetica,Arial,sans-serif;
-webkit-font-smoothing:antialiased;animation:vtc-in .2s ease-out}
.vtc p{margin:0;padding:0;color:inherit;font:inherit}
.vtc a{color:inherit;text-decoration:underline;text-underline-offset:2px}
.vtc-r{display:flex;align-items:center;gap:6px 10px;flex-wrap:wrap}
.vtc-t{flex:1 1 200px;min-width:0}
.vtc-b{display:flex;gap:6px;flex:none;margin-left:auto}
.vtc button{appearance:none;border:0;margin:0;cursor:pointer;border-radius:980px;padding:5px 12px;
font-family:inherit;font-size:12px;font-weight:500;line-height:1.2;transition:opacity .15s;white-space:nowrap}
.vtc button:hover{opacity:.85}
.vtc button:focus-visible,.vtc input:focus-visible{outline:2px solid #0071e3;outline-offset:2px}
.vtc .vtc-more{background:none;padding:0 2px;text-decoration:underline;text-underline-offset:2px;color:inherit;font-weight:400}
.vtc .vtc-n{background:rgba(0,0,0,.06);color:#1d1d1f}
.vtc .vtc-y{background:#1d1d1f;color:#fff}
.vtc-d{margin:6px 0 4px;max-height:min(55vh,360px);overflow:auto}
.vtc-d>p{margin:0 0 6px;opacity:.85}
.vtc-p{margin:0;padding:0;list-style:none}
.vtc-p li{display:flex;gap:8px;align-items:flex-start;padding:5px 0;border-top:1px solid rgba(0,0,0,.08)}
.vtc-p li:first-child{border-top:0}
.vtc-p input{margin:1px 0 0;flex:none;width:14px;height:14px}
.vtc-p strong{display:block;font-weight:600}
.vtc-p span{display:block;opacity:.75;font-size:11px}
@media (prefers-color-scheme:dark){.vtc{background:rgba(28,28,30,.95);color:#f5f5f7;border-color:rgba(255,255,255,.1)}
.vtc .vtc-n{background:rgba(255,255,255,.12);color:#f5f5f7}.vtc .vtc-y{background:#f5f5f7;color:#1d1d1f}
.vtc-p li{border-top-color:rgba(255,255,255,.1)}}
@media (min-width:640px){.vtc{left:16px;right:auto;bottom:16px;margin:0;max-width:560px}}
@keyframes vtc-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.vtc{animation:none}}
`;

type CatCopy = { name: string; desc: string };
export type BannerCopy = {
  label: string;
  /** The one short line of the closed banner. */
  short: string;
  /** Full text, shown inside "Ver detalhes". */
  text: string;
  policy: string;
  details: string;
  hide: string;
  accept: string;
  refuse: string;
  alwaysOn: string;
  essential: CatCopy;
  analytics: CatCopy;
  ads: CatCopy;
  data_partners: CatCopy;
};
export type Lang = "pt" | "es" | "en";

export const BANNER_COPY: Record<Lang, BannerCopy> = {
  pt: {
    label: "Cookies e dados",
    short: "Usamos cookies e dados de uso anônimos para manter benefícios como cashback.",
    text:
      "Cookies essenciais fazem o site funcionar. Se você tocar em \"Aceitar\", também usamos as opções marcadas abaixo: cookies de análise e de publicidade e dados de uso somados e anônimos para empresas parceiras, o que ajuda a pagar cashback e preços menores. Nunca dados sensíveis. Desmarque o que não quiser, ou toque em \"Não\". Nada é ligado antes do seu \"Aceitar\" e você pode mudar quando quiser.",
    policy: "Política de cookies e dados",
    details: "Ver detalhes",
    hide: "Fechar detalhes",
    accept: "Aceitar",
    refuse: "Não",
    alwaysOn: "sempre ativos",
    essential: { name: "Essenciais", desc: "Login, segurança e lembrar esta escolha. Sem eles o site não funciona." },
    analytics: { name: "Análise", desc: "Contar visitas e entender como o site é usado (pixel Vertal)." },
    ads: { name: "Publicidade", desc: "Mostrar e medir anúncios (por exemplo, Google AdSense), que podem usar cookies de terceiros." },
    data_partners: {
      name: "Dados de uso agregados para parceiros",
      desc: "Estatísticas de uso somadas e anônimas, vendidas a empresas parceiras. Nunca dados sensíveis, seu conteúdo, localização exata, documentos ou dados de menores.",
    },
  },
  es: {
    label: "Cookies y datos",
    short: "Usamos cookies y datos de uso anónimos para mantener beneficios como cashback.",
    text:
      "Las cookies esenciales hacen funcionar el sitio. Si tocas \"Aceptar\", también usamos las opciones marcadas abajo: cookies de análisis y de publicidad y datos de uso sumados y anónimos para empresas socias, lo que ayuda a pagar cashback y precios más bajos. Nunca datos sensibles. Desmarca lo que no quieras, o toca \"No\". Nada se activa antes de tu \"Aceptar\" y puedes cambiarlo cuando quieras.",
    policy: "Política de cookies y datos",
    details: "Ver detalles",
    hide: "Cerrar detalles",
    accept: "Aceptar",
    refuse: "No",
    alwaysOn: "siempre activas",
    essential: { name: "Esenciales", desc: "Inicio de sesión, seguridad y recordar esta elección. Sin ellas el sitio no funciona." },
    analytics: { name: "Análisis", desc: "Contar visitas y entender cómo se usa el sitio (píxel Vertal)." },
    ads: { name: "Publicidad", desc: "Mostrar y medir anuncios (por ejemplo, Google AdSense), que pueden usar cookies de terceros." },
    data_partners: {
      name: "Datos de uso agregados para socios",
      desc: "Estadísticas de uso sumadas y anónimas, vendidas a empresas socias. Nunca datos sensibles, tu contenido, ubicación exacta, documentos ni datos de menores.",
    },
  },
  en: {
    label: "Cookies and data",
    short: "We use cookies and anonymous usage data to fund perks like cashback.",
    text:
      "Essential cookies run this site. If you tap \"Accept\", we also use the options ticked below: analytics and advertising cookies and summed, anonymous usage data for partner companies, which helps pay for cashback and lower prices. Never sensitive data. Untick what you don't want, or tap \"No\". Nothing is turned on before your \"Accept\", and you can change it anytime.",
    policy: "Cookie and data policy",
    details: "See details",
    hide: "Hide details",
    accept: "Accept",
    refuse: "No",
    alwaysOn: "always on",
    essential: { name: "Essential", desc: "Sign-in, security and remembering this choice. The site does not work without them." },
    analytics: { name: "Analytics", desc: "Count visits and understand how the site is used (Vertal pixel)." },
    ads: { name: "Advertising", desc: "Show and measure ads (for example Google AdSense), which may use third-party cookies." },
    data_partners: {
      name: "Aggregated usage data for partners",
      desc: "Summed, anonymous usage statistics sold to partner companies. Never sensitive data, your content, precise location, documents or children's data.",
    },
  },
};

/**
 * Visitor's language: first supported entry of navigator.languages. The page's own lang is used only when the
 * browser gives no language. Anything unsupported falls back to plain English.
 */
export function pickLang(langs?: readonly string[] | null, pageLang?: string | null): Lang {
  const own = (langs || []).filter(Boolean);
  const all = own.length ? own : [pageLang || ""];
  for (const l of all) {
    const b = (l || "").toLowerCase().split(/[-_]/)[0];
    if (b === "pt" || b === "es" || b === "en") return b;
  }
  return "en";
}

function visitorLang(): Lang {
  try {
    const n = navigator as Navigator;
    const langs = n.languages && n.languages.length ? n.languages : [n.language];
    return pickLang(langs, document.documentElement.lang);
  } catch {
    return "en";
  }
}

export interface BannerOptions {
  /** Link to the cookie and data policy. */
  privacyHref: string;
  /** Show even if a choice exists (used by "Preferências de cookies" links); opens the details. */
  force?: boolean;
  /**
   * Categories this app offers (default: all). An app with sensitive data (e.g. health) passes ["analytics"]:
   * the other categories are not shown and are always saved as off.
   */
  categories?: readonly Category[];
  /** Per-language text changes for this app (e.g. a health app's own wording). */
  copy?: Partial<Record<Lang, Partial<BannerCopy>>>;
}

/**
 * Shows the compact banner when there is no choice for this text version yet (and no GPC). Safe to call more than
 * once. Inside "Ver detalhes" every optional category starts ticked (or as saved, when reopened); nothing is saved
 * or turned on until "Aceitar" (saves what is ticked). "Não" = only essentials. Ignoring it saves nothing.
 */
export function mountConsentBanner(o: BannerOptions): void {
  if (typeof document === "undefined") return;
  if (document.getElementById("vertal-consent")) return;
  if (gpc()) return;
  const current = getPrefs();
  if (!o.force && current) return;
  if (!document.getElementById("vertal-consent-css")) {
    const st = document.createElement("style");
    st.id = "vertal-consent-css";
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  const offered = CATEGORIES.filter((c) => !o.categories || o.categories.includes(c));
  const lang = visitorLang();
  const t: BannerCopy = { ...BANNER_COPY[lang], ...(o.copy?.[lang] || {}) };
  const el = document.createElement("div");
  el.id = "vertal-consent";
  el.className = "vtc";
  // Not modal: the page stays usable while the banner is open.
  el.setAttribute("role", "region");
  el.setAttribute("aria-live", "polite");
  el.setAttribute("lang", lang);
  el.setAttribute("aria-label", t.label);

  const mk = (cls: string, label: string, onClick: () => void) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = cls;
    btn.textContent = label;
    btn.addEventListener("click", onClick);
    return btn;
  };

  // Details ("rolo"): full text, every category (ticked unless a saved choice says otherwise), policy link.
  const det = document.createElement("div");
  det.className = "vtc-d";
  det.id = "vertal-consent-prefs";
  const full = document.createElement("p");
  full.textContent = t.text;
  const list = document.createElement("ul");
  list.className = "vtc-p";
  const boxes: Partial<Record<Category, HTMLInputElement>> = {};
  const row = (key: "essential" | Category) => {
    const li = document.createElement("li");
    const box = document.createElement("input");
    box.type = "checkbox";
    box.id = `vtc-${key}`;
    if (key === "essential") {
      box.checked = true;
      box.disabled = true;
    } else {
      box.checked = current ? Boolean(current[key]) : true;
      boxes[key] = box;
    }
    const lab = document.createElement("label");
    lab.setAttribute("for", box.id);
    const name = document.createElement("strong");
    name.textContent = key === "essential" ? `${t.essential.name} (${t.alwaysOn})` : t[key].name;
    const desc = document.createElement("span");
    desc.textContent = key === "essential" ? t.essential.desc : t[key].desc;
    lab.append(name, desc);
    li.append(box, lab);
    list.append(li);
  };
  row("essential");
  for (const c of offered) row(c);
  const pol = document.createElement("p");
  const a = document.createElement("a");
  a.href = o.privacyHref;
  a.textContent = t.policy;
  pol.append(a);
  det.append(full, list, pol);
  det.hidden = !o.force;

  const line = document.createElement("div");
  line.className = "vtc-r";
  const p = document.createElement("p");
  p.className = "vtc-t";
  p.append(`${t.short} `);
  const more = mk("vtc-more", o.force ? t.hide : t.details, () => {
    det.hidden = !det.hidden;
    more.textContent = det.hidden ? t.details : t.hide;
    more.setAttribute("aria-expanded", String(!det.hidden));
  });
  more.setAttribute("aria-controls", det.id);
  more.setAttribute("aria-expanded", String(!det.hidden));
  p.append(more);
  const close = () => el.remove();
  const b = document.createElement("div");
  b.className = "vtc-b";
  b.append(
    mk("vtc-n", t.refuse, () => {
      essentialsOnly();
      close();
    }),
    mk("vtc-y", t.accept, () => {
      const choice: Partial<Record<Category, boolean>> = {};
      for (const c of offered) choice[c] = Boolean(boxes[c]?.checked);
      setPrefs(choice);
      close();
    }),
  );
  line.append(p, b);
  el.append(line, det);
  (document.body || document.documentElement).appendChild(el);
  // Lets privacy pages offer "Preferências de cookies": window.VertalConsent.open()
}

/** Exposes window.VertalConsent = { get, prefs, has, open } for plain links/buttons. */
export function exposeConsentGlobal(privacyHref: string, opts: Omit<BannerOptions, "privacyHref" | "force"> = {}): void {
  if (typeof window === "undefined") return;
  (window as unknown as { VertalConsent: unknown }).VertalConsent = {
    get: getConsent,
    prefs: getPrefs,
    has: hasConsent,
    version: CONSENT_TEXT_VERSION,
    open: () => mountConsentBanner({ ...opts, privacyHref, force: true }),
  };
}
