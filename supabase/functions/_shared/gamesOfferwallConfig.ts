// Games (offerwall): placement settings for the games-offerwall-* edge functions.
//
// Env vars win when set (GAMES_OFFERWALL_ENABLED / _SECRET / _PUBLIC_KEY). The project is at its
// edge-function secret limit, so in production the values live in Supabase Vault and are read
// through the service-role-only RPC public.get_games_offerwall_config()
// (migration 20261206220000). Cached for 60 s per instance; a Vault failure fails closed.
import { adminClient } from "./rewardsHttp.ts";

export interface GamesOfferwallConfig {
  enabled: string;
  secret: string;
  publicKey: string;
}

let cache: { at: number; value: GamesOfferwallConfig } | null = null;
const TTL_MS = 60_000;

export async function gamesOfferwallConfig(): Promise<GamesOfferwallConfig> {
  const envEnabled = Deno.env.get("GAMES_OFFERWALL_ENABLED") ?? "";
  const envSecret = Deno.env.get("GAMES_OFFERWALL_SECRET") ?? "";
  const envPublicKey = Deno.env.get("GAMES_OFFERWALL_PUBLIC_KEY") ?? "";
  if (envEnabled && envSecret && envPublicKey) {
    return { enabled: envEnabled, secret: envSecret, publicKey: envPublicKey };
  }
  if (!cache || Date.now() - cache.at > TTL_MS) {
    let vault: Record<string, unknown> = {};
    try {
      const { data, error } = await adminClient().rpc("get_games_offerwall_config");
      if (error) console.error("get_games_offerwall_config failed", error.message);
      else if (data && typeof data === "object") vault = data as Record<string, unknown>;
    } catch (e) {
      console.error("get_games_offerwall_config threw", e instanceof Error ? e.message : String(e));
    }
    const str = (v: unknown) => (typeof v === "string" ? v : "");
    cache = {
      at: Date.now(),
      value: { enabled: str(vault.enabled), secret: str(vault.secret), publicKey: str(vault.public_key) },
    };
  }
  return {
    enabled: envEnabled || cache.value.enabled,
    secret: envSecret || cache.value.secret,
    publicKey: envPublicKey || cache.value.publicKey,
  };
}
