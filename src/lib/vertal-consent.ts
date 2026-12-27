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
 * - Buttons: "Aceitar tudo", "Só essenciais", "Personalizar". All optional categories start OFF. The banner never
 *   blocks the site and "Só essenciais" is as easy as "Aceitar tudo".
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
export const CONSENT_TEXT_VERSION = "2026-12-27";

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

const CSS = `
.vtc{position:fixed;z-index:2147483000;left:16px;right:16px;bottom:16px;max-width:420px;max-height:calc(100vh - 32px);overflow:auto;
box-sizing:border-box;padding:16px 16px 14px;border-radius:14px;background:rgba(255,255,255,.97);color:#1d1d1f;
border:1px solid rgba(0,0,0,.08);box-shadow:0 8px 30px rgba(0,0,0,.12);
-webkit-backdrop-filter:saturate(180%) blur(20px);backdrop-filter:saturate(180%) blur(20px);
font:13px/1.45 -apple-system,BlinkMacSystemFont,"SF Pro Text","Helvetica Neue",Helvetica,Arial,sans-serif;
-webkit-font-smoothing:antialiased;animation:vtc-in .25s ease-out}
.vtc p{margin:0 0 12px;padding:0;color:inherit;font:inherit}
.vtc a{color:inherit;text-decoration:underline;text-underline-offset:2px}
.vtc-b{display:flex;gap:8px;flex-wrap:wrap}
.vtc button{flex:1 1 auto;appearance:none;border:0;margin:0;cursor:pointer;border-radius:980px;padding:8px 12px;
font-family:inherit;font-size:13px;font-weight:500;line-height:1.2;transition:opacity .15s;white-space:nowrap}
.vtc button:hover{opacity:.85}
.vtc button:focus-visible,.vtc input:focus-visible{outline:2px solid #0071e3;outline-offset:2px}
.vtc .vtc-n,.vtc .vtc-c{background:rgba(0,0,0,.06);color:#1d1d1f}
.vtc .vtc-y,.vtc .vtc-save{background:#1d1d1f;color:#fff}
.vtc-p{margin:0 0 12px;padding:0;list-style:none}
.vtc-p li{display:flex;gap:10px;align-items:flex-start;padding:8px 0;border-top:1px solid rgba(0,0,0,.08)}
.vtc-p li:first-child{border-top:0}
.vtc-p input{margin:2px 0 0;flex:none;width:16px;height:16px}
.vtc-p strong{display:block;font-weight:600}
.vtc-p span{display:block;opacity:.8;font-size:12px}
@media (prefers-color-scheme:dark){.vtc{background:rgba(28,28,30,.95);color:#f5f5f7;border-color:rgba(255,255,255,.1)}
.vtc .vtc-n,.vtc .vtc-c{background:rgba(255,255,255,.12);color:#f5f5f7}.vtc .vtc-y,.vtc .vtc-save{background:#f5f5f7;color:#1d1d1f}
.vtc-p li{border-top-color:rgba(255,255,255,.1)}}
@media (min-width:640px){.vtc{left:24px;right:auto;bottom:24px}}
@keyframes vtc-in{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@media (prefers-reduced-motion:reduce){.vtc{animation:none}}
`;

type CatCopy = { name: string; desc: string };
export type BannerCopy = {
  label: string;
  text: string;
  policy: string;
  acceptAll: string;
  essentials: string;
  customize: string;
  save: string;
  alwaysOn: string;
  essential: CatCopy;
  analytics: CatCopy;
  ads: CatCopy;
  data_partners: CatCopy;
};

