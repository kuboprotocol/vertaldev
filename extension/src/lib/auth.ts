// Sessão da extensão: PRÓPRIA (separada da sessão do site), aberta com um código de uso único que o vertal.dev gera
// depois do clique em "Conectar extensão". A extensão nunca vê nem guarda senha.
import { SUPABASE_KEY, SUPABASE_URL } from "../config";

export interface Session {
  access_token: string;
  refresh_token: string;
  expires_at: number; // segundos (epoch)
  user: { id: string; email: string | null };
}

export interface KV {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
}

export const SESSION_KEY = "vertal.session";
export const PENDING_NONCE_KEY = "vertal.pairNonce";

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function chromeKV(area: "local" | "session"): KV {
  const s = chrome.storage[area];
  return {
    get: async (k) => (await s.get(k))[k],
    set: (k, v) => s.set({ [k]: v }),
    remove: (k) => s.remove(k),
  };
}

export function newNonce(): string {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

function toSession(d: Record<string, unknown>): Session | null {
  const user = (d.user ?? {}) as Record<string, unknown>;
  const access = String(d.access_token ?? "");
  const refresh = String(d.refresh_token ?? "");
  if (!access || !refresh || !user.id) return null;
  const expiresAt = Number(d.expires_at) || Math.floor(Date.now() / 1000) + (Number(d.expires_in) || 3600);
  return { access_token: access, refresh_token: refresh, expires_at: expiresAt, user: { id: String(user.id), email: user.email ? String(user.email) : null } };
}

/** Troca o código de uso único por uma sessão nova da extensão. */
export async function verifyPairToken(tokenHash: string, f: FetchLike = fetch): Promise<Session | null> {
  if (!/^[A-Za-z0-9_-]{16,200}$/.test(tokenHash)) return null;
  for (const type of ["magiclink", "email"]) {
    const r = await f(`${SUPABASE_URL}/auth/v1/verify`, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ type, token_hash: tokenHash }),
    }).catch(() => null);
    if (!r) continue;
    const d = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    if (r.ok) return toSession(d);
  }
  return null;
}

export async function refreshSession(s: Session, f: FetchLike = fetch): Promise<Session | null> {
  const r = await f(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
    method: "POST",
    headers: { apikey: SUPABASE_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ refresh_token: s.refresh_token }),
  }).catch(() => null);
  if (!r || !r.ok) return null;
  return toSession((await r.json().catch(() => ({}))) as Record<string, unknown>);
}

let refreshing: Promise<Session | null> | null = null;

/** Sessão válida (renova 60 s antes de vencer). null = precisa entrar de novo. */
export async function getSession(kv: KV, f: FetchLike = fetch, now = () => Date.now()): Promise<Session | null> {
  const s = (await kv.get(SESSION_KEY)) as Session | undefined;
  if (!s || !s.access_token) return null;
  if (s.expires_at * 1000 - now() > 60_000) return s;
  if (!refreshing) {
    refreshing = refreshSession(s, f).then(async (n) => {
      if (n) await kv.set(SESSION_KEY, n);
      else await kv.remove(SESSION_KEY);
      return n;
    }).finally(() => { refreshing = null; });
  }
  return refreshing;
}

/** Sai só da sessão da extensão (escopo local: o site continua logado). */
export async function signOut(kv: KV, f: FetchLike = fetch): Promise<void> {
  const s = (await kv.get(SESSION_KEY)) as Session | undefined;
  await kv.remove(SESSION_KEY);
  if (s?.access_token) {
    await f(`${SUPABASE_URL}/auth/v1/logout?scope=local`, {
      method: "POST",
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${s.access_token}` },
    }).catch(() => null);
  }
}
