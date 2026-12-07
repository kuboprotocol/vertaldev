/**
 * Entri Sell: lets users search for and buy a domain inside Vertal Dev.
 *
 * - The SDK is loaded on demand from Entri's CDN (no bundle cost until used).
 * - The JWT comes from the `entri-token` edge function, which keeps the client
 *   secret on the server. Nothing secret lives in this file.
 * - The registrar (GoDaddy) is chosen in the Entri dashboard, not here.
 *
 * Docs: https://developers.entri.com/sell/sdk
 */
import { supabase } from "@/integrations/supabase/client";

export const ENTRI_SCRIPT_URL = "https://cdn.goentri.com/entri.js";

/** Public Entri application IDs (safe to ship to the browser). */
export const ENTRI_APPLICATION_IDS = {
  production: "vertal_dev",
  staging: "vertal_dev_staging",
  development: "vertal_dev_dev",
} as const;

/**
 * Application ID for this build. It must match ENTRI_APPLICATION_ID on the
 * Supabase project that mints the token. Override with VITE_ENTRI_APPLICATION_ID.
 */
export function entriApplicationId(): string {
  const override = (import.meta.env.VITE_ENTRI_APPLICATION_ID as string | undefined)?.trim();
  if (override) return override;
  return import.meta.env.PROD ? ENTRI_APPLICATION_IDS.production : ENTRI_APPLICATION_IDS.development;
}

/** Time zones used in Brazil (IANA). A browser set to English in Brazil still gets the Brazilian flow. */
const BRAZIL_TIME_ZONES = new Set([
  "America/Sao_Paulo", "America/Bahia", "America/Fortaleza", "America/Recife", "America/Maceio",
  "America/Belem", "America/Araguaina", "America/Santarem", "America/Manaus", "America/Cuiaba",
  "America/Campo_Grande", "America/Porto_Velho", "America/Boa_Vista", "America/Rio_Branco",
  "America/Eirunepe", "America/Noronha",
]);

function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  } catch {
    return "";
  }
}

/**
 * Entri locale. Entri documents "pt-br" (and "pt", which defaults to Brazilian
 * Portuguese): https://developers.entri.com/connect/configuration (locale).
 * Portuguese speakers and anyone on a Brazilian time zone get "pt-br"; everyone else "en".
 */
export function entriLocale(language?: string | null, timeZone?: string | null): "pt-br" | "en" {
  const lang = (language ?? (typeof navigator !== "undefined" ? navigator.language : "") ?? "").toLowerCase();
  if (lang.startsWith("pt")) return "pt-br";
  const tz = timeZone ?? browserTimeZone();
  return BRAZIL_TIME_ZONES.has(tz) ? "pt-br" : "en";
}

/**
 * Domains Entri sent back on the return URL (?domain=a.com&domain=a.com&result=success).
 * Entri appends its own domain= to the page URL, so the same name can show up twice: dedupe.
 */
export function purchasedDomainsFromParams(params: URLSearchParams): string[] {
  const out = new Set<string>();
  for (const raw of params.getAll("domain")) {
    for (const part of raw.split(",")) {
      const d = normalizeDomainQuery(part);
      if (d && d.includes(".")) out.add(d);
    }
  }
  return [...out];
}

/** True when the page was opened by Entri's "Finish" button after a paid order. */
export function isEntriSuccessReturn(params: URLSearchParams): boolean {
  return params.getAll("result").some((r) => r.trim().toLowerCase() === "success");
}

/** Clean what the user typed into something Entri can prefill (example.com), or undefined. */
export function normalizeDomainQuery(input: string): string | undefined {
  const d = input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[/?#].*$/, "")
    .replace(/\s+/g, "");
  if (!d) return undefined;
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(d)) return undefined;
  return d;
}

const DOMAINS_TABS = ["mine", "buy", "transfer", "connect", "dns", "debug"] as const;
export type DomainsTab = (typeof DOMAINS_TABS)[number];

/** /domains?tab=buy (link "Comprar domínio" do Vertal Chat) → aba inicial; valor desconhecido = null (padrão da página). */
export function initialDomainsTab(tab: string | null | undefined): DomainsTab | null {
  const t = String(tab ?? "").trim().toLowerCase();
  return (DOMAINS_TABS as readonly string[]).includes(t) ? (t as DomainsTab) : null;
}

/** Abas só para admin (logs internos do IONOS). Fora do admin, ?tab=debug cai no padrão da página. */
export const ADMIN_ONLY_DOMAINS_TABS: readonly DomainsTab[] = ["debug"];

/** Aba que a página mostra de fato: aba só-admin para quem não é admin = null (padrão da página). */
export function visibleDomainsTab(tab: string | null | undefined, isAdmin: boolean): DomainsTab | null {
  const t = initialDomainsTab(tab);
  if (!t) return null;
  if (!isAdmin && ADMIN_ONLY_DOMAINS_TABS.includes(t)) return null;
  return t;
}

