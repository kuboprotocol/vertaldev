// Publicar jogo · confere o token OIDC do GitHub Actions (RS256 + JWKS do GitHub). Sem segredo compartilhado:
// só o workflow game-publish.yml rodando na main de kuboprotocol/vertaldev consegue um token aceito aqui.
import { runnerClaimsOk } from "./core.ts";

const JWKS_URL = "https://token.actions.githubusercontent.com/.well-known/jwks";
let cache: { at: number; keys: Array<Record<string, unknown>> } | null = null;

function b64urlBytes(s: string): Uint8Array {
  const b = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function jwks(force = false, fetcher: typeof fetch = fetch): Promise<Array<Record<string, unknown>>> {
  if (!force && cache && Date.now() - cache.at < 3600_000) return cache.keys;
  const r = await fetcher(JWKS_URL, { headers: { accept: "application/json" } });
  if (!r.ok) throw new Error(`jwks_${r.status}`);
  const j = (await r.json()) as { keys?: Array<Record<string, unknown>> };
  cache = { at: Date.now(), keys: Array.isArray(j.keys) ? j.keys : [] };
  return cache.keys;
}

/**
 * Executor no GitMoon Action (motor do GitMoon, .gitmoom/workflows/game-publish.yml): chave compartilhada
 * (segredo GAME_PUBLISH_RUNNER_KEY do motor = game_publish_runner_key no Supabase Vault; 32+ caracteres), comparada
 * em tempo constante. Sem a chave do lado do Vertal, nada passa por aqui.
 */
export function verifyEngineRunnerKey(header: string | null | undefined, expected: string | null | undefined): { ok: true; claims: Record<string, unknown> } | { ok: false; reason: string } {
  const want = String(expected ?? "").trim();
  const got = String(header ?? "").trim();
  if (want.length < 32) return { ok: false, reason: "engine_key_unset" };
  const a = new TextEncoder().encode(got);
  const b = new TextEncoder().encode(want);
  let diff = a.length ^ b.length;
  for (let i = 0; i < b.length; i++) diff |= (a[i] ?? 0) ^ b[i];
  if (diff !== 0) return { ok: false, reason: "engine_key" };
  return { ok: true, claims: { run_id: "gitmoon", runner: "gitmoon-action" } };
}

export async function verifyRunnerToken(token: string, fetcher: typeof fetch = fetch): Promise<{ ok: true; claims: Record<string, unknown> } | { ok: false; reason: string }> {
  const parts = String(token ?? "").trim().split(".");
  if (parts.length !== 3) return { ok: false, reason: "format" };
  let header: Record<string, unknown>;
  let claims: Record<string, unknown>;
  try {
    header = JSON.parse(new TextDecoder().decode(b64urlBytes(parts[0])));
    claims = JSON.parse(new TextDecoder().decode(b64urlBytes(parts[1])));
  } catch {
    return { ok: false, reason: "format" };
  }
  if (header.alg !== "RS256") return { ok: false, reason: "alg" };
  let keys = await jwks(false, fetcher);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) {
    keys = await jwks(true, fetcher);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) return { ok: false, reason: "kid" };
  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: "RSA", n: String(jwk.n), e: String(jwk.e), alg: "RS256", ext: true } as JsonWebKey,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const ok = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    b64urlBytes(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
  );
  if (!ok) return { ok: false, reason: "signature" };
  const c = runnerClaimsOk(claims, Math.floor(Date.now() / 1000));
  return c.ok ? { ok: true, claims } : { ok: false, reason: c.reason };
}
