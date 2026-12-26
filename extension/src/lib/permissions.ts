// Permissão por site: "só desta vez", "sempre" ou "nunca". Sites sensíveis ficam bloqueados antes de qualquer pergunta.
import { classifySite, type SiteClass } from "../../../supabase/functions/_shared/vertalChatExtension/safety";
import type { KV } from "./auth";

export type SitePolicy = "always" | "never";
export const POLICY_KEY = "vertal.sitePolicy";

export function originOf(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return u.origin;
  } catch {
    return null;
  }
}

export async function loadPolicies(kv: KV): Promise<Record<string, SitePolicy>> {
  const v = (await kv.get(POLICY_KEY)) as Record<string, SitePolicy> | undefined;
  return v && typeof v === "object" ? { ...v } : {};
}

export async function setPolicy(kv: KV, origin: string, policy: SitePolicy | null): Promise<void> {
  const all = await loadPolicies(kv);
  if (policy) all[origin] = policy;
  else delete all[origin];
  await kv.set(POLICY_KEY, all);
}

export type AccessDecision =
  | { kind: "blocked"; site: SiteClass }
  | { kind: "unsupported" }
  | { kind: "denied"; origin: string }
  | { kind: "ask"; origin: string; site: SiteClass }
  | { kind: "granted"; origin: string; site: SiteClass; scope: "always" | "once" };

/** O que fazer antes de ler/agir numa aba. `onceGranted` = origens liberadas "só desta vez" nesta sessão do painel. */
export function decideAccess(url: string, policies: Record<string, SitePolicy>, onceGranted: Set<string>): AccessDecision {
  const site = classifySite(url);
  if (site === "unsupported") return { kind: "unsupported" };
  if (site === "blocked") return { kind: "blocked", site };
  const origin = originOf(url)!;
  const p = policies[origin];
  if (p === "never") return { kind: "denied", origin };
  if (p === "always") return { kind: "granted", origin, site, scope: "always" };
  if (onceGranted.has(origin)) return { kind: "granted", origin, site, scope: "once" };
  return { kind: "ask", origin, site };
}

/** Padrão de host para chrome.permissions (só a origem exata). */
export const hostPattern = (origin: string) => `${origin}/*`;
