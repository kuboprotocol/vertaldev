// deno-lint-ignore-file no-explicit-any
// Anti-clone canary / tripwire (step 2 of docs/VERTAL-ANTICLONE.md). PASSIVE MONITORING ONLY.
//
// A few fake, never-issued "keys" (decoys) can be planted in the frontend bundle
// (src/lib/anticlone/runtimeConfig.ts, behind VITE_VERTAL_CANARY). No honest client ever sends
// them. If a request to one of our API edge functions presents a decoy, someone pulled it out of
// the bundle (manually or with an AI reverse-engineering agent) and is trying to use it. We then:
//   1. answer with the function's own ordinary 401 (nothing reveals the trap),
//   2. log the event (hashed IP, user agent, timestamp, which decoy) to console and, best effort,
//      to the existing table ai_gateway_cache (task_kind "anticlone_canary"; no new migration),
//   3. optionally e-mail an alert via the existing RESEND_API_KEY (sub-flag, rate limited).
// Nothing is ever sent back to the caller's machine; there is no counter-attack of any kind.
//
// Flags (standalone secret or key inside VERTAL_GPU_CONFIG; the standalone secret wins):
//   VERTAL_CANARY_ENABLED              default OFF. Off = checkCanary() returns null right away and
//                                      the function behaves exactly as before.
//   VERTAL_CANARY_LOG_DB               default on (only matters when ENABLED). "false" = console only.
//   VERTAL_CANARY_ALERT_EMAIL_ENABLED  default OFF. E-mail alert per new (decoy, IP) window.
//   VERTAL_CANARY_ALERT_TO             default kuboprotocol@gmail.com
//   VERTAL_CANARY_ALERT_FROM           default "Vertal Alerts <onboarding@resend.dev>"
//   VERTAL_CANARY_ALERT_MAX_PER_HOUR   default 5 (global cap on alert e-mails)
//   VERTAL_CANARY_SALT                 optional salt for the IP hash (default: a fixed constant)
//
// The module is runtime-agnostic (Web Crypto + fetch) so Vitest can test it in Node.

type Env = Record<string, string | undefined>;

/**
 * SHA-256 (hex) of each decoy -> decoy id. The plain decoys live only in the frontend module.
 * src/test/anticlone-canary.test.ts proves both lists match.
 */
export const DECOY_HASHES: Readonly<Record<string, string>> = Object.freeze({
  b8f2183ce6da77ede41d8b539d31ca84e563c28161ba3213e1c34e56434d319f: "decoy-ai-public-key",
  a44ed2901cc3631e30718ffbf0352431e5d3db0e0f3366e6ade595e5befda84d: "decoy-live-server-key",
  "8105bf954fdc9f414ebce8f2279bff239a4e4283b7162b9f63f5324c15bef7a2": "decoy-admin-token",
});

/** Headers a copied client could put a key in. */
export const CANARY_HEADERS = ["authorization", "x-api-key", "apikey", "x-vertal-key", "x-vertal-crm-key"] as const;

const FLAG_KEY = /^VERTAL_CANARY_[A-Z0-9_]+$/;
const ON = /^(1|true|yes|on|sim)$/i;
const OFF = /^(0|false|no|off|nao|não)$/i;
const DEFAULT_SALT = "vertal-anticlone-v1";
const WINDOW_MS = 10 * 60_000;
const RETENTION_MS = 90 * 24 * 3_600_000;
const IO_TIMEOUT_MS = 2_500;

/** Copies VERTAL_CANARY_* keys out of VERTAL_GPU_CONFIG (same pattern as vibeWebDocs). */
export function canaryEnvFrom(env: Env): Env {
  const out: Env = { ...env };
  const raw = (env.VERTAL_GPU_CONFIG ?? "").trim();
  if (!raw) return out;
  let cfg: unknown;
  try {
    cfg = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) return out;
  for (const [k, v] of Object.entries(cfg as Record<string, unknown>)) {
    if (!FLAG_KEY.test(k) || (out[k] ?? "").trim()) continue;
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
  }
  return out;
}

export interface CanaryConfig {
  enabled: boolean;
  logDb: boolean;
  alertEmail: boolean;
  alertTo: string;
  alertFrom: string;
  alertMaxPerHour: number;
  salt: string;
}