/**
 * Query string for /domains after the user picks a tab: one tab=, with domain= and result=
 * dropped (they are read once on load, for the auto-search and Entri's success return, and
 * must not replay on reload). Other params are kept. Unknown tab = tab= removed.
 */
export function domainsTabSearch(current: URLSearchParams | string, tab: string): URLSearchParams {
  const next = new URLSearchParams(current);
  next.delete("tab");
  next.delete("domain");
  next.delete("result");
  const t = initialDomainsTab(tab);
  if (t) next.set("tab", t);
  return next;
}

export type EntriSellSuccess = {
  domain: string;
  success: boolean;
  setupType?: string;
  provider?: string;
  freeDomain?: boolean;
  jobId?: string;
};

export type EntriCloseDetail = {
  domain?: string;
  success: boolean;
  lastStatus?: string;
  provider?: string;
  setupType?: string;
};

type EntriSdk = {
  purchaseDomain: (config: Record<string, unknown>) => void;
};

declare global {
  interface Window {
    entri?: EntriSdk;
  }
}

let loader: Promise<EntriSdk> | null = null;

/** Load entri.js once and resolve with window.entri. */
export function loadEntri(): Promise<EntriSdk> {
  if (typeof window === "undefined") return Promise.reject(new Error("Entri needs a browser"));
  if (window.entri) return Promise.resolve(window.entri);
  if (loader) return loader;
  loader = new Promise<EntriSdk>((resolve, reject) => {
    const done = () => (window.entri ? resolve(window.entri) : reject(new Error("Entri did not load")));
    window.addEventListener("entri:ready", done, { once: true });
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${ENTRI_SCRIPT_URL}"]`);
    if (existing) {
      existing.addEventListener("load", done, { once: true });
      return;
    }
    const s = document.createElement("script");
    s.src = ENTRI_SCRIPT_URL;
    s.async = true;
    s.onload = done;
    s.onerror = () => reject(new Error("Could not load Entri"));
    document.head.appendChild(s);
  }).catch((e) => {
    loader = null;
    throw e;
  });
  return loader;
}

/** Ask our edge function for a short-lived Entri token for the signed-in user. */
export async function fetchEntriToken(): Promise<string> {
  const { data, error } = await supabase.functions.invoke("entri-token", { body: {} });
  if (error) throw new Error(error.message || "Could not start checkout");
  const token = (data as { token?: string } | null)?.token;
  if (!token) throw new Error((data as { error?: string } | null)?.error || "Could not start checkout");
  return token;
}

export type OpenEntriSellOptions = {
  prefilledDomain?: string;
  locale?: "pt-br" | "en";
  /** Supabase user id. Entri stores it with the purchase so we can list it later (GET /sell/domains?userId=). */
  userId?: string;
  onSuccess?: (detail: EntriSellSuccess) => void;
  onClose?: (detail: EntriCloseDetail) => void;
};

/**
 * Open the Entri Sell modal. Purchase only: DNS is set up later, when the
 * user connects the domain to an app (disableConnect).
 */
export async function openEntriSell(opts: OpenEntriSellOptions = {}): Promise<void> {
  const [entri, token] = await Promise.all([loadEntri(), fetchEntriToken()]);

  const onSuccess = (e: Event) => opts.onSuccess?.((e as CustomEvent<EntriSellSuccess>).detail);
  const onClose = (e: Event) => {
    window.removeEventListener("onSuccess", onSuccess);
    window.removeEventListener("onEntriClose", onClose);
    opts.onClose?.((e as CustomEvent<EntriCloseDetail>).detail ?? { success: false });
  };
  window.addEventListener("onSuccess", onSuccess);
  window.addEventListener("onEntriClose", onClose);

  const config: Record<string, unknown> = {
    applicationId: entriApplicationId(),
    token,
    locale: opts.locale ?? entriLocale(),
    disableConnect: true,
    dnsRecords: [],
  };
  if (opts.prefilledDomain) config.prefilledDomain = opts.prefilledDomain;
  if (opts.userId) config.userId = opts.userId;

  try {
    entri.purchaseDomain(config);
  } catch (e) {
    window.removeEventListener("onSuccess", onSuccess);
    window.removeEventListener("onEntriClose", onClose);
    throw e;
  }
}

export type EntriSyncResult = { domains: string[]; added: string[] };

/**
 * Ask the server to read this user's Entri purchases (GET /sell/domains?userId=…)
 * and save any that are missing under Mine. Safe to call any time; never throws.
 */
export async function syncEntriPurchases(): Promise<EntriSyncResult | null> {
  try {
    const { data, error } = await supabase.functions.invoke("entri-token", { body: { action: "sync" } });
    if (error) return null;
    const d = data as Partial<EntriSyncResult> | null;
    if (!d || !Array.isArray(d.domains)) return null;
    return { domains: d.domains, added: Array.isArray(d.added) ? d.added : [] };
  } catch {
    return null;
  }
}
