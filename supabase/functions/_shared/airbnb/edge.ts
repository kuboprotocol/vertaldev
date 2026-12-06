// deno-lint-ignore-file no-explicit-any
/* eslint-disable @typescript-eslint/no-explicit-any -- cliente Supabase sem tipos gerados nas edge functions */
// Conector Airbnb · ligação na edge function (Deno). No creative-router entram só duas linhas
// ({tool:"airbnb_search"} → airbnbEdge, {tool:"airbnb_access"} → airbnbAccessEdge). Fora da flag/allowlist → 404.
// Sem segredo novo (VERTAL_GPU_CONFIG), sem função nova, sem migração (cache em ai_gateway_cache). Doc: docs/AIRBNB-CONECTOR.md
import { airbnbAllowed, airbnbConfig } from "./config.ts";
import { AIRBNB_BOT_UA } from "./search.ts";
import { airbnbAccessResponse, runAirbnbSearch, type AirbnbServerDeps } from "./server.ts";
import { jinaReaderUrl } from "../chatWeb.ts";

type Env = Record<string, string | undefined>;

export interface AirbnbEdgeCtx {
  env: Env;
  admin: any;
  rateLimit: (userId: string, bucket: string, opts: { max: number; windowSeconds: number; userEmail: string | null }) => Promise<{ ok: boolean }>;
  deduct: (userId: string, amount: number, reason: string, metadata: Record<string, unknown>, userEmail: string | null, idempotencyKey: string, opts: { rateLimit?: boolean; chargeAdmins?: boolean }) => Promise<{ ok: boolean; charged?: boolean; key?: string; error?: string }>;
  refund: (userId: string, amount: number, reason: string, key: string) => Promise<boolean>;
  json: (status: number, body: unknown) => Response;
}

const UA = `Mozilla/5.0 (compatible; ${AIRBNB_BOT_UA}/1.0; +https://vertal.dev/en/airbnb-search-ai)`;
const READ_TIMEOUT_MS = 12_000;

export function airbnbAllowedFor(env: Env, userId: string): boolean {
  return airbnbAllowed(airbnbConfig(env), userId);
}

/** Hoje no fuso do navegador (validado), senão São Paulo. */
export function todayIn(timeZone: unknown, now = new Date()): string {
  const tz = typeof timeZone === "string" && /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){0,2}$/.test(timeZone) ? timeZone : "America/Sao_Paulo";
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  }
}

async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

export async function airbnbEdge(user: { id: string; email?: string | null }, raw: unknown, ctx: AirbnbEdgeCtx): Promise<Response> {
  const cfg = airbnbConfig(ctx.env);
  const body = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const deps: AirbnbServerDeps = {
    cfg,
    today: todayIn(body.timezone),
    fetchText: async (url) => {
      try {
        const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/plain" }, redirect: "follow", signal: AbortSignal.timeout(6_000) });
        return { status: r.status, text: r.ok ? await r.text() : "" };
      } catch {
        return null;
      }
    },
    readMarkdown: async (url) => {
      try {
        const headers: Record<string, string> = { Accept: "application/json", "X-Return-Format": "markdown" };
        const key = (ctx.env.JINA_API_KEY ?? "").trim();
        if (key) headers.Authorization = `Bearer ${key}`;
        const r = await fetch(jinaReaderUrl(url), { headers, signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
        if (!r.ok) return null;
        const j = await r.json().catch(() => null) as { data?: { content?: unknown } } | null;
        const content = j?.data?.content;
        return typeof content === "string" && content.length > 0 ? content.slice(0, 400_000) : null;
      } catch {
        return null;
      }
    },
    cacheGet: async (key) => {
      const { data } = await ctx.admin.from("ai_gateway_cache").select("content").eq("key", key).gt("expires_at", new Date().toISOString()).maybeSingle();
      return typeof data?.content === "string" ? data.content : null;
    },
    cacheSet: async (key, value, minutes) => {
      await ctx.admin.from("ai_gateway_cache").upsert({
        key,
        content: value,
        task_kind: "airbnb_search",
        model: "none",
        expires_at: new Date(Date.now() + minutes * 60_000).toISOString(),
      });
    },
    rateLimit: async (userId, max, windowSeconds) => (await ctx.rateLimit(userId, "airbnb_search", { max, windowSeconds, userEmail: user.email ?? null })).ok,
    charge: async (userId, credits, key, meta) => {
      const r = await ctx.deduct(userId, credits, "creative_airbnb_search", meta, user.email ?? null, key, { rateLimit: false, chargeAdmins: cfg.chargeAdmins });
      if (r.ok) return { ok: true, charged: r.charged === true, key: r.key };
      // Mesma busca já paga nesta janela (replay): segue sem cobrar de novo.
      if (r.error === "duplicate_request") return { ok: true, charged: false };
      return { ok: false, charged: false, insufficient: r.error === "deduction_failed" || /insufficient/.test(String(r.error ?? "")) };
    },
    refund: async (userId, credits, key) => { await ctx.refund(userId, credits, "creative_airbnb_search", key); },
    hash: sha256,
    log: (m) => console.warn(m),
  };
  const out = await runAirbnbSearch(deps, user.id, body);
  return ctx.json(out.status, out.body);
}

export function airbnbAccessEdge(userId: string | null | undefined, env: Env, json: (status: number, body: unknown) => Response): Response {
  const out = airbnbAccessResponse(airbnbConfig(env), userId);
  return json(out.status, out.body);
}