export function loadCanaryConfig(envIn: Env): CanaryConfig {
  const env = canaryEnvFrom(envIn);
  const s = (k: string) => (env[k] ?? "").trim();
  const max = Number.parseInt(s("VERTAL_CANARY_ALERT_MAX_PER_HOUR"), 10);
  return {
    enabled: ON.test(s("VERTAL_CANARY_ENABLED")),
    logDb: !OFF.test(s("VERTAL_CANARY_LOG_DB")),
    alertEmail: ON.test(s("VERTAL_CANARY_ALERT_EMAIL_ENABLED")),
    alertTo: s("VERTAL_CANARY_ALERT_TO") || "kuboprotocol@gmail.com",
    alertFrom: s("VERTAL_CANARY_ALERT_FROM") || "Vertal Alerts <onboarding@resend.dev>",
    alertMaxPerHour: Number.isFinite(max) && max >= 0 ? Math.min(max, 100) : 5,
    salt: s("VERTAL_CANARY_SALT") || DEFAULT_SALT,
  };
}

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Every token-looking value the request carries in the usual key headers (headers only; body untouched). */
export function presentedTokens(headers: { get(name: string): string | null }): string[] {
  const out = new Set<string>();
  for (const h of CANARY_HEADERS) {
    const v = (headers.get(h) ?? "").trim();
    if (!v || v.length > 512) continue;
    const m = v.match(/^(?:Bearer|Token|Basic)\s+(\S+)$/i);
    out.add(m ? m[1] : v);
  }
  return [...out];
}

/** Id of the first decoy presented, or null. */
export async function matchDecoy(tokens: string[]): Promise<string | null> {
  for (const t of tokens) {
    // Cheap pre-filter: every decoy starts with "vtl_" (real Supabase JWTs/anon keys never do).
    if (!t.startsWith("vtl_")) continue;
    const id = DECOY_HASHES[await sha256Hex(t)];
    if (id) return id;
  }
  return null;
}

export function clientIp(headers: { get(name: string): string | null }): string {
  const cf = (headers.get("cf-connecting-ip") ?? "").trim();
  if (cf) return cf;
  const xff = (headers.get("x-forwarded-for") ?? "").split(",")[0]?.trim() ?? "";
  return xff || (headers.get("x-real-ip") ?? "").trim() || "unknown";
}

export interface CanaryEvent {
  decoy: string;
  fn: string;
  method: string;
  path: string;
  ipHash: string;
  userAgent: string;
  at: string;
}

/** Storage seam (production: ai_gateway_cache). Returns how many times this window was seen. */
export interface CanaryStore {
  record(windowKey: string, event: CanaryEvent, expiresAt: Date): Promise<number>;
  /** Increments and returns the global alert counter for this hour. */
  bumpAlertCounter(hourKey: string, expiresAt: Date): Promise<number>;
}

export interface CanaryDeps {
  env: Env;
  store?: CanaryStore | null;
  sendEmail?: ((to: string, from: string, subject: string, text: string) => Promise<void>) | null;
  log?: (line: string) => void;
  now?: () => Date;
}

async function withTimeout<T>(p: Promise<T>, ms = IO_TIMEOUT_MS): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<undefined>((r) => (timer = setTimeout(() => r(undefined), ms)))]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function alertText(e: CanaryEvent, count: number): string {
  return [
    "A decoy key planted in the Vertal Dev frontend bundle was just used against the API.",
    "Someone is probably reverse-engineering or cloning the app. This is a passive alert; nothing was done to the caller.",
    "",
    `Decoy:       ${e.decoy}`,
    `Function:    ${e.fn} (${e.method} ${e.path})`,
    `When (UTC):  ${e.at}`,
    `IP hash:     ${e.ipHash} (salted SHA-256, raw IP not stored)`,
    `User agent:  ${e.userAgent || "(none)"}`,
    `Hits in this 10-minute window: ${count}`,
    "",
    "Details: ai_gateway_cache rows with task_kind = 'anticlone_canary'. Doc: docs/VERTAL-ANTICLONE.md",
  ].join("\n");
}

