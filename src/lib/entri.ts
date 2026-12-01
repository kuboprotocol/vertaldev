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

/** Entri locale for the user's language: Portuguese speakers get "pt" (Brazilian), everyone else "en". */
export function entriLocale(language?: string | null): "pt" | "en" {
  const lang = (language ?? (typeof navigator !== "undefined" ? navigator.language : "") ?? "").toLowerCase();
  return lang.startsWith("pt") ? "pt" : "en";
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
  locale?: "pt" | "en";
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
    opts.onClose?.((e as CustomEvent<EntriCloseDetail>).detail);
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

  try {
    entri.purchaseDomain(config);
  } catch (e) {
    window.removeEventListener("onSuccess", onSuccess);
    window.removeEventListener("onEntriClose", onClose);
    throw e;
  }
}
