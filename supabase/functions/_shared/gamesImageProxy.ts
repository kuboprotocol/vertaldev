// Games (offerwall): offer pictures served through vertal.dev's own server.
//
// The network's offer images live on a host whose name is the network's, so the browser must
// never load them directly. Instead:
//   1. games-offerwall-offers (Supabase edge) maps each allowed image URL to an opaque id
//      (sha-256 of the URL, 32 hex) and stores id -> URL in public.games_offer_images
//      (service role only). The browser only gets https://vertal.dev/api/games/img/<id>.
//   2. The vertal.dev Worker (worker/gamesImageRoutes.ts) looks the id up, checks the URL against
//      the allowlist below again, fetches it without forwarding anything from the visitor, accepts
//      only raster image types up to 2 MB, and answers with its own headers (cached by Cloudflare).
// Only ids the server stored can be served, and only from the allowlisted hosts and paths, so this
// is not an open proxy. Pure logic shared by the edge function and the Worker (no Deno/Worker APIs).
//
// Limit: a picture whose pixels themselves show a network logo cannot be detected here.

export const GAMES_IMAGE_ORIGIN = "https://vertal.dev";
export const GAMES_IMAGE_PATH = "/api/games/img/";

/**
 * Image hosts the offers API actually returns (checked 2026-12-06: all 111 distinct offer images
 * across desktop/Android/iOS came from one host) and the exact path shape allowed on each.
 */
export const GAMES_IMAGE_SOURCES: Readonly<Record<string, RegExp>> = Object.freeze({
  "api.lootably.com": /^\/api\/offerwall\/image\/[A-Za-z0-9_-]{1,100}$/,
});

/** Raster types only (no SVG: it can carry script). */
export const GAMES_IMAGE_TYPES = ["image/webp", "image/png", "image/jpeg", "image/gif", "image/avif"] as const;
export type GamesImageType = (typeof GAMES_IMAGE_TYPES)[number];

export const GAMES_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const GAMES_IMAGE_TIMEOUT_MS = 8_000;
export const GAMES_IMAGE_MAX_REDIRECTS = 2;

const ID_RE = /^[a-f0-9]{32}$/;

export function isGamesImageId(id: string | null | undefined): boolean {
  return typeof id === "string" && ID_RE.test(id);
}

function isIpLiteral(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":") || host.startsWith("[");
}

/**
 * The URL when it may be fetched: https, default port, no credentials, no query or fragment,
 * hostname exactly on the allowlist (never an IP) and the path in that host's allowed shape.
 */
export function allowedImageSource(raw: string | null | undefined): URL | null {
  if (!raw || typeof raw !== "string" || raw.length > 500) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== "443") return null;
  if (u.search || u.hash) return null;
  const host = u.hostname.toLowerCase();
  if (isIpLiteral(host)) return null;
  if (!Object.prototype.hasOwnProperty.call(GAMES_IMAGE_SOURCES, host)) return null;
  if (!GAMES_IMAGE_SOURCES[host].test(u.pathname)) return null;
  return u;
}

/** Opaque id for an image URL: first 32 hex of sha-256(url). Same URL, same id (cache friendly). */
export async function gamesImageId(url: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(url));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

export function gamesImageUrl(id: string, origin = GAMES_IMAGE_ORIGIN): string {
  return `${origin}${GAMES_IMAGE_PATH}${id}`;
}

/** The normalized media type when it is an allowed raster image, else null. */
export function gamesImageType(contentType: string | null | undefined): GamesImageType | null {
  const t = String(contentType ?? "").split(";")[0].trim().toLowerCase();
  const normalized = t === "image/jpg" ? "image/jpeg" : t;
  return (GAMES_IMAGE_TYPES as readonly string[]).includes(normalized) ? (normalized as GamesImageType) : null;
}

/** Checks the first bytes really are the declared image type (no HTML/script dressed as an image). */
export function bytesMatchImageType(bytes: Uint8Array, type: GamesImageType): boolean {
  const at = (i: number, ...v: number[]) => v.every((b, k) => bytes[i + k] === b);
  const ascii = (i: number, s: string) => at(i, ...Array.from(s, (c) => c.charCodeAt(0)));
  switch (type) {
    case "image/webp":
      return ascii(0, "RIFF") && ascii(8, "WEBP");
    case "image/png":
      return at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case "image/jpeg":
      return at(0, 0xff, 0xd8, 0xff);
    case "image/gif":
      return ascii(0, "GIF87a") || ascii(0, "GIF89a");
    case "image/avif":
      return ascii(4, "ftyp") && (ascii(8, "avif") || ascii(8, "avis"));
  }
}

export interface GamesImageRow {
  id: string;
  url: string;
}

/**
 * For each offer (by its id) whose image is on the allowlist: the row to store and the vertal.dev
 * address the browser gets. Offers with any other image get no picture.
 */
export async function gamesImageRefs(
  offers: Array<{ id?: unknown; image?: string | null }> | null | undefined,
): Promise<{ rows: GamesImageRow[]; byOffer: Map<string, string> }> {
  const rows = new Map<string, GamesImageRow>();
  const byOffer = new Map<string, string>();
  for (const o of offers ?? []) {
    const src = allowedImageSource(o?.image ?? null);
    if (!src) continue;
    const url = src.toString();
    const id = await gamesImageId(url);
    rows.set(id, { id, url });
    byOffer.set(String(o.id ?? "").trim(), gamesImageUrl(id));
  }
  return { rows: [...rows.values()], byOffer };
}
