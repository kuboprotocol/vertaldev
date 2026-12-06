// Games (offerwall) for the Vertal Dev rewards panel: pure logic shared by the edge functions
// games-offerwall-postback and games-offerwall-offers. No Deno APIs here, so vitest can test it.
//
// Network: offerwall.gg (a separate placement for vertal.dev; MusKAI keeps its own placement).
// The network name is internal only. Nothing returned to the browser carries it: offers are
// sanitized (no provider, no network links, no network wording) before they reach the UI.
//
// Postback contract (https://offerwall.gg/developers/postbacks, read 2026-12-06):
//   fields userId, transactionId, offerId, offerName, goalId, currencyAmount, currencyName,
//   payoutUsd, status (credited | reversed), test ("1" = never credit), timestamp, signature.
//   signature = hex(HMAC-SHA256(secret, "userId:transactionId:currencyAmount")), constant-time check.
//   A reversal reuses the same transactionId with status=reversed and negative amounts, so
//   idempotency is on (transactionId, status). Any 2xx or "OK" stops the retries.
//   The network publishes no IP list for postbacks; an optional allowlist is supported via env.

export const GAMES_NETWORK = "offerwall_gg";

export type PostbackStatus = "credited" | "reversed";

export interface ParsedPostback {
  userId: string;
  transactionId: string;
  offerId: string;
  offerName: string;
  goalId: string;
  currencyAmountRaw: string;
  currencyAmount: number;
  payoutUsd: number | null;
  status: PostbackStatus;
  isTest: boolean;
  signature: string;
  timestamp: string;
}

