// Games (offerwall): server-to-server postback from the network (offerwall.gg, vertal.dev placement).
//
// This is the only place a game can count. The customer's Miner boost exists only after the
// network has confirmed the conversion here (money confirmed to us), never on a click or an
// install claim from the browser.
//
// Flow: flag -> optional IP allowlist -> parse -> HMAC (userId:transactionId:currencyAmount) ->
// public.games_offerwall_record_postback (idempotent on transaction + status; test=1 never counts;
// reversal removes the boost, or records a clawback when the day was already settled).
//
// Env:
//   GAMES_OFFERWALL_ENABLED     "true" to accept postbacks (default off: answers 503, the network retries)
//   GAMES_OFFERWALL_SECRET      placement secret key (HMAC). Missing = fail closed (503).
//   GAMES_OFFERWALL_ALLOWED_IPS optional comma-separated allowlist (the network publishes none today)
// ENABLED and SECRET fall back to Supabase Vault (see _shared/gamesOfferwallConfig.ts).
//
// No JWT (the network calls it): verify_jwt = false in supabase/config.toml.
import {
  clientIp,
  collectParams,
  flagOn,
  GAMES_NETWORK,
  ipAllowed,
  parsePostback,
  rawUserId,
  verifyPostbackSignature,
} from "../_shared/gamesOfferwallCore.ts";
import { gamesOfferwallConfig } from "../_shared/gamesOfferwallConfig.ts";
import { adminClient } from "../_shared/rewardsHttp.ts";

const text = (body: string, status = 200) =>
  new Response(body, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } });

Deno.serve(async (req) => {
  if (req.method !== "GET" && req.method !== "POST") return text("METHOD_NOT_ALLOWED", 405);

  const cfg = await gamesOfferwallConfig();
  if (!flagOn(cfg.enabled)) return text("DISABLED", 503);
  const secret = cfg.secret;
  if (!secret) return text("NOT_CONFIGURED", 503);

  const ip = clientIp(req.headers);
  if (!ipAllowed(ip, Deno.env.get("GAMES_OFFERWALL_ALLOWED_IPS"))) return text("FORBIDDEN", 403);

  let body: string | null = null;
  if (req.method === "POST") {
    const ct = req.headers.get("content-type") ?? "";
    body = await req.text();
    if (ct.includes("application/json")) {
      try {
        const obj = JSON.parse(body) as Record<string, unknown>;
        body = new URLSearchParams(
          Object.entries(obj).map(([k, v]) => [k, v === null || v === undefined ? "" : String(v)]),
        ).toString();
      } catch {
        return text("BAD_REQUEST", 400);
      }
    }
  }
  const params = collectParams(req.url, body);
  const parsed = parsePostback(params);
  if (!parsed.ok) return text(parsed.error.toUpperCase(), 400);
  const p = parsed.postback;

  if (!(await verifyPostbackSignature(secret, p, rawUserId(params)))) return text("BAD_SIGNATURE", 403);

  // Raw copy for the admin, without the signature.
  const raw: Record<string, string> = {};
  for (const [k, v] of params) if (!["signature", "sig", "hash"].includes(k)) raw[k] = v.slice(0, 500);
  if (ip) raw._ip = ip;

  const { data, error } = await adminClient().rpc("games_offerwall_record_postback", {
    _network: GAMES_NETWORK,
    _transaction_id: p.transactionId,
    _status: p.status,
    _claimed_user_id: p.userId,
    _offer_id: p.offerId,
    _offer_name: p.offerName,
    _goal_id: p.goalId,
    _currency_amount: p.currencyAmount,
    _payout_usd: p.payoutUsd,
    _is_test: p.isTest,
    _raw: raw,
  });
  if (error) {
    // Not recorded: answer non-2xx so the network retries.
    console.error("games_offerwall_record_postback failed", error.message);
    return text("RETRY", 500);
  }
  console.log("games-offerwall-postback", JSON.stringify({ tx: p.transactionId, status: p.status, test: p.isTest, result: data }));
  return text("OK");
});