export const BANNER_COPY: Record<"pt" | "es" | "en", BannerCopy> = {
  pt: {
    label: "Cookies e dados",
    text:
      "Usamos cookies essenciais para o site funcionar. Se você permitir, também usamos cookies de análise e de publicidade e compartilhamos dados de uso agregados e anônimos com empresas parceiras. Isso ajuda a pagar benefícios como cashback e preços menores. Nunca dados sensíveis. Você escolhe e pode mudar quando quiser. ",
    policy: "Cookies e dados",
    acceptAll: "Aceitar tudo",
    essentials: "Só essenciais",
    customize: "Personalizar",
    save: "Salvar escolhas",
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
    text:
      "Usamos cookies esenciales para que el sitio funcione. Si lo permites, también usamos cookies de análisis y de publicidad y compartimos datos de uso agregados y anónimos con empresas socias. Eso ayuda a pagar beneficios como cashback y precios más bajos. Nunca datos sensibles. Tú eliges y puedes cambiarlo cuando quieras. ",
    policy: "Cookies y datos",
    acceptAll: "Aceptar todo",
    essentials: "Solo esenciales",
    customize: "Personalizar",
    save: "Guardar",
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
    text:
      "We use essential cookies to run this site. If you allow it, we also use analytics and advertising cookies and share aggregated, anonymous usage data with partner companies. This helps pay for perks like cashback and lower prices. Never sensitive data. You choose, and you can change it anytime. ",
    policy: "Cookies and data",
    acceptAll: "Accept all",
    essentials: "Essentials only",
    customize: "Customize",
    save: "Save choices",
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
export function pickLang(langs?: readonly string[] | null, pageLang?: string | null): "pt" | "es" | "en" {
  const own = (langs || []).filter(Boolean);
  const all = own.length ? own : [pageLang || ""];
  for (const l of all) {
    const b = (l || "").toLowerCase().split(/[-_]/)[0];
    if (b === "pt" || b === "es" || b === "en") return b;
  }
  return "en";
}

function visitorLang(): "pt" | "es" | "en" {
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
  /** Show even if a choice exists (used by "Preferências de cookies" links); opens the category list. */
  force?: boolean;
}

/** Shows the banner when there is no choice for this text version yet (and no GPC). Safe to call more than once. */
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
  const lang = visitorLang();
  const t = BANNER_COPY[lang];
  const el = document.createElement("div");
  el.id = "vertal-consent";
  el.className = "vtc";
  // Not modal: the page stays usable while the banner is open.
  el.setAttribute("role", "region");
  el.setAttribute("aria-live", "polite");
  el.setAttribute("lang", lang);
  el.setAttribute("aria-label", t.label);
  const p = document.createElement("p");
  p.append(t.text);
  const a = document.createElement("a");
  a.href = o.privacyHref;
  a.textContent = t.policy;
  p.append(a);

  // Category list (hidden until "Personalizar"). Optional ones start off, or as saved when reopened.
  const list = document.createElement("ul");
  list.className = "vtc-p";
  list.id = "vertal-consent-prefs";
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
      box.checked = Boolean(current && current[key]);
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
  for (const c of CATEGORIES) row(c);
  const open = Boolean(o.force);
  if (!open) list.hidden = true;

  const b = document.createElement("div");
  b.className = "vtc-b";
  const mk = (cls: string, label: string, onClick: () => void) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = cls;
    btn.textContent = label;
    btn.addEventListener("click", onClick);
    return btn;
  };
  const close = () => el.remove();
  const essentials = mk("vtc-n", t.essentials, () => {
    essentialsOnly();
    close();
  });
  const all = mk("vtc-y", t.acceptAll, () => {
    acceptAll();
    close();
  });
  const save = mk("vtc-save", t.save, () => {
    setPrefs({
      analytics: Boolean(boxes.analytics?.checked),
      ads: Boolean(boxes.ads?.checked),
      data_partners: Boolean(boxes.data_partners?.checked),
    });
    close();
  });
  const customize = mk("vtc-c", t.customize, () => {
    list.hidden = false;
    customize.remove();
    b.insertBefore(save, all);
  });
  if (open) b.append(essentials, save, all);
  else b.append(essentials, customize, all);
  el.append(p, list, b);
  (document.body || document.documentElement).appendChild(el);
  // Lets privacy pages offer "Preferências de cookies": window.VertalConsent.open()
}

/** Exposes window.VertalConsent = { get, prefs, has, open } for plain links/buttons. */
export function exposeConsentGlobal(privacyHref: string): void {
  if (typeof window === "undefined") return;
  (window as unknown as { VertalConsent: unknown }).VertalConsent = {
    get: getConsent,
    prefs: getPrefs,
    has: hasConsent,
    version: CONSENT_TEXT_VERSION,
    open: () => mountConsentBanner({ privacyHref, force: true }),
  };
}