export type ParseResult = { ok: true; postback: ParsedPostback } | { ok: false; error: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** First non-empty value among the field and its documented aliases. */
function pick(params: URLSearchParams, ...names: string[]): string {
  for (const n of names) {
    const v = params.get(n);
    if (v !== null && v !== "") return v;
  }
  return "";
}

/** The user id exactly as the network sent it (the signature covers this string). */
export function rawUserId(params: URLSearchParams): string {
  return pick(params, "userId", "user_id", "user", "subid");
}

/** Reads the postback from the query string and, for POST, the form body (body wins). */
export function collectParams(url: string, formBody?: string | null): URLSearchParams {
  const params = new URLSearchParams(new URL(url).search);
  if (formBody) {
    for (const [k, v] of new URLSearchParams(formBody)) params.set(k, v);
  }
  return params;
}

export function parsePostback(params: URLSearchParams): ParseResult {
  const userId = pick(params, "userId", "user_id", "user", "subid");
  const transactionId = pick(params, "transactionId", "txid", "trans_id", "tx");
  const currencyAmountRaw = pick(params, "currencyAmount", "amount", "points", "reward");
  const signature = pick(params, "signature", "sig", "hash").toLowerCase();
  const statusRaw = pick(params, "status").toLowerCase();
  const payoutRaw = pick(params, "payoutUsd", "payout");

  if (!UUID_RE.test(userId)) return { ok: false, error: "bad_user" };
  if (!transactionId || transactionId.length > 200) return { ok: false, error: "bad_transaction" };
  if (!signature || !/^[0-9a-f]{64}$/.test(signature)) return { ok: false, error: "bad_signature" };
  const currencyAmount = Number(currencyAmountRaw);
  if (!currencyAmountRaw || !Number.isFinite(currencyAmount)) return { ok: false, error: "bad_amount" };

  // The network sends the status and the sign; trust the status, fall back to the sign.
  let status: PostbackStatus;
  if (statusRaw === "credited" || statusRaw === "reversed") status = statusRaw;
  else if (statusRaw === "") status = currencyAmount < 0 ? "reversed" : "credited";
  else return { ok: false, error: "bad_status" };

  const payout = payoutRaw === "" ? null : Number(payoutRaw);
  return {
    ok: true,
    postback: {
      userId: userId.toLowerCase(),
      transactionId,
      offerId: pick(params, "offerId", "offer_id").slice(0, 200),
      offerName: pick(params, "offerName", "offer_name").slice(0, 300),
      goalId: pick(params, "goalId", "goal_id").slice(0, 200),
      currencyAmountRaw,
      currencyAmount,
      payoutUsd: payout !== null && Number.isFinite(payout) ? payout : null,
      status,
      isTest: pick(params, "test") === "1",
      signature,
      timestamp: pick(params, "timestamp").slice(0, 20),
    },
  };
}

const toHex = (buf: ArrayBuffer) =>
  Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  return toHex(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The documented signed string: userId:transactionId:currencyAmount, as sent (not re-formatted). */
export function signedMessage(p: Pick<ParsedPostback, "userId" | "transactionId" | "currencyAmountRaw">, rawUserId?: string) {
  return `${rawUserId ?? p.userId}:${p.transactionId}:${p.currencyAmountRaw}`;
}

/**
 * Verifies the postback signature in constant time. Uses the user id exactly as received
 * (the network signs the string it sent), so pass the raw value too.
 */
export async function verifyPostbackSignature(
  secret: string,
  p: ParsedPostback,
  rawUserId: string,
): Promise<boolean> {
  if (!secret) return false;
  const expected = await hmacSha256Hex(secret, signedMessage(p, rawUserId));
  return timingSafeEqualHex(p.signature, expected);
}

/** Optional allowlist (GAMES_OFFERWALL_ALLOWED_IPS, comma separated). Empty list = no IP check. */
export function ipAllowed(ip: string | null, allowlist: string | undefined | null): boolean {
  const list = (allowlist ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (list.length === 0) return true;
  if (!ip) return false;
  return list.includes(ip.trim());
}

/** Client IP as Supabase edge sees it (first hop of x-forwarded-for, or cf-connecting-ip). */
export function clientIp(headers: Headers): string | null {
  const cf = headers.get("cf-connecting-ip");
  if (cf) return cf.trim();
  const xff = headers.get("x-forwarded-for");
  if (xff) return xff.split(",")[0].trim();
  return headers.get("x-real-ip")?.trim() || null;
}

export function flagOn(value: string | undefined | null): boolean {
  return ["1", "true", "yes", "on"].includes(String(value ?? "").trim().toLowerCase());
}

/** Key of the Miner activity for one conversion. Must match the SQL (network:transactionId). */
export function activityKey(transactionId: string, network = GAMES_NETWORK): string {
  return `${network}:${transactionId}`;
}

// ---------------------------------------------------------------------------------------------
// Offers shown in Vertal's own "Games" list (white label).
// ---------------------------------------------------------------------------------------------

export interface NetworkOffer {
  id: number | string;
  externalId?: string;
  provider?: string;
  name?: string;
  description?: string;
  requirements?: string;
  image?: string;
  previewUrl?: string;
  type?: string;
  categories?: string[];
  devices?: string[];
  multipleConversions?: boolean;
  featured?: boolean;
  clickUrl?: string;
}

/** What the browser gets. No provider, no network URL, no network wording; image is a vertal.dev URL or null. */
export interface GameOffer {
  id: string;
  name: string;
  description: string;
  requirements: string;
  image: string | null;
  devices: string[];
  multiStep: boolean;
  featured: boolean;
}

/** Brand words that must never reach the customer (network and the networks it aggregates). */
const BRAND_RE =
  /\b(offerwall(\.gg)?|offer\s?wall|lootably|adgem|ayet|revu|torox|notik|adscend|cpx|cpalead|bitlabs|tapjoy|ironsource|adgate|monlix|kiwiwall|wannads|timewall|mylead|zerads|aesha)\b/gi;

export function scrubBrand(text: string | undefined | null): string {
  return String(text ?? "")
    .replace(/\b(powered|provided|offered)\s+by\b/gi, "")
    .replace(BRAND_RE, "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,;:!?])/g, "$1")
    .trim();
}

/** Only https images, never from the network's own domain, and with no network name in the URL. */
export function safeImage(url: string | undefined | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return null;
    if (/(^|\.)offerwall\.gg$/i.test(u.hostname)) return null;
    // No network or sub-network name anywhere in the address (e.g. api.<network>.com/.../image).
    if (new RegExp(BRAND_RE.source, "i").test(`${u.hostname} ${u.pathname}`.replace(/[./_-]/g, " "))) return null;
    return u.toString();
  } catch {
    return null;
  }
}

export function sanitizeOffer(o: NetworkOffer): GameOffer | null {
  const id = String(o.id ?? "").trim();
  if (!/^[0-9A-Za-z_-]{1,64}$/.test(id)) return null;
  const name = scrubBrand(o.name).slice(0, 120);
  if (!name) return null;
  return {
    id,
    name,
    description: scrubBrand(o.description).slice(0, 400),
    requirements: scrubBrand(o.requirements).slice(0, 400),
    // Pictures reach the browser only through vertal.dev (see _shared/gamesImageProxy.ts): the
    // offers function attaches https://vertal.dev/api/games/img/<id> after this step.
    image: null,
    devices: Array.isArray(o.devices) ? o.devices.filter((d) => typeof d === "string").slice(0, 6) : [],
    multiStep: o.type === "multistep",
    featured: o.featured === true,
  };
}

/** Keeps only game offers (the network's "game" category key, per GET /api/v1/categories), sanitized, without duplicates. */
export function sanitizeOffers(offers: NetworkOffer[] | undefined | null, category = "game"): GameOffer[] {
  const seen = new Set<string>();
  const out: GameOffer[] = [];
  for (const o of offers ?? []) {
    if (category && Array.isArray(o.categories) && !o.categories.includes(category)) continue;
    const s = sanitizeOffer(o);
    if (!s || seen.has(s.id)) continue;
    seen.add(s.id);
    out.push(s);
  }
  return out;
}

/** The click must go to the network's tracker (it records the click before the store). */
export function isNetworkClickUrl(url: string | undefined | null, publicKey: string): boolean {
  if (!url || !publicKey) return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && /(^|\.)offerwall\.gg$/i.test(u.hostname) &&
      u.pathname.startsWith(`/wall/${publicKey}/click/`);
  } catch {
    return false;
  }
}

export function buildClickUrl(publicKey: string, offerId: string, userId: string): string {
  return `https://offerwall.gg/wall/${encodeURIComponent(publicKey)}/click/${encodeURIComponent(offerId)}?userId=${
    encodeURIComponent(userId)
  }`;
}

// ---------------------------------------------------------------------------------------------
// Miner boost from verified games (mirror of public.vrc_day_breakdown, migration 20261206200000).
// ---------------------------------------------------------------------------------------------

export const GAME_PER_PLAY_DEFAULT = 1;
export const GAME_MAX_MULTIPLIER_DEFAULT = 10;

/** Game part of the Miner multiplier: +perPlay per verified game, at most max. */
export function gameBoost(verifiedGames: number, perPlay = GAME_PER_PLAY_DEFAULT, max = GAME_MAX_MULTIPLIER_DEFAULT) {
  const n = Math.max(0, Math.floor(Number.isFinite(verifiedGames) ? verifiedGames : 0));
  if (perPlay <= 0 || max <= 0) return 0;
  return Math.min(n * perPlay, max);
}
