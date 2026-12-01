// First-party path for the Vertal DePIN pixel (like Meta's Conversions API Gateway / first-party domain).
// vertal.dev/vt/* is proxied to the DePIN gateway, so the SDK and its events come from this domain
// and blockers that cut the gateway host do not cut the pixel. Only the paths below go through;
// cookies never go upstream. The visitor IP goes as X-Forwarded-For / X-Vertal-Client-IP and the
// gateway stores it only truncated (/24, /48). Consent is still enforced in the browser (vertal.js loads
// only after "Aceitar") and the gateway still checks Origin against PIXEL_APPS.

export const VERTAL_PROXY_PREFIX = "/vt";

const ROUTES = [
  { path: /^\/sdk\/v1\/(?:vertal|consent)\.js$/, methods: ["GET", "HEAD"] },
  { path: /^\/v1\/node\/(?:config|status)$/, methods: ["GET", "HEAD", "OPTIONS"] },
  { path: /^\/v1\/pixel\/events$/, methods: ["POST", "OPTIONS"] },
];
const MAX_BODY_BYTES = 64 * 1024;
const FORWARD = ["Content-Type", "Accept", "Accept-Language", "User-Agent", "Origin", "Referer", "Authorization",
  "Sec-GPC", "Access-Control-Request-Method", "Access-Control-Request-Headers", "If-None-Match", "If-Modified-Since"];

export function isVertalProxyPath(pathname: string): boolean {
  return pathname === VERTAL_PROXY_PREFIX || pathname.startsWith(VERTAL_PROXY_PREFIX + "/");
}

function plain(status: number, text: string): Response {
  return new Response(text, { status, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}

/** gatewayOrigin: e.g. https://vertal-depin-gateway-production.up.railway.app */
export async function proxyVertal(request: Request, gatewayOrigin: string | undefined, url: URL = new URL(request.url)): Promise<Response> {
  let origin: string;
  try {
    origin = new URL(gatewayOrigin || "").origin;
  } catch {
    return plain(503, "pixel gateway not configured");
  }
  const rest = url.pathname.slice(VERTAL_PROXY_PREFIX.length);
  const route = ROUTES.find((r) => r.path.test(rest));
  if (!route) return plain(404, "not found");
  if (!route.methods.includes(request.method)) return plain(405, "method not allowed");
  if (Number(request.headers.get("Content-Length") || 0) > MAX_BODY_BYTES) return plain(413, "body too large");

  const headers = new Headers();
  for (const name of FORWARD) {
    const v = request.headers.get(name);
    if (v) headers.set(name, v);
  }
  request.headers.forEach((v, name) => {
    if (/^x-vertal-/i.test(name) && name.toLowerCase() !== "x-vertal-client-ip") headers.set(name, v);
  });
  const ip = request.headers.get("CF-Connecting-IP") || "";
  if (ip) {
    headers.set("X-Forwarded-For", ip);
    headers.set("X-Vertal-Client-IP", ip);
  }
  const country = ((request as unknown as { cf?: { country?: string } }).cf?.country) || request.headers.get("CF-IPCountry") || "";
  if (/^[A-Z]{2}$/.test(country)) headers.set("X-Country-Code", country);
  // Only the derived consent flag goes upstream, never the cookie.
  if (request.headers.get("Sec-GPC") !== "1" &&
      /(?:^|;\s*)vertal_consent=granted(?:;|$)/.test(request.headers.get("Cookie") || "")) {
    headers.set("X-Vertal-Consent", "granted");
  }

  const target = new URL(rest + url.search, origin);
  try {
    const upstream = await fetch(target, {
      method: request.method,
      headers,
      body: request.method === "POST" ? request.body : undefined,
      redirect: "manual",
    });
    const res = new Response(upstream.body, upstream);
    res.headers.delete("Set-Cookie");
    res.headers.set("X-Robots-Tag", "noindex");
    return res;
  } catch {
    return plain(502, "pixel gateway did not respond");
  }
}