/**
 * Early, isolated tripwire. Returns null (do nothing) unless the flag is on AND a decoy was
 * presented; then it logs/alerts and returns the caller's own ordinary 401 (`unauthorized()`).
 * Never throws: any internal failure also yields null so the real request path is unaffected.
 */
export async function checkCanary(
  req: Request,
  fn: string,
  unauthorized: () => Response,
  deps: CanaryDeps,
): Promise<Response | null> {
  try {
    const cfg = loadCanaryConfig(deps.env);
    if (!cfg.enabled) return null;
    const decoy = await matchDecoy(presentedTokens(req.headers));
    if (!decoy) return null;

    const now = deps.now?.() ?? new Date();
    let path = "";
    try {
      path = new URL(req.url).pathname.slice(0, 200);
    } catch {
      path = "";
    }
    const ipHash = (await sha256Hex(`${cfg.salt}:${clientIp(req.headers)}`)).slice(0, 16);
    const event: CanaryEvent = {
      decoy,
      fn,
      method: req.method,
      path,
      ipHash,
      userAgent: (req.headers.get("user-agent") ?? "").slice(0, 200),
      at: now.toISOString(),
    };
    const log = deps.log ?? ((l: string) => console.warn(l));
    log(`[anticlone] canary hit ${JSON.stringify(event)}`);

    let count = 1;
    if (cfg.logDb && deps.store) {
      const windowKey = `anticlone:evt:${decoy}:${ipHash}:${Math.floor(now.getTime() / WINDOW_MS)}`;
      try {
        count = (await withTimeout(deps.store.record(windowKey, event, new Date(now.getTime() + RETENTION_MS)))) ?? 1;
      } catch (e) {
        log(`[anticlone] store failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    // One e-mail per new (decoy, IP, 10-min window), capped per hour across everything.
    if (cfg.alertEmail && deps.sendEmail && count === 1 && cfg.alertMaxPerHour > 0) {
      try {
        let sent = 0;
        if (deps.store) {
          const hourKey = `anticlone:mail:${Math.floor(now.getTime() / 3_600_000)}`;
          sent = (await withTimeout(deps.store.bumpAlertCounter(hourKey, new Date(now.getTime() + 2 * 3_600_000)))) ?? 0;
        }
        if (sent <= cfg.alertMaxPerHour) {
          await withTimeout(
            deps.sendEmail(cfg.alertTo, cfg.alertFrom, `[Vertal] Anti-clone canary triggered (${decoy})`, alertText(event, count)),
          );
        }
      } catch (e) {
        log(`[anticlone] alert failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return unauthorized();
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Production adapters (Supabase table ai_gateway_cache + Resend). Kept tiny and injected.
// ---------------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped Supabase client in edge functions
type Loose = any;

/** Uses the existing ai_gateway_cache table (key text PK, content, task_kind, model, expires_at). */
export function aiGatewayCacheStore(admin: Loose): CanaryStore {
  const bump = async (key: string, expiresAt: Date, content: (n: number) => string): Promise<number> => {
    const { data } = await admin.from("ai_gateway_cache").select("content").eq("key", key).maybeSingle();
    let prev = 0;
    try {
      prev = Number(JSON.parse(data?.content ?? "{}")?.count) || 0;
    } catch {
      prev = Number(data?.content) || 0;
    }
    const n = prev + 1;
    const { error } = await admin
      .from("ai_gateway_cache")
      .upsert(
        { key, content: content(n), task_kind: "anticlone_canary", model: "anticlone", expires_at: expiresAt.toISOString() },
        { onConflict: "key" },
      );
    if (error) throw new Error(error.message);
    return n;
  };
  return {
    record: (windowKey, event, expiresAt) => bump(windowKey, expiresAt, (n) => JSON.stringify({ ...event, count: n })),
    bumpAlertCounter: (hourKey, expiresAt) => bump(hourKey, expiresAt, (n) => JSON.stringify({ count: n })),
  };
}

/** Plain-text alert through Resend, using the existing RESEND_API_KEY. Null when the key is missing. */
export function resendSender(apiKey: string | undefined): CanaryDeps["sendEmail"] {
  if (!apiKey) return null;
  return async (to, from, subject, text) => {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, text }),
    });
    if (!r.ok) throw new Error(`resend_${r.status}`);
  };
}
