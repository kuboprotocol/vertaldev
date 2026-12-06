// GET /api/games/img/<id> — pictures of the Games list on /recompensas, served by vertal.dev.
//
// The id is opaque (sha-256 of the image URL, 32 hex) and only exists if the games-offerwall-offers
// edge function stored it in public.games_offer_images. The Worker reads the URL with the secret
// key, checks it against the allowlist again (supabase/functions/_shared/gamesImageProxy.ts),
// fetches it without forwarding anything from the visitor (no cookies, no IP headers, no Referer),
// follows a redirect only to another allowlisted address, accepts only raster images up to 2 MB
// whose bytes match the declared type, and answers with its own headers only. Cloudflare's cache
// keeps each picture, so the source is hit about once a day per picture.
import {
  allowedImageSource,
  bytesMatchImageType,
  GAMES_IMAGE_MAX_BYTES,
  GAMES_IMAGE_MAX_REDIRECTS,
  GAMES_IMAGE_PATH,
  GAMES_IMAGE_TIMEOUT_MS,
  gamesImageType,
  isGamesImageId,
} from '../supabase/functions/_shared/gamesImageProxy.ts';
import { table, type SupabaseEnv } from './supabaseRest';

export const GAMES_IMAGE_PREFIX = GAMES_IMAGE_PATH.replace(/\/$/, '');

export type GamesImageEnv = SupabaseEnv;

const CACHE_CONTROL = 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400';

function fail(status: number, cacheSeconds = 0): Response {
  return new Response(null, {
    status,
    headers: {
      'Cache-Control': cacheSeconds > 0 ? `public, max-age=${cacheSeconds}` : 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
    },
  });
}

function imageHeaders(type: string, length: number): Headers {
  return new Headers({
    'Content-Type': type,
    'Content-Length': String(length),
    'Cache-Control': CACHE_CONTROL,
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex',
  });
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Fetches an allowlisted URL; redirects are followed by hand and only to allowlisted URLs. */
async function fetchSource(src: URL, fetchImpl: FetchLike): Promise<Response | null> {
  let current = src;
  for (let hop = 0; hop <= GAMES_IMAGE_MAX_REDIRECTS; hop++) {
    const res = await fetchImpl(current.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: { Accept: 'image/webp,image/avif,image/png,image/jpeg,image/gif' },
      signal: AbortSignal.timeout(GAMES_IMAGE_TIMEOUT_MS),
    });
    if (res.status >= 300 && res.status < 400) {
      const next = allowedImageSource(res.headers.get('location') ? new URL(res.headers.get('location')!, current).toString() : null);
      await res.body?.cancel().catch(() => {});
      if (!next) return null;
      current = next;
      continue;
    }
    return res;
  }
  return null;
}

/** Reads the body up to the cap; null when it is larger. */
async function readCapped(res: Response, max: number): Promise<Uint8Array | null> {
  const declared = Number(res.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > max) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  if (!res.body) return new Uint8Array();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

function edgeCache(): Cache | null {
  const c = (globalThis as { caches?: { default?: Cache } }).caches;
  return c?.default ?? null;
}

export async function handleGamesImage(
  request: Request,
  env: GamesImageEnv,
  url: URL,
  fetchImpl: FetchLike = (input, init) => fetch(input, init),
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') return fail(405);
  const id = url.pathname.slice(GAMES_IMAGE_PATH.length);
  if (!isGamesImageId(id)) return fail(404, 300);

  // Cache key without query string or visitor headers: one entry per picture.
  const cacheKey = new Request(`${url.origin}${GAMES_IMAGE_PATH}${id}`, { method: 'GET' });
  const cache = edgeCache();
  const cached = await cache?.match(cacheKey).catch(() => undefined);
  if (cached) return request.method === 'HEAD' ? new Response(null, cached) : cached;

  let source: string | null = null;
  try {
    const rows = await table(env, 'games_offer_images').select<{ url: string }>({ id: `eq.${id}`, select: 'url', limit: '1' });
    source = rows[0]?.url ?? null;
  } catch (e) {
    console.error('games image lookup', e instanceof Error ? e.message : String(e));
    return fail(503);
  }
  if (!source) return fail(404, 300);
  const src = allowedImageSource(source);
  if (!src) return fail(404, 300);

  let upstream: Response | null;
  try {
    upstream = await fetchSource(src, fetchImpl);
  } catch {
    return fail(504);
  }
  if (!upstream) return fail(502);
  if (upstream.status !== 200) {
    await upstream.body?.cancel().catch(() => {});
    return fail(502);
  }
  const type = gamesImageType(upstream.headers.get('content-type'));
  if (!type) {
    await upstream.body?.cancel().catch(() => {});
    return fail(415);
  }
  const bytes = await readCapped(upstream, GAMES_IMAGE_MAX_BYTES).catch(() => null);
  if (!bytes) return fail(413);
  if (!bytesMatchImageType(bytes, type)) return fail(415);

  const response = new Response(bytes, { status: 200, headers: imageHeaders(type, bytes.byteLength) });
  if (cache) await cache.put(cacheKey, response.clone()).catch(() => {});
  return request.method === 'HEAD' ? new Response(null, response) : response;
}
