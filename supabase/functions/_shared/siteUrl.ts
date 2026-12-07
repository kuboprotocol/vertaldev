// Endereço público do Vertal Dev para as voltas do Stripe (success_url,
// cancel_url, return_url, refresh_url).
//
// Por quê: as funções de pagamento usavam "https://kubovibe.dev" quando o
// segredo SITE_URL não existe (e ele não existe em produção). O domínio
// kubovibe.dev saiu do ar (DNS sem resposta em dez/2026), então quem pagava
// no Stripe voltava para uma página que não abre. O site é vertal.dev.
//
// Arquivo puro (sem Deno): testado em src/test/stripe-return-urls.test.ts.

export const DEFAULT_SITE_URL = "https://vertal.dev";

/** Domínios antigos que não servem mais o site (trocados por vertal.dev). */
const RETIRED_HOSTS = new Set(["kubovibe.dev", "www.kubovibe.dev"]);

/**
 * Origem pública do site (sem barra no fim). Usa SITE_URL quando é uma URL
 * https válida fora dos domínios aposentados; senão vertal.dev.
 */
export function publicSiteUrl(raw: string | null | undefined): string {
  const v = String(raw ?? "").trim();
  if (!v) return DEFAULT_SITE_URL;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" && u.hostname !== "localhost") return DEFAULT_SITE_URL;
    if (RETIRED_HOSTS.has(u.hostname.toLowerCase())) return DEFAULT_SITE_URL;
    return u.origin;
  } catch {
    return DEFAULT_SITE_URL;
  }
}

/** Lê SITE_URL do ambiente da Edge Function (Deno) com o mesmo critério. */
export function siteUrlFromEnv(): string {
  // deno-lint-ignore no-explicit-any
  const env = (globalThis as any).Deno?.env;
  return publicSiteUrl(env?.get?.("SITE_URL"));
}

/**
 * URL de volta pedida pelo navegador (ex.: ConnectPage manda
 * `${location.origin}/connect...`). Só aceita https em vertal.dev (e
 * subdomínios) ou localhost; o resto cai no caminho padrão em vertal.dev.
 */
export function safeReturnUrl(requested: unknown, fallbackPath: string, site = DEFAULT_SITE_URL): string {
  const fallback = `${site}${fallbackPath.startsWith("/") ? "" : "/"}${fallbackPath}`;
  if (typeof requested !== "string" || !requested) return fallback;
  try {
    const u = new URL(requested);
    const host = u.hostname.toLowerCase();
    const ok = (u.protocol === "https:" && (host === "vertal.dev" || host.endsWith(".vertal.dev")))
      || ((u.protocol === "http:" || u.protocol === "https:") && host === "localhost");
    return ok ? requested : fallback;
  } catch {
    return fallback;
  }
}
